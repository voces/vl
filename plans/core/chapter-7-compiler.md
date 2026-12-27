# New core, chapter 7: compiling the compiler, and the switch

C132, 2026-12-24. Read-only study, reviewed by the study thread (`chapter-7-study-review.md`, worked in here). Tools: `tools/c132/` (README there). The trial is step 19 with C113's start order and C118's small integers. C112's rules for facts, C120's function sets and C129's warnings aren't in it.

## Short answer

- **The design types the whole compiler.** The trial walked all 460 modules, 523,305 lines with std, and raised one complaint, which is its own gap (part 1). No line of the compiler's source has to change for it. Of 21 mistakes planted in a copy, the trial and today's `vl` agree on all 21.
- **Four things made its cost grow faster than the program. Three have a rule that stopped it in the trial** (part 2): one instance for a function with written types, a module using what a module below it already made, and names never counted as a change. **The fourth, unions with many members, is only partly solved,** and chapter 1's merged code has it too.
- **Speed of the real core isn't settled by this.** The trial takes 2.4 to 3.4 times today's check at every size from 8,500 to 213,000 lines, so up to the whole checker it grows as today's does. On the whole compiler it takes 11 to 16 times. Half of that is three back-end modules that work on a 90-member union. The real core has to be measured on that shape early, before chapter 4 is built on it.
- **C123's crash at 4,000 functions was a fixed limit in the trial,** 3,000 instances. The design has none.
- **The switch is seven steps, and until the sixth it is one setting to undo** (part 4). Today's core also checks the new one: compiled by it, today's core must still write the same bytes.
- **The bill: about 5,400 lines, near the 5,000 guessed, but for other work** (part 5). None of it is for the compiler's source. Two pieces were in no chapter: the editor's questions, and freeing the code generator from today's checker.

## 1. What stops it today

| Cause | Places | What it needs |
|---|---:|---|
| A chapter not built | 0 | |
| Source that breaks a spec rule | 0 | |
| A gap in the trial | 1 | `ir_defuse.vl:312`: `slice` on a list of `"let" \| "param" \| …` answers `string[]` |

Fixed or worked around in the trial on the way, all of them its own gaps or limits:

| What | Belongs to |
|---|---|
| **N3.5, the first `pop()` on a list known not to be empty has no `null`.** In no plan until now; the compiler has 1,048 `.pop()` calls | Chapter 3, in its brief |
| **A `match` pattern that narrowing rules out is a warning** (N2.3, D3.1). The trial refused 20 valid places, because it asked the instance's type and not the declared one | Chapter 4, in its brief |
| Methods of a string from `std:str` without an import (E11.4, step 3) | Chapter 5 |
| The limit of 3,000 instances; a stop at the first error; `__array_new__` at a wanted type | The trial only |

**How sure this is.** The walk types every function, and those nothing calls at their written types. It writes no code that was run, so it says nothing about wrong output. Facts are step 19's: with C112's rules a few reads may be refused that pass here. C135 repeats the walk with them.

**Lost facts, for C133:** no read in the compiler is refused because of a write to another object of the same type, or to another place of the same list or map.

## 2. How it grows

One core, `VL_NO_CACHE=1`, best of 2 or 3 for today's `vl check`, one run for the trial. The trial walks twice, because a layout that grows is only known at the end; "last walk" is the second alone, and is the one to compare. Its memory is a ceiling: it keeps the text of all code, from both walks. The machine is shared and the same check varied by up to 60% between runs, so a difference under a third means nothing.

| Entry | Lines | Today's check | Trial, last walk | Ratio | Trial, both | Memory, today | Memory, trial | Instances | Types |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `ast.vl` | 8,547 | 0.29 s | 0.80 s | 2.8 | 2.1 s | 150 MB | 180 MB | 661 | 1,868 |
| `parser.vl` | 15,679 | 0.63 s | 1.5 s | 2.4 | 3.6 s | 296 MB | 230 MB | 951 | 3,276 |
| `check_init_order.vl` | 42,830 | 1.5 s | 3.8 s | 2.6 | 8.5 s | 447 MB | 370 MB | 2,810 | 5,464 |
| `check_call_resolve.vl` | 62,612 | 2.2 s | 6.7 s | 3.0 | 14 s | 553 MB | 545 MB | 4,066 | 6,885 |
| `fnrep_decided.vl` | 101,867 | 3.8 s | 12 s | 3.3 | 26 s | 1.1 GB | 0.9 GB | 6,470 | 9,601 |
| `check_fn_tag_sig.vl` | 143,563 | 6.4 s | 19 s | 3.0 | 41 s | 1.1 GB | 1.4 GB | 8,548 | 12,568 |
| `typecheck.vl`, the whole checker | 213,117 | 11 s | 39 s | 3.4 | 80 s | 2.1 GB | 1.9 GB | 11,124 | 17,576 |
| `entry_tooling.vl`, everything | 525,429 | 37 s | 425 s first, 592 s last | 11 to 16 | 1,018 s | 2.8 GB | 7.4 GB | 26,636 | 51,740 |

Per line, from the smallest entry to the checker, today's check rises from 34 to 54 µs (1.6 times) and the trial from 94 to 185 (2.0 times). Part of that is memory and not work: the checker's 208 modules take 39 s alone, 40 s in the first walk of the whole compiler and 67 s in its second, with the same instances and rounds and 6 GB in use. So for the last row the first walk is the fairer figure.

**What of this a real core wouldn't spend (an estimate).** A profile of two of the checker's middle-sized modules, `check_elab_cap.vl` and `check_write_scan.vl`, gives 32% and 40% to "does this type fit there", which the trial works out anew each time and chapter 1's code keeps. Text output is about 5%, and the second walk isn't in the table. Without most of the first and all of the second, 2.4 to 3.4 times becomes about 1.5 to 2.2. The rest is the walk itself, four or five rounds a module, on code written to be short and not fast. CORE-2's "3 to 4 times faster than today" was measured on generated programs, which have few modules, few rounds and no large types, so neither figure can stand in for the other. C139 settles it: a throwaway slice of the real core, timed on the compiler's own modules before Stop 1. Chapter 3 can't, because most of these modules use unions.

1.5 to 2.2 would miss the bar of no slower than today, so these are the next costs, as candidates. Shares are of `check_write_scan.vl`'s walk in the trial, from one profile, without the profiler's own time:

| Cost | Share | What might take it away |
|---|---:|---|
| Does it fit | 39% | Kept answers, members by key (C136, in chapter 1) |
| **What a test leaves**: is this pattern for that member, and what remains | 24% | Kept per type and target (C136's `split`). The rest is reading each pattern again in each round |
| **Rounds** | two thirds of all rows | Below |
| Collecting garbage | 8% | Fewer short lists: member lists are shared, facts are changed in place |
| Joining arms | 4% | |
| Text output | 3% | Gone in a real core |
| Everything else in the walk | 22% | |

**The trial walks nearly every function three times; the real core shouldn't.** Its last walk, by which time a function is walked (`tools/c132/rounds/`):

| Entry | Functions | First time | Again, after a change | Once more at the end, to be sure | Today's check |
|---|---:|---:|---:|---:|---:|
| `ast.vl` | 661 | 0.38 s | 0.35 s | 0.42 s | 0.29 s |
| `parser.vl` | 952 | 0.46 s | 0.57 s | 0.56 s | 0.63 s |
| `check_call_resolve.vl` | 4,066 | 2.4 s | 2.7 s | 2.6 s | 2.2 s |

CORE-2's walk has no rounds over a module: a call asks for its function first, and only functions that call each other in a ring, or a body where a use changed the type of a `let`, are walked again. The column "first time" is then the nearer guide: 0.7 to 1.3 times today's check, before kept answers. It is still an estimate from the trial, and leaves out the bodies that do need a second walk. This replaces the 1.5 to 2.2 above. C139 measures it.

**Where the last row's time goes.** Three of 460 modules take half of either walk: `ir_build.vl`, `ir_rec_value.vl` and `ir_lower.vl`. A profile of a fourth, `ir_rec_writes.vl`, shows about half its time in comparing one type of 90 members with another, member by member, and a quarter in collecting garbage. The trial keeps no such answer. Chapter 1 does for `stands`, not yet for `deliver` and `split`. That kept answers bring these files into line isn't shown: a quick version in the trial, with text as the key, gained nothing on a smaller file.

**What the growth was, and what each fix gave**

| Cause | Measured | Rule |
|---|---|---|
| Every importing module made its own instance of each function it calls, and walked what that calls again | 101,867 lines: 21,813 instances and 47 s, with the fix 6,470 and 12 s. 143,563 lines: 42,875 and 124 s, with it 8,548 and 19 s | A function whose parameters and result are written has one instance, in its own module (`saved-records.md`, rule 10) |
| Un-annotated functions calling each other through many modules | 200 modules in a chain: 20,500 instances, with the fix 600 | An instance has a record of its own, named by its function and the content of the types it was asked at, and every module that asks for it points there; whoever asks first makes it. (The trial shares only with modules above the one that made it. The review shows why the core can't: when `b` drops its call, `c` would point at nothing.) An exported function with written types needs its code even if its own module never calls it |
| Unions with many members: each delivery and each test built the union again | One `match` with 400 arms: 7.1 s, 1.6 s once arms are taken out of the union as it stands. 200 records put into a union: 4.5 s, 0.7 s once its members are collected once | Keep the answers; below |
| A type that flips between a name and the same record without it | `ir_verify.vl` never settled | In a module's rounds a type has changed only if its content has (`typeKey`). The first name stays |
| A layout that grew started the program again from its first module | 10 to 14 starts; now one more walk at the end, with the same answers | A slot is one member "some K" and isn't written out into its layouts (known since step 19) |

**Large unions are also slow in chapter 1 as merged.** `tools/c132/union-bench.vl` asks `compiler/core/` itself, on a union of n record types:

| n | n deliveries | 10 n more of the same | A chain of n tests | `join` of all |
|---:|---:|---:|---:|---:|
| 50 | 3 ms | 8 ms | 1 ms | under 1 ms |
| 100 | 10 ms | 35 ms | 7 ms | 1 ms |
| 200 | 46 ms | 229 ms | 55 ms | 4 ms |
| 400 | 279 ms | 1,839 ms | 420 ms | 17 ms |

One delivery costs the square of the number of members, and the second costs as much as the first. The dear case is a whole union handed on, `f(r)` with `r: Rhs`: 5 ms a call at 90 members, against 0.03 ms for one record (review, `tools/c132/review/union-whole.vl`). In a long `match` each arm leaves another union, so answers kept per pair of types aren't enough there. **The review finds no reason in the design.** C136 (PR 13965) fixes it: members found by key, answers kept per pair and per member. At 90 members what each arm leaves goes from about 200 ms to 5 ms, and a call that hands on the union costs 1 to 2 ms the first time and nothing after. In the trial one line, asking first whether the very member is in the other union, took `ir_rec_writes.vl` with its imports from 173 to 135 s.

**Instances per function:** 1.06 at 101,867 lines, 1.10 at 525,429. 94% of functions have one. Only 15 have 8 or more, and the largest are the trial's own list operations, which the core does without an instance. **Rounds:** 3 or fewer in 317 of 463 modules, 14 at most, and a module needs as many in a large program as in a small one. **Types:** they grow with the program, about 0.1 per line.

## 3. Shapes only big programs have

`tools/stop1/shapes.vl` writes six programs at three sizes, with the number each must print from a model. It is part `shapes` of the bench. Time at twice the size; 2.0 is in step with the program.

| Shape | Today's `vl` | Trial, before | Trial, now |
|---|---:|---:|---:|
| A chain of modules, each calling the one below | 2.5 | 3.6 | 1.7 |
| One record type used by up to 400 modules, with a wider one stored in it at the end | 2.0 | 1.6 | 1.5 |
| Modules with state that their functions change | 2.0 | 1.5 | 1.9 |
| **A `match` with up to 400 arms** | **5.9** | **7.1** | 4.5 |
| **Records put into a union of up to 200 members** | **3.6** | **6.4** | 3.2 |
| A table of up to 2,000 records | 2.0 | 2.0 | 2.1 |

Most of the trial's figures are under a second, so read them as "in step or not". Import chains stop at 256 modules in today's `vl`, a limit of its own.

## 4. The switch

**Shortened 2026-12-24 20:03Z (Robert: "let's speed up the process please")**: side-by-side testing starts now instead of in a week of its own, and today's core goes a few days after the switch, not two weeks. The last release with both cores stays published, never overwritten.

**What has to be true before step 5:** Stop 2 passed, chapter 6 done, the editor's questions answered by the new core, and the speed bars held on the compiler itself. **Before step 7:** the shared code generator free of today's checker (part 5, row 3).

| Step | What happens | Done when | To undo it |
|---|---|---|---|
| 1. **Check the compiler, from the end of chapter 3 on** | A CI row runs `VL_CORE=new vl check` on the compiler and counts refusals by cause. The count may only fall | It is 0 | Drop the row |
| 2. **The new core builds itself** | With today's core: compiler **A**. A with the new core: **B**. B with the new core: **C** | B and C are the same bytes | Nothing to undo |
| 3. **B stands in for A** | B, told to use *today's* core, builds the compiler. Then all tests, std and the benchmarks run on B | **The result is A, byte for byte,** where A has first built the compiler once more with today's core, so that it is a fixed point. `tools/c74/bytes.sh` finds no difference between A and B, both on today's core, on about 14,000 test programs, messages included. Tests answer as on A | Nothing to undo |
| 4. **Both ways, from now on** | CORE-7b's comparison runs from 2026-12-24 over every program the core supports, and steps 2 and 3 on every merge as soon as they work. Users still get today's core | No difference left when the last chapter lands, and the self-build is green on that master | Drop the job |
| 5. **The setting changes** | One PR: the new core is the default, `VL_CORE=old` is the way back. The seed is now B, and one release goes out with both cores inside | See below | Revert one line. The seed holds both cores, so it builds either way |
| 6. **A few days with both** | Fixes only in today's core; the new one goes on. Fuzz runs both | No open bug that only the new core has | As step 5 |
| 7. **Today's core goes** | One PR deletes it, one before it moves out what stays | The new seed builds itself; all gates | A revert, while nothing has edited those files. The last seed and `vl` with both cores stay published under a name of their own, never overwritten |

**Why step 3 is a strong test.** Today's core is some 430,000 lines of real VL. If the new core compiled any of it wrongly in a way that shows, the bytes it writes differ from A's, and no one has to write down what is expected. Building itself uses only part of today's core: no refusals, few floats, no `Json`, no editor. The test programs reach the rest. Before step 3, look through the compiler's source for the programs in `changes-at-the-switch.md`, since those rightly print something else. Builds of the seed run without host functions, so check that `VL_CORE` still reaches the compiler there.

**The seed at step 5.** `refresh-compiler.sh --prove-fixpoint` allows three compiles, and this change needs exactly three: the last seed builds the source with today's core (A), A builds it with the new one (B), B gives B again. So the ladder and the seed's lineage hold as they are, with no break recorded. The PR must hold nothing else that changes output.

**What the source may use.** Until step 7 it must compile under both cores. So nothing that only the new core accepts goes into `compiler/`, `std/` or `scripts/` before then (`changes-at-the-switch.md` has the list).

**What runs twice, from step 4 to step 7**

| Check | Extra |
|---|---|
| Self-build and fixpoint | One more pair of compiles, about two minutes, and step 3's one |
| The case corpus, the vl tests and std's tests | Once more each, as jobs beside today's |
| The bench's output, fuel and `-O` rows | Once more; the baselines of the new core are written at step 5 |
| Release build, `vl` as one file, Node, Bun and Deno | Once, at step 5 |
| The rows about today's core (late demands, arch ratchets, emitter state, capability matrix) | Not twice. They go with step 7 |

**What is deleted, in which PR**

1. **Before step 5:** nothing.
2. **The PR before step 7:** what the kept parts still take from today's core moves out or gets its new form. Measured by `seam.py`: 71 kept files outside the code generator import 387 names from it, 198 of them in `driver.vl`.
3. **Step 7:** 354 files, about 430,000 lines less what the kept files take from them (the PR before moves that out, and moving isn't deleting), with the tools that only watch them (about 8,000 lines in `scripts/`, and the capability matrix with its grader, another 41,800: handoffs/scripts-audit.md; rows in `gate-rows.txt`) and the pages in `docs/architecture/` about them. Two parts of that need Robert: `scripts/gate.sh` and `.github/` are his, and `ir_lower.vl` stays whole by his word.

**Known cases:** each of those filed against today's core runs on the new one at step 5. Those that pass become ordinary tests in that PR.

## 5. The bill

| | Part | Lines | Rests on |
|---|---|---:|---|
| 1 | Changes to `compiler/` so that the new core takes it | 0 | Measured: none needed |
| 2 | Speed and memory at 500,000 lines: kept answers, bodies let go once a module is done | 500 | Guessed |
| 3 | **The code generator without today's checker.** The 35 files that stay take 1,243 names from it (`seam.py`). The operations only today's core writes go, the rest get their facts from the unit | about 0 net, 3,000 changed | C125 has begun it; the size is guessed |
| 4 | **The editor's questions:** hover, go to definition, references, inlay hints, needless annotations, completion, the signature shown while typing a call | 2,500 | Today's take 2,600 lines (`check_query`, `check_sym_occ`, `cli_type`) |
| 5 | The driver: one order of work instead of today's phases and resets, warnings and errors in order, several projects in one process | 1,500 | Today's `driver.vl` has 6,900 lines, 198 names from today's core; guessed |
| 6 | Smaller readers: `.d.ts` output, trap places, `std_exports`, dead-function search | 500 | Today 900 lines; guessed |
| 7 | CI rows and scripts for steps 1 to 6 | 400 | Guessed; most go again at step 7 |
| | **All** | **about 5,400** | range 3,500 to 8,000 |

**Rows 5 and 6 on master 90dddf8310 (CORE-7b).** `VL_CORE=new` holds for `vl run`, `build`, `check` and `test`; trap places and `.d.ts` are built. Several projects in one process: 3,484 programs checked in one process, in two orders, give the same diagnostics, all of them. Order of errors and warnings: no program lists the same diagnostics in another order than today. The new core keeps no state between builds, so today's phases and resets in `driver.vl` need no new form; they go with step 7. The table of std's exports is built (PR 14097). Reuse between commands is C152's, warnings are CORE-6a's, the editor is C157's.

Chapter 7's 5,000 in `total.md` stays, but it isn't the same work: nothing of it is for the compiler's source, and rows 3 and 4 weren't in anyone's plan. Row 4 can be built any time after chapter 4, beside the rest. Row 3 has to be done before step 7 and not before step 5.

**The editor's questions need a decision in chapter 2's record:** a type at each node, on request. Keeping them all would cost more memory than the rest of the record. Walking one function again when the editor asks is enough, and chapter 6 needs that second walk anyway (its point 4). For a function with several instances the answer is the type at each, joined, as an error's is.

## 6. Not tried

- Code. The trial's text output was never run for the compiler, so steps 2 and 3 are a plan.
- C112's, C120's and C129's rules on this source (C135).
- Memory: the trial keeps every instance's text and both walks, so its figures are a ceiling.

## Added by the integrator, 2026-12-24: the core's cost in today's build
Linking the core (steps 1 to 3 of chapter 2) into the shipped compiler makes compiling the compiler 14.6% dearer (C145; the 34% first measured was before #13971's own two fixes), against a limit of 1%. So it lives in `compiler/entry_tooling.vl` until the switch. Why, in compile-cost-c145.md beside this page: 5% is the code generator's door, about 3.6% the first use of generics, function values and interpolation in the compiler (part of it in the door's 5%), and the rest is arrow functions handed to generic functions over large recursive types. The 14.6% is accepted while the core stays in the tooling build. It also bears on reading the core's own source with today's compiler, which is how every thread builds it.
