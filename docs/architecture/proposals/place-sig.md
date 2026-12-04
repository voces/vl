# Check-time function place classes (`place-sig`)

[Architecture](../README.md) › [Proposals](README.md) › `place-sig`

**Status:** planned

**Invariant.** Each class of function-holding places has one signature set, known at check.

## How it works

- **The fact.** `placeSig(class)` and `setOf(place)`. A function-holding place is a slot, a
  record field, a list or map element, a re-pointed `let`, a call result, an inferred return or a
  captured cell. Places joined by a move are one class. For each class the check knows:
  - the set of functions that can reach it;
  - their signatures (the class's signature set);
  - their write effects.
- **Who decides.** The check, by joining places at every move exactly as the function
  representation analysis does, but over types rather than storage. Writes of a function into a
  place add members; a move between two places merges their classes.
- **Who reads.**
  - the slot, set, choice and `let` judges, which today each enumerate holders;
  - the sharing check's freshness question;
  - call-result typing, where a call through a held function returns the join of each member's
    result, so no "must return one type" refusal is needed;
  - the write-effect summary of a call through a held function, which is the union of its
    members' summaries.
- **Relation to storage.** Storage (direct, tagged set, closure) stays the emit-time decision of
  [`fnrep`](../fnrep/README.md). This mechanism carries only the type facts the check must have
  before it can accept or refuse a program; an emit-time decision cannot replace a check-time
  refusal.

## Interface

- **Producers** (write the fact): the check's place-class join, at every move of a function value.
- **Readers** (consume it): the hole judges, the sharing check, call-result typing, write-effect
  summaries.

## Entry points

Today's code this reads or replaces:

- `compiler/check_fn_tag.vl:fnTagDecide`: today's check-time decider; its set half becomes this fact.
- `compiler/check_relate_core.vl:holeSlotJudge`: a slot judge that enumerates holders; replaced.
- `compiler/check_relate_core.vl:holeLetJudge`: the `let` judge and its capture deferral; replaced.
- `compiler/check_write_scan.vl:cwFvAddValue`: the value-shape whitelist for held functions; replaced.
- `compiler/check_write_effects.vl:fnWriteEffects`: a function's write summary; read per member.
- `compiler/ir_fnrep.vl:irFnrepUnit`: the emit-time class walk this would mirror on types.

## Replaces

- The `holeSlot*` lifts and judges (`compiler/check_relate_core.vl:holeSlotJudge` and siblings).
- `compiler/check_relate_core.vl:holeLetJudge`'s capture deferral.
- `compiler/check_write_scan.vl:cwFvAddValue`'s value-shape whitelist.
- The "must return one type" refusal of a call through a held function.

## How it is checked

Not checked mechanically yet. When built, a capability-probe family over each place kind holding
functions of differing results and effects (`scripts/capability-probes.vl`).

## Prevents by construction

A held function's signature or write effect being unknown at one holder kind while known at
another, so the check refuses or under-approximates a call through it.

## Open questions

- Whether the function representation analysis's class analysis also runs, type-only, at check,
  or the signature set is ruled a type fact rather than storage. This is the open conflict
  between a stored set in the type and a whole-program emit-time decision.
- Whether a class that reaches an extern is open at check (any signature-compatible function).

## Status and gaps

planned: today the check enumerates holder kinds judge by judge.

- Holder kinds a judge does not enumerate.
- Calls through a held function whose members return different types.
- Captured cells whose set is deferred and never revisited.

## Detail

Planned level-2 topics (pages arrive when the matching docs/internals pages move here):
- Instance sets of function values: from `docs/internals/fn-value-instance-set-design.md`
- The emit-time class analysis: from `docs/internals/fnrep-design-2026-11-30.md`
