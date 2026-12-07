# A value called at several signatures carries its entries from its creation (`bundle-at-creation`)

[Architecture](../README.md) › [Proposals](README.md) › `bundle-at-creation`

**Status:** planned.

**Spec:** [T8.3](../../spec/functions.md#t8-3) (a function used at another function type behaves
exactly as a hand-written wrapper would); no new rule.

**Invariant.** A function value called at several signatures is one closure, `(ref $closure)`,
wherever it is stored or delivered: a parameter, a result, a `const` or a field. Its entry at each
signature is the one its creation stored (`$closure_k`,
[`member-at-signature`](member-at-signature.md)). No place stores a record of one closure per
signature, and no pass decides which places are such records.

## Prevents by construction

Today a parameter, a returned value, a holder `const` or a maker's result that is called at two or
more signatures is stored as a record with one closure per signature. Nine elaboration deciders
re-derive that from the AST: which places are such records, which signatures each record holds, and
the rep an argument is delivered at. Each decider is a separate reading of the same fact, so a place
one of them misses (a nested capture, a copy, a `const` it does not follow) gets the plain closure.
A reader that expects the record then fails, which is a wasm type error or a wrong field. The
fnrep decision cannot own these classes either. A record of closures is a container, so its field
classes fail the flip filter, and a place in a generic instance is held (`held-keyed`). On the full
corpus 745 classes are `held-keyed`. 188 of them have a place that reads a bundle parameter, and
182 of them call through one.

## Interface

- **The value:** the closure itself, at every place. A creation of a class called at several keys
  stores `$closure_k` (`compiler/ir_lower.vl:makeClo`, the Bundle producer
  `compiler/ir_fnrep.vl:irFnrepConvNote`). A call at key `sᵢ` reads entry `i`
  (`compiler/fnrep_conv.vl:callRefBundleTail`), wherever the value was stored on the way.
- **The key of a call in a keyed instance:** the `$fnsig` type the builder wrote the call at
  (`RCallRef.crSig`). The entry's parameter and result types are that signature's, read from the
  key and never from the template's node. That removes the Bundle producer's keyed-instance
  exclusion, which exists today only because it reads the call's types from the template.
- **Deliveries:** an argument, a result or a copy moves the closure (`move` in the walk). The walk
  joins the delivery's place to the value's class, as it joins any parameter today. The parameter
  then is a place of the class, not a container of per-signature field classes.
- **Checked by:** verifier rule 11 (`compiler/ir_verify.vl:irVerifyFlips`). A call through a class
  with entries reads a field of its key's type, or `id` where the creation stored none.

## How it would be built

1. The Bundle producer takes a keyed instance's call. Its key's types come from `crSig`'s signature
   (`cloSigKeys`), not from the template's node, and the keyed exclusion in `irFnrepConvNote` is
   deleted. A class with a call in a generic instance then takes entries. This is measured on the
   corpus before it lands.
2. Each place that today holds a per-signature record holds the closure instead, for every class
   the producer serves. The builder stops building the record and reading it:
   - `compiler/ir_build.vl:bundleArgRec`;
   - `bundleCallRhs` and `holderCallRhs`, which become the plain value call;
   - `RBundlePick` and `RHandPick`.
   The walk records the parameter or holder as a place of the value's class.
3. The deciders that compute the records have no reader, and are deleted (fnrep-design §2.3, R2a):
   - `compiler/emit_elab.vl`:
     - `elabBundleSigNote` and `elabCallBundleSigsFrom` (a parameter's signatures);
     - `elabArgRepFrom` (an argument's record rep);
     - `elabReturnedBundleSigs` (a returned record);
     - `elabHolderRecordNote` and `elabHolderRecordWith` (a holder `const`'s record);
     - `elabMakerLamRecord` (a maker's record);
     - `elabFnValueAt` (a value built as a record).
   - `compiler/emit_mono.vl:monoMakeInstanceParams`'s bundle branch, with
     `compiler/emit_bundle.vl:bundleParamNote`.

   With them go the readers they feed:
   - `compiler/emit_bundle.vl:bundleSigsOfParam`, `bundleParamOfRead`, `bundleFieldOfCall` and
     `bundleCallSig`;
   - `compiler/emit_elab.vl:bundleRecordTyOf`'s bundle uses. Its cell uses are FNREP R2d's.

   A class the producer does not serve keeps the record until it is served. Each held reason is
   then the step that closes it: a builtin's or extern's call, a declined unit, a union arm, or a
   `map`/`filter` receiver ([`member-at-signature`](member-at-signature.md), "Status and gaps").

The A/B over every `@run` program is unchanged except for named improvements. The
`held-keyed` count falls by the classes step 1 decides, named in the ledger.

## Open questions

- Whether the record can go before every class that holds one is served. A class held for another
  reason (the `member-at-signature` gaps) would lose its only correct representation. If not, step 3
  waits for those gaps, and step 2 keeps the record as the held classes' fallback.
- Whether the legacy emitter's own bundle path (`compiler/wasmEmit.vl`'s `bundleParamOfRead`
  readers) still emits any unit the IR declines that holds such a record. If one does, it is
  deleted with the IR's, under [`ir-closed`](../ir-closed/README.md).
