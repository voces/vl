# Handoff to the next integrator of voces/vl

Written 2026-12-27 by the integrator that ran since 2026-12-21, for someone who starts fresh. Read this, then `AGENTS.md`, `docs/internals/integrator.md` and `docs/internals/worker.md`. `docs/architecture/core/` describes the new core as built.

**In one paragraph.** vl's compiler is written in vl. Today's core (type checker and builder, 353 files, about 425,000 lines) is being replaced by a new one in `compiler/core/`. Both are in the repository, and the new one is off by default (`VL_CORE=new` turns it on). It gets 97.2% of the test programs that should run right. What is left is a short list of wrong answers, valid programs that it refuses and mistakes that it accepts; then the switch, which is one word in `compiler/core_build.vl`; a few days later today's core is deleted.

## 1. Where master is

- Master is 33f752f5 (2026-12-27), with batches 1 to 45 and #14212. CI was green on what landed.
- The last seed release is from ef9dca63, batch 45 (run 52044789766, green). #14212 changed no host source.
- Batch 45 brought: other modules may add any fitting function to an exported list (#14227), faster rebuilds (#14230), smaller garbage-collected objects in our wasmtime (#14231), `===` on objects with functions and `docs/internals/core-switch.md` (#14234), clearer refusals (#14235) and a third less memory in the build with both cores (#14236). Before it: named parameters in std (#14229) and `both-cores --repeats`, which fails where the new core does the same work twice (#14226).
- After batch 45, alone: #14212, a generic function takes a union of lists (T9.9), tests between two function types, an empty list after a test. What is left of its chapter is at the end of `handoffs/CORE-4c.md`: list types as bounds (T9.13), and a type parameter that is one function.
- Two small leftovers: `both-cores --accept` adds 2 programs that are newly right; and `compiler/core/record.vl:dropWalks` can also empty `relied`, `turns` and `trusts`, as #14236 did in `letNotesGo` (both authors agree; it saves a little memory).
- Unmerged branches named `claude/batch-*` are spent and can be deleted.

## 2. Open pull requests

As of 2026-12-27 02:55 UTC; the issue's body is newer.

| PR | What | State | To finish it |
|---|---|---|---|
| #14232 `claude/project-thread-nk8kk5` | Functions that fill an empty list around them, stores with private state | The reader said NOT OK at 40aad39f (a library with two stores never finished compiling, a small program newly refused, 22 of 163 rebuilds unlike a fresh build). Its author repaired all three at a1f19857 and joined it with #14227 | A second read of the commits 3ab9e895, 213e5e9a and a1f19857 with the programs in `tools/late-reviews/14232/`, green CI, then merge |
| #14239 `claude/project-thread-76q9az` | The second part of named parameters: `indexOf(x, from: n)` for strings and lists, `readFileInto(…, offset:)`, `padLeft` gone | Open since 02:44 UTC; reviews done, CI running | It changes E11.6: a built-in method goes before std's only if it takes the call as written. That is Robert's to approve. It changes `std/`, so a seed release after the merge |
| #14233 `claude/project-thread-dsq9kq` | A field or entry stays known after a typed write | Parked, unfinished: no tests, no reviews | The PR's body and the end of `handoffs/CORE-4.md` say what is missing |

#14232 is worth the most to users (7 of 20 everyday programs needed it). If a PR's text names a path under `/mnt/project-files/`, look for the rest of the path on this branch.

Older ones, none urgent: #13826 (master plan, sizes; overtaken by the new core, close it when Robert agrees), #13722 (one spelling per std operation; waits for Robert's last look at the spec text), #13617 and #13332 (drafts from before).

## 3. How I run it

**Batches** (Robert: "Can't we do merge trains or batch merging?"). GitHub's merge queue needs a repository owned by an organization, so this is by hand:
1. A PR is ready when its own CI is green and someone who didn't write it has read the final head and says OK.
2. Merge each ready PR into one branch `claude/batch-<date><letter>` off master with `git merge --no-ff`. Conflicts in `scripts/both-cores/right.txt` and `known.txt` are settled line by line (`setmerge.py`); a conflict in the compiler that needs thought gets its own reader.
3. The local round (`round237.sh`, about 10 minutes): `scripts/refresh-compiler.sh`; `scripts/lint-self.sh`; build `compiler/entry_tooling.vl`; the tests `tests/vl/core/linked.test.vl` and `linked_values.test.vl` through `scripts/vl-test.sh`; and `vl run scripts/both-cores.vl -- --check --new <that build>`. It has to end with "nothing that was right was lost, and nothing is wrong". Then `--accept` adds programs that are newly right.
4. Open the batch PR with the label `full` a few seconds after opening (both at once can cancel the long run; look for `checks (oracle)`). One full CI run is about 13 minutes.
5. `vl run scripts/land-check.vl -- <PR>` must print LAND-OK and READY. Run it by itself, then merge with `merge_method=merge` and the head's sha. Members then show as merged.
6. If CI is red because of one member, take it out and land the rest. Authors can push their next part on the same branch once their head is in a batch.
7. **If the merge touched `compiler/check_intrinsics.vl`, `std/`, `runtime/` or `scripts/vl-host/`, start a seed release at once:** workflow `release.yml`, `ref=master`, `target=seed`. Until it is out, no fresh machine can fetch a host for master. `target=binaries` only ever on master.

**The second read.** The author's own tests and an architecture review miss faults. The last two days had several PRs sent back after an author's READY, mostly for wrong answers (#14212, #14227 and #14232 today alone). What finds them:
- Run every program of the repository on the compiler before and after, list what changed, and read each change. Do it again for every new head: repairs broke things too.
- Random programs made for this very change, compared with today's compiler, or with a twin program that says the same thing another way.
- Builds that reuse the last one's work against builds from nothing, after an edit and back again. Bytes that differ are a fault even if the program answers the same.
- Hand-written attacks on the rule: a write inside the tested condition, in the other arm, in an argument, through a second name, in a function that is called, in another module.
- A spec rule before a verdict: where the two compilers differ, the spec decides, and today's is often the wrong one.
- A wrong answer or an accepted mistake blocks. "Not built yet" as a refusal doesn't.
Verdicts, scores and the readers' notes are on the notes branch (section 7).

**GitHub.** From our cloud machines only the REST API works (`gh api`), not `gh pr`. A PR that changes `docs/spec/`, `.github/`, `AGENTS.md`, `scripts/gate.sh` or another path in CODEOWNERS is Robert's to approve, except wording that only writes down a rule that he has approved.

## 4. What stands between now and the switch

The bar: 99% of the programs right and none wrong. The numbers are from `both-cores` on master with #14212:

| Group | Programs | New core |
|---|---:|---|
| should run | 12,086 | 11,746 right (97.2%), 220 refused, 42 "not built yet", 69 wrong, 1 crash, 8 without a verdict |
| should be refused | 2,209 | 199 accepted, 590 where an error is missing or other, 488 refused in other words, 898 the same, 34 "not built yet" |
| known bugs of today's core | 873 | 594 right |

**`docs/internals/core-switch.md` is the list**, with each open program and test by name, and the steps of the change itself. This section gives only the order.

`scripts/both-cores/known.txt` names each program that is let through, with its reason. Many of the "wrong" and "accepted" ones are right by the spec and today's compiler is not. **So sort before you repair.** 47 lines say "to sort".

The work, in the order I would take it:
1. **Land #14232 and #14239** (section 2).
2. **Wrong answers and accepted mistakes.** The lines in known.txt that aren't right by the spec, and those that say "to sort".
3. **Valid programs still refused.** 220 + 42. The largest causes left: functions written through their type where others know them by name; tests between function types; generic functions held by a variable that another generic writes; `typeof` of a later local; the notes of C163 and CORE-4 list each with a program.
4. **Memory of a build with both cores** is no longer a worry. Measured on master ef9dca63 with `scripts/new-core-fixpoint.vl`: the new core building the compiler with both cores peaks at 0.99 GB of 2 GB (123 s), today's core building the same at 1.42 GB. B and C are the same 23,292,255 bytes. The memory section of core-switch.md still has older numbers; correct it with the next change to that page. New core code costs about 20 MB for each 1,000 lines.
5. **Our own tests**: one of `tests/vl`, about 111 of `tests/node` (mostly the editor's; measured before its last repairs, so count again first).
6. **The switch's PR**, by the steps in core-switch.md. It was tried once in full: today's core builds A, A builds B, B builds C, and B and C are the same bytes. It touches `docs/spec/`, so Robert sees it.
7. **A few days with both, then the delete.** `scripts/lib/todays_core.vl` lists the files. First the names that the code generator still takes from today's checker have to move (615 on 27 December by C168's count). `seam-left.md` says what goes in `driver.vl` and the editor.

Speed was judged good enough for the switch on 26 December (`handoffs/C117-speed-at-the-switch.md` on the notes branch), and builds got faster since.

**Beside the switch, small and known:**
- The public `vl-latest` release shows source archives of 23 December. The step "Attach to the vl-latest release" in `release.yml` makes the tag once and never moves it; the seed step moves its own with a PATCH on `git/refs/tags`. Do the same with the sha that the programs were built from. It is under `.github/`, so Robert approves the PR.
- Check that the next Nightly run is green, `census` above all.

**Robert was told** mid-January at the latest, then that no firmer date could be given yet.

**What users will notice:** `plans/core/changes-at-the-switch.md` on the notes branch lists every program that runs today and is refused or answers otherwise afterwards.

## 5. Robert's rulings

### How to work
- Bring him product calls only: spec semantics, what users see (command line, std), posts outside the repo, owner-locked PRs. No internal process questions, no routine progress reports. Give code examples in the text.
- Before asking, check whether an earlier ruling settles it, also by plain extension. Don't ask twice.
- Work autonomously. Don't invent waits, caps, stop points or approval steps. Start reversible work and tell him after. Correctness checks stay.
- No line caps: count and print lines, don't block on them.
- Merge in batches of 8 to 10 commits, made by hand on one branch.
- Don't fix bugs in code that the switch deletes.
- Write tools in vl.
- Commits on voces/wasmtime carry no AI co-author line, and Robert posts upstream there himself.
- Releases: scheduled, plus by hand for critical fixes.

### Language
- Principles: maximal inference; internally consistent; works as people from other languages expect; helpful error messages, since vl aims to be LLM-first. Std has its own principles.
- Between two options take the more consistent one, then the cheaper one to build and run.
- Challenge spec rules that look accidental, with an example. Changes to rules go to him.
- Breaking changes are free until the first published version. After it each ships a migration script.
- `as` never copies (2026-12-26): `const ks: K[] = own as! K[]` on a wider list is refused, and the error prints the copy to write.
- `==` with a literal narrows the tested variable, as `is` does. A new record's field keeps its type until something could change it (2026-12-26).
- `get` returns `T | null`. Record fields don't act as operators for now; not a permanent decision.
- Full inference for functions in exported lists (first part: PR #14227).
- A union inside a string prints whichever member it holds. The `step 0` error has no code.
- `Map<K, V>` is the only spelling of map types. The repo is converted and the parser refuses `{[K]: V}`.
- A record that fits several union members is all of them.

### Std
- Options are named parameters with defaults, not strings or option objects: `fromJson<T>(text, strict: true)`. Approved 2026-12-27: runProgram, readFile, startsWith, find, indexOf, and defaults for padStart, padEnd and times.
- Coordinator's calls on top of that, told to Robert, not ruled: readFileInto and list indexOf follow; padLeft goes; a built-in method that can't take a call as written gives way to std's (E11.6).
- A plain verb changes the list in place, the "-ed" form returns a copy.
- No new std features (networking, sleep) before the switch.

### The new core
- Bar for the switch: 99% of the test programs right and none wrong. He was told mid-January, then that no firmer date could be given yet. Delete today's core a few days after the switch.
- Speed: he wants data structures and algorithms first. Threads in the compiler are not settled; only an estimate was asked for, and a design goes to him before anything is built.
- He approved two wasmtime changes (12-byte object headers, faster copy loop) on a fork branch: PR #14231.
- After the switch, undecided: async design, then networking, then native output (he would probably like to drop wasmtime from the compiler).

### More, from the integrator's record
- Maps and sets follow the array rule: a mutable one never widens, a `readonly` one does.
- A mixed list `(i32 | string)[]` into `readonly (f64 | string)[]` is refused, and a branch that a call's types rule out is skipped. Both are the coordinator's picks by Robert's rule for open choices; he can still object.
- A variable or parameter keeps its argument's type, also when it later goes to an `f64`. A whole-number literal as an argument widens to `i64` when the function needs it. No working program may become "please annotate this".
- An empty list takes the type of the typed list that it meets. A record or list literal has one type.
- Equal fields make equal records and one map key; an `i32` 9 and an `i64` 9 stay two keys.
- `const` moves up to its first use where that is safe, and is refused where it isn't. An inner name covers its whole block.
- The new core has no special case that turns parsed JSON into a record by `is`: `fromJson<T>`, `fromJsonValue` and `at` replace it.
- A failed `as!`, list index or string index says its values in every build.
- An unused result of a call without side effects gives a warning; calls that may stop the program (`!`, `as!`) don't. An unused `self` gives none.
- `export readonly let` is only an idea: don't build it. Assigning to an imported `let` stays legal.
- After the switch: a list's known length in types; `vl check` looking into constant regular expressions; a warning for parentheses that aren't needed.
- Nightly's fuzz seeds stay fixed until the known failures are repaired.
- Wording in `docs/spec/` that only writes down a rule he approved doesn't go to him. A new, changed or widened rule does, before it merges. Spec style: lead with an example, use plain words.

**Questions kept for him, none urgent:** T9.8's sentence on calls that keep growing; D4.5 on `--fix` and unused imports; D5.1's exit code 141; a rule for a function's own null test narrowing its caller; E15.1, when a spread copies its source; `==` on records that can reach themselves (#13737); whether `7 as Stream` is refused (STD3.6); `import "./m"` with no list (M3.1); whether the hover line on what a function writes may go; when to post the wasmtime reports (#13929, #13930).

## 6. Traps

- **A host that doesn't match hides faults.** With an old `vl` host, checks of the new core silently ran today's core or an old cache. After taking in master run `scripts/fetch-host.sh`; it may need `RUSTUP_TOOLCHAIN=1.98.0`.
- **Never build a tree with conflict markers left.** Look for `<<<<<<<` first; I lost a round to that.
- **Clean text merges can still be wrong.** Two PRs that each add a parameter or an import merge without a conflict and don't build. Always build after merging.
- `both-cores --check` must not have `VL_CORE` in its environment.
- A `vl` seed from 24 or 25 December can't build today's master (memory). Use the newest release.
- **Compile cost.** A closure passed to `.some` or `.filter`, or a function-typed parameter, in a hot function of `compiler/` costs 1 to 3% and CI's `ci-cost` allows 1%. A lambda in `compiler/core/` that is narrower than its place needs its result type written, or everything is checked twice. `VL_CHECK_COST=1` names the cause.
- **Until the delete, `compiler/`, `std/` and `scripts/` must compile under both cores.** Nothing that only the new core accepts may go in.
- A new known case that the new core gets wrong also needs a line in `scripts/both-cores/known.txt`, or CI is red. New case ids start at D21176.
- `@error-at L:C` counts lines and columns from 0.
- `docs/architecture/spec-coverage.md` is at its cap of 365 lines.
- An old PR branch whose base is before the latest batches should be tested merged onto master before it lands alone.
- Nightly's fuzz runs on fixed seeds on purpose until the known failures are fixed. `census` was repaired on 26 December; check it on the next Nightly run.
- Don't delete the retry in `ir_stackify.vl` (#13884), and don't call code dead because no test reaches it: many deletions were stopped by a program that did.

## 7. Where the rest is

- **The notes branch**: [`claude/handoff-notes`](https://github.com/voces/vl/tree/claude/handoff-notes). It has no code and is never merged: plans, each worker's handoff, the readers' verdicts and lessons, random-program tools, and the helpers I used. Its README says what is where. Paths in this page such as `handoffs/…`, `plans/…` and `tools/…` are on that branch.
- **In the repository**: `docs/internals/core-switch.md` (what is left), `docs/architecture/core/` (how the new core works), `scripts/both-cores/known.txt` (each accepted difference with its reason).
- **Supervisor log**: #13686.
