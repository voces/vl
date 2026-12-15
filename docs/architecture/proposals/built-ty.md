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
- **Where the build is held:** a node built at its destination is marked `nodeBuiltAtDst`, and its
  type is kept in `compiler/check_core_state.vl:nodeBuiltTy`, which only the producer writes; a
  later check round may re-derive the node's own type, so readers ask
  `compiler/check_core_state.vl:adoptedTyAt` (or `nodeStampTy`), which read the table first.
  `compiler/check_core_state.vl:nodeBuiltCommit` writes each build to its node type once, after
  the last round, so a reader of the node type after the check reads the build. A node built at
  one type and then at another is an internal error at the producer.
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

- During the check, a reader of a built node's own type (`nodeTyOf`, `nodeTyIxOf`) reads it only
  where no later round re-derived it; such readers move to `adoptedTyAt` as each is found
  (`compiler/check_fn_tag.vl:ftDecideByRule`'s closed read and `compiler/emit_mono.vl:monoRetFnListTy`
  read the build).
- The producer also writes the node type during the rounds, because readers within a round take a
  built node's type from it; deferring that write to the commit alone waits on those readers
  moving to the table.
- A record literal outside the function-slot gates keeps its rep stamp; it moves to the table
  with the producer's literal rule.

## Open questions

- Whether instances are keyed by the adopted type before this lands, or this lands first and the
  instance key follows.
- Whether a comparison between two fresh literals adopts a fixed default or refuses.
