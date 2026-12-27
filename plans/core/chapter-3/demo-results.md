# The edit demo for the new core: results (2026-12-25)

Measured on #14063 (8d98895d28, in batch 11), a compiler built from `compiler/entry_tooling.vl`, on 4 cores. Both compilers run on the same host. Bench: `tools/stop1/` (README there).

## Robert's two conditions

**A small edit reuses unchanged modules and misses no error.** 10,000 random edits over 400 programs of 3 to 14 modules with functions, records, lists and maps (seeds 101 to 140):

- After every edit the reused build gave the same status, messages, places and bytes as a build from nothing.
- 1,651 edits put a mistake into a program that built, and 1,496 took one out.
- 13.4% of the modules were walked again. None was walked without a reason. What counts as one comes from the bench's own model, which I corrected four times on the way: each time the core was right that a caller learns something new (which field a call writes and of which type, a constant in a new record, whether a result is new).
- Two faults planted in the core were caught: a reused module that isn't asked again about a write that breaks a record (a missed error, within 76 edits; the bench needed the edit `wider` for it, and showed nothing in 450 edits before), and old code kept after a type's storage changed (within 51).
- 1,027 edits whose answers come from a model of the spec: one refusal, which the spec asks for (an exported function of the main module without types, whose only caller the edit removed).
- 348 tests built behind an unrelated module: nothing changed.

**Speed.** Processor time in ms.

| A program of 31 modules, 3,000 functions, 22,142 lines | today | new core | modules walked |
|---|---|---|---|
| from nothing | 1,308 | 995 | 31 |
| a comment | 1,268 | 567 | 1 |
| a function's body | 1,281 | 575 | 1 |
| a body in the lowest module | 1,273 | 555 | 1 |
| a record with more fields put into a list | refused | 634 | 1 |
| a mistake | 941 | 543 | 1 |

`vl run large.vl -- --mods 30 --fns 100` measures it.

| One file, from nothing | today | new core | |
|---|---|---|---|
| 1,000 functions with types | 773 | 457 | -41% |
| 4,000 functions with types | 3,150 | 1,979 | -37% |
| 1,000 functions without types | 5,607 | 515 | -91% |
| 4,000 functions without types | 32,724 | 2,195 | -93% |

Twice the program takes twice the time: from 1,000 to 4,000 functions the time per function grows 1.13 and 1.11 times.

**What the output costs** (27 small programs, instructions against today's, bar 1.10): all 11 of chapter 2 are inside. Of chapter 3's 13, #14066 brings c3-map-walk and c3-list-of-records to 1.00. Left: c3-constant-list plain 1.19 (about 3% in time), c3-two-layouts plain 1.74 and `-O` 3.00, its twin plain 1.11 (records of several layouts in one list; no benchmark or case reads such values in a loop).

**The repo's benchmarks built by the new core** (`output` part, 2026-12-25): 25 builds that differ in bytes were timed. Instructions: none above +0.2%, middle 0.0%, best -40%. V8: none above +2.6%, best -33%. wasmtime: middle +0.9%, three rows above 10%.
Those three run the same number of instructions; none is a fault of the core.
- `recursion/ackermann`: 14 runs each give the same fastest time (871 and 863 ms).
- `recursion/fib -O`: with the two functions in swapped order in both files, today's is the slower one.
- `recursion/deeprec` (5,000 calls deep): where its stack frames start decides. Today's program with 1 or 3 empty calls around it takes 2.0 s, with 0, 2 or 4 it takes 1.7 s. The new core's start function makes one such call.

## What this does not show

- After an edit about 0.55 s is left for 22,000 lines although one module is walked: parsing, reading what was kept, and writing the file.
- No edit in the bench changes a list from `u8[]` to `i32[]`, and none is built at `-O`.
- The programs hold no unions, function values or std calls. Those belong to the chapters that build them.
- Of the 11,431 repo programs that should run, 9,136 give the right answer on the new core; 2,267 are refused, most of them by name as not built yet; 21 are wrong, and 92 of 1,878 programs that should be refused are accepted; all are listed in `scripts/both-cores/known.txt`.
