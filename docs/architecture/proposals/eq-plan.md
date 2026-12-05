# Equality as one derived plan (`eq-plan`)

[Architecture](../README.md) › [Proposals](README.md) › `eq-plan`

**Status:** planned

**Invariant.** Whether `==` is defined on a type, and how it is computed, is decided by
`eqPlan(ty)`, one memoized walk with no depth bound that both the checker and the emitter read.

## Prevents by construction

The checker and the emitter disagreeing on whether, or how, two values compare.

## Interface

- **Producer:** the plan walk, memoized per type with a seen set, so a recursive type terminates.
  Scalars by value, lists by length then element, records field-wise, unions tag then arm, maps by
  key set then values, functions by identity; a vector is not equatable.
- **Checker:** refuses `==`/`!=` only from the plan's "not equatable" answer
  (`compiler/check_ty_relate.vl:eqRefusals`). Operand types come from [`built-ty`](built-ty.md).
- **IR and lowering:** one equality op per `==`/`!=` that is not a `null` test; lowering mints one
  helper per interned (left, right) rep pair, reserved before its body so recursion self-calls.

## How it would be built

It is built as ruled in DECISIONS ("Equality is one IR op lowered by recursion on the
operands' reps"). `compiler/check_ty_relate.vl:isEquatable` becomes the walk;
`compiler/check_ty_relate.vl:eqCmpKindOfTy` is deleted. The per-shape ops
`compiler/ir_build.vl:structEqOp`, `compiler/ir_build.vl:unionEq` and `compiler/ir_build.vl:listEq`
fold into the one op, and `compiler/ir_build.vl:irClaimEqHelp` becomes the per-rep-pair helper.
Any depth-bounded walk answering an equality question goes.

## Open questions

- Whether a map compare and a union-of-records compare land with the generator or wait.
- Whether the plan's memo is per compilation or per instance key.
