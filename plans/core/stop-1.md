# The new core's first stop

2026-12-25. Measured on commit 1232c515a6 (master 743b3a2c9a with batch 6 and #14040; both are on master since), unless a line says otherwise. "Today" is the compiler that ships now.

**Short version.** Checking and building take under half of today's time, and about a twentieth where types are left out. The programs it makes are as fast as today's or a little faster. After an edit in one function it walks one module again, and 1,000 random edits missed no error. It can't take over yet: 4,623 of the 11,430 programs that should run are right, and most of the others wait for unions.

## Speed of `vl check` and `vl build`

Processor time, new against today, from nothing. "Functions" is the size of the generated program.

| | 1,000 functions | 2,000 | 4,000 |
|---|---:|---:|---:|
| check, types written | 0.21 s / 0.49 s | 0.45 / 1.12 | 0.98 / 2.23 |
| build, types written | 0.44 s / 1.04 s | 0.93 / 2.04 | 1.94 / 3.90 |
| build, types left out | 0.41 s / 7.2 s | 1.05 / 21.9 | 2.53 / 49.5 |

No size is slower than today, so there is nothing for you to decide here. With types left out, a program four times as large takes 6.2 times as long (today 6.9 times); the instructions grow in step with the program.

**After an edit in one function,** 2,000 functions in 20 modules (#14027, measured at commit d47bd5c810, now in master):

| | New | Today |
|---|---:|---:|
| build | 0.29 s | 0.95 s |
| check | 0.34 s | 0.83 s |
| check, nothing changed | 0.34 s | 0.006 s |

- One module of 21 is walked again, or two when the function's parameters or result change. Its thread counts one function generated again; I did not measure that.
- **1,000 random edits:** every result was the same as a build from nothing, errors included.
- Most of the time that is left goes to reading every file and loading what was saved. `vl check` with nothing changed must skip that before the switch.

## Speed of the programs it makes

75 of the 99 benchmarks build. I ran three at a time, one core each. New against today, average time; under 1.00 is faster:

| | wasmtime | V8 | Instructions | Size |
|---|---:|---:|---:|---:|
| plain | 0.97 | 0.93 | 0.99 | 0.95 |
| `-O` | 0.96 | 0.95 | 0.95 | 1.05 |

Single runs vary by 10% and more, so I timed again each one that looked slower. Seven are: casts from `f64` to `i32` (1.9 on V8), adding one character to a string (1.4, plain only), sorting records (1.3 on V8), a scan of small records (1.25 on wasmtime), raycast-fps (1.2 on V8), reading a string by character (1.2), and filling a list in a counted loop (1.15). Two smaller ones were fixed in #14040. #14051, merged, brings the casts and raycast-fps to today's time, and the output-speed thread is working on the string and the list.

## Programs that are right

| | All | Right | Not built yet | Refused by mistake | Wrong answer, accepted or crash |
|---|---:|---:|---:|---:|---:|
| Should run | 11,430 | 4,623 (40%) | 6,429 | 367 | 6 |
| Should be refused | 1,878 | 487 | 790 | | 47 |

- For 5 more that should run, no right answer is on file. Of those that should be refused, 554 more are refused with other words or another error.
- **What holds the rest back:** 4,254 wait for chapter 4 (unions, type tests), 346 for chapter 3, and 2,196 name a smaller gap such as a variable that holds one of several functions. None of std's 28 test files and none of the 5 compiler modules tried builds yet.

## Lines

Counted in `compiler/core/`, 31,809 in all. "Expected" is an estimate from before the work.

| Chapter | Now | Expected | |
|---|---:|---:|---|
| 1 Types and storage | 5,502 | 4,642 | done |
| 2 The walk | 12,400 | 6,825 | done; its files also hold what later chapters added |
| 3 Lists, maps, records | 4,596 | 7,400 | nearly done |
| 4 Unions, function values | 1,214 | 8,800 | started |
| 5 Start order, std, the rest | 3,704 | 4,400 | well on |
| 6 Errors | 3,195 | 12,300 | started |
| 7 The editor and the switch | 1,198 | 6,000 | started |

Chapters 1 to 3 hold 22,498 lines against 15,000 planned and 17,000 to 21,000 expected. The whole was estimated at 50,000. I now guess 50,000 to 60,000. Today's core is about 400,000.

## What users will notice at the switch

- An exported `[]` that only another module fills needs a type.
- An `(i32 | string)[]` no longer fits `readonly (f64 | string)[]`.
- `is` no longer turns parsed JSON into a record; use `at(j, "port")`.
- An empty list that met a typed list has that list's type, so `is` can answer differently.
- A method written for `P` can't be called with a dot on a declared type `Q` that only has the same fields and more.
- A plain function and a method of one name can't both be imported.
- Code that no call's types can reach is skipped, so some correct programs that are refused today run.
- A map entry can be read right after it is written, without a test for `null`.
- Many error messages are shorter and point at the call.

The rarer ones, with examples and counts: [changes-at-the-switch.md](changes-at-the-switch.md).
