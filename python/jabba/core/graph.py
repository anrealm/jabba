import inspect
from collections.abc import MutableMapping, MutableSequence, MutableSet
from typing import TYPE_CHECKING, Any

from .errors import GraphCompileError
from .node import RESERVED_PARAMS, UNSET, Node

if TYPE_CHECKING:
    from .context import GraphResult


def types_compatible(provided: Any, expected: Any) -> bool:
    """Whether a provider's return annotation fits a consumer's parameter annotation.

    Best-effort: only plain classes are compared; anything else (unannotated, ``Any``,
    generics, protocols, strings from postponed annotations) is assumed to fit.
    """
    if provided is Any or expected is Any:
        return True
    if not (inspect.isclass(provided) and inspect.isclass(expected)):
        return True
    if expected is inspect.Parameter.empty or provided is inspect.Signature.empty:
        return True
    if (provided, expected) in ((int, float), (int, complex), (float, complex)):
        return True  # the numeric promotions type checkers accept
    try:
        return issubclass(provided, expected)
    except TypeError:  # TypedDict, non-runtime protocols: not checkable at run time
        return True


def _is_mutable_default(value: Any) -> bool:
    if isinstance(value, tuple):
        return any(_is_mutable_default(item) for item in value)
    return isinstance(value, (MutableMapping, MutableSequence, MutableSet))


class GraphSpec:
    """Mutable, build-time graph assembly. Compile into an immutable CompiledGraph."""

    def __init__(self, name: str, *, output: str | None = None) -> None:
        self.name = name
        self.output = output
        self._nodes: dict[str, Node] = {}

    def add(self, *nodes: Node) -> "GraphSpec":
        for n in nodes:
            if n.name in RESERVED_PARAMS:
                raise GraphCompileError(
                    f"graph '{self.name}': node name '{n.name}' is reserved", kind="reserved_name"
                )
            if n.name in self._nodes:
                raise GraphCompileError(
                    f"graph '{self.name}': duplicate node name '{n.name}'", kind="duplicate_name"
                )
            self._nodes[n.name] = n
        return self

    def compile(self) -> "CompiledGraph":
        nodes = dict(self._nodes)
        self._check_edges(nodes)
        self._check_optional_defaults(nodes)
        self._check_annotations(nodes)
        for n in nodes.values():  # nodes with wiring rules of their own (jabba.ffi)
            check = getattr(n, "check_wiring", None)
            if check is not None:
                check(nodes, self.name)
        order = self._topo_sort(nodes)
        return CompiledGraph(name=self.name, nodes=nodes, order=order, output=self.output)

    def _check_edges(self, nodes: dict[str, Node]) -> None:
        for n in nodes.values():
            for dep in (*n.deps, *n.after):
                if dep not in nodes:
                    is_after = dep in n.after
                    raise GraphCompileError(
                        f"graph '{self.name}': node '{n.name}' has "
                        f"{'after' if is_after else 'dependency'} on unknown node '{dep}'",
                        kind="unknown_after" if is_after else "unknown_dep",
                    )
        if self.output is not None and self.output not in nodes:
            raise GraphCompileError(
                f"graph '{self.name}': output points to unknown node '{self.output}'",
                kind="unknown_output",
            )

    def _check_optional_defaults(self, nodes: dict[str, Node]) -> None:
        for node in nodes.values():
            factory = node.default_factory
            if factory is not None:
                if node.default is not UNSET:
                    raise GraphCompileError(
                        f"node '{node.name}': default and default_factory are mutually exclusive"
                    )
                if not callable(factory) or inspect.iscoroutinefunction(factory):
                    raise GraphCompileError(
                        f"node '{node.name}': default_factory must be a synchronous callable"
                    )
                try:
                    signature = inspect.signature(factory)
                except (TypeError, ValueError):
                    continue  # Some builtins (e.g. dict) have no signature.
                try:
                    signature.bind()
                except TypeError as error:
                    raise GraphCompileError(
                        f"node '{node.name}': default_factory must accept zero arguments"
                    ) from error
            elif _is_mutable_default(node.default):
                raise GraphCompileError(
                    f"graph '{self.name}': node '{node.name}' has a mutable default. "
                    "Use default_factory for a fresh value per run."
                )

        for n in nodes.values():
            for dep in n.deps:
                provider = nodes[dep]
                if provider.optional and not provider.has_default:
                    raise GraphCompileError(
                        f"graph '{self.name}': optional node '{provider.name}' has data "
                        f"dependents but declares no default",
                        kind="optional_without_default",
                    )
        if self.output is not None:
            out = nodes[self.output]
            if out.optional and not out.has_default:
                raise GraphCompileError(
                    f"graph '{self.name}': optional output node '{out.name}' declares no default",
                    kind="optional_output_without_default",
                )

    def _check_annotations(self, nodes: dict[str, Node]) -> None:
        for n in nodes.values():
            for dep in n.deps:
                provided = nodes[dep].output_annotation
                expected = n.input_annotations.get(dep)
                if not types_compatible(provided, expected):
                    raise GraphCompileError(
                        f"graph '{self.name}': node '{n.name}' expects '{dep}' as "
                        f"{expected.__name__}, but node '{dep}' returns {provided.__name__} "
                        f"— incompatible",
                        kind="type_mismatch",
                    )

    def _topo_sort(self, nodes: dict[str, Node]) -> tuple[str, ...]:
        indegree = {name: len(n.deps) + len(n.after) for name, n in nodes.items()}
        children: dict[str, list[str]] = {name: [] for name in nodes}
        for n in nodes.values():
            for dep in (*n.deps, *n.after):
                children[dep].append(n.name)
        ready = sorted(name for name, d in indegree.items() if d == 0)
        order: list[str] = []
        while ready:
            name = ready.pop()
            order.append(name)
            for child in children[name]:
                indegree[child] -= 1
                if indegree[child] == 0:
                    ready.append(child)
        if len(order) != len(nodes):
            stuck = sorted(name for name, d in indegree.items() if d > 0)
            raise GraphCompileError(
                f"graph '{self.name}': cycle involving nodes {stuck}", kind="cycle"
            )
        return tuple(order)


class CompiledGraph:
    """Immutable, validated graph ready for per-request execution."""

    def __init__(
        self,
        *,
        name: str,
        nodes: dict[str, Node],
        order: tuple[str, ...],
        output: str | None,
    ) -> None:
        self.name = name
        self.nodes = nodes
        self.order = order
        self.output = output
        # Precomputed for the executor: who to notify on completion, initial dep counts.
        self.children: dict[str, tuple[str, ...]] = {n: () for n in nodes}
        acc: dict[str, list[str]] = {n: [] for n in nodes}
        for n in nodes.values():
            for dep in (*n.deps, *n.after):
                acc[dep].append(n.name)
        self.children = {k: tuple(v) for k, v in acc.items()}
        self.indegree: dict[str, int] = {
            name: len(n.deps) + len(n.after) for name, n in nodes.items()
        }

    @property
    def node_names(self) -> tuple[str, ...]:
        return tuple(self.nodes)

    async def run(
        self,
        request: Any = None,
        *,
        timeout: float | None = None,
        request_id: str | None = None,
    ) -> "GraphResult":
        from .executor import run_graph

        return await run_graph(self, request, timeout=timeout, request_id=request_id)
