# Check-time function place classes (`place-sig`)

[Architecture](../README.md) › [Proposals](README.md) › `place-sig`

**Status:** planned

**Invariant.** Each class of function-holding places has one signature set, known at check.

## Prevents by construction

A held function's signature or write effect known at one holder kind and unknown at another.

## Interface

- **Producer:** the check's place-class join at every move of a function value, over types rather
  than storage. Places are slots, record fields, list or map elements, re-pointed `let`s, call
  results, inferred returns and captured cells; each class knows its members, signatures and
  write effects. Storage stays the emit-time decision of [`fnrep`](../fnrep/README.md).
- **Readers:** the slot, set, choice and `let` judges; the sharing check's freshness question;
  call-result typing (the join of each member's result); and a call's write-effect summary, the
  union of `compiler/check_write_effects.vl:fnWriteEffects` over its members.

## How it would be built

Not yet scheduled: it waits on a design note comparing it with emit-only FNREP. The set half of
`compiler/check_fn_tag.vl:fnTagDecide` becomes this fact, mirroring
`compiler/ir_fnrep.vl:irFnrepUnit` on types. It deletes the `holeSlot*` lifts and judges
(`compiler/check_relate_core.vl:holeSlotJudge` and siblings),
`compiler/check_relate_core.vl:holeLetJudge`'s capture deferral,
`compiler/check_write_scan.vl:cwFvAddValue`'s value-shape whitelist, and the "must return one
type" refusal of a call through a held function.

## Open questions

- Whether the function representation analysis's class analysis also runs, type-only, at check,
  or the signature set is ruled a type fact rather than storage. This is the open conflict
  between a stored set in the type and a whole-program emit-time decision.
- Whether a class that reaches an extern is open at check (any signature-compatible function).
