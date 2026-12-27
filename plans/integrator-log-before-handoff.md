# The integrator log as it was before the handoff (partly outdated)

Integrator state for voces/vl. The body is rewritten in place; it is never appended to. Procedure: [`docs/internals/integrator.md`](https://github.com/voces/vl/blob/master/docs/internals/integrator.md) ("Where the state is", "Accounts and handoff").

**Active integrator**: Robert's main Claude account (project "vl integrator"), since 2026-12-21 02:55 UTC. Updated 2026-12-26 03:00 UTC.

### Lane table

| Worker thread | Owned paths | Work order | Open PR | Status |
|---|---|---|---|---|
| Getters checked from recorded facts (C44) | brief C44-getters-any-work.md: `gwWalk` and what only it reaches | WO-3.1 | none | waits for gate A1 |
| Compiler globals into passed state | none held | WO-3.3 | none | paused at group 11 (#13854): what is left waits for gate A1 (plans/WO-3.3-order.md, end) |

### Queue (dependency-ordered; briefs in project files `briefs/`)
**Robert, 2026-12-23: prove a smaller compiler core's risky parts first** (plans/compiler-redesign.md, gate A1). Work a new core would replace waits if it hasn't started: WO-2.2 stage 2 on, WO-2.3o-4b, WO-2.3s4, t and u, WO-2.4, WO-2.1, WO-2.2m-3 on, C44, and the checker and emitter globals of WO-3.3. Running chapters finish. Optimizer (WO-4.2), generated-code speed, compiler speed, std, tools and tests go on. Gate A1 is not met: the fourth review found one rule missing (records with extra fields), and step 16 is in a short review.
Compiler:
1. WO-2.3o-4b, type tests by how a field is stored (about -3,100, briefs/WO-2.3o-4b-stored-field-build.md, from the parked branch claude/project-thread-grefh0): after gate A1. #13859 (4a) left its cases as D20290 to D20299. `as` casts (WO-2.3t2) are part of WO-2.3t4.
3. `eqRouteOf` in emit_plan_union.vl can shrink to 3 routes: with WO-2.3o-2.
   - Assignment values in the IR builder (WO-2.3v's other part, -2,247): blocked three times as per-row; handoffs/WO-2.3v.md has a redesign with a stop point. After gate A1.
   - One shared escape analysis (Robert, 2026-12-21: standard, not repeated per feature). C40 (#13832) refuses 368 of 816 right generated programs that it would let through; its earlier walk is in plans/C40-walk/. After gate A1, since the walk reads checker state.
   - Record equality by shape (C45, #13851 closed after PER-ROW reviews; branch claude/project-thread-ade0g7, handoffs/C45.md): held until gate A1: its code would not carry over to a new core, and it was blocked twice; D20420 first when it returns. D20103, D20420, D20421 and D18147 stay open.
4. Shelved: all of WO-3.1d (the -2/-3 re-plan found under 400 lines, handoffs/WO-3.1d-23.md) and the WO-3.1e record chapters. They need annotation refusals and Robert keeps inference (handoffs/WO-3.1d-carrier.md). The literal re-check driver stays.
5. WO-2.2m-3 and the per-call half of joined empty lists (D20473): after gate A1. The other joins merged in #13886.
6. Function values keep today's storage (FNVAL-1 to 4 are shelved). plans/FNVAL-replan.md has the new order: WO-2.3t splits by family (t1 now; t2 after WO-2.3o-2; t3 and t4 after WO-2.3n, q, s3 and s4), then WO-2.3u; the rest of WO-2.4e goes with WO-2.2; WO-3.3c rides along with WO-2.3u; WO-2.3r is dropped. WO-2.2's design must keep a maker's result open, key a nested function under its encloser's instance, and build a unit per signature for a returned named function.
7. check_fn_tag clauses are not scheduled one at a time.
8. Annotation canonicalisation on the parser's tree instead of text (-700 to -900, estimate; handoffs/WO-3.1f.md): after emit_mono.vl and emit_elab.vl go, since they read the text it would remove.
9. Reusing checks between runs (`vl check`, `vl build`): after WO-3.3, when facts belong to a module instead of shared variables (plans/WO-4.1-two-designs-measured.md). Reusing only parsed files isn't worth a chapter: loading, lexing, parsing and renaming are 2 s of a 65 s compiler build (plans/incremental-builds.md).
12. WO-2.2 stage 2 (about -2,800, briefs/WO-2.2-stage2.md) after stage 1 and my look at its compare step. Stages 3 and 4 (about 23,000) run by checkpoints, section 7 of plans/WO-2.2-design.md. emit_elab.vl mostly stays: it is the only reporter of about 41% of errors.
13. Check a function without annotations only where it is called (ceiling 22,000 lines, untested): a design pass after WO-2.2 stage 3 and the checker-state globals. Robert decides first whether mistakes in functions nothing calls may stop being errors (plans/checker-shrink.md, section 5).
14. Calls through a record field that holds many functions test each one, so output grows with the square and 1,000 of them fail to build (plans/c74/causes.md). A closure call past some number of arms would fix it; after gate A1.
Every deleting brief also runs the stranded-code sweep (`dead-exports.vl`) after its deletions.

**New compiler core** (Robert, 2026-12-23 22:09Z: start). Plan: plans/compiler-redesign/after-a1.md; sizes in plans/core/total.md (about 50,000 lines in all; no line cap on `compiler/core/`, Robert 2026-12-24). Stop 1 comes after chapter 3 and needs speed against today's compiler (C139: 0.23 to 0.63 of today's check on the compiler's own source, plans/core/speed-on-real-source.md) and a demo of reuse after an edit. On master: CORE-1 (#13939), CORE-2a (#13953), C125's first part (#13959).

| Running | Thread's earlier chapter | State |
|---|---|---|
| CORE-7c, `-O` builds in the new core, measured against today's | C117's thread | running |
| C161, the new core checks, then builds, the compiler's own modules | CORE-3's thread | running |
| C162, records and maps at wider written types | C160's thread | running |
| CORE-5a, start order | C139/C142's thread | #14004 merged |
| CORE-5b, std's plain modules; CORE-5c, host, memory, SIMD, flat | their own threads | running |
| CORE-6a, whose error it is; CORE-6b, names and message groups | C138's thread; new thread | #14038 and #14036 merged |
| CORE-7a, the code generator without today's checker | C125's thread | #14006 merged; step 4 is the next PR |
| CORE-7b, both cores side by side, the driver | KkV3Jjat's thread | #13997 and #14003 merged; running |
| C157, the editor and `vl` ask the new core (after C155, all merged) | C140's thread | #14030 merged; part 2 is its next PR |
| CORE-4, `null` and facts (parts A, C) | C135, WO-4.2b | #14069 merged, #14082 in batch 15 |
| CORE-4b, function values, lambdas, closures (parts D to G) | CORE-2's thread | #14071 merged, #14078 in batch 14; variables that hold one of several functions are next |
| CORE-4c, unions as values, `is`, `match` (part B), then `fromJson<T>` | C150's thread | running |
| C152, the new core keeps the code of functions that didn't change | C122, C145 | #13996 merged |
| CORE-2b, a build reuses the last one's work from disk | C152's thread | #14079 in batch 14; next, reuse of parses |
| C159, building with both cores: memory, then time (7.8 times the fuel of the self-compile for 7% more lines) | WO-2.2m-2's thread | #14073 merged, #14081 in batch 14 |

**Pull requests land in batches** (Robert, 2026-12-25): reviewed ones are merged onto `claude/batch-<date><letter>`, CI runs once, the batch PR lands with a merge commit (`merge_method=merge`), so members show as merged. A red member is taken out. Rules for authors: briefs/CORE-RULES.md. Batches 1 to 44 and single PRs up to #14190, except those listed here as open, are on master (seed release current, none owed). The new core builds the compiler with both cores, and that compiler builds itself to the same bytes (`scripts/new-core-fixpoint.vl`, #14154); 11,086 of 11,466 programs right. Speed bar for the switch is met (handoffs/C117-speed-at-the-switch.md). A part joins a batch only after its reader says OK. Next: batch 45, `claude/batch-1227c` (#14229, named parameters in std, is with a reader and will owe a seed release; #14212, #14226 and #14227 are being repaired after their reads). The switch was tried and works; what is left has owners in plans/core/switch-day.md. To come: CORE-4c's casts that never copy, C169's second part, C152's repairs of saved records. T9.14a, N5.1a and E17.1 (#14137) are in the spec; CORE-4b builds the first two. Fault on master: A callback inside a function forgets that `x` isn't null once another inner function passes it on (CORE-4b). Steps left before the switch: handoffs/C167.md part 2; our own test files on the new core are split between C167, CORE-6a and C117, and C168 (briefs/C168-what-stays-leaves-todays-core.md) moves out what stays (355 files, 425,272 lines go at the last step; plans/core/seam-left.md). `vl type` and the rest of the editor are C169 (C157's thread); both hold up the switch. Next: CORE-4c's leftovers in briefs/REPLIES.md, and `fromJson<T>` in std (C117, plans/core/from-json.md). #14107's rules are built by briefs/C164-seven-spec-rules.md (all three parts are on master).

**The new core is built in parallel** (Robert, 2026-12-24 20:03Z): briefs/CORE-RULES.md overrides older conditions. **Waiting**: CORE-5's G and H (after CORE-4's unions; `fromJson<T>` is built there, plans/core/from-json.md). Chapter 6 and 7 are designed: plans/core/chapter-6-errors.md, chapter-7-compiler.md.

New cases start at D21176. D21133 is kept for tools/c147/older/same.vl (a correct generic program that traps). D21085 to D21089 are free.

### Watch items
- The first generic list method or string hole in a file `compiler/entry.vl` reaches costs 3 to 4% of the self-compile, once (C154). Not taken: such files keep plain loops until the switch.
- Finished pull requests whose last fixes nobody has read go to the thread "Review final PR versions before merge" first; the integrator still decides.
- Not filed: about 1 in 90 random programs with top-level loops is refused with "breaks verifier rule 4 (a re-read names vN, which nothing defines)", on master before #13984 too.
- Short answers to threads are in project file briefs/REPLIES.md (messages are limited per day).
- Values in stack order (ir_stackify.vl): #13884 (C62) landed without its rewrite of the order rule; master keeps the retry. The attempt is at 945c332f91, its two open faults in handoffs/C62.md. Don't delete the retry by listing kinds.
- `const` moves (D20194, #13908 merged): D20578 and D20579 wait for gate A1. Not filed yet: a default argument that reads a later `const` checks clean and then traps (tools/d20194/review-probes.tgz, v_dfltlate.vl); C89 takes it.
- For Robert with the next spec question: D4.5, after "adding the import an error names": "An unused import is removed only from a file without errors, or when the import is itself the error (a name its module does not export), since the statement in error may be the one that uses it." (what #13961 does).
- For Robert with the next spec question: T9.8 refuses a self-call "at a type built from its own type parameter"; the new core refuses only calls that keep growing, so a program that ends by itself runs. C152 sends the sentence with its PR.
- For Robert with the next spec question: D5.1 gives `vl run` exit 141 when stdout's reader goes away and doesn't name the other commands, which exit 1.
- Type guards (C70, #13885): narrowing.md has no rule for a function's own null test narrowing its caller; ask Robert with the next spec question. D20613, D20681 and D20683 are about what counts as a guard: one small chapter after that rule exists.
- Regressions owed since #13840 (WO-2.2 stage 1): D20432 and D20433 ran before it and are refused, about 125 of 80,000 generated programs. Stage 2 or its replacement brings them back; both wait for gate A1.
- Builds that still hang or fail after #13870, with their programs: "Still open" in handoffs/C52.md. Most sit in code due for replacement.
- `import "./m"` with no list is accepted, and M3.1 doesn't describe it (#13860). Not urgent; ask Robert with the next module question.
- A Nightly run on a PR's head leaves master's red matrix cells on that head, and land-check then refuses it. Dispatch it before the last push, not after READY.
- C39's fault check broke 312 rarely reached spots in the compiler, and no test caught 218 of them (#13824). Expect the corpus to miss faults there; fresh programs are the check.
- For the next .github PR (Robert's): ci.yml still installs GNU `time` and passes `--require-fuel` for the plumb row. The spec and docs wording left from C66, C73 and C75 is item 7 of C89's brief.
- The playground build on master uses the published seed. A merge that changes a request between the compiler and its hosts (#13892) turns it red until the seed release is out; that run is then green again.
- Order and sizes: #13826 (master plan), from plans/shrink-plan.md, plans/checker-shrink.md and plans/WO-2.2-design.md. WO-2.2 first; WO-2.1 and closure calls after its stage 3; then wasmEmit, then WO-2.4. Planned work ends near 425,000 lines. No single-entry WO-2.4 or single-clause FNREP chapters, and no chapter for `hole*` judges.
- A chapter that decides a fact in a new place or phase needs the design in section 7 of that plan first. Follow-ups and measured deletions go ahead.
- No fixed lane count (coordinator, for Robert, 2026-12-22): start every chapter whose functions are free. A chapter blocked by a second review lands the part that held up. Authors run a fresh-program generator before the first review.
- Compiler lines: no cap. State each PR's net.
- compiler/check_intrinsics.vl, std/ and scripts/vl-host/ are host sources (scripts/fetch-host.sh): a merge that changes one owes a seed release at once. Until it is out, no container can fetch a host for master, so land-check runs from the last released commit.
- Nightly's fuzz runs on frozen seeds until most known failures are fixed (Robert); `scripts/fuzz-nightly.sh --fresh` runs random ones.
- The type-test rewrite, when it lands, also closes D20147, a pattern that ran before #13794 and is refused now.
- ir_build.vl and ir_lower.vl stay whole: each has a loop of mutual calls (11.8k and 4.5k lines), and the best movable piece needs 179 imports and exports 115 names.
- WO-3.1e is re-scoped to option A (Robert, single values): record/list literals get one type per T4.5 on master; no per-use copy. #13757 closed.
- Robert (2026-12-21): one shared, standard escape analysis is wanted as its own follow-up, not repeated per feature; T4.5's `===` rule can move onto it later. #13832's `recCallHeld` walk and its generator (tools/c40/) are the starting point.
- bench-fuel runs in the PR tier since C26 (#13761, 23 s); its baseline includes the known rises #13744, #13745 (open perf work) and #13746 (accepted). Gate rows live in scripts/gate-rows.txt, read by gate.sh, ci.yml and ready-check.

- #13828 made ordering strings whose first bytes differ about 25% slower on wasmtime (faster on V8). Inline a first-byte test only if a real program shows it.

- The loop split for V8 (opt_chunk.vl) makes the median `-O` module 38% bigger and wasmtime gains nothing consistent from it. Leaving it out needs `vl build --engine=`, Robert's named fallback; not worth asking until someone needs small wasmtime modules.

- D20156 (an un-annotated `let` over a hex expression read at `i64` keeps 32 bits) stays open: fixing it by T2.5 refuses programs that run today, and Robert keeps inference. No chapter.

- The capability matrix has 836 templates and takes about 10 minutes on 4 cores (#13900). A PR that edited a deleted template gets a modify/delete conflict: keep the template.
- PR CI doesn't run the full capability matrix. A chapter that rewrites emitter code runs all eight shards before READY, or dispatches Nightly on its branch (#13828 broke 36 cells that way).

### Pending owner questions (language and product only)
- Line target: open until the study "Find a smaller design for the compiler" reports. Robert asks whether refactoring, not removing features, can get near other compilers' 200,000 to 300,000 lines (2026-12-23 03:16Z). #13826 (order and sizes, no target) waits for the study too.
- Getters: loosening the rule (no step count) would save only 158 lines more than C44's refactor. The coordinator recommended the refactor alone; Robert may still want the looser rule later.
- Forged streams: STD3.6 marks "a `Stream` is made only by `std:io`" as planned. Should `7 as Stream` be refused now, and `std:wasm` handles with it? Not urgent (handoffs/C41.md).
- #13737: refusing structural `==` on a record type that can reach itself through mutable fields would be a new spec rule (today it overflows the stack at run time).
- E15.1 doesn't say when a spread's source is copied: `[...a, grow(a)]` holds the grown `a` today, where JavaScript copies `a` first.
- Audit #7 (language surface): T9.14/T9.15 type a multi-function binding from every write in the module; narrowing to the initializer would shrink WO-2.1. Recommendation only.
- Audit #8 (product): keep or drop the JS-engine executor (`--engine=node|bun|deno`, ~2.1k lines, PR CI installs Deno and Bun).
- #13722 (C9, std spellings) spec text reworded per Robert, waiting on his final look.

### Process decisions (integrator, 2026-12-21, per Robert: internal calls are not his)
- Known bugs in code the plan deletes stay filed; the chapter that deletes the code closes them (Robert, 2026-12-21). The bug-fix track takes only bugs in code that stays.
- WO-2.4 is its own work order (#13751 edits the plan). 2.4a folded into 2.4b.
- WO-5.1e/f/g approved: net-negative repo-wide; the ~1.1k VL in compiler/cli*.vl is within compiler_vl_lines headroom. Queued for a compiler lane.
- gate.sh's dead inst-census row removed in #13751.
- tests_readme.test.vl and the tests/README table: drop (C13's proposal), with the .github/docs-checks.txt line, in a non-compiler chapter.
- bench-fuel: rises #13744 (fn-family lane), #13745 (map-i32 find prologue) stay open as perf work; #13746 (string arm-id bytes) accepted as a documented trade-off, narrowed only if a chapter finds it cheap. bench-fuel's tier is decided in the gate-ladder chapter.
- Audit #1 inventory: approved. Move rows to known-bug test cases with a short header; prose to issues. Non-compiler chapter.
- Audit #2 D-ids: strip closed ids from compiler comments (comment-only, identical bytes); AGENTS.md's cited-id rule edited to match.
- Audit #3 one gate ladder: approved, one command list read by gate.sh, ci.yml and ready-check (decides bench-fuel's tier).
- Audit #4 test formats: distilled folded into tests/cases (C27 #13765); merging the native graders is C28.
- Audit #5 packing tests/cases: declined (a move; file count is not a goal).
- Audit #6 spec hygiene: Status blocks and std.md drift approved as a chapter; [planned] rules and OPEN-QUESTIONS surface stay for Robert.
- rcw (record-field invariance) waits for width-constraint threading; no owner call needed.

### Rules in force
- Live chapters own functions, not whole files (integrator.md).
- Moves and splits are never counted as deletions. Each chapter lands one substantial PR. Intermediate or net-0 steps stay as commits (#13695 is held for that reason).
- Every brief opens with a read-only dependency probe, and the worker asks for files outside its grant before writing code.
- 0 oracle breaks is not proof that code is dead. The reviewer must find a decisive witness first.

### Other state
- Supervisor log: #13686 (Supervisor log: 2026-12).
- Briefs and handoffs: project files `briefs/` and `handoffs/`.

- #13948 merged: the playground is built with the compiler its own push proved.
- Public downloads go out once a day, with the first push after 14:17 UTC (#13952).
- Compiler lines have no cap (Robert, 2026-12-24 19:33Z; #13991): 525,632 on master, plus 13,179 in compiler/core/. The count is still printed, and pull requests still state their net.
- land-check builds the merged tree and runs every case whenever compiler/, std/ or tests/cases moved.
- Project files: known cases by core chapter in plans/known-cases-by-owner.md; what changes for users at the switch in plans/core/changes-at-the-switch.md; test programs for core chapters 2 to 5 and method lookup in tools/core-tests; the Stop 1 bench in tools/stop1.
- JSON (Robert): the new core has no `is` special case for `Json`; `fromJson<T>` comes to std:json before the switch, `at` is in.
- Method lookup: settled in tools/core-tests/lookup/open.md; its spec text goes to Robert with chapter 4.


---
_Generated by [Claude Code]((old link))_
