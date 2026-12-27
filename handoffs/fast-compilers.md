# What the new core can learn from fast compilers: handoff (2026-12-27)
Stopped early. No repo file was changed and there is no PR. Tools, profiles and the trial's diff: tools/fast-compilers/. Repo at bee98e0a (batch 43), one cloud machine, no cache.

## In short
- After batches 42 and 43 the gap is smaller than we thought. Compiling compiler/entry.vl on wasmtime, the new core takes about 1.15 times today's for a build and 1.3 times for a check. On Node its build is as fast as today's (53 and 56 s).
- Of the 10 s gap in a wasmtime build, 8.6 s is garbage collection.
- The new core does not walk more code than today's. It asks far more small questions per expression and makes twice the data in a check.
- One small trial made the check 11% faster on wasmtime and 5% on Node. The build got 4% faster on both, with the same bytes.

## Measured: whole runs of compiler/entry.vl (seconds)
| | new build | today's build | new check | today's check |
|---|---|---|---|---|
| wasmtime | 76.2 | 65.9 | 48.5 | 37.4 |
| of that, collecting | 13.7 | 5.1 | 6.6 | 2.9 |
| Node (compile only, with the profiler on) | 53.4 | 56.1 | 34.9 | 30.0 |

One run each, two at a time on 4 cores. The new core's check repeated at 49.9 and 51.0 with the compiler that the trial is compared with.
A small program (bench/apps/tiny-db, 157 lines, best of 5, wasmtime, whole command): new core 74 ms check, 88 ms build; today's 80 and 132.
The compiler with both cores in it (638 files) on Node, both at once: new core 117 s, today's 206 s.

## Measured: by phase (Node profile, seconds)
| | new build | today's build | new check | today's check |
|---|---|---|---|---|
| loading and parsing | 2.4 | 2.4 | 2.4 | 2.5 |
| checking | 27.5 | 23.7 | 27.2 | 23.2 |
| today's pass between checking and code | | 3.6 | | 3.4 |
| last checks and messages | 1.1 | | 1.2 | |
| choosing layouts | 2.2 | | | |
| making the code | 11.5 | 23.9 | | |
| writing the file | 1.1 | in the line above | | |
| garbage collection | 8.5 | 3.8 | 5.3 | 2.1 |

- The new core writes its first form of the code while it checks, also for `vl check`, which throws it away. So "checking" holds more there, and "making the code" less.
- Lints are not in this table, since the Node runner skips them. They are in wasmtime's checks. Start order is inside "checking" and was not timed apart.

## Measured: counts for one check
| | new core | today's |
|---|---|---|
| function bodies walked | 40,288 | 29,522 |
| expressions and statements visited | 1.73 M (`expr`) | 1.98 M (`checkNode`, statements too) |
| most asked type question | 241 M (`shapeOf`), about 140 for each expression | 373 M (`tyAt`) |
| data made | 18.3 GB, about 10 KB for each expression | 9.1 GB |

I did not count how many different functions there are, so bodies walked is not a number of repeats.
No function has more than 1.3 s of its own. By file, with map and string helpers charged to their caller (new check, 36.5 s): facts (`nulls.vl`) 3.8, type shapes 3.4, `storage.vl` 2.2, `record.vl` 1.6, `values.vl` 1.4, syntax tree 1.4, `fits.vl` 1.3.

## Corrections to what Robert was told
- "Today's core keeps facts in arrays, the new one in objects" explains the data made, not the time by itself. Outside garbage collection the two builds take the same time on wasmtime (62.5 and 60.8 s).
- The profile of 52 s and the figure "checking 22 s" miss the walk's cut stacks. It is about 27 s.
- Checking in parallel is not the biggest gap by file (below).

## The trial (trial-1.diff, about 100 lines, throwaway)
1. `record.vl:noteAsk` made a text key at each use of a name (2.07 M times). It now looks first at who asked last.
2. `storage.vl:testedAs` worked out again, for each function, what a tested union puts where. The answer rests on types alone and is kept.
3. `shapes.vl:unionOf` kept answers for two members only. It keeps them for any number.
4. `nulls.vl:bumpCall` read each name that a callee writes, for each caller. It keeps the two answers for each callee.

| | before | after |
|---|---|---|
| check, wasmtime, two rounds | 49.9, 51.0 | 44.8, 44.6 |
| check, Node, two rounds | 35.9, 34.6 | 33.8, 33.0 |
| build, wasmtime, one round | 74.3 | 71.1 |
| build, Node, two rounds | 53.2, 53.3 | 51.4, 51.1 |

The built file has the same bytes. NOT done: the random edit builds, both-cores, a review. I did not time the four parts apart.

## Checking in parallel, an estimate only
All 486 files of entry.vl are groups of their own, since no two import each other in a ring. By lines, the longest chain of imports is 62% of the program, so handing out whole files gives at most 1.56 times with 2 workers and 1.61 with 4, 8 or 64. Lines stand in for check time; I did not measure time by file. Reading saved results is about 1% of a file's check (older study, C119) and is not counted in.
Today's core has the longest files, and I did not work out the figure without it. TypeScript avoids the chain: each checker works out what it needs of other files again. Making code function by function has no such chain, but is only 11.5 s of a build.

## What fast compilers do
Read through search results, mostly not the sources themselves: the network refused ziggit.dev and mitchellh.com. Check before quoting.
- TypeScript in Go: [half of the gain is native code, half several cores](https://2ality.com/2025/03/typescript-in-go.html). [Four checkers by default, which repeat some work](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0-beta).
- Carbon: [flat lists indexed by small numbers for each stage](https://docs.carbon-lang.dev/toolchain/docs/). Its goal, second hand, is 1 µs a line for checking. Our new check takes about 65 µs a line on Node.
- Zig: [one untyped form for each file, a typed one for each function](https://tamnd.github.io/brain/research/assembly/aot/03_zig_self_hosted/), with types and values as numbers into one table.
- Go: [what importers don't need is cut from a package's summary](https://go.googlesource.com/go/+/go1.18.1/src/cmd/compile/internal/noder/unified.go).
- OCaml: [types are shared, and costly checks are put off](https://docs.huihoo.com/okmij.org/ftp/ML/generalization.html).
What we have already: types as numbers with one copy of each, saved results by file. What we lack: names as numbers. Ours are texts in facts, keys of functions and questions asked.

## Ranking
| | gain | basis | cost |
|---|---|---|---|
| 1. Finish the trial | check 5 to 11%, build 4% | measured | small: tests and a review |
| 2. Cheaper objects and copying in wasmtime (handoffs/short-lived-data.md) | build 79 to 67 s | measured in that study | medium: wasmtime's tests |
| 3. Sets of written names as numbers, each set kept once | at most 1.6 s of a 36 s check | profile (`endsOf` .9, `catchUp` .7) | medium |
| 4. Names as numbers everywhere | perhaps 2 to 3 s of 36 | guess from `__str_eq__` 1.0 s, text map lookups 1.4 s, less what 1 and 3 take | large |
| 5. A check that writes no code | unknown | not measured | medium: later steps read that code |
| 6. Each function's record in flat lists | at most part of the collecting, 6.6 s of a 48 s wasmtime check | guess | large |
| 7. Parallel work | 1.6 times at most by file | estimate | large, and no path is chosen |

## Next trials, and how to set them up
1. Apply trial-1.diff, build with nb.sh, then run tools/core-compile-speed/edits.py and `scripts/both-cores.vl --check`. "Make the new core compile faster" (thread (old thread)) owns this code. I have not sent it to them.
2. Written names: `endsOf` adds 26.6 M names in a check, about 630 for each walk. Give each set a number, keep the union of two sets, and let `Instance.ends` be that number. `solve.vl:spread` relies on the order in which `ends` grows, and `saved.vl` writes the names.
3. A check without code: have `code.vl:stmt` drop its statement in a check and count bytes with inst.py. First find who reads the code there (`endsOf`, `ownBuffers`, the last checks).
4. Flat records: count bytes by record type first. `Value`, `Fact` and `Walk` are the candidates.
5. Parallel: time each file's walk and put that in par.vl in place of lines, once today's core is gone.
