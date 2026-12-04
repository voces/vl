# Representation (`rep`)

[Architecture](../README.md) › `rep`

**Status:** partial

**Invariant.** Representation is decided from the rep alone: a rep names the heap its value is
held at, so one function over an exhaustive `RepNode` match gives every value's wasm valtype, and
the verifier checks every move and every declared slot against it.

## How it works

A rep is how a value of a checked instance type is laid out in wasm. It is decided once per type
and read everywhere a value is built, moved or declared.

1. **The rep tree.** `RepNode` (`emit_rep.vl`) is the closed set: a primitive, an atom, a list, a
   map, a box, a closure, a record, a nullable, no value (`never` and `void`), a raw helper heap,
   and `RUnsup` for a type with no rep. `repNodeOfTy` builds a type's node on first ask, recursively
   over its parts, with a per-type cycle breaker, and hash-conses it, so one structure is one id.
   The tree is rebuilt per epoch, and a node id is never kept across a rebuild.
2. **The key is the type.** A post-monomorphization arena index already names the instance's
   types, so the rep's key is the type alone. A name or a node reaches a rep only by first
   resolving to its type (`repAt` in `ir_rep.vl`, through the instance reader). The legacy
   descriptor `repOfTy` is a projection of the tree (kind, null discipline, slot, signature token,
   list element) for readers that still speak `VKind`.
3. **The IR holds rep ids.** Each IR variable's rep is decided at its definition and never
   changes; a change of rep is an explicit `RCoerce` into a new variable. Function-value storage
   is decided by its own mechanism ([fnrep](../fnrep/README.md)) and enters here as the slot's rep.
4. **Rep to valtype, today.** The valtype is not yet one function of the rep. Scalars map through
   `valtypeOf`. A reference rep that legacy keys (a closure, a ref-element list, a nullable
   reference) maps through `refRepValtype`, which asks the `VKind` ladder `fbValtype` with a slot.
   The lowering then picks a valtype per temporary through its own arms (`repLocalValtype`,
   `tempRepValtype` and siblings). A record or box rep does not name its heap: rows on different
   heaps can share one rep, so a record variable names its heap through its struct row
   (`irVarRow`, `irVarHeapOf`), not through the rep.
5. **The verifier.** Before verification the builder notes, per unit, the valtype of every rep
   pair the verifier compares (`irNoteVerifyFacts`), so the verifier asks the emitter nothing.
   `irVerify` then checks closed reps, rep agreement on every definition and assignment (reference
   valtypes by `valtypeFits`, heap subtyping included), types against reps, and that a record
   variable's rep is its row's and lives on its row's heap. A unit that breaks a rule is an
   internal compiler error at that unit (`verifyIce`), never a fallback.

The target closes step 4: the rep carries its heap, one exhaustive function maps every
`RepNode` to its valtype, the lowering declares every slot and temporary from it, and the
verifier compares each move and each declared slot against that one answer.

## Interface

- **Producers** (write the fact): `compiler/emit_rep.vl:repNodeOfTy` (the rep tree),
  `compiler/emit_rep.vl:repOfTy` (the legacy descriptor projected from it),
  `compiler/ir_rep.vl:repAt` (a node's rep in the function being built).
- **Readers** (consume it): `compiler/ir_lower.vl:valtypeOf` and
  `compiler/ir_verify_facts.vl:refRepValtype` (valtypes), `compiler/ir_lower.vl:repLocalValtype`
  (a declared local), `compiler/ir_verify_facts.vl:irNoteVerifyFacts` and
  `compiler/ir_verify.vl:irVerify` (the checks), `compiler/emit_bytes.vl:fbValtype` (the legacy
  `VKind` ladder).

## Entry points

- `compiler/emit_rep.vl:RepNode`: the closed set of reps.
- `compiler/emit_rep.vl:repNodeOfTy`: builds and hash-conses a type's rep node.
- `compiler/emit_rep.vl:repOfTy`: the legacy descriptor, a projection of the tree.
- `compiler/ir_rep.vl:repAt`: the rep the IR builder reads for a node.
- `compiler/ir_lower.vl:valtypeOf`: a scalar rep's valtype.
- `compiler/ir_verify_facts.vl:refRepValtype`: a reference rep's valtype, as legacy writes it.
- `compiler/ir_verify.vl:irVerify`: checks reps and their agreement on every unit.

## How it is checked

- `compiler/ir_verify.vl:irVerify` (rules on closed reps, rep agreement and types against reps),
  run on every unit after its last IR pass; `compiler/ir_build.vl:verifyIce` turns a break into an
  internal error at the unit.
- `scripts/rep-fuzz-check.sh` (a gate row): rep-composition fuzz, with only loud refusals
  baselineable.
- `scripts/rep-classifier-census.vl` measures the legacy classifiers that still answer beside the
  tree; it is an instrument, not a gate.
- Not checked mechanically yet: that a variable's declared slot valtype equals its rep's valtype.

## Prevents by construction

A value written at one valtype and declared or read at another, which surfaces as an invalid
module or a silent re-read on the way.

## Status and gaps

Partial: the rep tree is the one producer for the IR, but a rep does not name its heap and several
paths still turn a value into a valtype.

- A record or box rep does not name its heap; the struct row beside it does.
- The lowering chooses a valtype per temporary through several arms rather than one function of
  the rep.
- A declared slot's valtype is not compared with its variable's rep valtype; the lowering converts
  or re-reads on the way.
- The verifier compares valtypes only for the rep pairs the builder noted, not for every move.
- A built-at type stamped beside a node's checked type is a second producer of the type a rep is
  taken from.
- Legacy rep classifiers in `emit_*.vl` and `wasmEmit.vl` (`VKind` ladders, name- and
  frame-keyed predicates) still answer for many sites, and the IR builder asks them.

## Detail

Planned level-2 topics (pages arrive when the matching docs/internals pages move here):
- rep-nodes: from `docs/internals/rep-descriptor-campaign.md`
- classifiers-legacy: from `docs/internals/per-rep-ladder-audit.md` and `docs/internals/registry-by-type-id.md`
