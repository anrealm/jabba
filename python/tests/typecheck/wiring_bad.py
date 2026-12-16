"""Checked by mypy in test_typing.py: the marked lines are type errors, the rest are not."""

from typing import Any

from jabba import Ctx, GraphBuilder, graph

from .wiring_ok import Item, merge, parse_query, rank, read_source, user_features


@graph("bad")
def bad(request: dict[str, Any], ctx: Ctx) -> list[Item]:
    query = parse_query(request)
    user = user_features(query)
    swapped = read_source(user, query, source="a")  # expect-error
    missing = read_source(query, source="a")  # expect-error
    extra = read_source(query, user, source="a", shard=1)  # expect-error
    merged = merge([swapped, missing, extra, user])  # expect-error
    return rank(user, merged, ctx)  # expect-error


def bad_builder() -> None:
    g = GraphBuilder("bad")
    query = g.add(parse_query, g.request)
    g.add(user_features, g.add(user_features, query))  # expect-error
