# One delivery relation (`assign`)

[Architecture](../README.md) › [Proposals](README.md) › `assign`

**Status:** planned

**Invariant.** Every delivery's verdict is `deliver(S, D, freshness)`, computed once at check per
(delivery, instance key), and carries any write obligation discharged once after the write scan;
no later reader relates the pair again.

## Prevents by construction

Two producers disagreeing on whether, or how, a value is delivered: a pair the type relation admits
that a later floor refuses late or never, so a shared record is widened and written through; a
value judged fresh at check and existing at emit, or the reverse, so it is converted where it is
shared; a bound satisfied by a field rule the delivery seam does not hold.

## Interface

- **Producer:** `deliver(S, D, freshness)`, structural over the pair and exhaustive over `Ty`,
  asked per slot as the walk descends. Its verdict is one of:
  - `share`: stored alike, including a width prefix and a same-storage reads-only delivery;
  - `specialise`: D is a row variable or a read-only field, read at the source's own row;
  - `adopt`: a fresh value is built at a row of its own field set that D's storage holds (a prefix
    subtype, a specialised reader, or a [view](views.md)). It keeps every field it has: freshness
    rules out aliases, not observers, and `==` compares the record underneath
    ([`records`](../records/README.md));
  - `convert(kind)`: a stored value is converted, by the leaf owning the kind: a scalar by
    [`num-lits`](../num-lits.md), a function by [`fnrep`](../fnrep/README.md), a stored-apart
    list or record by [`views`](views.md);
  - `refuse`: the rule and the field it names.

  `share` and `specialise` carry the widened slot paths as a write obligation: no write reaching
  the value writes them. A `readonly` field in D discharges its slot in the type.

  The verdict is the operation, not a note beside it. Where S and D differ it is a typed
  operation on the delivery edge in the IR, with its kind and the slot paths it acts on: an
  adopted construction, a view, a union injection with its chosen arm, a numeric conversion with
  its failure mode, a function adaptation with its signature. Lowering realizes that operation
  ([`built-ty`](built-ty.md)). Two reps cannot say which of a copy, a view or a construction the
  program asked for, so legality is never read back from a pair of reps.
- **Freshness producer:** one fact per value node and slot path: `literal` (the object or list
  literal itself, whose written fields are known), `fresh` (a binding holding only fresh values,
  or a call whose every return is fresh), `existing`. Built from the origin walk
  `compiler/check_rec_fresh.vl:recFreshOriginDecl`.
- **Leaves owned elsewhere**, called and never restated: the arm a value takes in a union
  destination is [`value-join`](value-join.md)'s contextual rule; width layout is
  [`records`](../records/README.md)'. `assign` decides whether a width delivery is admissible;
  `records` decides its layout.
- **Readers:** every delivery position through
  `compiler/check_assignable.vl:assignableExpr` (`letRule`, `retRule`, `bmRule`, arguments,
  stores, literal fields and elements); bound satisfaction,
  `compiler/check_call_bounds.vl:checkBoundsAtCall`, which asks for `specialise`, so a `{ n: i32 }` record
  satisfies `<T: { n: i32 | null }>`; the obligation's discharge,
  `compiler/check_program.vl:rcwRunPending`; [`built-ty`](built-ty.md), whose built type is D
  where the verdict is `adopt`; [`is-width`](is-width.md) and [`value-join`](value-join.md).
- **Depends on** [`inst`](../inst/README.md) keying instances by the adopted type, which is also
  built-ty's precondition: a verdict per (delivery, instance key) needs that key.

## How it would be built

Today the answer is a type relation plus a fallback chain around it.
`compiler/check_relate_core.vl:assignable` is depth-covariant through record fields and knows no
freshness. A function parameter slot is related by
`compiler/check_relate_core.vl:fnParamSlotAssignable` (`fnSlotAssignable`, a member clause
`fnParamMemberOf`, and `numWidens`), a second producer beside `assignable` that `deliver` absorbs. `compiler/check_assignable.vl:assignableExprIn` decides the rest by order: literal and
numeric adoptions return before it; floors refuse what it admitted
(`compiler/check_covar_write.vl:covarWriteThrough`,
`compiler/check_fit_rules.vl:objShapeAdapterlessAt`, rescued by
`compiler/check_rec_drop.vl:recDropAdopt` and `compiler/check_assignable.vl:recLitListAdopt`;
`objShapeAdapterless` judges a join whose type is a list join leaf by leaf, each arm at the
destination, a second join split beside `listWidenJoin` that `deliver`'s join case absorbs);
rows queue for a later decision (`compiler/check_fit_rules.vl:rcwPend`,
`compiler/check_rec_rows.vl:recPend` judged by `compiler/check_program.vl:recRunPending`); arms
rescue what it refused (`compiler/check_fit_rules.vl:recAdForce`,
`compiler/check_fit_rules.vl:nomLitAdopts`, `compiler/check_assignable.vl:assignableLitExpr`);
copies are chosen beside it (`compiler/check_fit_rules.vl:recFreshCallCopy`,
`compiler/check_assignable.vl:fvaListSetCopy`, `compiler/check_assignable.vl:fvaRecFnCopy`).

The change folds all of these into `deliver` and makes `assignableExprIn` one call that records
the verdict. It deletes `compiler/check_fit_rules.vl:objShapeAdapterless`, a second walk of the pair
with its own peel order. `recPend` and `recRunPending` fold into the verdict; `rcwPend` becomes its
obligation. The copies become `convert` verdicts. T4.4 has a second decider,
`compiler/check_demands.vl:bareBraceDeliver`, which walks by spelling beside
`compiler/check_assignable.vl:assignableObjLitFields`; both fold into the `literal` case. D has
co-producers that fold: `compiler/check_statements.vl:letAdoptedDestTy` over
`compiler/check_rec_fresh.vl:bindDestAnnots`, and `compiler/check_rec_adopt.vl:recAdSolve` with
`compiler/check_rec_rows.vl:recAdPinLet`, which renders a type and re-checks, a second producer by
construction.

Freshness co-producers read the one fact and are deleted as deciders:
`compiler/check_fit_rules.vl:deliveryFresh`, `compiler/check_fit_rules.vl:recLitFits`,
`compiler/check_fit_rules.vl:recCallBuildsFreshRecord`,
`compiler/check_fit_rules.vl:callBuildsFreshList`, `compiler/check_rec_fresh.vl:bindHoldsFresh`,
`compiler/check_rec_fresh.vl:bindFreshLit`, `compiler/check_record_writes.vl:rcwSlotFresh`,
`compiler/check_covar_write.vl:covarRootFreshLocal`,
`compiler/check_narrow_flow.vl:freshContainerExpr`, `compiler/check_nj_join.vl:valueIsFreshList`,
`compiler/check_list_origin.vl:lwValueIsFresh`, `compiler/check_fn_tag.vl:ftCallFreshLits` and
`compiler/check_fn_tag.vl:ftCallFreshDeep`. The emit-time re-derivation
`compiler/check_fn_tag.vl:ftValueConvertKind`, read by `compiler/ir_build.vl:recFreshConvert`, is
deleted by this change: both read the recorded verdict instead. The emitter's re-asks
(`compiler/emit_elab.vl:elabArgConvOf`, `compiler/emit_elab.vl:elabWidenedRet`,
`compiler/emit_mono.vl:monoArgRelated`) read the verdict at the delivery node. The bound loop in
`checkBoundsAtCall`, which pairs `assignable` with `compiler/check_fit_rules.vl:rcwCovs`, asks
`deliver`.

It is built after inst keys instances by the adopted type. Each reader switches wholesale; no
reader reads the verdict and falls back to `assignable` when it is absent.

## How it is checked

- A ratchet: `assignable(` has no caller in `emit_*.vl`, `ir_*.vl` or `check_fn_tag.vl`.
- Target: [`ir-verify`](../ir-verify.md) asserts that every delivery node
  `compiler/ir_build.vl:irConvert` reads has a verdict.

## Spec rules it owns

[T4.4](../../spec/records.md#t4-4) (an object literal gives every non-nullable field; that a key
appears only once is a rule of the literal, not of this page), [T4.5](../../spec/records.md#t4-5)
(a fresh record adopts a wider destination; an existing one only within one storage and with no
write to a widened field), [T4.9](../../spec/records.md#t4-9) (read-only fields),
[T9.2](../../spec/functions.md#t9-2) (a field bound admits only a stored field). It reads
[T4.6](../../spec/records.md#t4-6), [T2.6](../../spec/types.md#t2-6) and
[T8.3](../../spec/functions.md#t8-3) from the mechanisms that own them.

## Open questions

- Whether the value-less question (`assignable(S, D)`, asked by joins, `is` and overload choice)
  answers at `existing`, so record depth covariance is fresh-only everywhere, or stays permissive
  as a separate type relation, which would be a second producer.
- Whether the write obligation is discharged by [`effects`](../effects.md)' write summaries or by
  the covariant write scan, which overlap.
- How the width rewrites (`compiler/check_width.vl:wsStep`, `compiler/check_width_slot.vl:slotApply`)
  and the adoption pin (`recAdPinLet`), which decide by re-checking a rewritten program, read a
  verdict the rewrite itself changes. The width slot's held test (`slotHeld`) keeps a dropped
  annotation only when the re-check types every node the pass before typed exactly as before,
  outside the slot's value and the reads it reaches through a field, an element, an assignment, an
  argument or an un-annotated binding. It prevents a rewrite whose acceptance depends on a
  declaration unrelated to the slot.
