# #14066 (CORE-7c: faster list reads and stores, map walks) at 8cc1bdd2, read inside batch 11 (#14068 at 53065201)

**Verdict: OK to merge.** No wrong answer, no invalid module, nothing newly accepted.

## What was run

- 15 hand programs at the places its author names (`tools/late-reviews/14066/l1.vl` to `l15.vl`): a store whose value
  reads, pushes to, pops from or replaces the same list; a store whose index is a call that changes the list; two
  lists in one loop written through each other; `u8[]` and `(i32 | null)[]` elements; `+=` on an element with a call
  on the right; a map changed (set, delete, clear) while it is walked; nested walks of one map. New core plain, new
  core `-O` and today's compiler: 14 give the same output three ways. `l11.vl` (`==` between two maps) runs on the
  core and is refused by today's compiler; batch 10 does the same, and `scripts/both-cores/known.txt` has it (E3.1).
- The repo's 14,406 single-file programs, batch 11 against batch 10 (same base): none lost, 18 newly right (17 by
  their `@log` lines, 1 by today's output), 88 refusals in other words. The 88 are type names in messages (#14061),
  the record-construction errors of #14063, and one error case
  (`generics/error-held-record-join-forms-at-pin.vl`) whose type error now reads "not built yet: a value of several
  types"; it is an error case, so nothing is accepted that should not be.
- The diff, read: the fast paths are taken only where `irLCalm` holds for index and value (no effect, nothing that
  waits on the stack), and the map walk reads the entry at the raw index with the same arithmetic as before.

## Notes, none blocking

- None for #14066 itself.
