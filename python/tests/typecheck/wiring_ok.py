"""Checked by mypy in test_typing.py: a correctly wired graph has no type errors."""

from dataclasses import dataclass
from typing import Any

from jabba import Ctx, GraphBuilder, graph, node


@dataclass
class Query:
    user_id: str


@dataclass
class User:
    age: int


@dataclass
class Item:
    id: str


@node()
async def parse_query(request: dict[str, Any]) -> Query:
    return Query(request["user_id"])


@node()
async def user_features(query: Query) -> User:
    return User(age=30)


@node(timeout=0.3)
async def read_source(query: Query, user: User, source: str) -> list[Item]:
    return [Item(source)]


@node()
async def merge(sources: list[list[Item]]) -> list[Item]:
    return [item for items in sources for item in items]


@node()
async def rank(items: list[Item], user: User, ctx: Ctx, limit: int = 10) -> list[Item]:
    ctx.stat.set("ranked", len(items))
    return items[:limit]


@graph("feed")
def feed(request: dict[str, Any], ctx: Ctx, *, sources: list[str]) -> list[Item]:
    query = parse_query(request)
    user = user_features(query)
    read = [read_source.options(name=f"src__{s}")(query, user, source=s) for s in sources]
    return rank(merge(read), user, ctx)


def by_builder() -> None:
    g = GraphBuilder("feed")
    query = g.add(parse_query, g.request)
    user = g.add(user_features, query)
    items = g.add(read_source, query, user, source="a")
    g.compile(output=g.add(rank, items, user, g.ctx, limit=5))
