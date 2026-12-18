# 🛸 JABBA

**Just Another Backend-Based Application** — a graph-based async backend framework on top of FastAPI.

![Jabba](../docs/images/jabba.png)

The core idea: a request is served by a **precompiled graph of computable async nodes**. Independent nodes run in parallel, timings and failures are recorded automatically, and every run produces one finalized, schema-versioned record.

## Concepts

- **Node** — an async function under `@node()`, with its policy: `optional`, `default`, `timeout`.
- **Graph** — a function under `@graph(name)`. Calling a node inside it places the node and returns a **handle** to its future result; a handle passed to another node is the edge; any other argument is a fixed value the node gets on every run. The returned handle is the graph's output.
- **Compiled once** — `build()` runs the graph function at startup: cycle/dependency/contract validation happens before the first request, not during it.
- **GraphRegistry** — resolution, not inheritance: a default graph serves everyone, while a service (or any other key) may register its own personal graph assembled from the same reusable nodes.
- **RequestStat** — a per-request entity enriched by the executor (per-node status and timings) and by nodes themselves (`ctx.stat.set(...)`).

## Quick taste

```python
from jabba import Ctx, GraphRegistry, create_app, graph, node

@node()
async def parse(request: dict) -> dict:
    return {"user_id": request["user_id"]}

@node(optional=True, default_factory=dict, timeout=0.3)
async def fetch(parsed: dict, table: str) -> dict:
    ...

@node()
async def result(main: dict, side: dict, ctx: Ctx) -> dict:
    ctx.stat.set("side_used", bool(side))
    return {**main, **side}

@graph("main")
def main(request, ctx, *, side_table: str):
    parsed = parse(request)
    main_data = fetch.options(name="main_data", optional=False)(parsed, table="users")
    side_data = fetch.options(name="side_data")(parsed, table=side_table)  # in parallel
    return result(main_data, side_data, ctx)

registry = GraphRegistry(default=main.build(side_table="promo"))

app = create_app(registry=registry)  # /ping, /metrics, node lifecycle — wired

@app.post("/handle")
async def handle(payload: dict):
    run = await app.state.runner.run(payload.get("service"), payload)
    return run.output
```

## Describing a graph

- **The graph function runs once**, in `build()`. Its `request` and `ctx` parameters receive the handles of the run's request and context — pass them to the nodes that need them. Every other parameter is a build-time value given to `build(...)`.
- **A handle is not a value.** It cannot be branched on, indexed or iterated: `if parsed:` raises. Logic that depends on results lives in nodes.
- **A list of handles** wires a parameter to several nodes; the node receives the list of their results in the same order: `merge([a, b, c])`. Only a handle or a plain list/tuple of handles is wiring — a handle hidden anywhere else (nested lists, dicts, sets) is rejected at `build()`.
- **Fixed values are shared by all runs**, like every node input: treat them as immutable.
- **One function, many placements.** A node's name in the graph is its function name; `options(name=..., timeout=..., optional=..., default=..., after=[handle])` gives a placement its own name or policy; what is left out keeps the definition's value, `timeout=None` removes the timeout.
- **Every placed node runs**, whether or not anything reads its result.
- **Type checkers see ordinary calls.** A node call is typed as the function's own signature, so mypy and pyright reject swapped, missing or mistyped inputs. At `build()` jabba itself checks that the arguments fit the signature. Its own type check is deliberately small — a single handle against a parameter, plain classes only — the rest is the type checker's job.
- **Testing a node**: the function is `node.fn` — `await fetch.fn({"user_id": "u"}, table="users")`. Calling a node outside a graph function is an error.

The same without the decorator — `GraphBuilder`, as in the other jabba implementations:

```python
g = GraphBuilder("main")
parsed = g.add(parse, g.request)
main_data = g.add(fetch.options(name="main_data", optional=False), parsed, table="users")
compiled = g.compile(output=main_data)
```

Each `compile()` call selects its own output. Omitting `output` builds a graph without a designated result, even if a previous compilation selected one or failed.

### Wiring by parameter names

The original way still works and produces the same compiled graph: with `GraphSpec`, each parameter names the node whose result it receives (`request` and `ctx` are reserved and injected). It is the way to place `Node` subclasses, the bundled nodes and foreign nodes.

```python
@node()
async def main_data(parse: dict) -> dict: ...

graph = GraphSpec("main", output="main_data").add(parse, main_data).compile()
```

## Execution semantics

- **Parallel by construction** — a node starts the moment its dependencies are done; no stages, no barriers.
- **Fail-fast by default** — a failed node aborts the run. For an optional node, a failure or timeout is recorded and dependents receive its fallback.
- **Fallbacks** — `default=value` shares that exact value across runs. For fresh values use `default_factory=list` or `default_factory=lambda: {"items": []}`. Compilation rejects mutable mappings, sequences and sets (including `dict`, `list`, `bytearray` and `set`), even inside tuples. Use `default_factory=list` instead of `default=[]`. Consumers must still treat inputs as immutable.
  Supply a fast, synchronous zero-argument factory. It runs once per fallback and all consumers receive the same result within that run. A factory error fails the run with `NodeFailedError`. Choose either `default` or `default_factory`. Setting either in `options()` replaces the inherited fallback.
- **Timeouts** — per-node `timeout` plus a whole-graph deadline.
- **Ordering-only edges** — `options(after=[warmup_handle])` (or `after=["warmup"]` by name) for dependencies that carry no data.

What a timeout or cancellation can and cannot stop: [docs/cancellation.md](../docs/cancellation.md).

Nodes implemented in other languages (C++, Rust): [docs/interop.md](../docs/interop.md).

## Node lifecycle

Nodes that need resources (connection pools, models, warm caches) override `setup(resources)` / `shutdown()` — called once at app startup/shutdown, deduplicated across graphs. Per-request initialization is just a regular node.

## Observability

Two channels, deliberately separate:

- **Technical log** (loguru) — for humans and grep: errors, node events, `request_id` in every line.
- **RequestRecord** — exactly one JSON record per run (finalized `RequestStat`: statuses, timings, node errors, custom fields), schema-versioned, pluggable sink (`jsonl_sink(path)` out of the box). Meant for training datasets and analytics.

Plus prometheus metrics at `/metrics`: per-node and per-graph duration histograms, request and failure counters.

## Bundled nodes (`jabba.nodes`)

Reusable bricks with configurable input wiring:

- `PydanticParse` — validate the incoming request into a pydantic model.
- `ModelApply` — contract node: load a model once at startup, apply it per request. Jabba knows no model library — the consumer injects a provider. The model interface is `SupportsPredict` (anything with `predict(features)`):

  ```python
  score = ModelApply(
      name="score", features_from="user_features",   # the node whose result feeds the model
      loader=lambda resources: my_model_registry.load_model("demo", version=3),
  )
  ```

  The loader may be sync or async; for custom logic subclass and override `load()` / `apply()`.

## Demo

A complete toy scoring service — parse → parallel fetches (one optional) → linear model → response, with a personal graph for the `vip` service:

```bash
cd python
uvicorn examples.demo_scoring.app:app --reload
curl -s localhost:8000/score -X POST -H 'content-type: application/json' \
  -d '{"user_id": "alice", "amount": 2.0}'
curl -s 'localhost:8000/score?debug=1' -X POST -H 'content-type: application/json' \
  -d '{"user_id": "alice", "amount": 2.0, "service": "vip"}'
```

## Development

```bash
cd python
python -m venv .venv && .venv/bin/pip install -e . --group dev
.venv/bin/python -m pytest
.venv/bin/ruff check .
```

Python 3.12+. Runtime deps: fastapi, pydantic v2, uvicorn, loguru, prometheus-client — nothing else.
