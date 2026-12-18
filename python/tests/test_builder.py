import asyncio
import inspect
from typing import Any, NamedTuple, TypedDict

import pytest

from jabba import Ctx, GraphBuilder, GraphSpec, graph, node
from jabba.core.errors import GraphCompileError, JabbaError, NodeFailedError


@node()
async def parse(request: dict) -> dict:
    return {"user": request["user"]}


@node()
async def fetch(parsed: dict, table: str) -> str:
    return f"{table}:{parsed['user']}"


@node()
async def join(rows: list[str], sep: str = "+") -> str:
    return sep.join(rows)


class Pair(NamedTuple):
    left: object
    right: object


@node()
def sync_node(parsed: dict) -> str:  # type: ignore[arg-type]
    return "not awaitable"


@graph("main")
def main(request, *, tables: list[str]):
    parsed = parse(request)
    rows = [fetch.options(name=f"fetch__{t}")(parsed, table=t) for t in tables]
    return join(rows)


async def test_graph_function_wires_nodes_by_handles():
    compiled = main.build(tables=["a", "b"])
    assert set(compiled.node_names) == {"parse", "fetch__a", "fetch__b", "join"}
    run = await compiled.run({"user": "alice"})
    assert run.output == "a:alice+b:alice"
    assert {name: s.status for name, s in run.stat.nodes.items()} == {
        "parse": "ok",
        "fetch__a": "ok",
        "fetch__b": "ok",
        "join": "ok",
    }


async def test_builder_is_the_same_thing_without_the_decorator():
    g = GraphBuilder("main")
    parsed = g.add(parse, g.request)
    row = g.add(fetch, parsed, table="t")
    compiled = g.compile(output=g.add(join, [row], sep="-"))
    assert (await compiled.run({"user": "bob"})).output == "t:bob"


def test_compile_does_not_inherit_the_previous_output():
    g = GraphBuilder("g")
    parsed = g.add(parse, g.request)
    first = g.compile(output=parsed)
    assert g.compile().output is None
    assert first.output == "parse"


def test_failed_compile_does_not_leave_an_output():
    g = GraphBuilder("g")
    parsed = g.add(parse.options(optional=True), g.request)
    with pytest.raises(GraphCompileError) as error:
        g.compile(output=parsed)
    assert error.value.kind == "optional_output_without_default"
    assert g.compile().output is None


def test_placement_rejects_a_mutable_default():
    g = GraphBuilder("g")
    g.add(parse.options(optional=True, default={}), g.request)
    with pytest.raises(GraphCompileError, match="default_factory"):
        g.compile()


async def test_parameter_names_are_free_and_one_result_feeds_many_parameters():
    @node()
    async def pair(left: dict, right: dict) -> list:
        return [left, right]

    g = GraphBuilder("g")
    parsed = g.add(parse, g.request)
    compiled = g.compile(output=g.add(pair, parsed, right=parsed))
    assert compiled.nodes["pair"].deps == ("parse",)
    assert (await compiled.run({"user": "u"})).output == [{"user": "u"}, {"user": "u"}]


async def test_tuple_of_handles_arrives_as_tuple_and_empty_list_is_a_value():
    @node()
    async def echo(items) -> object:
        return items

    g = GraphBuilder("g")
    a = g.add(parse, g.request)
    as_tuple = g.add(echo.options(name="as_tuple"), (a, a))
    empty = g.add(echo.options(name="empty"), [])
    run = await g.compile().run({"user": "u"})
    assert run.outputs[as_tuple._name] == ({"user": "u"}, {"user": "u"})
    assert run.outputs[empty._name] == []


async def test_ctx_and_request_are_passed_explicitly_under_any_parameter_name():
    @node()
    async def note(raw: dict, context: Ctx) -> str:
        context.stat.set("seen", raw["user"])
        return context.request_id

    @graph("g")
    def g(request, ctx):
        return note(request, ctx)

    run = await g.build().run({"user": "u"}, request_id="r1")
    assert run.output == "r1"
    assert run.stat.fields == {"seen": "u"}


async def test_independent_nodes_run_concurrently():
    both_started = asyncio.Event()
    started = 0

    @node()
    async def wait_for_the_other() -> None:
        nonlocal started
        started += 1
        if started == 2:
            both_started.set()
        await asyncio.wait_for(both_started.wait(), timeout=1)

    @graph("g")
    def g():
        wait_for_the_other.options(name="a")()
        wait_for_the_other.options(name="b")()

    run = await g.build().run()
    assert run.output is None
    assert {s.status for s in run.stat.nodes.values()} == {"ok"}


async def test_options_override_policy_for_one_placement_only():
    @node(timeout=5)
    async def flaky(parsed: dict) -> str:
        raise RuntimeError("down")

    @node()
    async def use(value: str) -> str:
        return value

    @graph("g")
    def g(request):
        parsed = parse(request)
        return use(flaky.options(optional=True, default="fallback")(parsed))

    run = await g.build().run({"user": "u"})
    assert run.output == "fallback"
    assert run.stat.nodes["flaky"].status == "failed"
    assert flaky.optional is False  # the definition is untouched
    placed = flaky.options(name="other")
    assert (placed.name, placed.timeout, placed.optional) == ("other", 5, False)

    @graph("strict")
    def strict(request):
        return use(flaky(parse(request)))

    with pytest.raises(NodeFailedError):
        await strict.build().run({"user": "u"})


async def test_timeout_from_options_applies():
    @node()
    async def slow() -> str:
        await asyncio.sleep(1)
        return "late"

    @graph("g")
    def g():
        return slow.options(timeout=0.01, optional=True, default="default")()

    run = await g.build().run()
    assert run.output == "default"
    assert run.stat.nodes["slow"].error_kind == "timeout"


async def test_after_takes_a_handle():
    order: list[str] = []

    @node()
    async def warmup() -> None:
        await asyncio.sleep(0.01)
        order.append("warmup")

    @node()
    async def work() -> None:
        order.append("work")

    @graph("g")
    def g():
        warm = warmup()
        work.options(after=[warm])()

    compiled = g.build()
    assert compiled.nodes["work"].after == ("warmup",)
    await compiled.run()
    assert order == ["warmup", "work"]


async def test_fn_runs_the_code_directly_and_the_old_wiring_still_works():
    assert await fetch.fn({"user": "u"}, table="t") == "t:u"

    @node()
    async def shout(parse: dict) -> str:
        return parse["user"].upper()

    by_names = GraphSpec("old", output="shout").add(parse, shout).compile()
    assert (await by_names.run({"user": "u"})).output == "U"


def test_graph_without_return_has_no_output():
    @graph("g")
    def g(request):
        parse(request)

    assert g.build().output is None


def test_calling_a_node_outside_a_graph_is_an_error():
    with pytest.raises(JabbaError, match=r"outside a graph.*parse\.fn"):
        parse({"user": "u"})


@pytest.mark.parametrize(
    ("place", "message"),
    [
        (lambda g, p: g.add(fetch, p), "missing a required argument: 'table'"),
        (lambda g, p: g.add(fetch, p, table="t", shard=1), "unexpected keyword argument 'shard'"),
        (lambda g, p: g.add(join, [p, "plain"]), "holds handles in a way that cannot be wired"),
        (lambda g, p: g.add(join, {"a": p}), "holds handles in a way that cannot be wired"),
        (lambda g, p: g.add(join, {p: 1}), "holds handles in a way that cannot be wired"),
        (lambda g, p: g.add(join, [[p], [p]]), "holds handles in a way that cannot be wired"),
        (lambda g, p: g.add(join, {"a": [p]}), "holds handles in a way that cannot be wired"),
        (lambda g, p: g.add(join, {p}), "holds handles in a way that cannot be wired"),
        (lambda g, p: g.add(join, Pair(p, p)), "holds handles in a way that cannot be wired"),
        (lambda g, p: g.add(join, (x for x in [p])), "got a generator; pass a list"),
        (lambda g, p: g.add(join, parse), "got the node 'parse' itself"),
        (lambda g, p: g.add(join.options(default=p), []), "a default is a value, not a handle"),
        (lambda g, p: g.add(join.options(after=[g.request]), []), "'request' is not a node"),
        (lambda g, p: g.add(join.options(after=p), []), "takes a list of handles"),
        (lambda g, p: g.add(join.options(after="parse"), []), "takes a list of handles"),
        (lambda g, p: g.add(join.options(name=p), []), "takes a non-empty string"),
        (lambda g, p: g.add(join.options(name=""), []), "takes a non-empty string"),
        (lambda g, p: g.add(join.options(name=f"join__{p}"), []), "formatting the handle"),
        (lambda g, p: g.add(sync_node, p), "must be 'async def'"),
        (lambda g, p: g.add(parse.options(name="ctx"), p), "reserved"),
        (lambda g, p: g.add(parse, p), "duplicate node name 'parse'"),
        (lambda g, p: g.add(GraphSpec("x"), p), "expected a function decorated with @node"),
        (lambda g, p: g.compile(output="parse"), "output must be a handle"),
        (lambda g, p: g.compile(output=g.request), "cannot be the output"),
    ],
)
def test_wrong_placements_are_rejected(place, message):
    g = GraphBuilder("g")
    parsed = g.add(parse, g.request)
    with pytest.raises(GraphCompileError, match=message):
        place(g, parsed)


def test_variadic_node_functions_cannot_be_placed():
    @node()
    async def variadic(*items) -> None: ...

    with pytest.raises(GraphCompileError, match="take a list instead"):
        GraphBuilder("g").add(variadic)


def test_handles_do_not_cross_graphs():
    other = GraphBuilder("other")
    foreign = other.add(parse, other.request)
    g = GraphBuilder("g")
    with pytest.raises(GraphCompileError, match="handles do not cross graphs"):
        g.add(fetch, foreign, table="t")
    with pytest.raises(GraphCompileError, match="handles do not cross graphs"):
        g.add(join, [foreign])
    with pytest.raises(GraphCompileError, match="handles do not cross graphs"):
        g.add(parse.options(after=[foreign]), g.request)
    with pytest.raises(GraphCompileError, match="handles do not cross graphs"):
        g.compile(output=foreign)


def test_incompatible_plain_classes_are_a_type_mismatch():
    @node()
    async def number() -> int:
        return 1

    g = GraphBuilder("g")
    with pytest.raises(GraphCompileError, match="expects 'parsed' as dict") as error:
        g.add(fetch, g.add(number), table="t")
    assert error.value.kind == "type_mismatch"


def test_optional_provider_without_default_is_still_rejected_at_compile():
    g = GraphBuilder("g")
    parsed = g.add(parse.options(optional=True), g.request)
    g.add(fetch, parsed, table="t")
    with pytest.raises(GraphCompileError) as error:
        g.compile()
    assert error.value.kind == "optional_without_default"


@pytest.mark.parametrize(
    "misuse",
    [
        lambda h: bool(h),
        lambda h: h.user,
        lambda h: h["user"],
        lambda h: list(h),
        lambda h: len(h),
        lambda h: h == {"user": "u"},
        lambda h: h != 1,
        lambda h: "u" in [h],
        lambda h: f"{h}",
    ],
)
def test_a_handle_is_not_a_value(misuse):
    g = GraphBuilder("g")
    handle = g.add(parse, g.request)
    with pytest.raises(GraphCompileError, match="a handle is not the node's result"):
        misuse(handle)


def test_build_rejects_reserved_parameters_and_checks_its_own():
    with pytest.raises(GraphCompileError, match="supplied by jabba"):
        main.build(request={}, tables=[])
    with pytest.raises(TypeError, match="tables"):
        main.build()


async def test_a_built_graph_is_served_like_any_other():
    from jabba import GraphRegistry, GraphRunner

    records: list[dict] = []
    runner = GraphRunner(
        GraphRegistry(default=main.build(tables=["a"])), record_sink=records.append
    )
    run = await runner.run(None, {"user": "u"})
    assert run.output == "a:u"
    assert set(records[0]["nodes"]) == {"parse", "fetch__a", "join"}


class Row(TypedDict):
    user: str


@pytest.mark.parametrize(
    ("returns", "takes"),
    [
        (dict, inspect.Parameter.empty),  # an unannotated parameter takes anything
        (inspect.Signature.empty, dict),
        (dict, Any),
        (Any, dict),
        (int, float),
        (dict, Row),  # not checkable at run time
        (list[str], list[int]),  # generics are left to the type checker
        (bool, int),
    ],
)
def test_types_that_cannot_be_compared_at_build_are_accepted(returns, takes):
    async def provider():
        return None

    async def consumer(value):
        return None

    provider.__annotations__ = {} if returns is inspect.Signature.empty else {"return": returns}
    consumer.__annotations__ = {} if takes is inspect.Parameter.empty else {"value": takes}
    g = GraphBuilder("g")
    g.add(node()(consumer), g.add(node()(provider)))
    g.compile()
    # ... and the name-based wiring agrees
    consumer.__name__, provider.__name__ = "consumer", "value"
    GraphSpec("old").add(node()(provider), node()(consumer)).compile()


def test_options_can_remove_a_timeout_and_keep_what_is_left_out():
    @node(timeout=5, optional=True, default=1)
    async def policy() -> int:
        return 0

    assert policy.options(timeout=None).timeout is None
    kept = policy.options(name="other")
    assert (kept.timeout, kept.optional, kept.default) == (5, True, 1)
    assert policy.options(default=None).default is None
    assert kept.options(optional=False).name == "other"


async def test_a_node_may_be_named_self():
    g = GraphBuilder("g")
    odd = g.add(parse.options(name="self"), g.request)
    compiled = g.compile(output=g.add(fetch, odd, table="t"))
    assert (await compiled.run({"user": "u"})).output == "t:u"


def test_the_graph_function_must_be_a_plain_def():
    with pytest.raises(GraphCompileError, match="must be a plain 'def'"):

        @graph("g")
        async def g(request): ...


def test_handles_can_be_compared_with_each_other_and_copied():
    import copy

    g = GraphBuilder("g")
    a = g.add(parse, g.request)
    assert a == a and a != g.request
    assert a in [a] and len({a, a}) == 1
    assert copy.copy(a)._name == "parse"
    assert "parse" in repr(a)


async def test_placements_replace_or_inherit_fallback():
    @node(optional=True, default_factory=list)
    async def source():
        raise ValueError("unavailable")

    @graph("fallbacks")
    def main():
        source.options(name="inherited")()
        fixed = source.options(name="fixed", default=None)
        fixed()
        return fixed.options(name="fresh", default_factory=dict)()

    result = await main.build().run(None)
    assert result.outputs == {"inherited": [], "fixed": None, "fresh": {}}
