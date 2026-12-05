# Check-time function place classes (`place-sig`)

[Architecture](../README.md) › [Proposals](README.md) › `place-sig`

**Status:** planned (design ruled by the coordinator, 2026-12-04)

**Invariant.** Each class of function-holding places in a module has one member set, `setOf`,
decided at check once every move is joined. A call through a place is typed at the join of each
member's result at the call's argument types.

## Prevents by construction

A held function's result type or write effect known at one holder kind and unknown at another.

## Interface

- **Shared module:** one union-find of places and members, generic over the member kind, shared
  with [`list-elem-fact`](list-elem-fact.md) and [`fnrep`](../fnrep/README.md). Its state is a
  value, so the check and emit instances coexist. Operations: `placeOf(key)`, `join`, `find`,
  `memberAdd(p, kind, x)`, `freeze()`, and `members(root, kind)` (only after `freeze`).
- **Producer:** a check walker over one module's AST, on types. Places are bindings, parameters,
  results and holder paths (`cwSlotWrittenValues`'s keys). Moves are initialiser, assignment,
  argument, return, field, element, map value and capture. Members are declarations and lambdas.
- **Readers:** call-result typing and the slot, set, choice and `let` judges, through `setOf`.
- **Order independence:** every move is joined before any read; a control permutes declaration
  order and must give the same verdicts.
- **Module boundary:** sets are module-local. An exported or imported place's set is its declared
  type's fitting set (the address-taken functions whose type fits) unless a signature pins it, so
  a module's check depends only on its own source and its imports' interfaces. Cache keys do not change.
- **Effects and freshness** need no class. `fnWriteEffects` and the sharing check read the same
  fitting set, which is strictly narrower than "writes anything".

## How it would be built

1. Move `compiler/ir_fnrep.vl`'s union-find and member tables into the shared module, leaving the
   `fnrep verdicts` rows identical.
2. Add the check walker, `setOf` and the order control.
3. Switch the readers to `setOf`. This deletes the `holeSlot*` lifts and judges (48 functions,
   about 1,100 lines), `holeLetJudge`'s capture deferral, `cwFvAddValue`'s value-shape whitelist,
   and the "must return one type" refusal (`holeLetDisagreeMsg`, 2 call sites).
4. Target: emit FNREP seeds its IR classes from the check's (by source place), so only
   per-instance refinement and storage remain emit work.

## Open questions

None. The set is a check-time type fact, and storage stays the emit decision.
