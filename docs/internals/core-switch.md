# Making the new core the default

The compiler holds two cores: today's (`compiler/check_*.vl`, `compiler/emit_*.vl`) and the new one (`compiler/core/`,
[core/README.md](../architecture/core/README.md)). `VL_CORE=old` or `new` names one for a command. Without it,
`compiler/core_build.vl:isNew` decides, and it says today's. This page lists what the change of that default needs.
Its numbers are measured on 2026-12-27.

## What holds

- The new core builds the compiler with both cores, and that compiler builds itself to the same bytes
  (`vl run scripts/new-core-fixpoint.vl`). Such a build needs `VL_COMPILE_GC_BUDGET=3584M`.
- `VL_CORE=old vl run scripts/both-cores.vl -- --check` compares both on every case, benchmark and documented example.
  It fails when a program that is in `scripts/both-cores/right.txt` stops being right, on a wrong answer, and on a
  mistake that only the new core accepts. `scripts/both-cores/known.txt` lists the differences known so far.

## What is left in programs

| Answer of the new core | Programs | What to do |
|---|---|---|
| right | 13,269 | |
| another error than expected, or other words | 596 and 489 | new expected results with the switch; read them for a worse message |
| refused or not built | 300 and 85 | read the message: most are valid programs that the new core still refuses; known.txt explains 8 |
| accepted, where today's refuses | 192 | known.txt has the reason of each; the 3 "to repair" are open |
| wrong | 85 | all in known.txt; the spec sides with the new core in each |
| a crash, no end | 1 and 1 | no faults to repair first: an example that calls `exit` in the process that runs them all, and types that never end |

`--out FILE` writes a row for each program with its answer and the message. Counting the "not built" rows by message
shows what to build next: 24 of the 85 are "what a test showed of a part, past this code", 9 "a result that holds
itself", 4 "a variable that holds one of several functions".

**The 3 "to repair"** are the example of a function that chooses by type as a value (T9.11g), a type parameter that
nothing decides, which is `never` (T9.6): the new core leaves it open, so a later use may give it a type, and a generic
whose type argument makes a union of a `new` type and its base (T10.2).
Any other case that expects a mistake and that the new core runs is right by the rule that known.txt names.

<<<<<<< HEAD
**Documented examples.** 836 are right. 52 have an error in other words: their comments change with the switch, because
the two cores share no words there. These differ in the answer:

- accepts a mistake: `functions.md` t11-5.4 (right by T4.9, so its comment changes); `records.md` t4-9.5; the
  guide's `objects.md` (an empty block, `{}` for no record type) and `soundness.md` (a constant string compared with another)
- refuses a valid program: `expressions.md` e11-3a.1, e13-2a.2; `functions.md` t9-9.1, t11-2.5, t11-4.2;
  `narrowing.md` n2-2b.1, n5-3.2; `statements.md` s2-2.1, s2-3.5, s7-2.3; `types.md` t2-7.1; the guide's `narrowing.md`
=======
**Documented examples.** 843 are right. 49 have an error in other words: their comments change with the switch, because
the two cores share no words there. These differ in the answer:

- accepts a mistake: `functions.md` t9-11g.2
- accepts what a rule allows, so the comment changes: `functions.md` t11-5.4 (`readonly R` of a record, T4.9) and
  `records.md` t4-9.5 (its `q` alone holds a new record, which takes its place's type by T4.5; with a type written on
  `q` the call is refused)
- refuses a valid program: `expressions.md` e11-3a.1, e13-2a.2; `functions.md` t11-2.5, t11-4.2;
  `narrowing.md` n5-3.2; `statements.md` s2-2.1, s2-3.5, s7-2.3; `types.md` t2-7.1; the guide's `narrowing.md`
>>>>>>> origin/master
  ("What ends a fact")
- accepted by both cores: `functions.md` t9-11e.1, t9-12.3; `types.md` t2-7.2
- not looked into: `records.md` t4-9.1, `types.md` t3-2.3 and `modules.md` m6-2.1, refused by the parser and the import
  check that both cores share
- another output: the guide's `unions.md` prints `float` by T3.6, so the guide changes.

## What is left in our own tests

- `tests/vl` with the new core as the default: one test fails, "adding a nested map shares its function slot through
  either
  handle" in `fnrep_flip_verify.test.vl` ("not built yet: a function written through its type where others know the
  functions by name"). Checks of how today's core works name it (`tests/vl/support/harness.vl:TODAY`).
- `tests/node`: every test passes but 11, which are marked as gaps of the new core (`newCoreLacks` in
  `tests/node/support/lsp.ts`), and `both-cores.vl --check` runs them all. A gap is reported and fails nothing:
  - what a diagnostic adds: where a type is declared, and what a literal with no annotation became, in 5 tests;
  - chains of 10,000 `else if`s, which overflow V8's stack, in 3 tests;
  - the hover of a name in an arm that no value reaches, in 2 tests;
  - the errors about undeclared names that follow a broken declaration.
- Two tests hook into today's checker and emitter and are skipped on the new core. They go with today's core.
- `tests/vl-scripts`: the examples above, the `// life:` marks of the new exports, two tests of today's emitter, and
  `fromCodePoints` missing from what every file may call (M5.3).

## What a JavaScript host sees

`vl-abi` says which reference type takes the values of which other, and the loader refuses the rest by name
([js-embed.md](../architecture/js-embed.md)). Two hand-overs that today's core runs are refused: an `i32 | null` or
`f64 | null` given to a union of the number and another type, and a value of `"a" | 1` given to `i32 | string`. So is a
function inside a returned record whose type nobody wrote.

## Memory of the build with both cores

The heap has two halves of 2 GB, so what is live can't pass that. `scripts/new-core-fixpoint.vl` prints the peak: the
build of `entry_tooling.vl` takes 159 s and peaks at 1.71 GB, with 1.69 GB still live at its end. So growth of a sixth
stops it, and holding less comes before the switch. Two things are not explained:
- The third part of #14207 was measured at 1.14 GB on its own branch. The merged state doesn't show that.
- The peak rose from 1.5 to 1.83 GB between 4db9a12d and 37a0926a (#14208 and #14211 are between them).

On that branch the end of the build held, in MB: types 263, syntax trees 239, finished code 236, modules 57.

## The change itself

1. `compiler/entry.vl` exports what `entry_tooling.vl` takes from `core_build`, `core_ask`, `ir_unit_map`, and leaves
   the
   choice of the core to `core_build.vl` instead of calling `setTodaysCore()`. `tests/vl/entry_tooling_exports.test.vl`
   and the `// life:` marks follow.
2. `compiler/core_build.vl`: `let isNew = true`.
3. `scripts/self-compile-gc.sh`: `export VL_COMPILE_GC_BUDGET=3584M`.
4. `playground/src/wasmCheckerBrowser.ts` passes `beside`, a second instance, as `wasmCheckerNode.ts` does.
5. `tests/vl/support/harness.vl:newCore` answers true unless `VL_CORE` is `old`.
6. New expected results for the cases in known.txt that the spec settles, the examples' 48 comments, and the 13
   `// diverges:` marks that go. `docs/spec/` is owner-locked.
7. New baselines: seed size, self-compile time, bench fuel. A default compiler grows from about 8 to 11.4 MB,
   unoptimized.

Undoing it is step 2 alone. After a few days today's core is deleted, with its tests (`grep -rl "TODAY\|vlToday"
tests/vl`,
`"VL_CORE", value: "old"`), `scripts/both-cores.vl` and `VL_CORE`. Before the delete, what stays has to stop importing
from it: `compiler/driver.vl:Core` is the seam between the two.
