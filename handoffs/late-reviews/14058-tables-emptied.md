# #14058 (C159 part 2): what only the check reads is emptied when emission begins (b897fd1dd2 on master f36f9fc6)

**Verdict (14:35Z, 12-25): OK to merge.** Today's compiler writes the same bytes with and without it for everything I could build. Read by the second reviewer on Fable 5.2.

Built b897fd1d (k14) and its base (j5). Scripts: tools/late-reviews/14058/.

## What was run
- **Every single-file repo program,** plain and `-O`, with both compilers (bytes14.sh): 23,079 builds byte-equal, 5,705 refused by both with the same text. The 28 whose text differs are the 14 known crash cases, which print addresses.
- **The 285 repo folders of several files,** plain and `-O` (dirs14.sh): 172 build byte-equal both ways, 113 are refused by both with the same text.
- **The compiler built by itself:** `compiler/entry_tooling.vl` of this tree built by j5 and by k14 gives the same 9,247,293 bytes.
- **`vl test`** on three test files: same results.
- **Readers of the emptied tables.** `PS`, `sbEscaped`, `sbCloDelivered` and `sbStoredParams` are read only inside `psBuild` and `setBindBuild` and what those call, and both empty the tables first, so a check that runs again (the second compile for `-O`) builds them anew. `fnTagDecide` calls `setBindTrySets`, which builds before it reads. Nothing in the emitter imports either module.
- **The three tables that became maps** (`siteFrom`, `exitFirstAt`, the row column of `elabNodeTys`): each reader asks the same question of the map as of the column; `exitFirstAt.length > 0` still means "any entry".
- **`VL_TOUCH_SET=1`** on `build`, `run`, `check`, `check --codegen`, plain and `-O`: a build now prints one line that says the sets are dropped and to ask `vl check --codegen`, which prints them as before. That is better than master: there a build prints the sets after they were emptied, and 11 of 96 sampled repo programs print sets with names missing (`mk read  write` where the check prints `write k`).

Nothing found.
