# Equality as one derived plan (`eq-plan`)

[Architecture](../README.md) › [Proposals](README.md) › `eq-plan`

**Status:** partial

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

## Built (step 1)

- **Producer:** `compiler/ir_eq.vl:eqRepClaimed`, a pure recursion on the two operands' `RepNode`s
  (two lists whose element pair is numbers at one kind or a lossless widening, strings, or lists
  whose own pair is claimed), and `compiler/ir_eq.vl:helpEqRepFn`, one `$eq` per interned rep pair,
  reserved before its body.
- **Readers:** `compiler/ir_lower_ref.vl:lowerValEqWrite` lowers `RValEq`;
  `compiler/ir_helper.vl:irEqRepFnCode` writes each `$eq` body by recursion on the element reps.
- Legacy's list storage compares reach the same `$eq` through `compiler/ir_eq.vl:eqRepOfStorage`.

## Gaps

- `compiler/wasmEmit.vl:emitListEqGCore`, `compiler/wasmEmit.vl:listEqTail` and
  `compiler/wasmEmit.vl:listEqXTail` still compare the pairs `$eq` does not claim (lists of records,
  union boxes or `u8`): steps 2 and 3 delete them.
- `compiler/ir_eq.vl:eqRepOfStorage` re-derives a rep from legacy storage `(kind, slot)`, reading
  an atom list as the `i32[]` it is stored as. It goes when legacy's compare callers do (steps 2
  and 3).
- `compiler/check_ty_relate.vl:eqCmpKindOfArrayElem` still gates list equality on capability, so
  a list of nullable lists is refused: step 5.

## How it would be built

Equality is one IR op lowered by recursion on the operands' reps, because per-shape compare cores
and refusal keys leave each missing shape a defect; one recursion covers every shape, and a
recursive type terminates by self-call. Equatability is a property of the type, never of storage.
`compiler/check_ty_relate.vl:isEquatable` becomes the walk;
`compiler/check_ty_relate.vl:eqCmpKindOfTy` is deleted. The per-shape ops
`compiler/ir_build.vl:structEqOp`, `compiler/ir_build.vl:unionEq` and `compiler/ir_build.vl:listEq`
fold into the one op, and `compiler/ir_build.vl:irClaimEqHelp` becomes the per-rep-pair helper.
Any depth-bounded walk answering an equality question goes.

## Open questions

- Whether a map compare and a union-of-records compare land with the generator or wait.
- Whether the plan's memo is per compilation or per instance key.
