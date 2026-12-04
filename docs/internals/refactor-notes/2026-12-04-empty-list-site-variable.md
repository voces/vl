# The empty list's element variable at a join (L2 S3/S4, PR1) — 2026-12-04

**What changed.** The join of an unwritten `[]` with a fixed `K[]` was pinned at the join (D2209's
`constrainEmpty` pair in `joinTysAcc`). So a test of an unwritten value answered by its sibling's
element (D18437–D18441). The emitter then tried to undo the pin with a reachability walk of its own
(`lwo*`), plus a checker walk over returns (`lro*`). Both are deleted. Design ruling: DECISIONS.md,
"An empty list joined with a fixed one" (coordinator, 2026-12-04).

**The mechanism** (`compiler/check_open_join.vl`):

1. **Join row J.** `openListJoin` makes a fresh, un-interned list row J when a writable open list
   meets a fixed `K[]`. J's element is a hole solved to `K`, so every reader sees `K[]` and the
   representation is `K`'s. J records the open rows it joined (its members). A J that joins again
   passes its members on.
2. **One settle, at the end of check.** `settleOpenJoins` (check_program.vl) runs before
   `flushUninferred`, over the nodes of each J's type. The nodes are collected in the existing
   post-check arena loop. `covarRowWriteState` (check_covar_write.vl) reads each node's consumer from
   the write scan's index:
   * A write is a mutating method (`cwMutatesList`) or an index that is an assignment's left side.
     Both `=` and compound assignment count.
   * A place that keeps the value at J reads it: an arm, tail, return, field or element, a store into
     a list or map of J, or an assignment's discarded value.
   * A binding or parameter of another type asks its covariant closure (`covarValueWriteState`).
   * A binding typed J walks every use, a narrowed use included.
   * Anything unmodelled is unknown, and unknown pins. That is master's answer.
3. **Death of J.** A written J pins its members to `K`. An unwritten J solves them to `K` too, and
   records two things: their rows carry the open mark (`openJoinTagRow`, read by `arrLitMarkOf`),
   and its `is` tests (noted in `isRule`) read the mark (`listIsOpenOnly`, lowered by
   `neverOpenPlanOf` and `emitListOpenTest`). Emit and the IR see no new type kind.

**Shared change.** `cwUseAccounted` counts an `is` operand as accounted: the test narrows the same
binding and hands no handle on.

**Proof.** `join-open-member-write-positions.matrix.vl` grades 12 write spellings and the built-in
delivery positions over `either(true, [], [1])`. Each cell prints the `is` answer before the write.
The result is 72 of 72 RUNS, against 65 on master. Hand witnesses vs the oracle: 59 of 68, master 47,
0 right→wrong.

**What stays open.** A packed `u8[]` has no capacity word to carry the mark (D18434). One binding
that takes two literals is answered per binding, not per value (x39/n2). `lwf*` and
`settleListIsPins` remain for PR2.
