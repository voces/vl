# A join's tail is delivered through the join, once (`join-tail`)

[Architecture](../README.md) › [Proposals](README.md) › `join-tail`

**Status:** built for a delivery at a closed type that is no union
(`compiler/check_join_tail.vl`); a delivery at a box, an open type or a hole still stamps each node of
the flat tail, and a call under an inner join is delivered again at each enclosing join.

**Spec:** none new. The delivered value is unchanged; this is the checker's cost and the shape of
the facts it records about a join's leaves.

**Invariant.** No join's check re-walks an inner join's tail.

**Class.** No check-time fact about a join's leaves costs more than one visit per leaf per join
nesting level that changes the fact.

## Prevents by construction

Every `if` or `match` check walks its whole value tail through every inner join and writes each
leaf's facts again at its own type. A nest of depth d costs about d²/2 visits per walker, and a
walker that runs a second tail walk per spine node costs d³/6. Skipping an inner join's stamp
cannot fix this exactly, because the stamp's facts read and append to per-leaf state (the table
below).

## Relation to other pages

- **[inst](../inst/README.md)** documents the per-leaf template-delivery facts (`ctxTyStampOne`,
  `nodeBoxWrites`, `nodeCtxFrom`, `recordJoinLeafCtxTy`) and their instance fold (`instBoxIn`).
  This proposal changes what those facts are keyed by, so it is a step of `inst`'s template
  delivery; its entries move here when built.
- **[value-join](value-join.md)** owns which constructs join and what they join to. `joinTail` is
  the traversal its `joinLeavesOf` and the checker's tail enumerators flatten.

## Interface

A join's direct tail (`joinTail`) is computed once, structurally. Every fact about a join's leaves
is recorded once per join, at that join's own type, and is read through the chain of joins that
deliver the leaf. No leaf keeps its own copy of a fact a join recorded.

- **`joinTail(j)`**: `j`'s direct tail, computed when `j` is first walked and ungated: its leaves,
  its inner joins (`if`, `match`), and the other links a value passes through: an `else if` link,
  a loop's `break` values (`lpExitsOf`), a `??` left operand that folds to the left
  (`coalFoldsToLeft`), and an optional read's parts (`optReadParts`). The links between a leaf and
  its joins are structural; no gate decides them.
- **Join terms**: each join records one term per fact at its own type, under the gates today's
  stamp applies (`litPinN`, `stampsStand`, `templateMuted`, `elabCapLive`, `stampsHeld`). A link
  with no recorded term is skipped by readers. An `else if` link records its own type, which
  `numInnerJoinsStamp` delivers today.
- **Flattening**: `valueTailSplit`, `valueTailLeaves`, `tailValueLeaves`, `castTailLeaves` and
  `compiler/check_unconsumed.vl:joinLeavesOf` become readers that flatten by composing `joinTail`.
  No second traversal exists.

The per-leaf facts, each one producer:

| fact | today's merge rule across levels | read through the chain |
| --- | --- | --- |
| `nodeCtxTyIx` (destination) | last write wins | the outermost recorded write in the chain: a join's term, or the outermost join's own delivery |
| `nodeCtxFrom` (box write source) | last write wins; deleted by a non-box write | the outermost recorded write in the chain: a join's term, or the outermost join's own delivery, among box writes |
| `nodeBoxTyIx`, `nodeBoxJoin` | kept when `boxTyKeeps(old, t)` | the fold below, at the template |
| `nodeBoxWrites` (box write log) | appended, pass-major, innermost first | the fold below, per instance |
| `nodeNumPair` (`numPairStamp`) | the last wide or union-arm write wins; a later plain write keeps it, or derives it from the previous destination when none stands | the outermost wide or union-arm join's term, at the node's type when the term was recorded, so a column write that changes the type folds the node first; else the kind of the nearest destination in the chain |
| atom source (`atomSrcStamp`) | independent of the destination | written once, at the leaf's innermost join |
| `ADOPT_CALL`, `ADOPT_HOLE` terms | the last per (leaf, kind) stands | the outermost recorded write in the chain: a join's term, or the outermost join's own delivery, expanded in tail order |
| built-literal adoption (`callBuildsRetLits`) | last write wins | the outermost recorded write in the chain: a join's term, or the outermost join's own delivery |

**Box write order.** Today a leaf's `nodeBoxWrites` holds, per check pass, its own writes, then each
enclosing join's write innermost first, then the outermost delivery's (`recordCtxTy`). Passes
append in order, because the table is reset only per compile. Under this proposal, each join's term
is tagged by its pass, and an instance folds pass-major, innermost first within a pass, which
reproduces today's sequence term for term. Terms are appended per pass, not replaced: replacing
drops a pass whose outermost write names nothing, which `boxTyKeeps` keeps today.

## How it would be built

1. **`joinTail`, the terms and the chain read.** Compute `joinTail`, record each fact once per join,
   and read the table's facts through the chain. The flattening enumerators compose `joinTail`.
   Gate: the corpus oracle, `regress.vl`, and the `inst` box-fold cases.
2. **The summaries.** Move each literal walker onto a summary that does not depend on the outer
   type:
   - `valueLitState`, which replaces `vloMemo`;
   - `adoptJoinArmIn`;
   - `numInnerJoinsStamp`;
   - `numLitAdoptJoin`, `numLitJoinSpineSync` and `numLitJoinKeepsTy`.
   A summary stores the set of non-literal leaf types and the width the leaves were last adopted
   at. Adoption still writes each leaf whose width changes. A leaf's width moves at most the height
   of the numeric lattice, and an outer join skips an inner join whose leaves already sit at its
   type, so adoption is amortized linear.
3. **The guard.** Add scaling pairs for statement and value nests (`i32` and `f64`), each graded
   200 against 50.

## Open questions

- **Summary contents.** Whether one summary record (non-literal leaf types, last adopted width)
  serves every literal walker, or `valueLitState` needs its own.
