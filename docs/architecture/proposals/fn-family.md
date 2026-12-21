# Function-value families at an instance (`fn-family`)

[Architecture](../README.md) › [Proposals](README.md) › `fn-family`

**Status:** planned; the member rule (`compiler/inst_ty.vl:instFamilySlot`) and the bundle
record from the elaboration are built.

**Invariant.** A function value created in a keyed unit names its declaration and the creator's
key (a *family*); [`fnrep`](../fnrep/README.md)'s creation resolver is the one producer of its unit
at each decided signature.

## Prevents by construction

A function value created in one instance being called through a unit of another instance, or
through a unit at a signature its class does not call it at.

## Interface

- **Creation:** under a header, `compiler/ir_build.vl:cloValueFeOf` builds the read where its own
  and destination types are open, instead of declining as `"open function value"`: an `RMakeClo`
  whose `mcFn` is the declaration's template slot, recorded by the walk as a family creation
  (`crFamily`). Its env layout is the creator frame's. The decision keys its site on the
  declaration, `mcAt` and the creator's unit (`crUnit`), never on `crSlot`, and the bundle record
  is keyed on that site at both `fnrepBundleSet` and `fnrepBundleAt`.
- **Producer:** `compiler/ir_fnrep.vl:creationUnitAt`, reading the member rule
  `compiler/inst_ty.vl:instFamilySlot`. A value read under a header has no single key when its
  class is called at several signatures, so its slot waits for the class's decided signatures. A
  family's unit at signature `s` is the one key in the creator's kids of the declaration (`ekKids` at `elabParentFor(decl, from)`, with
  `from = elabKeyAtPos(crUnit)`, -1 at the root) whose signature is `s` under `tySameSealed`.
  `elabKidsAt`'s every-kid fallback is not read. No reader outside the decision names a family
  member's slot. For a family creation, every read in the decision that names `crSlot` (site,
  foreign-unit check, own type and built-unit check, signature key, arm unit, bundle record key)
  reads the declaration or `creationUnitAt(c, s)` at the signature in question, and the capture
  check compares against the creator's frame; `crSlot` is read only for other creations.
- **Identity:** a key is named by its full entries (signature, called members, allocations,
  storage). Keys that bind alike (`compiler/emit_elab.vl:elabOwnBindsAlike`) are folded where they
  are minted, so one signature names at most one kid. Zero or two kids at a decided signature is an
  internal compiler error at the decision, never -1 and never mono's slot.
- **Builder:** the composition's class demands (`compiler/arrow_compose.vl:acClassDemands`, through
  `compiler/emit_elab.vl:elabClassDemandsEnqueue`) demand (declaration, creator key, signature) for
  every family member at each call signature of its class, enqueued under
  `elabParentFor(decl, from)`, before the elaboration round that reads it.
  `compiler/inst_sig_demand.vl:instSigDemands` gives each such key its unit.
- **Readers:** a Direct or Closure class reads the producer at its signature, a Bundle class once
  per component signature, a Tag arm at its arm's signature. Lowering
  (`compiler/ir_lower.vl`'s `RMakeClo` arm: `closureIdsOf`, `fnrepBundleAt` at the site), the call
  graph's edges and the verifier read the resolved units, not `mcFn`.

## How it would be built

1. `instFamilySlotFrom` gives the member rule, read by `instHeaderValueSlot` and by
   `compiler/ir_build.vl:bundleRecBuild` among the kids of the instance building the body, from its
   header or its slot's key, the root's for a root family; a family with no member at the
   signature declines there. The family path in
   `creationUnitAt` then reads the same rule and replaces its first resolution (`instOf` at frame -1 and the
   root first-key fallback of `keyedUnitOf`) for a family creation, not only its refusal branch.
   The class demands cover a family's signatures under its creator, which closes fnrep's gap of a
   key under an instance other than the lambda's direct encloser's.
2. `cloValueFeOf` records the family; `compiler/inst_ty.vl:instHeaderValueSlot` answers only for a
   declaration with one instance under the creator, so its multi-member answer and its open-read
   branch (`instFamilySlot` at signature -1) leave the header path.
3. A family is fnrep's Bundle or Closure member, so the elaboration's bundle record
   (`compiler/emit_elab.vl:bundleRecordTyOf`, read by `compiler/ir_build.vl:bundleRecBuild`) goes
   with it, the bundle half of FNREP R2. Mono pins a bundle parameter at the record the
   elaboration delivers (`compiler/emit_mono.vl:monoElabBundlePin`), whose members the demands
   build (`compiler/inst_sig_demand.vl:instSigDemands`): a named declaration at each bundle
   signature, and a nested one in its encloser's frame. A copy of the declaration that resolves to
   no one key serves none and is pruned (`compiler/emit_mono.vl:monoPruneTemplates`).
4. Deleted in the same change: the destination-type stand-in in
   `compiler/inst_ty.vl:instHeaderValueSlot`, and `instFamilySlot`'s readers outside the decision.
   The `monoCadRowFe` rows stay while `monoTokenFe` and a lambda dispatch arm
   (`compiler/emit_mono.vl:monoArmRowFe`) read them.

Done when `scripts/inst-header-census.vl`'s "open function value" and "bundle argument closure"
bins are empty for declared generics and hole functions, and stay empty as each deletion lands.

## Open questions

- A family whose class has no call signature (an uncalled hole lambda stored in a record or
  returned): which unit a Closure's table entry names.
- A family that escapes its creator (returned, then called by the caller at a signature the
  creator never reaches): whether the caller's call demands the instance under the creator's key,
  and whether a hole maker's `$fnsig` table is then a Bundle class.
- Whether `mapFilterRhs` and `tagSetCloKey`, which pass no destination, become family readers.
- Whether a family at the root (`from` -1) folds in, retiring `elabSoleHoleKeys`, or the root keeps
  mono's slot until INST I3.
- Whether this is a mechanism of its own or fnrep's R2 bundle half: its producer, builder and
  readers all live in fnrep, so on acceptance it may fold into the fnrep page instead of a level-1
  page of its own.
- Whether `instHeaderCalleeSlot` and `instHeaderMemberSlot`, which read the key alone, move to
  family resolution.
