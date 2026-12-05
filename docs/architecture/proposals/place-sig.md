# Check-time function place classes (`place-sig`)

[Architecture](../README.md) › [Proposals](README.md) › `place-sig`

**Status:** planned

**Invariant.** Every class of function-holding places, a place being per instance (per call
signature for a hole or generic parameter, never per template), has one member set, `setOf`,
decided at check once every move in the module is joined.

## Prevents by construction

A held function's result type, write effect or freshness known at one holder kind and unknown at
another.

## Interface

- **Shared module** (`compiler/place_class.vl`): one union-find of places, generic over the member
  kind, shared with [`list-elem-fact`](list-elem-fact.md) and [`fnrep`](../fnrep/README.md). Its
  state is a value (`PlaceClasses`), so the check and emit instances coexist. Its union-find is
  `pcNewPlace`, `pcKeyed`/`pcKeySet` (key interning), `compiler/place_class.vl:pcJoin` (which reports
  each slot and pointee pair it merges, for the caller's edges) and `pcFind`; each analysis keeps its
  own key tags. Member tables (`memberAdd`, `freeze`, `members(root, kind)`, `membersByKind(kind)`)
  arrive with the check walker.
- **Producer:** the only one. A check walker over the module adds bindings, parameters, results
  and holder paths as places; initialiser, assignment, argument, return, field, element, map value
  and capture as moves; declarations and lambdas as members. A boundary place (exported or
  imported) is seeded with its declared type's fitting set, or is opaque where an import can
  supply a member. No reader falls back to the fitting set.
- **Readers:** call-result typing (the join of each member's result at the call's argument types),
  the slot, set, choice and `let` judges, write effects (`compiler/check_write_effects.vl:fnWriteEffects`),
  and the sharing check's freshness question, all through `setOf`.
- **Order independence:** every move is joined before any read. A control permutes declaration
  order and must give the same verdicts.

## How it would be built

1. Add the check walker, its member tables, `setOf`, the boundary seeding and the order control.
2. Switch the readers. This deletes the co-producers and the arms that replace a set:
   - the co-producers `compiler/check_callee.vl:callFnValueDecls` and its target walks, the set
     half of `compiler/check_fn_tag.vl:fnTagDecide`, and `compiler/check_elab_cap.vl:elabFnSetOf`
     and its readers in the emitter and instance keys;
   - the `holeSlot*` lifts and judges, `compiler/check_relate_core.vl:holeLetJudge`'s capture
     deferral, and `compiler/check_write_scan.vl:cwFvAddValue`'s value-shape whitelist;
   - the "must return one type" refusal (`compiler/check_relate_core.vl:holeLetDisagreeMsg`).
3. Target: emit FNREP seeds its IR classes from the check's, by source place, so that only
   per-instance refinement and storage remain emit work.

**Acceptance:** the `tests/cases/closures/place-sig-*.vl` programs keep running with their output
(per-instance places at a hole parameter, a field holder, a map value, an `if` result, a
re-pointed capture, and a narrowing kept beside an unrelated writer), and
`error-place-sig-imported-closure-writes-narrowed.vl` keeps refusing: a boundary place is opaque.

## Open questions

None. The set is a check-time type fact, and storage stays the emit decision.
