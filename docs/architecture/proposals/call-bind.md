# One binding of arguments to parameters (`call-bind`)

[Architecture](../README.md) › [Proposals](README.md) › `call-bind`

**Status:** planned

**Invariant.** A call's binding of arguments to parameters (count, positional, named, default,
rest) is decided once at check, and the emitter reads it. Every parameter a call leaves out is
filled by the function the call reaches, from that function's own declaration, whether the call
names the function or goes through a value.

## Prevents by construction

A default filled differently through a value than in a direct call, a function value whose type
admits an arity its function cannot take, and an omitted argument that reaches a body unfilled.

## Interface

- **Producer:** the binding of one call: for each parameter, the argument that fills it, a packed
  rest list, or "omitted". A direct call fills an omitted parameter's default at the call
  (`compiler/ast.vl:fillArgDefaults`); a call through a value passes "omitted" and the function's
  value-call entry fills it.
- **Producer:** a function's type: a declared function's or a lambda's optional, defaulted and rest
  parameters are marked `b?: T` in it (types.md T8.1), except a `__callsite__` default, which stays
  required.
- **Readers:** the arity and argument checks of `compiler/check_calls.vl:callFtyNormArgs`, the
  function-type relation (types.md T8.3, a value used as a shorter type is the wrapper that leaves
  the tail out), and the emitter's call lowering, direct and through a value.

## How it would be built

The arity and default handling in `callFtyNormArgs` (`fnRequiredArity`, `restCallPack`,
`fillArgDefaults`) becomes the one binding producer, and the "a value passes every argument"
branch is deleted. A function that has an omittable parameter and is used as a value gets a
value-call entry that fills its omitted parameters, so the closure calling convention carries
which arguments were left out, not the defaults themselves.

## Open questions

- How the value-call entry learns which arguments were left out: a presence mask beside the
  arguments, or one entry per accepted arity.
- Whether a `__callsite__` default may be omitted through a value, which needs the call's
  position passed to the entry.
