# CORE-6a, the frame for the new core's errors

**State, 2026-12-25**
- PR 13999 and PR 14008 are merged. PR 14029 is merged. PR 14038 (three more warnings) is open, CI and reader pending.

**What PR 14029 does**: the five null warnings and `true - x`. The rule is docs/architecture/core/findings.md; the code that decides is compiler/core/findings.vl.

**Left**
- `dead-test`, once type tests (CORE-4c) are in.
- Warnings about one expression: same-type-members, discarded-tail-value, inferred-export-param and the like. `redundant-type` last (766 programs differ on it alone).
- The type of an assignment used as a value, `(n = null) ?? d`: most of the 15 null warnings only today's core gives come from this, from facts on fields and elements, and from joins.
- Branches that no call reached (rule 2 of the chapter's page), the several-file programs in tools/c111/xmod, the check that an unrelated module moves no error, the order of union members in messages.
- A full `chapter-6.sh` run and the time of checking a wrong program, both on the joined build.

**Commands**
- Core build: `VL_NO_HOST_IMPORTS=1 vl build compiler/entry_tooling.vl -o X.wasm`
- Both cores: `vl run scripts/both-cores.vl -- --check --warnings --new X.wasm`

**Not pushed yet** (local branch c6-follow, one commit on PR 14038's head): the slow quotient walk and two missed quotient warnings, from the second reader's list. Still missed: a cast of an imported `let` that divides, `(0.0 / 0.0) as! i32`, and an equality of records where one parameter has no type.

## Part 3 (2026-12-25, PR #14048 on `claude/batch-1225i`)
- #14038 is on master. #14048 adds `discarded-tail-value` and `return-void-value` (`compiler/core/ends.vl`), a quotient behind an imported name, `a == b` where a parameter has no type, and the passes in `quotients.vl` (the patch in core-6a/ is part of it).
- Still missed: `(0.0 / 0.0) as! i32`.
- Next: `same-type-members` in `annotations.vl:union()` (17 places, record members only), then `dead-test` and `test-cannot-tell` after #14043, `redundant-type` last (1,138 places).

## Part 4 (2026-12-25, PR #14059 on `claude/batch-1225k`; #14048 is on master)
- Adds `same-type-members` (`same_members.vl`), `dead-test` and `test-cannot-tell` (`dead_tests.vl`), and the reader's three faults on #14048. An impossible `is` between plainly different kinds is false with a warning, no longer refused.
- Tools: tools/core-6a/w1.py (all messages of both cores for given files), scan.py (dead tests only the core finds). They take an `entry_tooling.vl` build.
- Differs from today's: 98 dead tests only in the core, 52 only in today's, mostly the type written another way (`{meow: i32}` for `Cat`).
- Missed: a `match` pattern where only the variable's first value is narrower than its declared type; function values compared with `===`; `(0.0 / 0.0) as! i32`.
- Next: inferred-export-param (5), prefer-match (13), unused-pure-expression (6), prefer-interpolation (5), byte-as-code-point (1), collapsed-arm-value-test (8); `redundant-type` last.

## Part 5 (2026-12-25, PR #14075 on `claude/batch-1225o`; #14059 is on master)
- Adds `prefer-match` (`chains.vl`), `contained-arm-is-test` and `collapsed-arm-value-test` (`dead_tests.vl`), `inferred-export-param` (`exports.vl`, `export_uses.vl`), and gives the linter its three answers about types (`lint_facts.vl`, `driver.vl:reportSite`): `unused-pure-expression`, `prefer-interpolation`, `byte-as-code-point`.
- Differs from today's in 3 places: a `match` arm `B | null` gets no containment hint; two more true hints come.
- Tools: scan3.py and scan4.py (hints that only one core gives, over right.txt).
- Next: `redundant-type` (2,098 warnings only today's gives), then the "Left" list above.

## Left, from Robert (2026-12-25 19:28Z, backlog, after the current warnings)
Warn when a call's result isn't used and the call has no side effects, such as `a.reversed()` on its own line. It extends
"a value on its own line does nothing" (#14075) and goes by what the called function does (`effects.vl`, `Instance.ends`,
`writes`, `events`), not by a list of std names. A function that may stop with an error or never end needs a decision:
is its call "no side effect"? std gets `reverse` (in place) and `reversed` (a copy) in the feedback thread.

## Part 6 (2026-12-25, PR #14089 on `claude/batch-1225r`; #14075 is on master)
- Adds `redundant-type` (`redundant.vl`): a second walk of the body without its annotations. Page: findings.md.
- Tools in tools/core-6a/: rd.py (today's hints), rdcmp.py (what each core alone gives), strip.py (removes each hinted annotation and compares the output), dt.py (dead tests).
- Gaps: a list that goes into a shared list of unions; functions without a written result inside others; shared variables that start empty.
- Dead tests: 106 only the core's and 50 only today's, mostly true or a type written another way.
- Measure the core with a fresh VL_CACHE_DIR per run, else the second run reads the first one's records.

## Part 7 (2026-12-25, Robert's unused-result warning; its PR follows #14089)
- `unused.vl`: a call whose result nothing uses and that does nothing else gets `unused-pure-expression`. Commit as a patch on `claude/batch-1225t`: handoffs/CORE-6a-unused-result.patch.
- Decided: an index, a division, an endless loop and a stop in std's own code don't count as doing something; a written `!`, `as!` or a never-returning call outside std does.
- The spec wording, which Robert has to see: plans/core/unused-result-spec-wording.md.
- Repo programs: 59 warnings. tools/core-6a/undel.py takes each named line out and compares the output: none changes. unused-hard.vl has calls that must and must not be named.
- `code.vl:UNREACHED` marks a stop that nothing reaches. New code that writes such a stop should use it, or callers lose the warning.

(Part 7 is PR #14102, on master since batch 19.)

## Part 8 (2026-12-26, PR #14113): messages that say how to put the mistake right
- `advice.vl`, `around.vl`, `place_words.vl`. Kinds where the new wording is kept over today's are listed in the PR.
- Tools in tools/core-6a/msgs/. rej.sh reads /tmp/c6/m0.tsv, the verdicts of `both-cores --out`; make that file again first.
- Today's wording is still the better one for: a write that starts too early (name the variable), the JSON-shape reason for "can never match", a `match` pattern that names a variable, `{ print }`, `min`/`max` on strings, "Duplicate binding", overlapping overloads, `void` list elements, "stored differently" reasons, errors placed on an argument where the call is meant, missing second errors.
- `right.txt` is left alone: 31 programs are newly right.

Second push (365226da, joined with `claude/batch-1226e`): the second reader's eight repairs (handoffs/late-reviews/14113-error-advice.md) and six more notes (`startNote`, `roundNote`, `parameterNote`, the map text in `openNote`, `elseNote` with what is left, a float literal into `f32`).
- No linked test yet for: `i32[]` into `u8[] | null`, a type with `_` in it, `.clear()` on a `readonly` list, the `parseI32` note behind a name. Read by hand only.
- `uses` from `wrongText` lacks the names of unchanged modules since batch 21; `program.vl:said` binds the modules that hold an error itself.
- C163 leaves the `error-…` programs that say "not built yet: a value of this type" to this chapter (72 counted with the valid ones).
- `vl check compiler/core/program.vl` takes two passes (`pin:judge`) on `claude/batch-1226c` with and without this work. Compare with the base before hunting for it. Places that move the types are listed by tools/core7a/judge-sites.py: reuse.vl, module.vl, program.vl.

# Part 9: helpful messages, third part (PR #14142, 2026-12-26)
- New `use_advice.vl`: names that hide a function, branches and calls that give nothing, `in` outside `for`, "name the value before the test".
- A float written as a type is read as `f64` after its error, so its uses are not refused as "not built". 47 of the 113 wrong programs that said "not built yet" now get their real message.
- `values.vl:fault` puts "what a test showed of a part" on the part itself. The first version guessed the part from the expression and named `o.v.length` instead of `o.v` in a third of 69 messages; `tools/core-6a/msgs/lapsed.sh <wasm>` lists them all.
- Left, by size: "holds one of several functions" (8 wrong generic programs; no sure advice), "only a test shows to be of the type" (9), void calls through a variable (7, their first error is already right), start order "writes something that it did not create" (name it), an unknown name in a match arm, `sorted` with a first parameter not named `self`, overlapping overloads named.
- 142 programs that today refuses are accepted; each has its spec rule in `known.txt`, so none is left to do.
- Fourth part, ready on top of #14142 but without a PR: handoffs/CORE-6a-part4.patch (start-order errors say where the call goes, and an unknown name in a `match` arm says what an arm may be). Its two linked modules pass; both cores and the preflight are still to run on it.
- #14142 at 9814fada: CI green, waiting for the second reader (VB9AQA), then READY to the integrator.
- #14142 is on master (batch 28, #14146). The fourth part is PR #14150 at 2fb783df, waiting for CI and the second reader (VB9AQA), then READY to the integrator. The two CORE-6a-part4 files are no longer needed.

# Part 10 (2026-12-26): #14150 is on master; #14153 repairs the stale "redundant type" hint
- `redundant.vl:asksToo`: a second walk of a body must give its questions to the instance whose findings rest on it, or a rebuild keeps an old hint. `linked/reuse.vl:asFresh` now compares findings with a fresh build too.
- #14153 at 176f17c2 waits for CI and the second reader (VB9AQA), then READY to the integrator.

# Part 11 (2026-12-26): over chapter 6's finish line; #14153, #14158 and #14164 are on master
- Bench (`core-tests/chapter-6.sh`, seed 1, new core at #14169): one 1,490 of 1,540 (goal 1,482), two 380 (374), five 380 (357), calls 1,443 (1,081), `--fix` 336 of 350 (324). 32 of the misses in `one` are doubled errors of the shared parser (a bracket or a quote left open).
- #14169 at b23b943e waits for CI and the second reader (VB9AQA), then READY. The new core makes every repair of `check_fix.test.vl`: run it with `VL_CORE=new bash scripts/vl-test.sh <vl> <entry_tooling build> tests/vl-scripts/check_fix.test.vl`.
- `repairs.vl:repairOf` gives an error its `Repair`; a new one needs a case there and one in `cli.vl`'s `--fix`.
- Left: the 14 `--fix` misses of the bench (mostly programs the core still refuses), whether an unrelated module moves an error (tools/c111/xmod), two warnings about map keys and a "got function" after an edit (REPLIES.md, 13:15Z).

# Part 12 (2026-12-26): follow-ups, PR #14186
- Finish line of chapter 6 is reached in every part. An unrelated module moves no error in 1,788 refused programs (was 12): a type from the build before names a function that this build never walked, found by `program.vl:declaredBy`.
- `Fact.by` is the node of the test that showed a fact; `Fact.at` is a tick, never a node.
- A linked test about several files needs the file map: `srcmapPush(source.span.tok, i)`, or `srcmapModOfTok` says one module for all.
- Lint `kind-ladder-incomplete` counts `if n is X { return }` lines, not `const v = if n is X {..} else if ..`.
- Left: `--fix` for `k = r` where the type of `r` has a name this file could import (master added the import in a second round), a double cast, a method exported by two modules, `mk()(n)`, `k = 5` into a generic `let`; 14 `--fix` misses of the bench; today's extra warning on `m["a"] ?? 4` after a test; overlapping overloads named; doubled errors of the shared parser.

# Part 13 (2026-12-27): last part before the work moves to another integrator
**State.** #14217 (the 12 test files the switch waits for) is on master. #14235 (branch `claude/project-thread-44o1z2`, 85cfc085) is open: nine kinds of accepted mistakes refused, four clearer messages. The build of the compiler with itself gives the same bytes (`new-core-fixpoint`). Both-cores `--check` on the version joined with batch 44 lost nothing: should run 11,736 right of 12,086, should be refused 899 right of 2,209, 198 accepted. If it is not merged: it needs green CI and the second reader's OK, then READY.

**Mistakes the new core still doesn't report**
- A `match` arm that can never match, over a `const` of one string: `const MODE = "debug"` and `match MODE { "release" => 1, _ => 2 }` (switch-day.md's row `statements.md:1206`). Today's compiler refuses it: "MODE is always "debug" here, so this arm never runs". `tests.vl:textsOf` gives the string that a node always is; `matches.vl` has to ask it for the arms. The two other CORE-6a rows of that table (`{ {} }` and `MODE == "release"`) are repaired in #14235.
- The lines `to sort` in `scripts/both-cores/known.txt`, each with today's message: functions/ 2 and generics/ 13 (function values and generics, CORE-4b), `narrowing/error-narrowed-place-bound-reads-at-its-declared-type` (C163). Each needs its spec rule, or a repair.
- 589 programs that must be refused get another error than today's, and 488 other words. Most were read and kept as the better message; both-cores `--out` lists them.

**Known gaps in messages**
- Two uses of one literal list, `const c: Circle[] = xs` and `const a: Shape[] = xs` (records.md t6-2a.2), are refused at the first, valid use. That is the lists chapter's.
- `p.x()` beside a field `x` says "called value is not a function (i32)" and no more.
- An imported constant that is compared with a text it never is has no note about declaring it wider.
- `typeof` inside a declared type (`Map<string, typeof base>`) is "not built yet".
- Part 12's "Left" list is still open.

**Next steps**: #14235 to master; the `match` arm; the `to sort` lines; part 12's list.

**Lessons**
- A refusal that must hold "whatever the types" is read off the text (`textsOf`), since a fault of one instance is blamed on the call.
- both-cores lost nothing with a version that refused `const MODE: "fast" | "slow" = "fast"` compared in a function; only `linked_values.test.vl` showed it. Run every file of `tests/vl/core/`, through `scripts/vl-test.sh` (it sets `VL_TEST_TMP`, without which a file stops before its first test).
- `//~` in the fixtures of `program_text` and `cli_text` holds what the new core says for the line above.
- Follow a message's advice word for word before keeping it. A `readonly` view is offered only where `deliver` takes it.
- After any edit in `compiler/`, also of a comment, `lint-self` in the preflight is red until `scripts/refresh-compiler.sh` ran.
- The second reader says OK to #14235 at 85cfc085 (2026-12-27 02:13Z). Still accepted, and refused by today's compiler: `-1e39 as f32` and the halfway case `3.4028235677973366e38 as f32` (`consts.vl:isPastF32`, asked in `casts.vl`).
- #14235 conflicts with #14234 in `shapes.vl:showIn` (`isSaid`) and in the imports of `exprs.vl`; the integrator has the tested resolution.
