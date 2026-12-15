# One built type, one conversion relation (`built-ty`)

[Architecture](../README.md) › [Proposals](README.md) › `built-ty`

**Status:** planned

**Invariant.** Every delivery's conversion is `irConvert(repOf(builtTy(src)), repOf(placeTy(dst)))`,
a function of two types, and between two union types, which share one box rep, it reads the type
pair itself ([union-arms](../union-arms/README.md)).

## Prevents by construction

Two writers disagreeing on the type a value was built at, so a delivery converts from the wrong rep.

## Interface

- **Producer:** [`assign`](assign.md)'s `deliver` verdict `adopt`: a fresh binding is built at
  the one destination type its uses name, written as the node's type, not a stamp beside it. A
  `null` keeps type `null` as its built type and takes only its rep from the destination, because
  lowering needs the type to know the value is a null; a null's type and rep differ by design.
  A literal is built at its destination iff each of its parts is: a part already of its field's
  type, or itself built there (a literal, a call whose result is, or a read of a binding built
  there). Where the rule fails the literal keeps its own type, and the delivery converts from it.
- **When it is written:** an adoption is held in a pending table while the check's rounds run,
  and a pending-adoption reader answers from that table during them; it is committed to the
  node's type once, at the end of the check, before INST keys instances, and every later reader
  reads the node type. Why: inference and adoption would both write the node type during the
  check; each round re-derives types from its literals' node types, so a write mid-check feeds
  back into inference. In `type V = {kind: "g", k: i32} | {kind: "h"}; const vs: V[] =
  [{kind: "h"}, {kind: "g", k: 1}]`, one round's write of `{kind: "h"}` on the first element
  makes the next round join the elements to `{kind: string}` and adopt the second there, dropping
  `k`. The pending table makes adoption's write happen once, after inference stops reading.
- **Comparison operands:** `==` and `!=` are a symmetric delivery position; a fresh-literal operand
  adopts the other operand's type, so both reach the compare at one rep.
- **Readers:** the rep producer (`compiler/emit_rep.vl:repOfTy`), every IR delivery through
  `compiler/ir_build.vl:irConvert`, and the verifier's move rule. The rep half is
  [`rep`](../rep/README.md). Every delivery site converts through the one structural converter,
  `irConvert`, because the argument, return and tail coercions are one conversion recursing through
  containers (closure openness, element widening, record row, nullable or box wrapping); built per
  site they would be copies of one walk.

## How it would be built

A value's built type (the type a value-producing node is built at, which the delivery relation adopts) is a fact distinct from the node's checked type until instances are keyed by the adopted type.
Until then, a container FNREP's decision moves has its built type written once, to the
decided-node table, as `containerWithSlot` of the type it was built at, and the frame-aware readers
(`litRepTyAt`, `nodeRepTyAt`) read that entry ahead of any stamp.
It is built once INST keys instances by the adopted type. It deletes
`compiler/check_core_state.vl:nodeRepTyIxOf` and the rep-stamp family,
`compiler/ir_build.vl:rowlessRecordRep` with the noted-row and storage-row pair, and
`compiler/check_fit_rules.vl:recordRepTyAdopt`'s side table becomes the pending table, the only store of an adoption until the commit after the last round; the rep stamps beside it are deleted. The verifier then checks every IR move
against the destination row's layout (today `compiler/ir_verify.vl:varRowsWhy` checks one join and
one copy); a disagreement is an internal error at the building function.

## Open questions

- Whether instances are keyed by the adopted type before this lands, or this lands first and the
  instance key follows.
- Whether a comparison between two fresh literals adopts a fixed default or refuses.
