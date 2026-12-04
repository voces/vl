# One built type, one conversion relation (`built-ty`)

[Architecture](../README.md) › [Proposals](README.md) › `built-ty`

**Status:** planned

**Invariant.** Every delivery's conversion is `irConvert(repOf(builtTy(src)), repOf(placeTy(dst)))`,
a function of two types.

## How it works

A value's built type (the type a value-producing node is built at, which the delivery relation
adopts) is a fact distinct from the node's checked type until instances are keyed by the adopted
type.

- **The fact.** `builtTy(node, inst)`: the type a value-producing node is built at. It is the
  node's type, not a stamp beside it.
- **Who decides.** The check's delivery relation, where fresh-literal adoption is already ruled:
  a fresh binding is built at the one destination type its uses name. The relation writes the
  adopted type as the node's type, so there is no second column to consult.
- **Who reads.** `repOf(builtTy)` is the only rep producer for a value. A delivery (binding,
  argument, return, field or element store, join arm) converts from the source's built rep to
  the destination place's rep through the one structural converter. Neither side of the
  conversion is read from a stamp, a noted row or a storage row.
- **Comparison operands.** `==` and `!=` are a symmetric delivery position in the same relation.
  A fresh-literal operand adopts the other operand's type exactly as a binding would, so the two
  operands reach the compare at one rep.
- **The verifier owns the relation.** Every IR move is checked against the destination row's
  layout. A disagreement is an internal error at the building function, never an invalid module.

The rep half (what `repOf` returns for a type, and what a conversion between two reps emits) is
[`rep`](../rep/README.md).

## Interface

- **Producers** (write the fact): the check's delivery relation, at each adoption site.
- **Readers** (consume it): the rep producer, every IR delivery site through the converter, and
  the IR verifier's move rule.

## Entry points

Today's code this reads or replaces:

- `compiler/check_rec_fresh.vl:bindDestAnnots`: the ruled fresh-literal adoption; becomes the producer.
- `compiler/ir_build.vl:irConvert`: the one structural converter every delivery calls.
- `compiler/emit_rep.vl:repOfTy`: the type-to-rep function the relation calls on both sides.
- `compiler/check_core_state.vl:nodeRepTyIxOf`: the destination stamp beside the type; replaced.
- `compiler/check_fit_rules.vl:recordRepTyAdopt`: the record adoption side table; replaced.
- `compiler/ir_build.vl:rowlessRecordRep`: a record rep chosen without a row; replaced.
- `compiler/ir_verify.vl:varRowsWhy`: today's check of a variable against its noted row.

## Replaces

- `compiler/check_core_state.vl:nodeRepTyIx` and `compiler/check_core_state.vl:nodeRepTyIxOf`,
  with the rest of the rep-stamp family.
- `compiler/ir_build.vl:rowlessRecordRep`, and the noted-row and storage-row pair.
- `compiler/check_fit_rules.vl:recordRepTyAdopt`'s side table.

## How it is checked

Partly: `compiler/ir_verify.vl:irVerify` checks one join and one copy against the destination
row today (`compiler/ir_verify.vl:varRowsWhy`). When built, every IR move is checked against the
destination row's layout.

## Prevents by construction

Two writers disagreeing on the type a value was built at, so a delivery converts from the wrong
rep or not at all.

## Open questions

- Whether instances are keyed by the adopted type before this lands, or this lands first and
  the instance key follows (see the instance mechanism).
- Whether a comparison between two fresh literals adopts a fixed default or refuses.

## Status and gaps

planned: today a value has a checked type, a stamped destination type and a storage row, each
from a different writer.

- Delivery positions that read a stamp rather than the node's type.
- Records adopted at a destination whose row the IR does not note.
- Comparison operands typed independently, so a literal operand is built at its own default.

## Detail

Planned level-2 topics (pages arrive when the matching docs/internals pages move here):
- Per-instance rep stamps: from `docs/internals/per-instance-rep-stamps-2026-11.md`
- One layout per delivered key: from `docs/internals/one-layout-delivered-key-2026-11-29.md`
