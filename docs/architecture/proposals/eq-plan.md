# Equality as one derived plan (`eq-plan`)

[Architecture](../README.md) › [Proposals](README.md) › `eq-plan`

**Status:** partial

**Invariant.** Whether `==` is defined on a type, and how it is computed, is decided by
`eqPlan(ty)`, one memoized walk with no depth bound that both the checker and the emitter read.

**Order.** Both operands are evaluated and held, left to right, before the comparison reads either
([expressions.md §E10.1](../../spec/expressions.md#e10-1)); no guard, tag test or null test of
one operand is written before the other is held.

## Prevents by construction

The checker and the emitter disagreeing on whether, or how, two values compare, and a comparison
reading an operand out of its evaluation order.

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

## Union operands (step 3)

Unions compare by value ([expressions.md §E3.1](../../spec/expressions.md#e3-1): "and so do unions
of records"). A union operand is a case of the same op, decided on the rep pair:

- **box beside a member** (a scalar, a string, a list or a record that is one of its arms): equal when
  the box's tag is that member's and the payload, read at the member's rep, is equal to the other
  operand by that pair's own `$eq` (or the scalar compare). The tag and the payload read come from
  one function of the union-arms layout, `compiler/ir_union.vl:unionArmOf(boxRep, memberRep, uTy)`;
  equality does not re-derive either.
- **box beside a box:** equal when the two tags name the same member and the payloads are equal at
  that member's rep pair; each common member is one arm of the `$eq` body.
- **nullable beside a union** (a niche `T | null`, such as a map read): a null equals only a union
  holding `null`; otherwise the inner value compares as above.

Every pair is one `$eq` per interned rep pair, and its operands are the two held values, so the
order invariant holds for each case without a per-case guard.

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

It is built as ruled in DECISIONS ("Equality is one IR op lowered by recursion on the
operands' reps"). `compiler/check_ty_relate.vl:isEquatable` becomes the walk;
`compiler/check_ty_relate.vl:eqCmpKindOfTy` is deleted. The per-shape ops
`compiler/ir_build.vl:structEqOp`, `compiler/ir_build.vl:unionEq` and `compiler/ir_build.vl:listEq`
fold into the one op, and `compiler/ir_build.vl:irClaimEqHelp` becomes the per-rep-pair helper.
Any depth-bounded walk answering an equality question goes.

## Open questions

- Whether a map compare lands with the generator or waits.
- Whether the plan's memo is per compilation or per instance key.
