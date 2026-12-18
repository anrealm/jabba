"""Graphs wired by handles: placing a node returns a handle, passing it on makes the edge."""

import inspect
from collections.abc import Callable, Iterator
from contextvars import ContextVar
from typing import Any, NoReturn

from .errors import GraphCompileError, JabbaError
from .graph import CompiledGraph, GraphSpec, types_compatible
from .node import RESERVED_PARAMS, FunctionNode, Node

_CURRENT: ContextVar["GraphBuilder | None"] = ContextVar("jabba_current_builder", default=None)


class Handle:
    """Stands for a node's future result while a graph is being built.

    It has no value: the only thing to do with it is to pass it to another node.
    """

    __slots__ = ("_annotation", "_builder", "_name")

    def __init__(self, builder: "GraphBuilder", name: str, annotation: Any = None) -> None:
        self._builder = builder
        self._name = name
        self._annotation = annotation

    def __repr__(self) -> str:
        return f"<handle of '{self._name}' in graph '{self._builder.name}'>"

    def _not_a_value(self, what: str) -> NoReturn:
        raise GraphCompileError(
            f"graph '{self._builder.name}': {what} the handle of '{self._name}' — a handle is "
            f"not the node's result, it only exists while the graph is built. Pass it to a "
            f"node and put the logic there."
        )

    def __getattr__(self, attr: str) -> NoReturn:
        if attr.startswith("_"):  # protocol probes (copy, pickle), or our own unset slots
            raise AttributeError(attr)
        self._not_a_value(f"reading '.{attr}' of")

    def __bool__(self) -> NoReturn:
        self._not_a_value("branching on")

    def __iter__(self) -> NoReturn:
        self._not_a_value("iterating over")

    def __len__(self) -> NoReturn:
        self._not_a_value("taking len() of")

    def __getitem__(self, key: Any) -> NoReturn:
        self._not_a_value("indexing")

    def __await__(self) -> NoReturn:
        self._not_a_value("awaiting")

    def __str__(self) -> str:  # f"src__{handle}" must not quietly become a node name
        self._not_a_value("formatting")

    def __eq__(self, other: object) -> bool:
        if isinstance(other, Handle):
            return self is other
        self._not_a_value("comparing a value with")

    def __ne__(self, other: object) -> bool:
        return not self.__eq__(other)

    def __hash__(self) -> int:
        return id(self)


class PlacedNode(Node):
    """One placement of a node function in a graph: its name there, and where each
    parameter comes from — another node's result, a list of results, or a fixed value."""

    def __init__(
        self,
        definition: FunctionNode[..., Any],
        *,
        one: dict[str, str],
        many: dict[str, tuple[type, tuple[str, ...]]],
        fixed: dict[str, Any],
        positional: tuple[str, ...],
        after: tuple[str, ...],
    ) -> None:
        # No signature introspection here: the wiring is given, not inferred.
        self.definition = definition
        self.fn = definition.fn
        self.name = definition.name
        self.optional = definition.optional
        self.default = definition.default
        self.default_factory = definition.default_factory
        self.timeout = definition.timeout
        self.after = after
        self._one = one
        self._many = many
        self._fixed = fixed
        self._positional = positional
        providers = [*one.values(), *(p for _, names in many.values() for p in names)]
        self.wants_request = "request" in providers
        self.wants_ctx = "ctx" in providers
        self.deps = tuple(dict.fromkeys(p for p in providers if p not in RESERVED_PARAMS))
        self.input_annotations = {}  # types are checked when the node is placed
        self.output_annotation = definition.output_annotation

    async def run(self, /, **results: Any) -> Any:
        call = dict(self._fixed)
        for param, provider in self._one.items():
            call[param] = results[provider]
        for param, (container, providers) in self._many.items():
            call[param] = container(results[p] for p in providers)
        args = [call.pop(param) for param in self._positional]
        return await self.fn(*args, **call)


class GraphBuilder:
    """Assemble a graph by placing nodes: ``add`` returns a handle, and a handle passed
    as an argument to a later ``add`` is the edge.

        g = GraphBuilder("main")
        parsed = g.add(parse, g.request)
        out = g.add(result, parsed, limit=10)
        graph = g.compile(output=out)
    """

    def __init__(self, name: str) -> None:
        self.name = name
        self._spec = GraphSpec(name)
        #: The run's request and context, to pass to the nodes that need them.
        self.request: Any = Handle(self, "request")
        self.ctx: Any = Handle(self, "ctx")

    def add[**P, R](self, node: FunctionNode[P, R], *args: P.args, **kwargs: P.kwargs) -> R:
        """Place ``node`` with the given arguments: a handle (or a list of handles) wires
        the parameter to those nodes' results, anything else is passed as is on every run.
        """
        if not isinstance(node, FunctionNode):
            raise self._error(
                f"cannot place {node!r}: expected a function decorated with @node(). "
                f"Graphs of Node subclasses are assembled with GraphSpec."
            )
        name = node.name
        assert name is not None  # a FunctionNode always has one
        if not inspect.iscoroutinefunction(node.fn):
            raise self._error(f"node '{name}': the node function must be 'async def'")
        signature = inspect.signature(node.fn)
        for declared in signature.parameters.values():
            if declared.kind in (declared.VAR_POSITIONAL, declared.VAR_KEYWORD):
                raise self._error(
                    f"node '{name}': '*{declared.name}' parameters cannot be wired; "
                    f"take a list instead"
                )
        try:
            bound = signature.bind(*args, **kwargs)
        except TypeError as error:
            raise self._error(f"node '{name}': {error}") from None

        one: dict[str, str] = {}
        many: dict[str, tuple[type, tuple[str, ...]]] = {}
        fixed: dict[str, Any] = {}
        for param, value in bound.arguments.items():
            if isinstance(value, Handle):
                self._check_owned(value, name)
                expected = signature.parameters[param].annotation
                if not types_compatible(value._annotation, expected):
                    raise self._error(
                        f"node '{name}' expects '{param}' as {expected.__name__}, but "
                        f"node '{value._name}' returns {value._annotation.__name__} — "
                        f"incompatible",
                        kind="type_mismatch",
                    )
                one[param] = value._name
            elif (
                type(value) in (list, tuple) and value and all(isinstance(v, Handle) for v in value)
            ):
                for handle in value:
                    self._check_owned(handle, name)
                many[param] = (type(value), tuple(h._name for h in value))
            else:
                self._check_fixed(name, param, value)
                fixed[param] = value
        for handle in node.after_handles:
            self._check_owned(handle, name)
            if handle._name in RESERVED_PARAMS:
                raise self._error(
                    f"node '{name}': after=[{handle._name}] — '{handle._name}' is not "
                    f"a node, there is nothing to wait for"
                )
        if next(_handles_in(node.default), None) is not None:
            raise self._error(f"node '{name}': a default is a value, not a handle")

        positional = tuple(
            name
            for name, declared in signature.parameters.items()
            if declared.kind is declared.POSITIONAL_ONLY and name in bound.arguments
        )
        placed = PlacedNode(
            node, one=one, many=many, fixed=fixed, positional=positional, after=node.after
        )
        self._spec.add(placed)  # reserved and duplicate names are rejected here
        return Handle(self, name, node.output_annotation)  # type: ignore[return-value]

    def compile(self, *, output: Any = None) -> CompiledGraph:
        """Validate and freeze the graph. ``output`` is the handle of the node whose result
        the run returns."""
        if output is not None:
            if not isinstance(output, Handle):
                raise self._error(
                    f"output must be a handle returned by placing a node, got {output!r}"
                )
            self._check_owned(output, None)
            if output._name in RESERVED_PARAMS:
                raise self._error(f"'{output._name}' cannot be the output; return a node")
        self._spec.output = None if output is None else output._name
        return self._spec.compile()

    def _error(self, message: str, kind: str = "invalid") -> GraphCompileError:
        return GraphCompileError(f"graph '{self.name}': {message}", kind=kind)

    def _check_owned(self, handle: Handle, consumer: str | None) -> None:
        if handle._builder is not self:
            where = f"node '{consumer}'" if consumer else "output"
            raise self._error(
                f"{where} uses the handle of '{handle._name}' from another graph build "
                f"('{handle._builder.name}'); handles do not cross graphs"
            )

    def _check_fixed(self, node: str, param: str, value: Any) -> None:
        """A fixed value must not smuggle in something that looks like wiring."""
        if isinstance(value, FunctionNode):
            raise self._error(
                f"node '{node}': parameter '{param}' got the node '{value.name}' itself; "
                f"place it and pass its handle"
            )
        if inspect.isgenerator(value):
            raise self._error(f"node '{node}': parameter '{param}' got a generator; pass a list")
        if next(_handles_in(value), None) is not None:
            raise self._error(
                f"node '{node}': parameter '{param}' holds handles in a way that cannot be "
                f"wired; pass a handle, or a plain list or tuple of handles only"
            )


def _handles_in(value: Any) -> Iterator[Handle]:
    """Handles anywhere inside plain containers."""
    if isinstance(value, Handle):
        yield value
    elif isinstance(value, dict):
        for key, item in value.items():
            yield from _handles_in(key)
            yield from _handles_in(item)
    elif isinstance(value, list | tuple | set | frozenset):
        for item in value:
            yield from _handles_in(item)


def place_in_current_graph(node: FunctionNode[..., Any], args: Any, kwargs: Any) -> Any:
    builder = _CURRENT.get()
    if builder is None:
        raise JabbaError(
            f"node '{node.name}' was called outside a graph: calling a node places it into "
            f"the graph being built by a @graph function. To run its code directly, "
            f"call '{node.fn.__name__}.fn(...)'."
        )
    return builder.add(node, *args, **kwargs)


class GraphDef:
    """A graph described by a function (see ``graph``). ``build`` runs the function once."""

    def __init__(self, name: str, fn: Callable[..., Any]) -> None:
        if inspect.iscoroutinefunction(fn):
            raise GraphCompileError(
                f"graph '{name}': the graph function must be a plain 'def' — it only "
                f"describes the graph and runs once, at build"
            )
        self.name = name
        self.fn = fn

    def build(self, **params: Any) -> CompiledGraph:
        """Run the graph function and compile what it placed. ``params`` are the function's
        own parameters — everything except ``request`` and ``ctx``."""
        builder = GraphBuilder(self.name)
        handles = {"request": builder.request, "ctx": builder.ctx}
        for reserved in handles:
            if reserved in params:
                raise builder._error(
                    f"'{reserved}' is supplied by jabba, do not pass it to build()"
                )
        wanted = inspect.signature(self.fn).parameters
        call = {name: handle for name, handle in handles.items() if name in wanted}
        token = _CURRENT.set(builder)
        try:
            output = self.fn(**call, **params)
        finally:
            _CURRENT.reset(token)
        return builder.compile(output=output)


def graph(name: str) -> Callable[[Callable[..., Any]], GraphDef]:
    """Describe a graph as a function: calling a node inside it places the node, passing
    its handle on wires it, and the returned handle is the graph's output.

        @graph("main")
        def main(request, *, limit: int):
            parsed = parse(request)
            return result(parsed, limit=limit)

        compiled = main.build(limit=10)

    The function runs once, in ``build``. Its ``request`` and ``ctx`` parameters receive the
    handles of the run's request and context; the others are build-time values.
    """

    def decorator(fn: Callable[..., Any]) -> GraphDef:
        return GraphDef(name, fn)

    return decorator
