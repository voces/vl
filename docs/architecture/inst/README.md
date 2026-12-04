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
  the types enters the key.
- **The node types.** The template is checked once. Every node's type at an instance is its
  template type under the key's substitution. Nothing re-checks the body per instance, so a reader
  that asks the template and a reader that asks an instance cannot disagree, and narrowing in an
  instance is the template's narrowing under the substitution.

The target data flow: the checker records each template node's type (the per-node column) and
each call's solved vector. The emitter enumerates instances as `(declaration, TyId[])`, the IR
builder builds each from the template under its substitution, and every typed read in emission
goes through one reader that applies it.

**Today.** One reader exists, and every frame read goes through it, but it still chooses among
three producers of a node's instance type:

1. **The template's check**: the per-node column, read through a frame that a caller switches by
   setting global state (`nodeTyInstEnter`).
2. **The elaboration**: it enumerates instances by a canonical key over the call's bindings,
   re-checks each instance's body, and records the node types that re-check produced.
3. **Mono's clone**: it clones the template's AST per instance and re-checks the clone under its
   own quiet depth; collect passes then re-run over what the clone minted.

The reader answers from the elaboration's closed record first, then the elaboration's derivation
from the template, then the column. A report-only shadow builds each instance again from a header
over its template under the substitution and compares the result with the clone's build. Mono
keeps its own instance table beside the elaboration's keys; a second shadow computes a canonical
key beside mono's and reports where they differ.

## Interface

- **Producers** (write the fact):
  - `compiler/check_node_tys.vl:nodeTyIxOf`: the template column, under the current frame.
  - `compiler/emit_elab.vl:elabRun`: enumerates instance keys and records each instance's node
    types by re-checking its body.
  - `compiler/emit_mono.vl:monomorphize`: clones and re-checks each instance (legacy).
- **Readers** (consume it):
  - `compiler/inst_ty.vl:tyAt` and `compiler/inst_ty.vl:tyAtIn`: the one reader, with and without
    a mono frame.
  - `compiler/emit_elab.vl:elabNodeTyAt`: the elaboration's typing reader, read across emission.
  - `compiler/emit_elab.vl:elabKeyStrFor`: the key a declaration would be instanced at for a
    binding.

## Entry points

- `compiler/inst_ty.vl:tyAt`: a node's type at an instance, with no frame.
- `compiler/inst_ty.vl:tyAtIn`: a node's type in a mono frame of an instance.
- `compiler/check_node_tys.vl:nodeTyInstEnter`: switches which frame column reads answer from.
- `compiler/emit_elab.vl:elabKeyStrFor`: the elaboration's canonical instance key.
- `compiler/emit_elab.vl:elabNodeTy`: the elaboration's derivation of a node's instance type.
- `compiler/emit_mono.vl:monomorphize`: the legacy per-instance clone and re-check.
- `compiler/inst_src.vl:instSrcOf`: which instance a frame read takes its answer from.
- `compiler/inst_shadow.vl:setInstShadow`: arms the substitution build's shadow (tooling builds).

## How it is checked

- `scripts/arch-ratchets.vl` counts reads of each type producer (the column, the elaboration's
  typing readers, mono's re-check) against `scripts/arch-ratchets-baseline.txt`; each may only
  fall.
- `tests/vl/inst_keys.test.vl` and `tests/vl/instance_split_pin.test.vl` pin how instance keys
  split and merge; `tests/vl/inst_ty_census_frame.test.vl` pins that a frame read answers at its
  own instance; `tests/vl-heavy/inst_shadow_batch.test.vl` pins the substitution shadow's
  independence from the previous compile.
- The invariant itself (instance type equals substituted template type) is not checked
  mechanically yet; the shadow reports where it fails.

## Prevents by construction

A reader of a node's type at an instance getting the template's open type, another instance's
type, or a join over every instance.

## Status and gaps

Partial: one reader exists, but the elaboration's re-check and mono's clone are still producers of
a node's instance type.
- Three producers answer a node's instance type, and the reader picks among them by fallback order.
- Which instance a column read answers depends on a frame its caller set in global state.
- The instance key carries storage and delivered-rep entries beside the solved types, so storage
  can split or merge instances.
- An unwritten empty list has no "none yet" element type, so a key cannot tell a defaulted type
  parameter from one bound by such a list, and `is K[]` on it is decided per instance.
- Mono re-checks each clone and re-runs collect passes over what it minted, so typing facts exist
  that the template's check never produced.
- The IR builder builds an instance from its clone, not from the template under substitution.

## Detail

Planned level-2 topics (pages arrive when the matching docs/internals pages move here):
- instance-keys: from `docs/internals/per-instance-identity-2026-11.md`, `docs/internals/nested-per-encloser-2026-11.md`
- elaboration: from `docs/internals/per-instance-result-design.md`
- mono-clone (legacy): from `docs/internals/monomorphization-design.md`
