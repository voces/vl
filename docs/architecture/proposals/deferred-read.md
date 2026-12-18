# The deferred read (`deferred-read`)

[Architecture](../README.md) › [Proposals](README.md) › `deferred-read`

**Status:** planned. The check is one pass in source order, so a read can meet a fact the walk
has not reached: the element type of an open list a later write pins, or whether a write later in
a loop body ends the narrowing the loop's top reads. Each answer has its own record today: the
open-read protocol (`compiler/check_asg_rows.vl:oerBank`, resolved by
`compiler/check_operators.vl:resolveOpenElemReads`) for an open element, whose declarations it
refuses (`compiler/check_node_rules.vl:refuseOpenElemDecl`); and a look-ahead scan of the loop
subtree before the body is walked (`compiler/check_narrow_flow.vl:crLoopPreRetire` with
`crLoopLeavingWrite`, `crLeavingWriteIn` and `crLoopLeavingPathWrite`) for a loop's top.

**Invariant.** A read whose answer depends on a fact later in the walk is recorded with what it
assumed, not guessed and not answered by a look-ahead; the scope that decides the fact closes the
record and judges again exactly the recorded reads. Every dependent judgment is either recorded
under its read or made again with it.

## Prevents by construction

An answer that depends on which spelling the check met first (a declaration refused because its
list element is pinned only below it, a narrowing ended before a loop by a second analysis that
disagrees with the join below it), and the look-ahead scan that decides a read before the body that
decides it exists.

## Interface

- **The record** (one table, the open-read bank generalised): per deferred read, the node, the
  place or row it depends on, the fact it assumed (a type, or "open"), and the judgments recorded
  under it (an operator, a valued `if`, a store, a declaration, a binding's later readers).
- **Producers of a row:** a read of an open element (today); a declaration typed from one (new:
  the binding takes the declaration's own deferred type, and its readers are rows under it); a read
  at a loop's top of a place the loop writes (new), which assumes the entry fact.
- **Closers:** the construct that decides the fact. An open element closes at its pin, or at the
  check's end where the default applies once (`list-elem-fact` step 1b); a loop closes at
  `compiler/check_narrow_flow.vl:loopRegionClose`, whose one `narJoinPaths` already meets the
  zero-trip, back-edge, `break` and `continue` paths. A loop-top row compares its assumption with
  the join below: equal, nothing more; unequal, the recorded judgments are made again at the joined
  fact.
- **Readers of the answer:** every judge of the read, through `nodeTyIxOf`; no reader asks whether
  a row exists.

## How it would be built

1. The declaration consumer (the first prerequisite of `list-elem-fact` step 1b): a declaration
   whose initialiser is pending is a row, so `refuseOpenElemDecl` is deleted.
2. The loop-top consumer: the loop's top reads of a written place assume the entry fact and are
   rows; `crLoopPreRetire` and the subtree scans under it are deleted, except
   `crLoopLeavingPathWrite`'s one other caller (the capture check of a function value), which stays
   until that reader is a row too. A loop whose assumption holds costs nothing beyond the join it
   already pays; the scans every loop pays today go.

Cost: only recorded judgments are made again. Where a judgment is not one an operator-style
record can make again (a statement walked under the assumed narrowing, such as an `is` arm at the
loop's top), the row marks it, and a loop whose assumption fails is walked once more with the
place's fact ended at the top, the answer the look-ahead gave. That second walk is paid only by a
loop whose body writes the place in a way that leaves the narrowing, which is where the look-ahead
fires today.

Acceptance, measured on the tree before either consumer lands: the five list declarations and two
function-return rows the close-default experiment lost still run; the census cells that moved from a
check refusal to an emit refusal under it stay put; a loop-top read after a write that leaves its
narrowing answers as before; and the self-compile fuel does not rise.

## Open questions

- Whether a judgment walked under an assumption (an `is` arm, a block) can be recorded without a
  second walk. Without it the second walk above is the answer; the journal that rolls back a nested
  declaration's check (`compiler/check_fn_decl.vl:fnDeclSaveInference`) is the candidate for undoing
  the first one's diagnostics and tables.
- Whether the capture check's use of `crLoopLeavingPathWrite` can be a row in the first change.
