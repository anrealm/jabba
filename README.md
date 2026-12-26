# Jabba

**Just Another Backend-Based Application** runs graphs of async nodes inside your service. Compile a graph once, run independent steps concurrently, and decide which failures should stop the request.

**[Interactive guide](https://anrealm.github.io/jabba/)** · [Tutorial](https://anrealm.github.io/jabba/#/guide) · [Web frameworks](https://anrealm.github.io/jabba/#/web) · [Mix languages](https://anrealm.github.io/jabba/#/mix) · [Reference](https://anrealm.github.io/jabba/#/api)

Try the same book catalog in Python, Rust and C++. Explore timeouts, fallbacks and request records, then serve the graph with FastAPI, axum or Drogon.

![Jabba](docs/images/jabba.png)

The three native implementations share one execution model and run the same conformance cases. Each builds with its own toolchain.

| Directory | What |
|---|---|
| [`python/`](python/README.md) | Python implementation and FastAPI service layer |
| [`rust/`](rust/README.md) | Rust implementation, standard library only, executor-agnostic |
| [`cpp/`](cpp/README.md) | C++20 implementation, header-only, standard library only |
| [`spec/`](spec/) | Execution semantics, record schema and conformance cases |

See [language interoperability](docs/interop.md) to reuse Rust and C++ nodes across languages and [cancellation](docs/cancellation.md) for what happens when a run stops.

To read the guide offline, open [`docs/index.html`](docs/index.html) in a browser from a local checkout. No build step is required.

License: MIT.
