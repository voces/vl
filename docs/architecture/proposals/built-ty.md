# One built type, one conversion relation (`built-ty`)

[Architecture](../README.md) › [Proposals](README.md) › `built-ty`

**Status:** partial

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
  A call whose callee hands back only list literals is built where it is delivered
  (`compiler/check_fit_rules.vl:callBuildsRetLits`, from `ctxTyStamp`), and so are those literals.
- **List copy:** a list delivered into a list of another element is recorded at its node by the
  template's check (`compiler/check_fit_rules.vl:copyAtLeaf`, `listCopyTyIx`) with the place type.
  A source whose type is open records every `readonly` place, the one list type that admits
  another element (a mutable list admits only its exact element, so it never needs a copy); each
  instance reads the place under its key (`compiler/emit_plan_coerce.vl:listCopyArmAt`) and, where
  its built list stores the place's element, owes nothing
  (`compiler/wasmEmit.vl:listCopyOwesNothing`).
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
decided-node table, as `containerWithSlot` of the type it was built at, and the literal builder
(`litRepTyAt`) reads that entry ahead of any stamp; a read's rep (`nodeRepTyAt`) does not, since a
narrowed read's decided entry is its binding's storage.
Every other reader of a built type asks one reader, `compiler/check_core_state.vl:adoptedTyAt(ix, k)`:
the type node `ix` is built at in the instance at key `k` (-1 the template), with every answer
already read under `k`, so no caller applies the instance substitution again; the readers still on
`nodeRepTyIxOf` move to it before the stamp is deleted.
The built type is one fact once INST keys instances by the adopted type. It deletes
`compiler/check_core_state.vl:nodeRepTyIxOf` and the rep-stamp family,
`compiler/ir_build.vl:rowlessRecordRep` with the noted-row and storage-row pair, and
`compiler/check_fit_rules.vl:recordRepTyAdopt`'s side table. The verifier then checks every IR move
against the destination row's layout (today `compiler/ir_verify.vl:varRowsWhy` checks one join and
one copy); a disagreement is an internal error at the building function.

## Gaps

- The build is held twice until the round readers move: the producer writes it to
  `compiler/check_core_state.vl:nodeBuiltTy` and to the node type, and a later round may re-derive
  the node type, so readers during the check ask `adoptedTyAt` or `nodeBuiltTyOr`, which read the
  table first; `nodeBuiltCommit` writes each build back to the node type at the end of the check.
  A node built at two types is an internal error at the producer. The step that retires the table
  is the node-type writer refusing to overwrite a built node with another type, which makes every
  round agree and deletes the commit.
- A record literal outside the function-slot gates keeps its rep stamp; it moves to the table
  with the producer's literal rule.

## Open questions

- Whether instances are keyed by the adopted type before this lands, or this lands first and the
  instance key follows.
- Whether a comparison between two fresh literals adopts a fixed default or refuses.
