# #14081 at e24d3e1d (one linked test file, `VL_COMPILE_GC_BUDGET`, `lamRet` rows), on master 65ffadb0

**Verdict: OK to merge.**

1. **Tests.** `tests/vl/core/` has 595 tests before and after (counted in every file of both trees). The three
   moved files differ from their old text only in import paths. `linked.test.vl` imports all 27 modules of
   `tests/vl/core/linked/`, and the 13 that `linked_more.test.vl` held are among them. CI is green on the head,
   so the one build of all of them fits in a compile's memory there.
2. **`VL_COMPILE_GC_BUDGET`.** With the head's host: 200 repo programs built at a budget of 8M and at the
   default give the same bytes (the author compared `entry_tooling.vl` at two budgets). 0, 1 and 64M work;
   `9G`, `abc` and `-5` are refused with a message that names the variable and its forms. Leaving it out of
   the cache key is right as long as it stays a target and not a limit, which is how `main.rs` passes it on.
3. **`lamRet` rows.** `ckPassLam` appends a node number to a list that only `checkStatsCount` reads, under
   `VL_CHECK_COST`, and `ckPassReset` empties it once a build. Nothing in a build's output reads it, so I did
   not run the corpus for bytes either.

The one change in the core (`build_records.vl`, a lambda's result written as `Opnd`) adds no behaviour.
