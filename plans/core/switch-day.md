# Step 5: the day the default changes

C167, 2026-12-26. Tried in a throwaway tree on master aad5d5bc87 with #14181 merged in. Chapter 7's part 4 has the steps before and after.

## State on 2026-12-27, for someone who starts fresh
**Read this section first. Where the sections after it say something else, this one is right.** The same text goes into the repo as `docs/internals/core-switch.md` with PR #14234 (merged with batch 45; its memory lines are older than this page's). The PRs open at the wind-down that change these numbers: #14212 (unions of lists into generic functions, tests between function types), #14227 (functions added to an export's list), #14230 (less work after an edit), #14232 (lists filled by functions), #14233 (not ready: entries kept past a typed write). C167's programs and scripts are in tools/c167/ (switch-trial.patch there is outdated: use the steps below).

The compiler holds two cores: today's (`compiler/check_*.vl`, `compiler/emit_*.vl`) and the new one (`compiler/core/`,
[core/README.md](../architecture/core/README.md)). `VL_CORE=old` or `new` names one for a command. Without it,
`compiler/core_build.vl:isNew` decides, and it says today's. This page lists what the change of that default needs.
Its numbers are measured at 755a4a1b81 (2026-12-27).

### What holds

- The new core builds the compiler with both cores, and that compiler builds itself to the same bytes
  (`vl run scripts/new-core-fixpoint.vl`). Such a build needs `VL_COMPILE_GC_BUDGET=3584M`.
- `VL_CORE=old vl run scripts/both-cores.vl -- --check` compares both on every case, benchmark and documented example.
  It fails when a program that is in `scripts/both-cores/right.txt` stops being right, on a wrong answer, and on a
  mistake that only the new core accepts. `scripts/both-cores/known.txt` lists the differences known so far.

### What is left in programs

| Answer of the new core | Programs | What to do |
|---|---|---|
| right | 13,232 | |
| another error than expected, or other words | 587 and 482 | new expected results with the switch; read them for a worse message |
| refused or not built | 309 and 104 | read the message: most are valid programs that the new core still refuses; known.txt explains 8 |
| accepted, where today's refuses | 208 | known.txt has the reason of each; the 47 "to sort" and 10 "to repair" are open |
| wrong | 86 | all in known.txt; the spec sides with the new core in all but `functions.md#t9-5a.1` |
| a crash, no end | 1 and 1 | no faults to repair first: an example that calls `exit` in the process that runs them all, and types that never end |

`--out FILE` writes a row for each program with its answer and the message. Counting the "not built" rows by message
shows what to build next: 25 of the 104 are "what a test showed of a part, past this code", 9 "a result that holds
itself", 5 "a variable that holds one of several functions".

**The 47 "to sort"** are cases with several mistakes, of which the new core reports only some. For each, the spec says
whether the program is right (then known.txt names the rule) or the new core misses a mistake. `%` by a constant zero
(`arith/error-zero-divisor-computed.vl`) and a comparison that a constant decides
(`literal-unions/const-literal-impossible-compare.vl`) are missed mistakes.

**Documented examples.** 835 are right. 48 have an error in other words: their comments change with the switch, because
the two cores share no words there. These differ in the answer:

- accepts a mistake: `functions.md` t9-11g.2, t9-13.2, t9-13.3, t9-13.4, t11-5.4 (right by T4.9, so its
  comment changes); `records.md` t4-9.5; the guide's `objects.md` (an empty block, `{}` for no record
  type) and `soundness.md` (a constant string compared with another)
- refuses a valid program: `expressions.md` e11-3a.1, e13-2a.2; `functions.md` t9-9.1, t9-11e.2, t11-2.5, t11-4.2;
  `narrowing.md` n2-2b.1, n5-3.2; `statements.md` s2-2.1, s2-3.5, s7-2.3; `types.md` t2-7.1; the guide's `narrowing.md`
  ("What ends a fact")
- accepted by both cores: `functions.md` t9-11e.1, t9-12.3; `types.md` t2-7.2
- not looked into: `records.md` t4-9.1, `types.md` t3-2.3 and `modules.md` m6-2.1, refused by the parser and the import
  check that both cores share
- a wrong number: `functions.md` t9-5a.1, where `const k = 2147483647` goes to a function as an `i64`. The guide's
  `unions.md` prints `float` by T3.6, so the guide changes.

### What is left in our own tests

- `tests/vl` with the new core as the default: one test fails, "adding a nested map shares its function slot through either
  handle" in `fnrep_flip_verify.test.vl` ("not built yet: a function written through its type where others know the
  functions by name"). Checks of how today's core works name it (`tests/vl/support/harness.vl:TODAY`).
- `tests/node`: 111 of 810 fail, about 90 of them in the editor's tests. The others are `dts` (new expected text), `addr2line`,
  `effects_summary`, `module_id_stable`, `playground_worker`, chains of 5,000 or more `else if`s, which overflow V8's stack,
  and one line of `loader.ts`: a raw `null` for `boolean | null` is taken, which is right. Measured on batch 38; editor
  repairs since then are not counted.
- `tests/vl-scripts`: the examples above, the `// life:` marks of the new exports, two tests of today's emitter, and
  `fromCodePoints` missing from what every file may call (M5.3).

### What a JavaScript host sees

`vl-abi` says which reference type takes the values of which other, and the loader refuses the rest by name
([js-embed.md](../architecture/js-embed.md)). Two hand-overs that today's core runs are refused: an `i32 | null` or
`f64 | null` given to a union of the number and another type, and a value of `"a" | 1` given to `i32 | string`. So is a
function inside a returned record whose type nobody wrote.

### Memory of the build with both cores

The heap has two halves of 2 GB, so what is live can't pass that. `scripts/new-core-fixpoint.vl` prints the peak: the
build of `entry_tooling.vl` takes 159 s and peaks at 1.71 GB, with 1.69 GB still live at its end. So growth of a sixth
stops it, and holding less comes before the switch. Two things are not explained:
- The figures above are from before batch 45. That batch merged PR #14236 (the third part of #14207), which measured 1.14 GB on its own branch. Measure it once on master before planning memory work.
- The peak rose from 1.5 to 1.83 GB between 4db9a12d and 37a0926a (#14208 and #14211 are between them).

On that branch the end of the build held, in MB: types 263, syntax trees 239, finished code 236, modules 57.

### The change itself

1. `compiler/entry.vl` exports what `entry_tooling.vl` takes from `core_build`, `core_ask`, `ir_unit_map`, and leaves the
   choice of the core to `core_build.vl` instead of calling `setTodaysCore()`. `tests/vl/entry_tooling_exports.test.vl`
   and the `// life:` marks follow.
2. `compiler/core_build.vl`: `let isNew = true`.
3. `scripts/self-compile-gc.sh`: `export VL_COMPILE_GC_BUDGET=3584M`.
4. `playground/src/wasmCheckerBrowser.ts` passes `beside`, a second instance, as `wasmCheckerNode.ts` does.
5. `tests/vl/support/harness.vl:newCore` answers true unless `VL_CORE` is `old`.
6. New expected results for the cases in known.txt that the spec settles, the examples' 48 comments, and the 13
   `// diverges:` marks that go. `docs/spec/` is owner-locked.
7. New baselines: seed size, self-compile time, bench fuel. A default compiler grows from about 8 to 11.4 MB, unoptimized.

Undoing it is step 2 alone. After a few days today's core is deleted, with its tests (`grep -rl "TODAY\|vlToday" tests/vl`,
`"VL_CORE", value: "old"`), `scripts/both-cores.vl` and `VL_CORE`. Before the delete, what stays has to stop importing
from it: `compiler/driver.vl:Core` is the seam between the two.

## The first trial, 2026-12-26

**Result.** The switch works. The new core is compiled into the default compiler and answers by default. The seed builds it with today's core (A, 9.9 MB), A builds B and B builds C, all without host functions. B and C are the same 11,399,706 bytes. So `refresh-compiler.sh --prove-fixpoint` needs exactly its three compiles.

**Not possible on master before #14181:** the new core refused `compiler/core/build_records.vl` (a lambda named in another one lost what a test had shown). The gate missed it because its row built `entry.vl` alone, which leaves the new core out. The row now builds the compiler with both cores.

## Does `VL_CORE` reach the compiler that is built without host functions?
Yes. The host calls the export `setCoreNew`, which is no import. But the default seed leaves the new core out, so `VL_CORE=new` is refused there until the change below.

## What goes in before (this PR)
- The compiler holds the default (`core_build.vl:isNew`), and `setCoreNew` answers which core compiles. The native host and the editor ask it. So the switch, and its undo, is one word in one file.
- `VL_CORE=old` names today's core, and any other word is refused. Before, a typing mistake meant today's core.
- An older compiler without `setCoreNew` still loads, which the first of the three builds needs.

## What the switch's own PR has
1. `compiler/entry.vl` exports what `entry_tooling.vl` takes from `./core_build` and `./core_ask`. `tests/vl/entry_tooling_exports.test.vl` then wants those from `./entry`.
2. `core_build.vl`: `let isNew = true`.
3. `scripts/self-compile-gc.sh`: `export VL_COMPILE_GC_BUDGET=3584M`. Without it B takes 590 s and 416 collections; with it, 344 s and 162.
4. `playground/src/wasmCheckerBrowser.ts` passes `beside` (a second instance), as `wasmCheckerNode.ts` does where the new core answers.
5. Baselines written again: seed size, self-compile, bench fuel. `both-cores` keeps comparing, since it names both cores.
6. The error for `VL_CORE=new` without the new core goes, and so do the words "only the tooling compiler holds it" in `docs/architecture/core/`.

`trial.patch` has 1 and 2 as they were tried.

## What it costs until today's core is deleted
| | Today | After the switch |
|---|---|---|
| The compiler's file, not optimized | 8.1 MB | 11.4 MB |
| The same, optimized | | 9.0 MB |
| The compiler builds itself | about 50 s | about 340 s, the first run of a new compiler included |
| Rebuilt after one edit in the core, records kept | about 50 s | 437 s now (316 s from nothing): nothing is saved, see below |
| A one-line program | 0.02 s | 0.03 s |

The time is mostly today's core being compiled by the new one, so it falls when step 7 deletes it. Most of it is garbage collection near the 2 GB that can be live (1.56 GB is).

**To repair before the switch (C152 has both):** a build of the whole compiler saves no records, because `growth.vl:noteGrowing` takes some of its functions for growing ones. And a second build of `compiler/core/closures.vl` with records kept stops: one module's record grows past 128 MB.

The optimized compiler (`optimize-seed.vl --opt-only`, 19 s) builds the same 11,399,706 bytes.

## Our tests with the switched compiler
`tests/vl` without the two linked files, with the optimized compiler and nothing set in the environment: 852 pass, 92 fail (log: tools/c167/vl-tests-switched.log). Every failing file is one of these:

| Files | Who |
|---|---|
| Messages, warnings, `--fix` and places: `program_text`, `cli_text`, `ufcs_import_suffix`, `check_errors_last`, `check_hygiene`, `check_std_diag`, `check_redundant_type`, `widen_hint`, `home_renderer_warning`, `lossless_recovery`, `as_cast_trap_message`, `diag_position` | CORE-6a |
| Shape of the output: `shared_constants`, `immutable_const_global`, `named_litset_inline`, `global_reach`, `const_bool_if_fold`, `exhaustive_chain_elision`, `extern`, `union_return_sink`, `import_memory`, `trap_source_frames`, `shared_type_param_join`, `module_key_canonical` | C117: all twelve pass on both cores with #14196; `instance_split_pin` goes with step 7 |
| `vl type`: `root_imports`, `check_no_compile` (one), `cli_text` (one) | C169, #14179 |
| `inst_value_keys` | done: the file passes with `VL_CORE=new` on #14199 (6 of 6) |
| `deep_is_walker`: the JSON special case, dropped on purpose | the switch's PR |
| `entry_tooling_exports`: where the core's exports come from | the switch's PR |
| Today's core alone: `check_codegen`, `check_cost`, `check_dir`, `check_json`, `check_no_compile` (one), `compile_cache_build`, `compiler_trap_banner`, `fnrep_*`, `fn_set_rep`, `touch_set`, `ir_require_claim`, `invalid_module_*`, `instance_split_pin`, `vl_cli_exit` | the switch's PR runs them with `VL_CORE=old`; they go with step 7 |
| This machine: `std_fs_write` (GNU time), `compile_cache_keys` (another tree's host) | nobody |

## The spec's examples with the switched compiler
145 of 933 behave otherwise, 129 in the spec and 16 in the guides (tests/vl-scripts, `spec_examples`; log: tools/c167/vl-scripts-switched.log). The test wants part of today's message, so most of these are wording.

- **13 are right only on the new core.** Their `// diverges:` marks go in the switch's PR.
- **104 are refused by both, in other words.** Nothing accepts a mistake here. Some are "not built yet" and still correct as refusals. The spec's comments quote today's words, so the switch's PR (or one just before it) writes them again. That touches docs/spec, so Robert sees it.
- **28 differ in the answer.** One is right on the new core: `docs/guide/unions.md:240` prints `float` by T3.6, so the guide changes. #14199 repairs six (`functions.md` 288, 1883, 1894, 1900, 1909, 1916). The other 21, run again on #14199's head 299bde89, are below. The programs are in tools/c167/spec-examples/. The owners are my proposal.

| Example | What the new core does | Who |
|---|---|---|
| `functions.md:531` | **wrong number:** `const k = 2147483647`, then `next(k)` prints 2147483648; T9.5a says it wraps, since `k` is no literal | CORE-4 |
| `functions.md:23` | repaired in #14214: accepted named arguments on a function value | CORE-4b |
| `expressions.md:1329`, `:1322` | repaired in #14214: accepted `s(1, 2, 3)` where `s` holds a function with a rest parameter, and refused the right `s([1, 2, 3])` | CORE-4b |
| `functions.md:1857`, `:2001` | `:1857` repaired in #14214: accepted `"light"` for `typeof mode` where `mode` is `"dark"`. `:2001`, accepting `readonly typeof r` of a record, is right by T4.9: the example's comment changes with the switch | CORE-4b |
| `types.md:405` | **wrong number:** accepts `0x7FFFFFFFFFFFFFFF + 1` into `i64 \| i32` and prints -9223372036854775808 | C163 |
| guide `objects.md:77` | **accepts** `const o = {}`, where nothing says which record it is | C162 |
| guide `objects.md:91` | **accepts** an empty block (`if ready { {} }`), refused by the spec's section on blocks | CORE-6a |
| guide `soundness.md:121` | **accepts** `MODE == "release"` where `const MODE = "debug"` | CORE-6a |
| `records.md:96` | internal compiler error ("stack-order retry") at `==` of two records seen through one view | C163 |
| `functions.md:357` | repaired in #14214: refused a method bound that a field holding a function meets | CORE-4b |
| `types.md:108` | repaired in #14214: refused a type parameter that is `void` | CORE-4b |
| `functions.md:849` | refuses a union of lists passed to a generic function (T9.9) | CORE-4c |
| `functions.md:1121`, `narrowing.md:214` | refuses `x is T` and `xs is K[]` where no value can match, which these rules allow | CORE-4c |
| `narrowing.md:315` | refuses `let acc = n` after `n == 0`, then `acc += 3` | CORE-4: #14198 is about this; not run on it |
| `records.md:927`, `:1226` | refuses a `readonly` list of a wider union; a key that a view has and its map can't hold is not built | C163 |
| `types.md:955` | refuses `[s, 9000000000]` with an `f32` beside it, where the join is `i64 \| f32` | C163 |
| `statements.md:1206` | no warning for a `match` arm that can never match | CORE-6a |

## Mistakes that both-cores doesn't count
A test case that expects several errors is graded "other error" when one is missing, and that group never fails `--check`. So an accepted mistake can hide in it. 59 cases do: with the lines the new core complains about blanked, it accepts the rest and today's compiler refuses it. List and tool: tools/c167/hidden-accepted/ (measured on #14199's head). Some are right by the spec and belong in known.txt with their rule; the others are accepted mistakes, for example a `match` arm `5000000000` on an `i32`, and `%` by a constant 0. Each needs its owner to say which.

## Tried since
- **One release file:** builds (37 MB) and works by itself. On Node and Bun the engine tests pass (13) and 147 of 147 programs agree. Deno isn't on this machine; CI has it.
- **`tests/vl/core/linked.test.vl`** (853 s) and **`linked_values`** (794 s) pass.
- **`tests/node`:** with the new core and #14201, 688 pass and 111 fail (log: tools/c167/node-tests-new-core.log). About 90 are the editor's: C169 has a list of four causes. The rest: `dts`, `addr2line`, `effects_summary`, `loader`, `module_id_stable`, `playground_worker` and chains of 5,000 or more `else if`s, which overflow V8's stack (C167). With `VL_CORE=old` all but one pass, as today, once C167's next PR has the tests and the playground name their core.
- **JavaScript handing values back** (PR after #14208, `tools/c167/next/`): a program says which of its reference types takes the values of which other, and the loader refuses the rest by name. 51 types against each other: no wrong answer. A returned function whose type nobody wrote is handed out at the type it has (`mkl` into `ap` prints 15, as today). Still refused: such a function inside a returned record. One line of `tests/node/loader.ts` changes at the switch: a raw `null` for `boolean | null` is taken, which is right. A change for a host: an `i32 | null` or `f64 | null` handed to a union with the number and another type (`i32 | string`) is refused by name, and so is a union of literals with a number in it (`"a" | 1`) handed there; today's core runs both.
- **Playground:** its checks pass, and with the new core its editor tests pass but for six (`playground_lsp_wasm` 19 of 22, `playground_completion` three). So the fallback, an editor on today's core, looks unnecessary.
- **`tests/vl-scripts`:** besides the examples, two emit-refusal-hook tests (today's core alone), the `// life:` markers of the new exports (the switch's PR), `fromCodePoints` missing from what every file may call (M5.3), and five `vl type` tests (C169).

## Left before the switch
| What | Who |
|---|---|
| Records kept for a build of the whole compiler, and the record past 128 MB | C152 |
| Two wrong numbers, seven accepted mistakes and the internal error above | CORE-4, CORE-4b, CORE-6a, C162, C163 |
| Valid programs still refused, up to the bar of 99% right and none wrong. Batch 34: 11,081 of 11,465 right (96.6%). Most of the rest is known.txt's 239 programs, where the spec sides with the new core in all but the 8 refused and 1 endless | all core threads |
| New expected results for those programs, so that the default passes its own test cases | C167 |
| The other examples above | as in the table |
| The hidden mistakes, now "to sort" in known.txt: 56 of 57 left once C167's second PR lands. `both-cores --check` fails on any new one since #14208 | the owners |
| Messages, warnings, `--fix`: 12 test files | CORE-6a |
| Editor and `vl type`: what #14201 leaves of `tests/node` | C169, and C167 for the files named above |
| Tests and playground that start the compiler without naming a core; the switch's own PR; new words in the spec's comments | C167 |
