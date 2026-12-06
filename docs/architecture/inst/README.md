# Instance types (`inst`)

[Architecture](../README.md) › `inst`

**Status:** partial

**Invariant.** A node's type at an instance is `subst(templateTy(node), inst.args)`, and an
instance key is the solved `TyId` vector.

## How it works

A generic function (declared `<T>`, or un-annotated, whose holes are solved per call) is compiled
once per **instance**: one wasm function per distinct binding of its type parameters. Two facts
define an instance.

- **The key.** The binding the checker solved at the call: a vector of `TyId`s, one per type
  parameter, in canonical order. Two calls with one solved vector share one instance; nothing but
  the types enters the key. A template holding a per-instance pick keys instances by its pins'
  checker types, because two same-shape records from different modules can carry different
  type-bound members.
- **A copy that binds nothing.** A declaration with no type parameter and every parameter
  annotated, up its enclosing chain (`compiler/emit_elab.vl:elabBindsNothing`), has one typing:
  its root instance, the empty binding, whose types are the column's, so it is keyed with no
  re-check (`compiler/emit_elab.vl:elabDemandFrom`). Mono copies it only at another storage of an
  argument; every copy is keyed at that root instance and reads its argument storage from mono's
  clone (`compiler/inst_ty.vl:instParamPinsOf`), not from its key.
- **The node types.** The template is checked once. Every node's type at an instance is its
  template type under the key's substitution. Nothing re-checks the body per instance, so a reader
  that asks the template and a reader that asks an instance cannot disagree, and narrowing in an
  instance is the template's narrowing under the substitution.

The data flow: the checker records each template node's type (the per-node column) and each
call's solved vector. The emitter enumerates instances as `(declaration, TyId[])`, the IR builder
builds each from the template under its substitution, and every typed read in emission goes
through one reader that applies it.

## Interface

- **Producers** (write the fact):
  - `compiler/check_node_tys.vl:nodeTyIxOf`: the template column.
  - `compiler/emit_elab.vl:elabRun`: enumerates instance keys.
  - `compiler/emit_elab.vl:elabDemandFrom`: the root instance a copy that binds nothing is keyed
    at, minted at mono's demand where no root walk keyed a call to it.
- **Readers** (consume it):
  - `compiler/inst_ty.vl:tyAt` and `compiler/inst_ty.vl:tyAtIn`: the one reader, with and without
    a mono frame.
  - `compiler/emit_elab.vl:elabKeyStrFor`: the key a declaration would be instanced at for a
    binding.

## Entry points

- `compiler/inst_ty.vl:tyAt`: a node's type at an instance, with no frame.
- `compiler/inst_ty.vl:tyAtIn`: a node's type in a mono frame of an instance.
- `compiler/emit_elab.vl:elabKeyStrFor`: the elaboration's canonical instance key.
- `compiler/inst_shadow.vl:setInstShadow`: arms the substitution build's shadow (tooling builds).

## How it is checked

- `scripts/arch-ratchets.vl` counts reads of each type producer (the column, the elaboration's
  typing readers, mono's re-check) against the change's measured base (`scripts/arch-ratchets-check.sh`); each
  may only fall.
- `tests/vl/inst_keys.test.vl` and `tests/vl/instance_split_pin.test.vl` pin how instance keys
  split and merge; `tests/vl/inst_ty_census_frame.test.vl` pins that a frame read answers at its
  own instance; `tests/vl-heavy/inst_shadow_batch.test.vl` pins the substitution shadow's
  independence from the previous compile.

## Prevents by construction

A reader of a node's type at an instance getting the template's open type, another instance's
type, or a join over every instance.

## Status and gaps

Partial: one reader exists, but it does not yet answer from substitution alone.
- Legacy: the elaboration re-checks each instance's body and the reader prefers its record
  (`compiler/emit_elab.vl:elabNodeTyAt`, `compiler/emit_elab.vl:elabNodeTy`, picked by
  `compiler/inst_src.vl:instSrcOf`); removed by INST I3.
- Legacy: mono clones and re-checks each instance and re-runs collect passes over what it minted,
  and the IR builder builds from the clone (`compiler/emit_mono.vl:monomorphize`); removed by INST I2
  for declared generics and INST I3 for hole functions.
- Legacy: which instance a column read answers depends on a frame its caller set in global state
  (`compiler/check_node_tys.vl:nodeTyInstEnter`); removed by INST I1. While it exists, a header
  reads a callee's parameters in that callee's frame only where the callee is keyed apart from
  the header (`compiler/inst_ty.vl:instKeyedApart`); a callee under the header's key, such as a
  lambda in its template, reads at the header's frame, where the nodes they share are recorded. And
  other reads of another slot's node from a header still follow the header's frame: the callee's
  result (`resultTy`), a closure instance's rep (`instanceClosureRep`), a captured call
  (`capturedCallRhs`) and a thunk's parameters (`paramFrameTy`). `compiler/emit_capture_frames.vl:scopeTyAt`
  cannot simply read at the frame it is handed, because some readers hand it another node than
  the frame they rely on.
- The instance key carries storage and delivered-rep entries beside the solved types, so storage
  can split or merge instances. A union-member copy is keyed by a `$rep.<i>` entry at its member
  (`compiler/emit_elab.vl:elabStorageEntries`, from `compiler/check_union_inst.vl:unionInstNote`'s
  per-argument note); its re-check decides tests of that parameter as it does a type variable's.
- Legacy: `compiler/check_union_inst.vl:unionPinReadTy` types the reads of a union-member copy
  that has no key (one under a keyless walk); removed when those walks are keyed.
- A copy of a declaration that binds nothing but has a parameter typed from context (a lambda
  typed at its call) has no key, because its root typing is not its one typing; its slot builds
  the clone.
- The root instance of a copy that binds nothing is minted late, at mono's demand, not by
  `elabRun`: which declarations mono copies is decided by pins it reads under the instance being
  walked (`compiler/emit_mono.vl:monoMakeInstanceGo`), which `elabRun` cannot see. Lifting that
  decision into one predicate both read is owed.
- An unwritten empty list has no "none yet" element type, so a key cannot tell a defaulted type
  parameter from one bound by such a list, and `is K[]` on it is decided per instance.
- The invariant (instance type equals substituted template type) is not checked mechanically; the
  substitution shadow reports where it fails.

## Detail

Planned level-2 topics (pages arrive when the matching docs/internals pages move here):
- instance-keys: from `docs/internals/per-instance-identity-2026-11.md`, `docs/internals/nested-per-encloser-2026-11.md`
- elaboration: from `docs/internals/per-instance-result-design.md`
- mono-clone (legacy): from `docs/internals/monomorphization-design.md`
