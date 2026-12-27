# How the new core gets built from here (integrator, 2026-12-24 20:15Z)
Robert wants it finished faster. **Where a brief or a plan page says otherwise, this page wins.**

**Gone**
- "Starts when X merges." If you need X, branch from X's branch, today. When X changes, merge its branch into yours. Your pull request targets master; say in it what it sits on, and it merges after that.
- Clearance by function name. Take what you need. briefs/CORE-OWNERS.md says who to talk to: if you change more than a few lines of a function that another thread is rewriting, write to that thread, and the two of you settle it. The integrator isn't asked.
- Line allowances, "say so at", "stop past". An estimate that was wrong gets one sentence in the pull request.
- "Stop and tell the integrator" for anything you can decide from the spec, the plan and Robert's rulings. Decide, write the decision and its program into the plan page, go on. The rule for open choices is Robert's: the most consistent one, and if both are, the cheapest to build and run.
- Waiting for Stop 1 or Stop 2. The report at the first stop still goes to Robert, and nobody waits for it.
- A review of the design before code, for parts whose plan page was already reviewed. All of chapters 4 to 7 were.
- Twice 5,000 programs on a frozen version. Once, on the version you hand over.

**Stays**
1. No wrong answer. Random programs of tools/core-tests for your part and the required programs, compared with today's compiler, on the version you hand over. A refusal by name of something not built yet is fine; a wrong output or an accepted mistake is not.
2. Nothing right on master becomes wrong or refused.
3. CI green, and someone who didn't write it has read the final version ("Review final PR versions before merge" does that). Send the reviewer the head early, so reading and CI run side by side.
4. Today's compiler writes the same bytes, for changes outside `compiler/core/`.
5. A change to what a spec rule says goes to Robert. Wording for a rule he has decided doesn't.
6. The speed rows your part can touch run once per pull request. A row over its bar is written down with its cause and doesn't hold up the merge, unless a plain check or build of ordinary code got more than 10% slower than today's: then tell the integrator, and go on with the other parts.

**Pull requests**: open one as soon as a part stands by itself, about once a day or more often. Two days on one branch is too long.
**They land in batches** (Robert, 2026-12-25). The integrator merges the reviewed ones onto a branch `claude/batch-<date><letter>`, CI runs once on the result, and it lands as a merge commit, which marks yours merged. So:
- Send READY when your own CI is green and the reader said OK, conflicts or not. Don't merge master to clear conflicts.
- Start new work, and take in others' work, from the newest batch branch (named at the top of briefs/REPLIES.md).
- After READY leave the branch alone; a later push isn't in the batch. If a batch meets yours in a rule, the integrator settles it or asks you to merge the batch in once.
- If CI is red because of one pull request, that one comes out and the rest lands.
- Tests that compile programs go in tests/vl/core/linked/ with an import in linked.test.vl, not in a new `.test.vl`.
**Questions**: write them to the thread that knows. The integrator answers in briefs/REPLIES.md; don't wait for that answer when the change can be undone.
**Count side by side, in every pull request**: `vl run scripts/both-cores.vl` (#13997; both-cores/README.md says how to run it from your branch): right / refused / wrong, before and after. `vl test` ignores `VL_CORE=new` until CORE-7b fixes that, so its passes don't count for the new core.
- **Refresh your `vl` host before a rebuild check.** With a host from 24 December, `both-cores --again` passed 12,215 of 12,215 programs although one differed from the cache, and that one could answer wrongly. Run `RUSTUP_TOOLCHAIN=1.98.0 bash scripts/fetch-host.sh` after each merge of master, then the check.
