# Making the new core the default

The repository holds two cores: today's (`compiler/check_*.vl`, `compiler/emit_*.vl`) and the new one (`compiler/core/`,
[core/README.md](../architecture/core/README.md)). `VL_CORE=old` or `new` names one for a command. Without it,
`compiler/core_build.vl:isNew` decides, and it says today's. This page lists what the change of that default needs.
Its numbers are measured on 2026-12-27.

## What holds

- The new core builds the compiler with both cores, and that compiler builds itself to the same bytes
  (`vl run scripts/new-core-fixpoint.vl`). A build of both needs
  `VL_COMPILE_GC_BUDGET=3584M`. `compiler/entry_tooling.vl` holds both, `compiler/entry.vl` today's alone.
- With both cores in `entry.vl` and `isNew = true` the compiler builds itself to the same bytes in CI, also after `wasm-opt`.
- `VL_CORE=old vl run scripts/both-cores.vl -- --check` compares both on every case, benchmark and documented example.
  It fails when a program that is in `scripts/both-cores/right.txt` stops being right, on a wrong answer, and on a
  mistake that only the new core accepts. `scripts/both-cores/known.txt` lists the differences known so far.

## What is left in programs

| Answer of the new core | Programs | What to do |
|---|---|---|
| right | 13,291 | |
| another error than expected, or other words | 603 and 497 | new expected results with the switch; read them for a worse message |
| refused or not built | 296 and 63 | read the message: most are valid programs that the new core still refuses; known.txt explains 8 |
| accepted, where today's refuses | 190 | known.txt has the reason of each; the 3 "to repair" are open |
| wrong | 85 | all in known.txt; the spec sides with the new core in each |
| a crash | 1 | no fault to repair first: an example that calls `exit` in the process that runs them all |

`--out FILE` writes a row for each program with its answer and the message. Counting the "not built" rows by message
shows what to build next: 9 of the 63 are "a result that holds itself", 4 "a variable that holds one of several
functions", 3 "what a test showed of a part, past this code".

**The 3 "to repair"** are a mistake in a function inside another that nothing calls (N5.3), a type parameter that
nothing decides, which is `never` (T9.6): the new core leaves it open, so a later use may give it a type, and a generic
whose type argument makes a union of a `new` type and its base (T10.2).
Any other case that expects a mistake and that the new core runs is right by the rule that known.txt names.

**Documented examples.** 843 are right. 50 have an error in other words: their comments change with the switch, because
the two cores share no words there. These differ in the answer:

- accepts what a rule allows, so the comment changes: `functions.md` t11-5.4 (`readonly R` of a record, T4.9) and
  `records.md` t4-9.5 (its `q` alone holds a new record, which takes its place's type by T4.5; with a type written on
  `q` the call is refused)
- refuses a valid program: `expressions.md` e11-3a.1, e13-2a.2; `functions.md` t11-2.5, t11-4.2;
  `statements.md` s2-2.1, s2-3.5, s7-2.3; `types.md` t2-7.1
- accepted by both cores: `functions.md` t9-11e.1, t9-12.3; `types.md` t2-7.2
- not looked into: `records.md` t4-9.1, `types.md` t3-2.3 and `modules.md` m6-2.1, refused by the parser and the import
  check that both cores share
- another output: the guide's `unions.md` prints `float` by T3.6, so the guide changes.

## What a trial run breaks

A full CI run with both cores in `entry.vl` and `isNew = true` (run 52093921582, of commit df007c28): the seed, its fixpoint, `tsc`, `vl-seed`
and the lint of `compiler/` pass. This is what fails, by cause. Of the
14,175 cases of the corpus 4,406 fail; the counts are of the first thing that each says.

**Expected results that change with the switch**

| What | How many | How |
|---|---|---|
| errors in other words, or at another place | the rest, about 2,000 | the "other words" and "another error" rows above |
| `@hint`: a "redundant type annotation" that only the new core gives, or that only today's gives | 1,049 and 355 | `both-cores` doesn't grade hints: read which of the two is right by cause before writing them |
| `@error`: a valid program refused, or an error more | 247 | the "refused or not built" rows above |
| `@warning`: one that only the new core gives, or in other words | 156 and 82 | read the first kind for false alarms |
| the oracle's facts of the checker | 437 | `node scripts/oracle/oracle.ts cases --write-adoptions` |
| a different output | 65 | the "wrong" row above |
| `@emit-error` cases that now compile | 18 | drop the directive |
| examples of `docs/spec/` and the guide | 65 | with the spec's change |

**Baselines.** `bench-fuel`: 50 rows of 73 benchmarks move past 5%, 28 of them down
(`scripts/bench-fuel.vl -- --write-baseline`). Self-compile: 742 G fuel, 1.02 GB live at its peak.
Seed size: 12.0 MB. Most of the 67 tests that fail in `tests/vl-opt` hold counts of today's code: new counts for
`closure_lift_shape`, `release_*`, `getter_body_shape`, `closure_copies`, `list_walk_hoist`, `rec_sroa` and
`const_walk_shape`, once someone has read that no optimization is lost.

**Tests of how today's core works**, which name it (`tests/vl/support/harness.vl:TODAY`) or go with it:
`tests/vl-instruments/probe_rollback`, two of `tests/vl-scripts/capability_matrix`, and `unsupported-lowering` in
`diag_code`, whose hook the new core lacks.

**Faults left in the new core**

- Findings without their code or data, which quick fixes and `--json` readers use (`diag_code`, 14 tests): the
  codes `ufcs-not-method`, `range-never-runs`, `narrowing-ended-by-call`, `self-fn-shadowed` and
  `empty-container-contradicted`, the category of a receiver of another type, and `recv` in `ufcs-not-imported`.
- `__load_f64__(p, D + 8)` with a constant `D` is refused: the offset has to be written out (`memarg_offset`).
- An integer `match` makes no jump table (`match_br_table`: 1 expected, 0 made).
- `std/json.vl` gets three warnings that look wrong: "this branch can never run (`p.err` is always `null`)" at 1288,
  and "nothing uses the result of `needsLiterals`" at 1452 and 1660, whose call is there for the error it gives.
  `lint-self` stops on them.
- `fnrep_flip_verify`: "not built yet: a function written through its type where others know the functions by name".
- Chains of 10,000 `else if`s or arms of a `match` overflow the stack (`deep_else_chain`, and 3 tests of
  `tests/node`, marked by `newCoreLacks` in `tests/node/support/lsp.ts`). Chains of 1,500 links work, 500 for an
  `if` that gives a value. Each link is a call inside the last one in `record.vl:holdNames`,
  `same_members.vl:under`, `stmts.vl:statementArms`, `matches.vl:armsFrom` and `exprs.vl:ifValue`, and the code of
  the links is nested too.
- The random programs of the oracle: 23 of 600 are refused, most as "not built yet".
- `vl type` writes types in other words, or lists other names (`vl_type`, 5 tests): not looked into.
- `program text: hints`: a refusal doesn't say that a literal made the type `f64[]`.
- Programs whose cost grows too fast in the scaling test (`tests/vl-scaling/scaling_shape.test.vl`), as the ratio at four
  times the size, which today's core keeps under 5: a chain of `let`s that each take the last one's `i64` (15), functions in
  one table (14), `for` loops over a list in one function (12), a long chain of operators (12), records that a union's arms
  give (7), nested value `if`s of records (7) and a function handed over again and again (7).
- `tests/vl-scripts`: `fromCodePoints` missing from what every file may call (M5.3).

## What a JavaScript host sees

`vl-abi` says which reference type takes the values of which other, and the loader refuses the rest by name
([js-embed.md](../architecture/js-embed.md)). Two hand-overs that today's core runs are refused: an `i32 | null` or
`f64 | null` given to a union of the number and another type, and a value of `"a" | 1` given to `i32 | string`. So is a
function inside a returned record whose type nobody wrote.

## What a user notices

Measured on one machine, both cores in one unoptimized compiler (`scripts/perf/wall-ab.vl`):

| | today's core | the new core |
|---|---|---|
| `vl check`, one line | 38 ms | 38 ms |
| `vl build`, one line | 39 ms | 38 ms |
| `vl build`, 343 lines (`games/roguelike`) | 96 ms | 90 ms |
| `vl check`, `compiler/parser.vl` with its imports | 0.84 s | 1.11 s |
| `vl build`, the same | 1.07 s | 1.34 s |
| the 73 benchmarks built with `-O`, run | 1 | 0.98 (0.58 to 1.18) |
| their modules | 320 KB | 305 KB |

The slowest against today's are `strings/char-scan` (1.18), `arith/intdivmod` (1.16) and `recursion/fib` (1.12).
`strings/keyword-match` allocates 3.9 times as often, `strings/slice-extract` far more often than today's few.
Holding both cores costs every command 12 ms (27 to 40 ms for one line), and makes the compiler 10.1 MB, not 8.1 MB.

## The build of the compiler

The heap has two halves of 2 GB, so what is live can't pass that.

| `vl build compiler/entry.vl`, holding | time | live at its peak | fuel |
|---|---|---|---|
| today's core alone | 52 s | 0.91 GB | 192 G |
| both, built by today's core | 215 s | 1.44 GB | 1,033 G |
| both, built by the new core | 190 s | 1.02 GB | 742 G |

CI fails a build of `entry.vl` that holds more than 1.57 GB. Built by today's core, both cores leave 9% of room for
more source in `compiler/core/`. So `entry.vl` takes both cores in the days of the switch, not before.

Of a build by the new core, what is live, in MB:

| | When the walk ends | At the end | Read until |
|---|---|---|---|
| instances: their code, and what walks noted of them | 273 | 94 | the notes until the layouts are known, the code until its bytes are made |
| types and the kept answers about them | 213 | 225 | the last function is made |
| syntax trees and tokens | 205 | 205 | the end, for the places that a trap names |
| finished code | | 117 | the file is put together |
| modules, names and open parts | 143 | 90 | the end, for the records that the next build takes |

The rest is texts and lists that several of these share.

## The change itself

1. `compiler/entry.vl` exports what `entry_tooling.vl` takes from `core_build`, `core_ask` and `ir_unit_map`, and
   leaves the choice of the core to `core_build.vl` instead of calling `setTodaysCore()`. The change is written and
   checked, with the scripts and tests that then need no tooling compiler: commit 835aef85, less
   `scripts/self-compile-baseline.json` and `scripts/self-compile-ledger.txt`, which are measured at that time.
2. `compiler/core_build.vl`: `let isNew = true`. The hosts, the scripts and the tests ask the compiler which core it
   takes (`coreIsNew`), or name one.
3. New expected results for the cases in known.txt that the spec settles and those above, the examples' 48 comments,
   and the 13 `// diverges:` marks that go. `docs/spec/` is owner-locked.
4. The baselines above.

Undoing it is step 2 alone. After a few days today's core is deleted, with its tests (`grep -rl "TODAY\|vlToday"
tests/vl`,
`"VL_CORE", value: "old"`), `scripts/both-cores.vl` and `VL_CORE`. Before the delete, what stays has to stop importing
from it: `compiler/driver.vl:Core` is the seam between the two.
