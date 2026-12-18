import inspect
import re
from collections.abc import Callable, Coroutine, Sequence
from typing import Any

from .errors import GraphCompileError

#: Parameter names with special meaning: never treated as node dependencies.
RESERVED_PARAMS = ("request", "ctx")

#: Sentinel distinguishing "default not declared" from "default is None".
UNSET = object()

#: `options()` argument left out: keep the definition's setting.
_KEEP: Any = object()


def _snake_case(name: str) -> str:
    return re.sub(r"(?<!^)(?=[A-Z])", "_", name).lower()


class Node:
    """A computable unit of a graph.

    Subclass and implement ``run()``. Dependencies are inferred from the
    ``run()`` signature: each parameter names the node whose result it receives.
    ``request`` and ``ctx`` are reserved and injected by the executor.
    """

    name: str | None = None
    optional: bool = False
    default: Any = UNSET
    default_factory: Callable[[], Any] | None = None
    timeout: float | None = None
    after: tuple[str, ...] = ()

    def __init__(self) -> None:
        if self.name is None:
            self.name = _snake_case(type(self).__name__)
        self.after = tuple(self.after)
        self._introspect(self._target())

    def _target(self) -> Callable[..., Coroutine[Any, Any, Any]]:
        return self.run

    def _introspect(self, fn: Callable[..., Any]) -> None:
        sig = inspect.signature(fn)
        deps: list[str] = []
        self.wants_request = False
        self.wants_ctx = False
        self.input_annotations: dict[str, Any] = {}
        for param in sig.parameters.values():
            if param.kind in (inspect.Parameter.VAR_KEYWORD, inspect.Parameter.VAR_POSITIONAL):
                continue  # generic nodes take **inputs and declare deps explicitly
            if param.name == "request":
                self.wants_request = True
            elif param.name == "ctx":
                self.wants_ctx = True
            else:
                deps.append(param.name)
                if param.annotation is not inspect.Parameter.empty:
                    self.input_annotations[param.name] = param.annotation
        explicit = getattr(self, "deps", None)
        self.deps: tuple[str, ...] = tuple(explicit) if explicit is not None else tuple(deps)
        self.output_annotation: Any = (
            None if sig.return_annotation is inspect.Signature.empty else sig.return_annotation
        )

    @property
    def has_default(self) -> bool:
        return self.default is not UNSET or self.default_factory is not None

    async def run(self, **kwargs: Any) -> Any:
        raise NotImplementedError

    async def setup(self, resources: Any) -> None:
        """Called once at application startup. Override if the node needs resources."""

    async def shutdown(self) -> None:
        """Called once at application shutdown, in reverse setup order."""


class FunctionNode[**P, R](Node):
    """A node built from a plain async function via the ``@node()`` decorator.

    Two ways into a graph: ``GraphSpec.add(node)`` wires it by parameter names, and calling
    it while a graph is being built (``@graph``, ``GraphBuilder.add``) places it with the
    wiring given by the arguments. The function itself is ``.fn`` — call that in tests.
    """

    def __init__(
        self,
        fn: Callable[P, Coroutine[Any, Any, R]],
        *,
        name: str | None = None,
        optional: bool = False,
        default: Any = UNSET,
        default_factory: Callable[[], Any] | None = None,
        timeout: float | None = None,
        after: tuple[str, ...] = (),
    ) -> None:
        self.fn = fn
        self.name = name or fn.__name__
        self.optional = optional
        self.default = default
        self.default_factory = default_factory
        self.timeout = timeout
        self.after = tuple(after)
        #: `after` entries given as handles, kept to check that they belong to the same graph.
        self.after_handles: tuple[Any, ...] = ()
        self._introspect(fn)

    async def run(self, **kwargs: Any) -> Any:
        return await self.fn(**kwargs)  # type: ignore[call-arg]

    def __call__(self, *args: P.args, **kwargs: P.kwargs) -> R:
        """Place this node into the graph being built; the arguments are its wiring.

        Returns a handle to the node's future result. It is typed as the result so that
        type checkers verify the wiring like an ordinary call.
        """
        from .builder import place_in_current_graph

        return place_in_current_graph(self, args, kwargs)

    def options(
        self,
        *,
        name: str = _KEEP,
        optional: bool = _KEEP,
        default: Any = _KEEP,
        default_factory: Callable[[], Any] = _KEEP,
        timeout: float | None = _KEEP,
        after: Sequence[Any] = _KEEP,
    ) -> "FunctionNode[P, R]":
        """A copy with another name or policy, for one placement in a graph.

        Settings left out keep their value; ``timeout=None`` removes the timeout. A declared
        default can be replaced but not removed. ``after`` is a list of handles (or node
        names) and replaces the definition's list.
        """
        from .builder import Handle

        if name is not _KEEP and not (isinstance(name, str) and name):
            raise GraphCompileError(
                f"node '{self.name}': options(name=...) takes a non-empty string, got {name!r}"
            )
        # A placement replaces the entire fallback policy when either option is given.
        if default is _KEEP and default_factory is _KEEP:
            default = self.default
            factory = self.default_factory
        else:
            factory = None if default_factory is _KEEP else default_factory
        copy: FunctionNode[P, R] = FunctionNode(
            self.fn,
            name=self.name if name is _KEEP else name,
            optional=self.optional if optional is _KEEP else optional,
            default=UNSET if default is _KEEP else default,
            default_factory=factory,
            timeout=self.timeout if timeout is _KEEP else timeout,
            after=self.after,
        )
        copy.after_handles = self.after_handles
        if after is not _KEEP:
            if isinstance(after, str | Handle) or not isinstance(after, Sequence):
                raise GraphCompileError(
                    f"node '{self.name}': options(after=...) takes a list of handles or node "
                    f"names, got {after!r}"
                )
            copy.after = tuple(a._name if isinstance(a, Handle) else a for a in after)
            copy.after_handles = tuple(a for a in after if isinstance(a, Handle))
        return copy


def node[**P, R](
    name: str | None = None,
    *,
    optional: bool = False,
    default: Any = UNSET,
    default_factory: Callable[[], Any] | None = None,
    timeout: float | None = None,
    after: tuple[str, ...] | list[str] = (),
) -> Callable[[Callable[P, Coroutine[Any, Any, R]]], FunctionNode[P, R]]:
    """Turn an async function into a graph node."""

    def decorator(fn: Callable[P, Coroutine[Any, Any, R]]) -> FunctionNode[P, R]:
        return FunctionNode(
            fn,
            name=name,
            optional=optional,
            default=default,
            default_factory=default_factory,
            timeout=timeout,
            after=tuple(after),
        )

    return decorator
