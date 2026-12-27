# New core, chapter 5: modules, start order, std (build plan, C123, 2026-12-24)

Reviewed by the study thread (`chapter-5-build-study-review.md`, worked in) and accepted by the integrator. Comes after chapter 4. The brief is `briefs/CORE-5-modules-and-std.md`. Tools and raw numbers: `tools/c123/`. **Lines: about 4,400 expected, 7,000 planned** (part 7).

## 1. Answer
- **Start order gets nearly free.** Today's check pays about 2% for it, because it only looks where something can go wrong. The design summed up every function. Asking first whether a call can reach a variable without a value takes the trial from 3 to 4 s down to 0.015 s on VL's parser. 30,770 programs keep their answer (part 3).
- **So the 3 s after an edit is gone too.** But the commits show another cost: most of them change what some function reads or assigns, in all it calls. If that whole set is one answer, a commit walks many modules for nothing. Modules must ask narrower questions (part 4). **This changes what chapter 2 builds.**
- **std is closer than expected.** With host functions added, the trial builds all 28 of std's own test files. 160 of their 175 tests pass, counting the programs they start. I put the other 15 down to my stand-in for the host, one of them unread (part 5).
- **"std's own tests pass" proves little by itself.** 17 of the 28 files load the helper that starts `vl`. Unless the started `vl` uses the new core as well, they test today's compiler.
- **The hard part of Stop 2 isn't here.** Of 11,098 repo programs that should run, the trial gets 94.0% right and 55 print something wrong. The bar is 99% and none. Most of the rest are lists, unions and numbers, not std (part 8).

## 2. Where the pages disagree
| Question | Settled |
|---|---|
| Summaries for every function (start-order page), kept per module (saved records) | Only for what a run point can really reach, made when asked. Nothing is kept but the events and the verdict (part 3) |
| "What does `f` give" holds all it writes **and reads** (saved records, part 4) | Reads leave the answer. Writes are asked one fact at a time (part 4). `saved-records.md` now says so |
| The pass goes callees first (review) | Still so, inside the group that was asked for |
| Modules that import each other share a record (saved records); every import cycle is refused (today) | Refuse, as today. M6.2 is planned, not built. The record's name leaves room |
| A std module says itself that its lists keep nothing (start-order page) | Keep today's rule: every std module but `std:test`. A mark in std's source can come later |
| A list of low-level operations in the core, or today's table (leftovers) | Today's: `intrinsicOf` for operations, `FS_FLOOR` for host functions. The trial reads the second one already |
| `readonly` maps, float and record keys: chapter 3 or 5 | Chapter 3, unless it runs over. Room for them is in part 7 |
| Field walks: no std module uses one, but `fromJson<T>` does (C124) | Last in this chapter. They may move, but not past the switch |

## 3. Start order: ask first
**What today pays.** A check of the compiler, sampled by time (29,813 samples, one job). The 2.6 s of `fast.vl` is about 4 times this:

| Part | Share |
|---|---:|
| Noting run points | 1.5% |
| Grading them, with the walks through function bodies it asks for | 0.4% |
| **Start order** | **1.9%**, about 0.6 s of 29.6 |
| What calls write, for narrowing (`check_write_effects.vl`), for comparison | 2.2% |

**The rule.** For one module, after its walk:
1. Take the variables that have no value yet at some run point. Leave out those that only their own function uses.
2. Mark each function that reads or assigns one of them, and each function that calls a marked one or uses it as a value. The mark is the latest-declared variable that it reaches: take the variables from last to first, so each function is marked once. A function that reads a variable holding a function is marked by what that function reaches. Stop at the function that declares the variable: seen from outside, its own variables aren't touched.
3. A run point is fine if its function isn't marked, or only by variables that are declared above the point. That is nearly all of them.
4. For the others (a **hit**), walk the bodies that it reaches again with everything recorded, sum them up, callees first, and grade as the start-order page says. A move sums up the statements it passes in the same way.

**What the walk records.** For each function, which top-level variables it names, whom it calls, and which functions it uses as values. For the top level of a module, everything in order. Recording every body as well costs 2 to 8% of each walk, 22% on one entry, and saves about 1 s on a rare hit.

**A summary holds only what its own function does,** and whom it calls. What the callees read and write is collected for the call in question. What the modules' own variables contain is kept once for all functions. With both copied into every summary, one hit took 18 s on `typecheck.vl` instead of 0.8 to 1.4.

**The invariant: making or naming a function counts as running it,** with one exception that today has too: `const f = () => x` above `const x` is accepted while nothing runs `f`. The last sentence of step 2 covers it. If the core ever gets more precise there, say by allowing `const f = () => x` above `const x` while `f` isn't called yet, then a call through a value must be marked as well, and the reasons below no longer hold.

**Why nothing is missed**
- An imported module has all its values before this one starts, and its functions can't name this module's variables. So only the module's own instances are marked, those it made of imported functions included.
- A function value that reaches such a variable is marked where it is made or named, and that is a run point. Who runs it later doesn't matter. So stopping at the declaring function is safe too.
- Changing the object a variable holds needs a read of the variable first.
- At a call of the host, and at the end of the top level, the entry module's exports count as called.

**Measured** (times inside the trial, which works on texts; `fast.vl`'s numbers would divide the second and third columns by about 6):

| Program | Every function | Asked first |
|---|---:|---:|
| VL's parser, 1,819 functions, 3,336 run points | 2.7 to 4.0 s | **0.012 to 0.015 s** |
| The same, with one call above a `const` that it reads | 6.0 s | 2.2 s: 382 functions summed up |
| 800 functions in a chain, 800 variables declared below the call, none reached | 0.25 s | 0.075 s |
| The same, all reached and moved | 0.43 s | 0.35 s |

- All 13,391 repo tests and 17,379 random and special programs give the same answer, message and place. One test differs because its file changed in between. The review's 87 programs agree as well.
- **At 20,000 functions, without a hit: 11 to 14 ms, 0.6% of a fresh check** (C142, in C139's slice; on the compiler's own source 0.2% or less). It grows with the program.
- **With a hit the price is walking again what the hit reaches:** 1.3 s at 20,000 functions if that is nearly everything, 35% of that check. No module of the compiler has a hit, and today's check of the same programs takes 3 to 9 times as long as the slice's. Figures and tests: "Start order at full size" in speed-on-real-source.md.
- The trial's third row grew faster than the program, since it marked once per variable. Marking once cures that.

**Kept between builds:** the top level's events, the names and calls of each function, the verdict, and for a module with a hit the summaries it read, as questions (rule 9 of the saved records).

## 4. Which variables a function touches changes all the time
The repo's history here is shallow, so this is **105 commits, not 200**. 72 of them change functions in `compiler/`. Read from the text by `hist.vl`, by name, without types: calls through values and methods are missed, and a name that is hidden inside a function may be counted.

| Per commit | None | Median | 90th percentile | Most |
|---|---:|---:|---:|---:|
| Functions edited | | 19 | 68 | 148 |
| … whose own reads change | 12 commits | 5 | 17 | 91 |
| … whose own assignments change | 23 | 2 | 6 | 11 |
| Functions whose reads change, with all they call | 13 | 117 | 7,395 | 9,843 |
| Functions whose assignments change, with all they call | 17 | 44 | 1,160 | 8,061 |
| Modules (of 464) that name one of those: reads | 20 | 7 | 181 | 266 |
| Modules that name one of those: assignments | 22 | 3 | 36 | 214 |

A commit is larger than one save, so these are upper figures for an edit. Of the edited functions, 39% change what they read and 8% what they assign.

**So:**
1. **Reads are no part of a function's answer.** Only start order wants them, and with part 3 only after a hit. Then the summary is asked, and logged, on its own. It includes the reads of everything the function calls in other modules: `rd0` and `rd1` of the review differ only there, and one is refused.
2. **Writes are asked by fact:** "can `f` change `v`?", "can `f` write a field `x` of what `r` may be?", and only while a fact rests on it. An edit that makes `f` write something else then walks nobody. *Not tried in a build.*
   - **Both answers are logged.** With only "no" logged, an old error stays after `f` stops writing `v`. **A record keeps each function's own writes and its calls,** never the closed set, which would go stale with an edit below. The answer follows the calls through the records and is remembered for the build.
   - **A field is asked about by what can be the same object,** not by the name `K`: the type by content, with chapter 1's test. "Calls something unknown" is yes to everything, and "can shorten this list" is a question too.
   - **There are few questions.** Of 8,389 calls in VL's parser 166 have a fact that a callee could end, and none has two; 96 of the 2,903 calls into other modules, 46 different questions. So ask fact by fact, not once per call with a list. The checker, which narrows more, wasn't counted: the trial can't build it.
3. The saved records' estimate for a "signature edit" (1.9 modules) stands only with rule 2. The compiler has far more module variables than most programs, so it is the worst case at hand.

## 5. std, module by module
**The trial:** step 19, with start order, memory, SIMD, number operations and small integers (C113, C118), and here host functions, a bulk copy, the text of a trap and an empty call site. The last four are rewritten in the source before it is compiled (`std/link.mjs`), so they are measured as "enough", not as finished code.

| Step | Modules that start to work | Needs, beyond chapters 2 to 4 | Repo programs opened (of 578) | Right in the trial | std test files opened |
|---|---|---|---:|---:|---:|
| 1 | `str` `bytes` `array` `map` `path` `options` `utf16` `date` | new list of n, bulk copy, text from bytes, a trap's text; methods found in a type's home module | 173 | 154 | 0 |
| 2 | `fmt` `math` `stats` `hash` `base64` `json` `utf8` | number operations by width (chapter 2) | +309 | 270 | 0 |
| 3 | `panic` `test` | `__callsite__` | +6 | 5 | 8 |
| 4 | `buffer` `atomic` | memory, atomics, the heap's base and limit | +40 | 33 | 0 |
| 5 | `args` `env` `fs` `process` `io` `time` `random` `wasm` | host functions, `extern`, exports, std:io's window | +11 | 4 | +20 |
| 6 | `simd` | vectors | +39 | 35 | 0 |

(The last two rows are independent of each other; the count was taken with `simd` first.) Steps 1 and 2 open 482 of the 578 programs, and all they need beyond the language is five operations. **They can start the day chapter 4 merges,** and `str`, `bytes`, `path`, `date` and `utf16` need no lambdas, so they can start after chapter 4's part C.

**First count,** repo programs that import std and should run: step 19 gets 404 of 578, the leftovers copy 492, with small integers 495, with this copy 501. Of the 77 left:

| Cause | Programs | Whose |
|---|---:|---|
| Literal unions through std's generics (`sorted`, `filled`, `includes` on `("a" \| "b")[]`), and literals at `(f32 \| null)[]` | 14 | 4 |
| Facts in closures and through `?.`, joins with `null`, record unions | about 22 | 4 |
| Width of `f32` and of literals at an intrinsic; an intrinsic as a value | about 12 | 2, 5 |
| `flat` types | 7 | 5 |
| Field walks and records under construction | 4 | 5 |
| The corpus runner has no files, so nothing is known | 6 | none |
| `is` on parsed JSON, dropped by Robert | 2 | none |
| Others | 10 | 3 to 5 |

I sorted these by their messages, not by changing the copy. Expect a few in the wrong row.

**std's own 28 test files** (175 tests):

| Compiler for the test file | Compiler for the programs it starts | Files that build | Tests right |
|---|---|---:|---:|
| step 19 | today's | 0: no host functions | 0 |
| leftovers copy | today's | 27: all but `base64` | |
| with small integers, or this copy | today's | 28 | all but 4 to 6 |
| this copy | **this copy**, for `vl run <file>`; other commands today's | 28 | 160 |

What fails is in files, pipes and time, where my host is JavaScript: no GNU time installed, a sparse file larger than Node reads, `/dev/stdout` on a pipe, a write outside the scratch folder that my guard forbids, no fuel count. One I didn't read to the end.

## 6. The rest of the duties
**Modules.** Chapter 2 has imports, one record per module and the door. Left: re-exports with aliases (M4), a type that isn't exported but shows in a signature (M2.4), an imported `let` that the importer assigns (M2.3), receiver overloads from two imports (M5.1), home modules (M5.4). A module that only std imports is walked like any other, and only what is reached is generated.

**Running.** One start function: modules in M6.1's order, each block in the order part 3 settled. That order is fixed before stored code is compared (chapter 3's page).

**Host and exports.** An `extern` is a signature without a body. An export of the entry module is an instance at its written types, walked even if nothing calls it. It is known only once the last module is settled, and only the entry's grading reads it. Strings and `u8[]` cross as today, by the module's own helpers; `extern let`; the `.d.ts` stays today's code.

**Memory.** All of it is one place (leftovers page). `mem_layout.vl` lays out heap base, limit and the io window from the old emitter's state, so it needs a new source.

**For errors (chapter 6):** each refusal of start order keeps the binding, where its initializer stands, the chain of calls that reaches it, and why it couldn't move.

## 7. Order and bill
| | Part | Then runs | Low | High | Basis |
|---|---|---|---:|---:|---|
| A | Step 1 of std, home modules, what is left of modules | 173 programs | 400 | 800 | guess, raised by the review: five rules about names |
| B | Step 2; the known gaps at `f32` and literals | 482 | 100 | 250 | guess |
| C | Start order: recording that is missing, marks, summaries, grading, moves | 91 files in `start-order`; `gen.vl` | 1,050 | 1,750 | measured: 20,000 characters, and 50 lines for walking a block again |
| D | `extern`, exports, host functions, start function, `__callsite__`, io window | steps 3 and 5: 28 test files | 400 | 700 | guess, C113's |
| E | Memory, atomics, SIMD from today's table | steps 4 and 6 | 200 | 350 | trial, less its own list |
| F | `flat` types | 46 repo files name one | 100 | 200 | guess |
| G | Reuse: narrow questions, verdicts, edits; facts for errors | the edit bench | 200 | 350 | guess |
| H | Walks over a type's fields | 26 repo files | 300 | 500 | guess, C113's |
| | Room for what building it finds | | 150 | 300 | |
| | **Sum** | | **2,900** | **5,200** | |

- **I expect 4,400.** Measured parts at 32 characters a line and 1.5 (low) to 2.6 (high, chapter 1's ratio), as in chapters 3 and 4. Only C is measured. At its expected size it is more than the 700 to 900 of the start-order page, which didn't use that ratio.
- With 350 more if chapter 3 hands over `readonly` maps and record keys. **Say so at 5,000, stop at 7,000**, not at half again the plan's figure: past 7,000 this estimate is simply wrong.
- **At Stop 2 the core has about 30,000 lines** (4,642 + 6,000 + 7,400 + 7,900 + 4,400), which is the plan's figure. What chapters 1 to 3 run over, this one gives back. The 22,500 cap is passed in chapter 4; that question is already in the Stop 1 report.
- **If it runs over, these wait:** H until `fromJson<T>` is written, F and SIMD until the switch. Together about 500 to 900 lines. No std module but `simd` needs them.
- **Two pull requests:** C, A, B, then D to H. C goes first: it needs nothing from std, has the largest ready test set, and its log is what chapter 2 must get right. Architecture review after C.

## 8. What Stop 2 shows
**The count.** `after-a1.md`: "99% of covered programs right, none silently wrong". Covered means repo programs that should run, `flat`, `typeof`, `infer` and shape functions named as left out. The trial today: 10,431 of 11,098 (94.0%), 55 wrong. Not counted: chapter 4's own trial, which gains 24 and loses 29.

| What the other 667 stop at, by first message | Programs |
|---|---:|
| Something doesn't fit: a binding, argument, result or element | about 225 |
| Wrong output: about 13 empty or unwritten lists, about 9 `is` on JSON, about 12 widths of numbers and literals, the rest single cases | 55 |
| Names and types step 19 lacks: `typeof`, `infer`, `flat`, field walks, parsing of `readonly` | about 80 |
| Narrowing: "may be null", "operator + is not defined" | about 50 |
| An assignment or `if` used as a value | about 45 |
| Crash or no end, mostly recursive nullable aliases | 31 |
| Host, files, bulk copy | about 25 |
| Others | about 155 |

So chapters 3 and 4 decide Stop 2. **Count these programs at the end of each, not first at Stop 2.** At least 556 of the 667 have to go for 99%.

**Done when**
1. std's 28 test files pass with `VL_CORE=new` in the environment, so that the programs they start use the new core. Check that once by planting a fault in a std module's generated code and seeing a test fail.
2. The repo count above, one cause for every miss, and no wrong output but the dropped JSON case.
3. Start order: the 237 tests that state an answer, 6,500 programs of `tools/c113/gen.vl`, the same through `wrapv.mjs`, `adv.mjs` and `advv.mjs`. None wrong.
4. 5,000 programs of `tools/core-tests`, chapters 3 and 4, twice on one version.
5. An unrelated module changes nothing, std modules included. The edit bench: no missed error; a body edit walks its own module, and an edit of what a function touches walks only modules with a fact that rests on it.
6. A generated program of 20,000 functions is a test of the core, and start order takes at most 1% of its fresh check when nothing is hit (C142 measured 0.6%). A second program with one hit that reaches nearly everything takes at most half of its check, and twice as long at twice the size. Both speed bars of Stop 1 still hold, now also on `bench/apps` and `bench/games`.

**What `tools/core-tests` lacks for this**

| Missing | Proposal |
|---|---|
| std: no program calls it | A differential run. For each std export with plain parameter types, 200 random calls, printed, on today's `vl` and the core. Today's answers were checked in C67 and C77 |
| Start order together with lists, records and closures: `gen.vl` has its own small language | Give `gen.vl` in `core-tests` an option that puts statements above the declarations they use. Its evaluator then runs the written order with S3.6's moves |
| `i64`, `f32`, sets, small integers | `gen.vl` of C118 has small integers; the other three are new |
| Exports and `extern` that calls back | By hand, from the 13 of `tools/c113/leftovers` |
| Edits that change what a function touches | Four pairs: a new read, a new write with and without a fact above it, a write moved into a callee |
| Mistakes across modules: a private name, a missing export, an assigned imported `const` | New kinds in `plant.vl` |

About a chapter's work, read-only on the repo. It can be done while chapters 3 and 4 are built.

## 9. Open
- Part 4's questions haven't been tried in a build. Methods and operators in unreachable code still aren't counted as calls (start-order page).
- `extern let`, strings and `u8[]` across the boundary, and `std:wasm` were never run in a trial.
- Today's compiler accepts a read at the end of the top level that S3.2 refuses (leftovers page). The core will refuse it, so it belongs on the list of changes for the switch.
- Which method wins in `x.f(a)`, a function in scope or the built-in one, is being written up for Robert (C124). Part A builds what he decides.

## 10. Decided while building start order (CORE-5a, 2026-12-24)
Page: docs/architecture/core/start-order.md. Code: `compiler/core/order.vl`, `compiler/core/effects.vl`.

| Decision | The program that shows it |
|---|---|
| What a function changes is read off the code that the walk wrote, and only once a call needs it. Nothing is recorded for it on the way, so the walk pays nothing and a new operation can't be forgotten: without a rule it may do anything | `const xs = [1]` / `function f() { return n }` / `const o = [xs]` / `print(f())` / `o[0].pop()` / `const n = xs.length`: refused |
| After a move the start is walked again in the new order. If that walk finds something wrong, the program is refused with the message for a declaration that stays | a declaration that rests on a value which an `if` above it narrowed |
| The end of the start is a run point for the first file's exports, also where the start calls nothing. Today's compiler accepts this one (D20995) | `let n: i32` / `export function f(): i32 { return n }` |
| A variable that a module leaves with no value is late for every module above it | library `export let n: i32`, `if c() { n = 1 }`; program `print(n)`: refused |
| Code after a `return` is walked, so its calls count | `function g() { return 1` / `f() }` above `const n` |
| A host function that may call an export back is left to CORE-5c | `extern` with a callback |
| Function values join at `order.vl:runs`: a new kind of event for making or naming one | none run yet |

## 11. Decided while building the host's side (CORE-5c, 2026-12-24)
Page: docs/architecture/core/walk.md ("The host" to "Nominal types"). Code: `compiler/core/hosts.vl`, `exports.vl`, `machine.vl`, `abi.vl`, `newtypes.vl`.

| Decision | The program that shows it |
|---|---|
| An export's parameter with no written type takes the type of the program's first call of it, then the first typed place its body puts it in, then the call that its own body leads back to; else it is refused, and so is a generic one that nothing calls | `export function f(x) { return shout(x) }` with `shout(s: string)`: `f(string)` |
| An argument to a type parameter says nothing of it | `shout(id(x))`: refused, as today |
| An exported `const` whose value is known is an immutable global. A variable of any other type than a number or a boolean is no export | `export const n = 3` |
| A call of an `extern` runs every export, as any call does in the order of a start: a declaration below moves above it or the program is refused. In a module below the first, this is asked once every module is walked | `callback-too-early` in core-tests |
| What a build says of its memory (heap base and limit, shared, io window) is a read of a named variable that `unit.vl` replaces with the number, so no walk rests on build settings | `__heap_base__()` |
| A lane is a literal, an offset may be a constant's name | `simd/error-lane-not-literal` |
| Operators over a nominal type run at the base. A literal mixes, a value of the base doesn't | `type N = new i32`, `n + 1` runs, `n + raw` is refused |
| A default is refused where its type names a type parameter | `function id<T>(x: T, y: T = 5)` |
| A declared operator is found as a method is, by its text; a getter by its name with a dot in front | `a + b`, `v.x` |
| An operator for a type parameter is refused where nothing dispatches to it, as today. This is asked of the whole program on each build | `function "+"<T>(self: T, o: T)` |
| A getter's body is judged from the code of its instances after the walk, not from its text | `linked/declared.vl`, "judges a getter again" |
| An `i32` at a type parameter that is bound to a nominal type needs a cast (T10.2) | `flat-generic-rows-branded` |
| Still refused by name: a record cast to a nominal type, a nominal value in a string, flat records with small-integer fields as values | `docs/architecture/core/declared.md` |
