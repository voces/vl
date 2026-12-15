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
  type, or itself built there (a literal, or a call whose result is). One predicate states it,
  `compiler/check_fit_rules.vl:objLitBuiltAtDst`, so a part that gains adoption flips the literal
  with it (coordinator ruling, 2026-12-15).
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
It is built once INST keys instances by the adopted type. It deletes
`compiler/check_core_state.vl:nodeRepTyIxOf` and the rep-stamp family,
`compiler/ir_build.vl:rowlessRecordRep` with the noted-row and storage-row pair, and
`compiler/check_fit_rules.vl:recordRepTyAdopt`'s side table. The verifier then checks every IR move
against the destination row's layout (today `compiler/ir_verify.vl:varRowsWhy` checks one join and
one copy); a disagreement is an internal error at the building function.

## Gaps

- A record literal in a generic or hole body, or reaching such a function's argument, keeps its
  stamp beside its type (`compiler/check_fit_rules.vl:builtOutsideOpenBody`,
  `builtIntoOpenParam`): its instances adopt it apart, so it waits on INST keying instances by
  the adopted type.
- `compiler/check_core_state.vl:adoptedTyAt` answers a node no delivery built at its
  destination by its stamp; the fallback goes when the stamp's last writer moves.
- The emitter's join test (`compiler/emit_join_records.vl:initJoinsWiderRecord`,
  `fnRetJoinsWiderRecord`) compares a leaf's own type (`nodeOwnTyOf`) with the join's checked
  type, and a leaf built at its destination drops out of it: a leaf built at a record other than
  the join's row is not compared. It reads built types on both sides once the join's built type
  is a node type too.

## Open questions

- Whether instances are keyed by the adopted type before this lands, or this lands first and the
  instance key follows.
- Whether a comparison between two fresh literals adopts a fixed default or refuses.
