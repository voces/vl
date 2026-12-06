# A function-typed parameter's key entry is its type (`fn-param-key`)

[Architecture](../README.md) › [Proposals](README.md) › `fn-param-key`

**Status:** planned

**Spec:** [T9](../../spec/types.md#t9) (a generic body's node types are its template's under the
instance's binding) and [T8](../../spec/types.md#t8) (a function value's type is its signature);
no new rule.

**Invariant.** An instance key's entry for a function-typed hole parameter is that parameter's type
at the call: the closed arrow the check binds from the callee's call sites. The parameter's storage
is a separate key entry beside it, so two calls with one arrow and different storage key apart.

## Prevents by construction

A substitution reader reading `_` at a call through a function-typed parameter, or at the nodes of
the function handed to it, because the key spells the parameter by the argument's own open type
(`?lap.0=(_) => _`) where the call's arrow is closed. And two calls that differ only in storage
merging into one instance once the entry is the type.

## Interface

- **Producer of the type entry:** the call's bind row, which the check already writes at the closed
  arrow (`compiler/check_calls.vl:pinHoleLambdaVals` for a lambda argument,
  `compiler/check_demands.vl:instGenFnHolePins` for a named one, both through
  `compiler/check_bind_rows.vl:callBindNote`). The elaboration keys the call from that row
  (`compiler/emit_elab.vl:elabSetArgBind`) and does not replace the entry.
- **Producer of the storage entry:** `compiler/emit_elab.vl:elabSetArgBind`, for an argument whose
  type is a tagged function set: an entry `$fs.<i>` for parameter `<i>`, spelled by the set's
  function ids (`elabFnIdsStr`), beside the `$rep.<i>` storage entries
  (`compiler/emit_elab.vl:elabStorageEntries`). It is a transitional entry owned by
  [`fnrep`](../fnrep/README.md).
- **Readers:** the key's string (`compiler/emit_elab.vl:elabKeyOf`), mono's frame, which reads the
  key attached to the call (`compiler/emit_mono.vl:monoMakeInstanceGo` through `elabWalkKeyOf`),
  and the storage readers that today read the set off the parameter's type
  (`compiler/check_fn_tag_facts.vl:fnTagTyIsTagged` on the bound type); those read the `$fs.<i>`
  entry instead.

## How it would be built

1. `elabSetArgBind`'s tagged-set branch keeps the bind row's closed arrow as the parameter's entry
   and records the set as `$fs.<i>` (`elabBindSetNote` already keeps it beside the key). Its output
   is replaced; no arm is added, and nothing in mono's frame choice or a storage reader gains an arm.
2. The call is then keyed at the closed arrow, which is the key the hole row already mints
   unframed (`compiler/emit_elab.vl:elabDrainHoleRows`); the framed and the hole-row key become
   one. An open-arrow instance no call reaches after this is deleted, not kept.
3. A storage mismatch that remains once the key is closed is filed under the function-storage
   family (F4c) against FNREP R4 and not fixed here.
4. The coordination text changes with the code, in place: the L2 design's "storage versus type
   identity" paragraph says the storage decision is the key's `$fs.<i>` entry beside the
   parameter's type, and `compiler/arrow_sites.vl`'s header says the parameter's entry is the
   closed arrow the call binds, with storage in that entry.
5. FNREP R4, which makes storage a decision of the IR class rep rather than of the type, deletes
   the `$fs.<i>` entry; the type entry stays.

Acceptance: the I3 census's A1 open-key population (214 pairs on master `44749e46126`), whose
keys hold an open arrow, reads the closed arrow at the call and at the handed function's nodes; no
program's printed output moves.

## Open questions

- Whether a function value whose type is closed on its own (one member, a declared signature)
  needs a `$fs.<i>` entry at all, or only a tagged set of two or more does. The build answers it by
  measurement: the entry is added where today's key spells ids (`elabBindStr`), no more.
