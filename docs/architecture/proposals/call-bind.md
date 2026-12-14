# One binding of arguments to parameters (`call-bind`)

[Architecture](../README.md) › [Proposals](README.md) › `call-bind`

**Status:** planned

**Spec:** functions.md T8.2; expressions.md E11.1, E11.2, E11.3, E11.4, E15.3.

**Invariant.** A call's binding of arguments to parameters (count, positional, named, default,
rest) is decided once at check and read by every later pass, and every parameter it leaves out is
filled from the declaration of the function the call reaches, whether named or through a value.

## Prevents by construction

A default filled differently through a value than in a direct call, a function value whose type
admits an arity its function cannot take, an omitted argument that reaches a body unfilled,
two passes that bind one call's arguments differently, and a method call and its direct spelling
binding an empty argument's element differently.

## Interface

- **Producer:** the binding of one call, recorded once at check in a column every later pass
  reads: for each parameter, the argument that fills it, a packed rest list, or "omitted". A
  direct call fills an omitted parameter's default at the call; a call through a value passes
  "omitted" and the function's value-call entry fills it. Two fill sites are sound only because a
  default is a literal, a module-level `const` or `__callsite__`, which read the same everywhere
  (E11.3).
- **Reader of** the function type's `b?: T` marks (functions.md T8.1), which
  [`ty-canon`](../ty-canon.md) interns: the accepted arity range of every call, overload choice and
  instance key is read from those marks, not recomputed from a declaration.
- **Readers:** the arity and argument checks, the function-type relation (T8.3), the
  emitter's call lowering, direct and through a value, and the UFCS call after
  [`member-call`](../member-call.md) and [`recv-lookup`](recv-lookup.md) choose the callee.
- **How it is checked:** the capability row's grading-list programs as probes, and a property
  that every arity reader agrees with the type's marks.

## How it would be built

Today the checker's binding is a throwaway copy and later passes re-derive it. The one producer
replaces: the arity and default handling of `compiler/check_calls.vl:callFtyNormArgs`
(`fnRequiredArity`, `compiler/check_demands.vl:restCallPack`, `compiler/ast.vl:fillArgDefaults`);
the UFCS copy of it in `compiler/check_member_call.vl`; `compiler/emit_rewrite.vl:drwFillDefaults`
and its per-instance calls in `emit_mono.vl`; `compiler/wasmEmit.vl:orderedDirectArgs`;
`compiler/emit_mono.vl:monoArgsInParamOrder`; and the named-argument reorder in
`compiler/check_pins.vl`; and the elaboration's reader `compiler/fn_param_key.vl:fpkArgOfParam`
(a self-function call's receiver, then `orderArgsByParamNames`), with the positional readers of a
hole row's call it does not yet serve (`emit_elab.vl:elabCallSetSrc`, `elabCallBindSets`,
`elabPinsUnheld`, `elabStorageEntries`, `elabRetParamArg`, `elabArgRowTy`). `restCallPack`, which already rewrites the arena once, is
the model.
The arity readers in `emit_rewrite.vl`, `inst_ty.vl`, `check_overload.vl`, `check_demands.vl`,
`check_member_call.vl`, `check_leaf_steps.vl` and `std_exports.vl` move onto the type's marks.
A function that has an omittable parameter and is used as a value gets a value-call entry that
fills its omitted parameters.

The delivery of an empty container is already one step: `compiler/check_rtp_hold.vl:callArgHoldEmpty`
delivers each argument of a direct call and of a method call, the receiver first, pinning an empty
list to its parameter or holding an unbound type parameter open at it (`pinHeldAtCall`,
`settleHeldPins`). The method call's receiver seam (`check_member_call.vl:ufcsCheckRecvSeam`) and
its argument loop (`ufcsCheckArgs`: order, seeding, demands, assignment) are the copies of the
direct call's argument step left.

## Open questions

- Which page owns the value-call entry's presence information, a part of the closure calling
  convention ([`fnrep`](../fnrep/README.md)), and the wrapper that delivers `(a, b?) => R` as
  `(a) => R` ([`built-ty`](built-ty.md), which owns T8.3); and how one fnrep class joins a value
  with an omittable tail and a plain lambda.
- Whether a direct call should also leave the fill to the callee, giving one fill site instead of
  two.
- Whether the value-call entry is one per instance ([`inst`](../inst/README.md)) or one per
  function, for a generic function or an overload set used as a value.
