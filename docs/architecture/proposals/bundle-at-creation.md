# A value called at several signatures carries its entries from its creation (`bundle-at-creation`)

[Architecture](../README.md) › [Proposals](README.md) › `bundle-at-creation`

**Status:** planned.

**Spec:** [T8.3](../../spec/functions.md#t8-3) (a function used at another function type behaves
exactly as a hand-written wrapper would) and [T8.4](../../spec/functions.md#t8-4) (it keeps its
identity through every conversion and move); no new rule.

**Invariant.** No place stores a per-signature record of a function value: a value called at
several signatures is stored at its class's one representation ([`fnrep`](../fnrep/README.md)),
and a call at `sᵢ` reaches `sᵢ`'s entry of it.

## Prevents by construction

Today a parameter, a returned value, a holder `const` or a maker's result that is called at two or
more signatures is stored as a record with one closure per signature. Elaboration deciders
re-derive that from the AST: which places are such records, which signatures each holds, and the
rep an argument is delivered at. Each decider is a separate reading of one fact, so a place one of
them misses (a nested capture, a copy, a `const` it does not follow) gets the plain closure, and a
reader that expects the record fails with a wasm type error or a wrong field. The fnrep decision
cannot own these classes either: a record of closures is a container, so its field classes fail the
flip filter, and a field place in a generic instance is held (`held-keyed`).

## Interface

- **The value:** its class's representation at every place. For a class stored as closures, a
  creation stores `$closure_k` (`compiler/ir_lower.vl:makeClo`, the Bundle producer
  `compiler/ir_fnrep.vl:irFnrepConvNote`), and a call at key `sᵢ` reads entry `i`
  (`compiler/fnrep_conv.vl:callRefBundleTail`) wherever the value was stored on the way.
- **A call's key types:** its built callee operand's type, `IrVar.vTy` of `RCallRef.crFn`, as the
  builder typed it in the unit's own frame, a keyed instance's included. `crSig` is that type's
  `$fnsig` where the type is the instance's own. It is not the instance's own for a hole or generic
  member read through a place the builder types from the template: there it names another
  `$fnsig`, or none, in programs that run, so the producer's guard that it names `crSig` is
  load-bearing until step 2.
  A same-key type drift (`u8` against `i32`, `void` against `never`) is caught only by the
  `tySameSealed` guard. The producer keeps its per-key guard, that two calls at one key have one sealed type
  (`tySameSealed`), since a shared container row may join unrelated record types. This replaces the
  producer's keyed-instance exclusion, which exists because it reads a call's type from the
  template's node.
- **A member's entry at `sᵢ`:** its unit, where the unit's sealed signature is `sᵢ`; else a
  conversion entry (`fnrepConvSet`, T8.3). For a generic or hole member it is the member's instance
  at `sᵢ`, demanded by the producer per class key. That demand is the one producer of the
  per-signature instances the record's deciders demand today (`compiler/emit_elab.vl:elabFnValueAt`,
  `compiler/emit_mono.vl:monoBundleNamedPin`, `monoBundlePinArg`). It is the
  `member-at-signature` gap "a member that is a generic or hole function".
- **Served:** a class is served when the producer gives its creations entries. The producer
  writes a per-class served column (`compiler/fnrep_state.vl`) beside `fnrepBundleSet`. The builder
  reads that one column, never a test of its own. It builds the closure for a
  served class, and today's record for any other class.
- **Deliveries:** an argument, a result or a copy moves the value (`move` in the walk). The walk
  records a parameter or holder of a served class as a place of the value's class, not as a
  container of per-signature field classes.

## How it would be built

1. **Keyed calls.** The producer reads a call's key types from `crFn`'s `vTy`, keeps the
   `tySameSealed` guard and the guard that `vTy` names `crSig`, and drops its keyed-instance
   exclusion. Acceptance: the classes with a call in a keyed instance that take entries, counted.
   No hold moves. The verifier's checks (rule 11, `compiler/ir_verify.vl:irVerifyFlips`) land
   with step 2, once a generic or hole member's instance type is read. First, `sigKeyOfTy(vTy)` names
   `crSig`'s `$fnsig`, false today for the members above. Second, a check that does not read the
   producer: each closure creation's stored units have the sealed signature of every call through
   its class, false today where a member whose own type is not assignable to a key stores its own
   entry there, in a served class too
   (`tests/cases/closures/hole-fn-inline-record-list-beside-other-record.vl`, whose call at that
   key never reaches it).
2. **Generic and hole members.** No step re-runs mono after the decision. The class keys a member
   is demanded at are known before mono, either from the check-time classes
   ([`place-sig`](place-sig.md)'s class keys, `placeSigClassKeys`) or through INST's per-class
   demand. A class whose keys stay open there waits for INST's. Given those keys, the producer demands a generic or hole member's instance at each
   class key, and stores it as the member's entry there. The record's own instance demands
   (`elabFnValueAt`, `monoBundleNamedPin`, `monoBundlePinArg`) then have a replacement; until step
   4 deletes them they co-produce member demands, and so do `placeSigSetCallRows`' template-read
   IV_SET_CALL rows for tagged sets until this step's reader demands per caller instance from
   `placeSigClassKeys`.
3. **The closure for served classes.** The served column is read only by passes after the
   decision, or it is produced before mono by the same keys as step 2. Mono pins a bundle
   parameter's type before the decision runs. For a served class, every reader of `elabBundleSigs`,
   `elabHolderRecs` and `elabLamProducers` in the builder, the IR and legacy is
   replaced by the plain value. This covers the record's builders, its picks (`RBundlePick`,
   `RHandPick`, `RHolderPick`, `RResultPick`) and its call paths (`bundleCallRhs`, `holderCallRhs`,
   `resultMemberCallRhs`, and legacy's `bundlePickOf` and `holderPickOf` families). Acceptance:
   `held-keyed` falls by the classes whose keyed places were record fields, named in the ledger.
4. **The deletion**, once no class reaching a record is unserved:
   - **Deleted** (pure readings of the record):
     - `compiler/emit_elab.vl`: `elabCallBundleSigsFrom`, `elabReturnedBundleSigs`,
       `elabHolderRecordNote`, `elabHolderRecordWith` and `elabFnValueAt`;
     - `compiler/emit_mono.vl:monoMakeInstanceParams`'s `bundleParamNote` branch;
     - `compiler/emit_bundle.vl`: `bundleParamNote`, `bundleSigsOfParam`, `bundleParamOfRead`,
       `bundleFieldOfCall` and `bundleCallSig`;
     - `compiler/emit_elab.vl:bundleRecordTyOf`'s bundle uses. Its cell uses are FNREP R2d's.
   - **Loses its bundle branch only:**
     - `elabArgRepFrom`, which keeps the wider record a call builds (`callArgRepTy`);
     - `elabBundleSigNote`, whose `elabLamSigs` write (a lambda calling its own parameter at
       several signatures) goes with that family: `elabCloBundleRep`, `elabLamBundleInst`,
       `elabPinsHoldBundle` and `monoClosureBundlePin`.

The A/B over every `@run` program is unchanged at each step except for named improvements.

## Open questions

- Whether the record can go before every class that holds one is served. A class the producer does
  not serve has no other correct representation. That covers:
  - `unseenCallClasses`;
  - the producer's `bad` classes;
  - a creation through `compiler/ir_lower.vl:makeCloCell`, which stores its function's own id,
    while `elabBundleSigNote` bundles nested functions on purpose.

  If the record cannot go first, step 4 waits for those gaps, and step 3 keeps the record for the
  unserved classes through the one served column.
- The type of a parameter called at several signatures. Its storage is `(ref $closure)`, but the
  builder, the checker's deliveries and the enclosing lambda's own `$fnsig` key read a type. Which
  type is it, where the bundle is a lambda's own parameter (`elabCloBundleRep`)?
- Which rung of `compiler/emit_classify.vl:cloCallSigKey` keys a call through a former bundle
  parameter once its record rungs (`bundleCallSig`, `holderRecordSigs`, `holderCallMember`) are
  gone.
- Whether a hole lambda's per-signature instances can share one environment when each is lifted in
  a different instance of its encloser (fnrep-design §1.3).
- Whether the legacy emitter's own bundle path still emits any unit the IR declines that holds such
  a record. If one does, that path is deleted with the IR's, under
  [`ir-closed`](../ir-closed/README.md).
