import asyncio
import time

import pytest

from jabba.core.errors import GraphTimeoutError, NodeFailedError
from jabba.core.graph import GraphSpec
from jabba.core.node import node


def make_graph():
    """parse -> (left, right) -> combine, all pure."""

    @node()
    async def parse(request) -> int:
        return request["x"]

    @node()
    async def left(parse: int) -> int:
        return parse + 1

    @node()
    async def right(parse: int) -> int:
        return parse * 10

    @node()
    async def combine(left: int, right: int) -> int:
        return left + right

    return GraphSpec("g", output="combine").add(parse, left, right, combine)


async def test_data_flows_to_output():
    graph = make_graph().compile()
    result = await graph.run({"x": 3})
    assert result.outputs["parse"] == 3
    assert result.outputs["combine"] == 4 + 30
    assert result.output == 34


async def test_parallel_execution_of_independent_nodes():
    spans = {}

    def track(name):
        @node(name=name)
        async def n():
            start = time.monotonic()
            await asyncio.sleep(0.05)
            spans[name] = (start, time.monotonic())

        return n

    graph = GraphSpec("g").add(track("a"), track("b")).compile()
    await graph.run(None)
    # a and b must overlap in time, not run sequentially
    assert spans["a"][0] < spans["b"][1] and spans["b"][0] < spans["a"][1]


async def test_fail_fast_raises_and_skips_pending():
    @node()
    async def boom() -> int:
        raise ValueError("nope")

    @node()
    async def child(boom: int) -> int:
        return boom

    graph = GraphSpec("g").add(boom, child).compile()
    with pytest.raises(NodeFailedError) as exc_info:
        await graph.run(None)
    assert exc_info.value.node == "boom"
    assert isinstance(exc_info.value.__cause__, ValueError)


async def test_fail_fast_stat_records_failed_and_skipped():
    @node()
    async def boom() -> int:
        raise ValueError("nope")

    @node()
    async def child(boom: int) -> int:
        return boom

    graph = GraphSpec("g").add(boom, child).compile()
    with pytest.raises(NodeFailedError) as exc_info:
        await graph.run(None)
    stat = exc_info.value.stat
    assert stat.status == "failed"
    assert stat.nodes["boom"].status == "failed"
    assert "nope" in stat.nodes["boom"].error
    assert stat.nodes["child"].status == "skipped"


async def test_optional_failure_yields_default():
    @node(optional=True, default_factory=lambda: {"fallback": True})
    async def flaky() -> dict:
        raise RuntimeError("source down")

    @node()
    async def consumer(flaky: dict) -> dict:
        return flaky

    graph = GraphSpec("g").add(flaky, consumer).compile()
    result = await graph.run(None)
    assert result.outputs["consumer"] == {"fallback": True}
    assert result.stat.status == "ok"
    assert result.stat.nodes["flaky"].status == "failed"


async def test_optional_timeout_yields_default():
    @node(optional=True, default=None, timeout=0.02)
    async def slow() -> dict:
        await asyncio.sleep(1)
        return {}

    @node()
    async def consumer(slow) -> bool:
        return slow is None

    graph = GraphSpec("g").add(slow, consumer).compile()
    result = await graph.run(None)
    assert result.outputs["consumer"] is True
    assert result.stat.nodes["slow"].status == "timeout"


@pytest.mark.parametrize("timeout", [None, 0.01], ids=["failure", "timeout"])
async def test_factory_runs_once_per_fallback(timeout):
    calls = []

    def fresh():
        calls.append(None)
        return {"items": []}

    @node(optional=True, default_factory=fresh, timeout=timeout)
    async def source(request):
        if request == "ok":
            return request
        if timeout is not None:
            await asyncio.Event().wait()
        raise ValueError("unavailable")

    @node()
    async def consume(source):
        return source

    graph = GraphSpec("g", output="consume").add(source, consume).compile()
    assert (await graph.run("ok")).output == "ok"
    assert not calls
    first = await graph.run("a")
    second, third = await asyncio.gather(graph.run("b"), graph.run("c"))
    assert len(calls) == 3
    assert first.outputs["source"] is first.output
    assert len({id(r.output["items"]) for r in (first, second, third)}) == 3


async def test_default_preserves_identity():
    missing = object()

    @node(optional=True, default=missing)
    async def source():
        raise ValueError("unavailable")

    graph = GraphSpec("g", output="source").add(source).compile()
    assert (await graph.run(None)).output is missing


async def test_factory_error_aborts_run_and_cancels_siblings():
    started = asyncio.Event()
    stopped = asyncio.Event()

    def broken():
        raise TypeError("factory error")

    @node(optional=True, default_factory=broken)
    async def source():
        await started.wait()
        raise ValueError("unavailable")

    @node()
    async def sibling():
        started.set()
        try:
            await asyncio.Event().wait()
        finally:
            stopped.set()

    graph = GraphSpec("g", output="source").add(source, sibling).compile()
    with pytest.raises(NodeFailedError) as exc:
        await graph.run(None, timeout=1)
    assert exc.value.node == "source"
    assert isinstance(exc.value.__cause__, TypeError)
    assert exc.value.stat.nodes["sibling"].error_kind == "cancelled"
    assert stopped.is_set()


@pytest.mark.parametrize("timeout", [None, 0.01], ids=["failure", "timeout"])
async def test_cancelled_future_in_factory_fails_node(timeout):
    fallback = asyncio.get_running_loop().create_future()
    fallback.cancel()

    @node(optional=True, default_factory=fallback.result, timeout=timeout)
    async def source():
        if timeout is not None:
            await asyncio.Event().wait()
        raise ValueError("unavailable")

    graph = GraphSpec("g", output="source").add(source).compile()
    with pytest.raises(NodeFailedError) as exc:
        await graph.run(None, timeout=1)
    assert exc.value.node == "source"
    assert isinstance(exc.value.__cause__, asyncio.CancelledError)
    assert exc.value.stat.status == "failed"
    stat = exc.value.stat.nodes["source"]
    assert stat.status == "failed"
    assert stat.error_kind == "failed"
    assert "CancelledError" in stat.error


async def test_deadline_rechecked_after_timeout_factory(monkeypatch):
    loop = asyncio.get_running_loop()
    clock = loop.time
    calls = []

    def expensive():
        monkeypatch.setattr(loop, "time", lambda: clock() + 2)
        return []

    @node(optional=True, default_factory=expensive, timeout=0.005)
    async def source():
        await asyncio.Event().wait()

    @node()
    async def consume(source):
        calls.append(source)

    graph = GraphSpec("g").add(source, consume).compile()
    with pytest.raises(GraphTimeoutError) as exc:
        await graph.run(None, timeout=1)
    assert exc.value.stat.nodes["source"].status == "timeout"
    assert exc.value.stat.nodes["consume"].status == "skipped"
    assert calls == []


async def test_non_optional_timeout_fails_graph():
    @node(timeout=0.02)
    async def slow() -> dict:
        await asyncio.sleep(1)
        return {}

    graph = GraphSpec("g").add(slow).compile()
    with pytest.raises(NodeFailedError):
        await graph.run(None)


async def test_graph_deadline():
    @node()
    async def slow() -> dict:
        await asyncio.sleep(1)
        return {}

    graph = GraphSpec("g").add(slow).compile()
    with pytest.raises(GraphTimeoutError):
        await graph.run(None, timeout=0.05)


async def test_ctx_stat_enrichment():
    @node()
    async def worker(ctx) -> int:
        ctx.stat.set("reports_count", 3)
        return 1

    graph = GraphSpec("g").add(worker).compile()
    result = await graph.run(None)
    assert result.stat.fields["reports_count"] == 3


async def test_stat_timings_and_metadata():
    graph = make_graph().compile()
    result = await graph.run({"x": 1}, request_id="req-42")
    stat = result.stat
    assert stat.request_id == "req-42"
    assert stat.graph == "g"
    assert stat.status == "ok"
    assert stat.duration_ms >= 0
    assert set(stat.nodes) == {"parse", "left", "right", "combine"}
    for node_stat in stat.nodes.values():
        assert node_stat.status == "ok"
        assert node_stat.duration_ms >= 0


async def test_after_ordering_without_data():
    order = []

    @node()
    async def warmup() -> None:
        await asyncio.sleep(0.02)
        order.append("warmup")

    @node(after=["warmup"])
    async def compute() -> None:
        order.append("compute")

    graph = GraphSpec("g").add(warmup, compute).compile()
    await graph.run(None)
    assert order == ["warmup", "compute"]


async def test_request_id_autogenerated_and_unique():
    graph = make_graph().compile()
    r1 = await graph.run({"x": 1})
    r2 = await graph.run({"x": 1})
    assert r1.stat.request_id and r2.stat.request_id
    assert r1.stat.request_id != r2.stat.request_id


async def test_graph_deadline_cancels_running_nodes():
    finished = []

    @node()
    async def slow() -> int:
        await asyncio.sleep(0.3)
        finished.append("slow")
        return 1

    graph = GraphSpec("g").add(slow).compile()
    with pytest.raises(GraphTimeoutError) as info:
        await graph.run(None, timeout=0.05)
    await asyncio.sleep(0.4)
    assert finished == []  # cancelled, not left running after the caller got its error
    slow_stat = info.value.stat.nodes["slow"]
    assert (slow_stat.status, slow_stat.error) == ("timeout", "graph deadline after 0.05s")


async def test_node_done_at_the_deadline_tick_stays_ok():
    @node()
    async def fast() -> int:
        time.sleep(0.06)  # noqa: ASYNC251 - sync on purpose: done past the deadline, unnoticed
        return 1

    @node()
    async def slow() -> int:
        await asyncio.sleep(1)
        return 2

    graph = GraphSpec("g").add(fast, slow).compile()
    with pytest.raises(GraphTimeoutError) as info:
        await graph.run(None, timeout=0.05)
    assert info.value.stat.nodes["fast"].status == "ok"
    assert info.value.stat.nodes["slow"].status == "timeout"


async def test_deadline_error_is_not_held_by_a_node_that_ignores_cancel():
    @node()
    async def stubborn() -> int:
        try:
            await asyncio.sleep(1)
        except asyncio.CancelledError:
            await asyncio.sleep(1)  # slow cleanup, or a swallowed cancel
        return 1

    graph = GraphSpec("g").add(stubborn).compile()
    started = time.monotonic()
    with pytest.raises(GraphTimeoutError) as info:
        await graph.run(None, timeout=0.05)
    assert time.monotonic() - started < 0.3
    assert info.value.stat.nodes["stubborn"].status == "timeout"


async def test_outer_cancellation_cancels_nodes():
    finished = []

    @node()
    async def slow() -> int:
        await asyncio.sleep(0.3)
        finished.append("slow")
        return 1

    graph = GraphSpec("g").add(slow).compile()
    run = asyncio.create_task(graph.run(None))
    await asyncio.sleep(0.05)
    run.cancel()  # e.g. the client went away
    with pytest.raises(asyncio.CancelledError):
        await run
    await asyncio.sleep(0.4)
    assert finished == []


async def test_node_failure_stays_a_failure_when_cancel_is_slow():
    @node()
    async def bad() -> int:
        await asyncio.sleep(0.01)
        raise RuntimeError("boom")

    @node()
    async def stubborn() -> int:
        try:
            await asyncio.sleep(1)
        except asyncio.CancelledError:
            await asyncio.sleep(0.3)
        return 1

    graph = GraphSpec("g").add(bad, stubborn).compile()
    with pytest.raises(NodeFailedError) as info:
        await graph.run(None, timeout=0.1)
    assert info.value.stat.status == "failed"


async def test_record_error_kind_failed_and_timeout():
    @node(optional=True, default=0)
    async def broken() -> int:
        raise ValueError("x")

    @node(optional=True, default=0, timeout=0.02)
    async def slow() -> int:
        await asyncio.sleep(1)
        return 1

    graph = GraphSpec("g").add(broken, slow).compile()
    result = await graph.run(None)
    nodes = result.stat.to_record()["nodes"]
    assert nodes["broken"]["error_kind"] == "failed"
    assert nodes["slow"]["error_kind"] == "timeout"


async def test_record_error_kind_deadline_cancelled_and_none():
    @node()
    async def bad() -> int:
        await asyncio.sleep(0.01)
        raise RuntimeError("boom")

    @node()
    async def sibling() -> int:
        await asyncio.sleep(1)
        return 1

    @node()
    async def child(bad: int) -> int:
        return bad

    graph = GraphSpec("g").add(bad, sibling, child).compile()
    with pytest.raises(NodeFailedError) as failed:
        await graph.run(None)
    nodes = failed.value.stat.to_record()["nodes"]
    assert nodes["bad"]["error_kind"] == "failed"
    assert nodes["sibling"]["error_kind"] == "cancelled"
    assert nodes["child"]["error_kind"] is None  # never started

    deadline_graph = GraphSpec("d").add(sibling).compile()
    with pytest.raises(GraphTimeoutError) as timed_out:
        await deadline_graph.run(None, timeout=0.05)
    assert timed_out.value.stat.to_record()["nodes"]["sibling"]["error_kind"] == "deadline"


async def test_node_timeout_does_not_wait_for_a_node_that_ignores_cancel():
    @node(optional=True, default=0, timeout=0.05)
    async def stubborn() -> int:
        try:
            await asyncio.sleep(1)
        except asyncio.CancelledError:
            await asyncio.sleep(1)  # swallowed cancel
        return 5

    @node()
    async def consumer(stubborn: int) -> int:
        return stubborn

    graph = GraphSpec("g", output="consumer").add(stubborn, consumer).compile()
    started = time.monotonic()
    result = await graph.run(None)
    assert time.monotonic() - started < 0.5
    assert result.output == 0  # the default, not the late value
    assert result.stat.nodes["stubborn"].status == "timeout"


async def test_fail_fast_records_a_node_that_ignores_cancel_as_cancelled():
    @node()
    async def bad() -> int:
        await asyncio.sleep(0.01)
        raise RuntimeError("boom")

    @node()
    async def stubborn() -> int:
        try:
            await asyncio.sleep(1)
        except asyncio.CancelledError:
            await asyncio.sleep(1)
        return 1

    graph = GraphSpec("g").add(bad, stubborn).compile()
    with pytest.raises(NodeFailedError) as info:
        await graph.run(None)
    stubborn_stat = info.value.stat.nodes["stubborn"]
    assert (stubborn_stat.status, stubborn_stat.error_kind) == ("skipped", "cancelled")
    assert stubborn_stat.duration_ms is not None


async def test_a_timeout_raised_by_the_node_itself_is_a_failure():
    @node()
    async def client_call() -> int:
        raise TimeoutError("upstream did not answer")

    graph = GraphSpec("g").add(client_call).compile()
    with pytest.raises(NodeFailedError) as info:
        await graph.run(None)
    node_stat = info.value.stat.nodes["client_call"]
    assert (node_stat.status, node_stat.error_kind) == ("failed", "failed")


async def test_late_ctx_writes_do_not_reach_a_returned_record():
    @node(optional=True, default=0, timeout=0.03)
    async def late(ctx) -> int:
        try:
            await asyncio.sleep(0.3)
        except asyncio.CancelledError:
            await asyncio.sleep(0.1)
        ctx.stat.set("late", True)
        return 1

    graph = GraphSpec("g").add(late).compile()
    result = await graph.run(None)
    await asyncio.sleep(0.3)
    assert "late" not in result.stat.fields
    assert "late" not in result.stat.to_record()["fields"]


def test_record_fields_are_a_copy():
    from jabba.core.context import RequestStat

    stat = RequestStat(request_id="r", graph="g")
    stat.set("a", 1)
    record = stat.to_record()
    record["fields"]["b"] = 2
    assert stat.fields == {"a": 1}
