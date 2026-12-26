// Keep code blocks as plain source so the page also works from a local checkout.
const samples = [
  String.raw`import asyncio
from jabba import graph, node


@node()
async def title(sku):
    books = {
        "moon": "Moon Atlas",
        "mars": "Mars Atlas",
    }
    return books[sku]


@node(optional=True, default="")
async def rating(sku):
    return {"moon": "4.8"}[sku]


@node()
async def card(name, stars):
    if stars:
        return f"{name} · {stars}"
    return name


@graph("book")
def book(request):
    name = title(request)
    stars = rating(request)
    return card(name, stars)


catalog = book.build()

if __name__ == "__main__":
    run = catalog.run("moon")
    print(asyncio.run(run).output)`,
  String.raw`use jabba::{block_on, node, Graph, NodeError};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut g = Graph::builder::<String>("book");
    let sku = g.request();
    let title = g.add(node("title")
        .deps((&sku,))
        .run(|(id,), _| async move {
            match id.as_str() {
                "moon" => Ok("Moon Atlas".to_owned()),
                "mars" => Ok("Mars Atlas".to_owned()),
                _ => Err(NodeError::msg("Missing book")),
            }
        }));
    let rating = g.add(node("rating")
        .deps((&sku,))
        .run(|(id,), _| async move {
            match id.as_str() {
                "moon" => Ok("4.8".to_owned()),
                _ => Err(NodeError::msg("No rating")),
            }
        })
        .optional()
        .default(String::new()));
    let card = g.add(node("card")
        .deps((&title, &rating))
        .run_sync(|(name, stars), _| {
            if stars.is_empty() {
                return Ok(name.to_string());
            }
            Ok(format!("{name} · {stars}"))
        }));

    let catalog = g.compile_with_output(&card)?;
    let run = block_on(catalog.run("moon".into()))?;
    println!("{}", run.output.unwrap());
    Ok(())
}`,
  String.raw`#include <iostream>
#include <stdexcept>
#include <string>
#include <jabba/jabba.hpp>

using std::string;

int main() {
    jabba::GraphBuilder<string> g("book");
    auto sku = g.request();
    auto title = g.add(jabba::node("title", jabba::deps(sku),
        [](const string& id) -> jabba::task<string> {
            if (id == "moon") co_return string("Moon Atlas");
            if (id == "mars") co_return string("Mars Atlas");
            throw std::runtime_error("Missing book");
        }));
    auto rating = g.add(jabba::node("rating", jabba::deps(sku),
        [](const string& id) -> jabba::task<string> {
            if (id == "moon") co_return string("4.8");
            throw std::runtime_error("No rating");
        }).optional().default_value(string{}));
    auto card = g.add(jabba::node("card",
        jabba::deps(title, rating),
        [](const string& name, const string& stars) {
            if (stars.empty()) return name;
            return name + " · " + stars;
        }));

    auto catalog = g.compile_with_output(card);
    auto run = catalog.run_blocking("moon");
    if (!run.ok()) return 1;
    std::cout << *run.output << '\n';
}`,
]
const server = String.raw`from fastapi import HTTPException
from jabba import (
    GraphRegistry, NodeFailedError, create_app,
)
from book import catalog

registry = GraphRegistry(default=catalog)
app = create_app(registry=registry)


@app.get("/books/{sku}")
async def get_book(sku: str):
    try:
        run = await app.state.runner.run(None, sku)
    except NodeFailedError as error:
        if error.node == "title" and isinstance(error.__cause__, KeyError):
            raise HTTPException(404, "Book not found") from error
        raise
    return {"card": run.output}`
const files = {
  "catalog.py": String.raw`import asyncio
import sys
from pathlib import Path

from jabba import GraphSpec, ffi, node


@node()
async def votes(request):
    return request["votes"]


@node()
async def card(request, rating):
    title = request["title"]
    if rating is None:
        return title
    return f"{title} · {rating:.1f}"


library = str(Path(sys.argv[1]).resolve())
native = ffi.load(library, "rating_node")
rating = ffi.foreign(
    native,
    name="rating",
    deps=["votes"],
    optional=True,
    default=None,
)
catalog = GraphSpec("book", output="card").add(
    votes, rating, card
).compile()


async def main():
    for values in ([5, 5, 4, 5, 5], []):
        result = await catalog.run({
            "title": "Moon Atlas",
            "votes": values,
        })
        print(result.output)
        print("rating", result.stat.nodes["rating"].status)


asyncio.run(main())`,
  "native.cpp": String.raw`#include <jabba/ffi.hpp>
#include <numeric>
#include <stdexcept>
#include <vector>

double mean(const std::vector<double>& votes) {
    if (votes.empty()) {
        throw std::runtime_error("No votes");
    }
    auto sum = std::accumulate(votes.begin(), votes.end(), 0.0);
    return sum / votes.size();
}

extern "C" const jabba_node* rating_node() {
    return jabba::ffi::export_node<std::vector<double>>(
        "rating", mean
    );
}`,
  "Cargo.toml": String.raw`[package]
name = "ratings"
version = "0.1.0"
edition = "2021"

[lib]
crate-type = ["cdylib"]

[dependencies]
jabba = { path = "jabba/rust", features = ["ffi"] }`,
  "src/lib.rs": String.raw`use jabba::ffi::{self, sys::jabba_node};
use jabba::{Ctx, NodeError};

fn mean((votes,): (Vec<f64>,), _: &Ctx) -> Result<f64, NodeError> {
    if votes.is_empty() {
        return Err(NodeError::msg("No votes"));
    }
    Ok(votes.iter().sum::<f64>() / votes.len() as f64)
}

#[no_mangle]
pub extern "C" fn rating_node() -> *const jabba_node {
    ffi::export_sync("rating", mean)
}`,
  "server.rs": String.raw`use jabba::{node, Graph, NodeError};

fn make_catalog() -> Result<Catalog, jabba::CompileError> {
    let mut g = Graph::builder::<String>("book");
    let sku = g.request();
    let title = g.add(node("title")
        .deps((&sku,))
        .run(|(id,), _| async move {
            match id.as_str() {
                "moon" => Ok("Moon Atlas".to_owned()),
                "mars" => Ok("Mars Atlas".to_owned()),
                _ => Err(NodeError::msg("Missing book")),
            }
        }));
    let rating = g.add(node("rating")
        .deps((&sku,))
        .run(|(id,), _| async move {
            match id.as_str() {
                "moon" => Ok("4.8".to_owned()),
                _ => Err(NodeError::msg("No rating")),
            }
        })
        .optional()
        .default(String::new()));
    let card = g.add(node("card")
        .deps((&title, &rating))
        .run_sync(|(name, stars), _| {
            if stars.is_empty() {
                return Ok(name.to_string());
            }
            Ok(format!("{name} · {stars}"))
        }));
    g.compile_with_output(&card)
}

use axum::{
    extract::{Path, State},
    http::StatusCode,
    routing::get,
    Json, Router,
};
use jabba::{CompiledGraph, RunError};
use serde_json::{json, Value};

type Catalog = CompiledGraph<String, String>;

async fn get_book(
    State(catalog): State<Catalog>,
    Path(sku): Path<String>,
) -> Result<Json<Value>, StatusCode> {
    match catalog.run(sku).await {
        Ok(run) => Ok(Json(json!({"card": run.output.as_deref()}))),
        Err(RunError::NodeFailed { node, .. }) if node == "title" => {
            Err(StatusCode::NOT_FOUND)
        }
        Err(_) => Err(StatusCode::INTERNAL_SERVER_ERROR),
    }
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let app = Router::new()
        .route("/books/{sku}", get(get_book))
        .with_state(make_catalog()?);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:8000").await?;
    axum::serve(listener, app).await?;
    Ok(())
}`,
  "server.cpp": String.raw`#include <stdexcept>
#include <string>
#include <jabba/jabba.hpp>

using std::string;

auto make_catalog() {
    jabba::GraphBuilder<string> g("book");
    auto sku = g.request();
    auto title = g.add(jabba::node("title", jabba::deps(sku),
        [](const string& id) -> jabba::task<string> {
            if (id == "moon") co_return string("Moon Atlas");
            if (id == "mars") co_return string("Mars Atlas");
            throw std::runtime_error("Missing book");
        }));
    auto rating = g.add(jabba::node("rating", jabba::deps(sku),
        [](const string& id) -> jabba::task<string> {
            if (id == "moon") co_return string("4.8");
            throw std::runtime_error("No rating");
        }).optional().default_value(string{}));
    auto card = g.add(jabba::node("card",
        jabba::deps(title, rating),
        [](const string& name, const string& stars) {
            if (stars.empty()) return name;
            return name + " · " + stars;
        }));
    return g.compile_with_output(card);
}

#include <drogon/drogon.h>

class LoopExecutor final : public jabba::Executor {
public:
    void post(std::function<void()> fn) override {
        drogon::app().getLoop()->queueInLoop(std::move(fn));
    }
};

int main() {
    using namespace drogon;
    static LoopExecutor executor;
    app().registerHandler("/books/{1}",
        [catalog = make_catalog()](
            const HttpRequestPtr&,
            std::function<void(const HttpResponsePtr&)>&& reply,
            string sku) {
            catalog.run_async(std::move(sku), executor, {},
                [reply = std::move(reply)](jabba::RunResult<string> run) {
                    if (run.ok()) {
                        Json::Value body;
                        body["card"] = *run.output;
                        reply(HttpResponse::newHttpJsonResponse(body));
                        return;
                    }
                    auto res = HttpResponse::newHttpResponse();
                    res->setStatusCode(run.failed_node == "title"
                        ? k404NotFound : k500InternalServerError);
                    reply(res);
                });
        }, {Get});
    app().addListener("127.0.0.1", 8000).run();
}`,
  "build-server.sh": String.raw`g++ -std=c++20 -pthread -Ijabba/cpp/include -I/usr/include/jsoncpp \
  server.cpp -ldrogon -ltrantor -ljsoncpp -o server`,
  "limits.py": String.raw`import asyncio
from jabba import GraphTimeoutError, graph, node


@node(optional=True, default="", timeout=0.05)
async def rating(sku):
    await asyncio.Event().wait()


@graph("limits")
def limits(request):
    return rating(request)


async def main():
    lookup = limits.build()
    for seconds in (0.2, 0.01):
        try:
            run = await lookup.run("moon", timeout=seconds)
            stat = run.stat
        except GraphTimeoutError as error:
            stat = error.stat
        item = stat.to_record()["nodes"]["rating"]
        print(stat.status, item["status"], item["error_kind"])


asyncio.run(main())`,
  "limits.rs": String.raw`use jabba::{block_on, node, Graph, NodeError, RunOptions};
use std::time::Duration;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut g = Graph::builder::<String>("limits");
    let sku = g.request();
    let rating = g.add(node("rating")
        .deps((&sku,))
        .run(|_, _| std::future::pending::<Result<String, NodeError>>())
        .optional()
        .default(String::new())
        .timeout(Duration::from_millis(50)));
    let lookup = g.compile_with_output(&rating)?;

    for ms in [200, 10] {
        let options = RunOptions::default().deadline(Duration::from_millis(ms));
        let stat = match block_on(lookup.run_with("moon".into(), options)) {
            Ok(run) => run.stat,
            Err(error) => error.stat().clone(),
        };
        let item = stat.node("rating").unwrap();
        println!("{} {} {}", stat.status.as_str(), item.status.as_str(),
                 item.error_kind.map_or("none", |kind| kind.as_str()));
    }
    Ok(())
}`,
  "limits.cpp": String.raw`#include <chrono>
#include <iostream>
#include <string>
#include <jabba/jabba.hpp>

using namespace std::chrono_literals;
using std::string;

int main() {
    jabba::GraphBuilder<string> g("limits");
    auto rating = g.add(jabba::node("rating", jabba::deps(g.request()),
        [](const string&, jabba::Ctx& ctx) -> jabba::task<string> {
            co_await ctx.stopped();
            co_return string{};
        }).optional().default_value(string{}).timeout(50ms));
    auto lookup = g.compile_with_output(rating);

    for (auto limit : {200ms, 10ms}) {
        jabba::RunOptions options;
        options.deadline = limit;
        auto run = lookup.run_blocking("moon", options);
        auto item = run.stat->node("rating");
        std::cout << jabba::to_string(run.status) << ' '
                  << jabba::to_string(item->status) << ' '
                  << (item->error_kind ? jabba::to_string(*item->error_kind) : "none")
                  << '\n';
    }
}`,
}
files["handler.rs"] = files["server.rs"].slice(files["server.rs"].indexOf("use axum::"))
files["handler.cpp"] = files["server.cpp"].slice(files["server.cpp"].indexOf("#include <drogon/"))
const runs = [
  {
    sku: "moon",
    output: "Moon Atlas \u00b7 4.8",
    status: "ok",
    nodes: { title: "ok", rating: "ok", card: "ok" },
  },
  {
    sku: "mars",
    output: "Mars Atlas",
    status: "ok",
    nodes: { title: "ok", rating: "failed", card: "ok" },
  },
  {
    sku: "sun",
    output: "title failed",
    status: "failed",
    nodes: { title: "failed", rating: "failed", card: "skipped" },
  },
]
