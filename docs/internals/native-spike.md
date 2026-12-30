# Native spike: report

A throwaway trial of the smallest part of stage N1 in [`native-backend-design.md`](native-backend-design.md).
The compiler writes x86-64 machine code and a static Linux ELF file itself, in vl, with no assembler, linker,
LLVM or libc. It covers numbers, control flow, calls, tail calls, number and boolean variables of modules, prints of
literals, whole numbers and booleans, traps, and a stack limit. Everything on the heap is out, and so are prints of
floats, linear memory, SIMD and atomics.

```sh
scripts/refresh-compiler.sh --quick
vl run scripts/native-spike.vl -- build prog.vl prog && ./prog
```

`VL_TEST_FAULT=native=1` makes `vl build` add the ELF file to the module as a custom section, so the Rust host is
untouched. `native=2` keeps every variable in memory, and `native=3` counts operations instead.

| file | lines | what |
|---|---|---|
| `compiler/native_x64.vl` | 288 | instructions, labels, the ELF file |
| `compiler/native_gen.vl` | 2,111 | registers, operations, calls, prints, traps, the count |
| `scripts/native-spike.vl` | 141 | builds, runs and compares with wasmtime |

## 1. Does closed Logical IR hold what a native backend needs?

For numbers and control, yes. No operation in the scalar part needed information that the IR lacks. The backend reads
the finished `IrFn` of each function after the shared passes, and nothing from the wasm writer.

For the rest, these places don't hold it yet. The first four matter, in this order.

| what is missing | where it is now | met by the spike |
|---|---|---|
| What list, string, map and record operations do. They are one IR node each, and their steps are written straight as wasm bytes. | `ir_lower.vl`, `ir_lower_ref.vl`, `ir_flat*.vl` | refused |
| The fields and the parent of a heap type. Only the encoded wasm type entry is kept. | `core/unit.vl:writeTypes`, `ir_unit.vl:unitTypeSet` | refused |
| What a module variable holds first, and constant records and lists. | `core/unit.vl:globalEntry`, `putFixed`, as wasm constant code | numbers worked out again |
| The start: which module starts run, and the fill of large texts. | `core/unit.vl:startsCode`, `text_data.vl` | starts only |
| Printing a float. | the Rust host | refused |
| 49 of the compiler's 610 shared helpers: the failing index and the flat list helpers. | wasm bytes in `gen_helpers.vl` | refused |
| Numeric functions have a wasm instruction number and no name (`RNumIntr.nxOp`). | `core/numbers.vl`, `number_ops.vl`, `casts.vl`, `values.vl`, `floor.vl` | yes, a table answers it |
| Source lines of traps. | rows beside the wasm code | not tried |

**The other 561 helpers are IR already** (hashing, map search and growth, string compare and join, UTF-8). `%` of floats
is one of them. The spike compiled that helper's IR as it stands, and it gives wasmtime's results. So a backend that
knows records, arrays and references gets most of the runtime without writing it.

**The wasm-only operations written by name.** A search finds 46 in 14 files of `compiler/core` (PR 14455 counted 43 in
14). This path meets one of them: the call that reports a failed cast (`casts.vl`). The others are tests, casts and reads of
references, which only programs with heap values have. They don't block a native backend, since each has a plain meaning:
`ref.cast` and `ref.as_non_null` copy a pointer, `ref.is_null` and `ref.eq` compare, `ref.test` reads a header. What they
lack is the layout table above, not another name.

**Function values** are numbers, and a call through one is a chain of compares and direct calls in the IR. That runs
natively as it is. Another stored form is a matter of speed, and doesn't have to come first.

**MachIR.** It doesn't earn its place yet. Registers are given out over the IR's own variables, by one linear scan
over the statement tree. That is 1.46 times as fast as variables in memory, and level with wasmtime. It would pay for
splitting a variable's life in two, for moving work out of loops, and for sharing work with aarch64. Decide it with the
compiler's own build as the benchmark, after step 9 below.

## 2. Results

**Test programs.** All 14,655 files of `tests/cases`. 819 run natively, and each gives wasmtime's output, exit code and
trap reason: 791 to their end and 28 to a trap; 544 of them state their output (`@log`). 11,633 are refused, each with the
operations that are missing. 2,196 don't build under the compiler either, mostly tests of its errors. The other 7 differ
because they are parts of programs with `extern` variables of a host, which the trial doesn't look at.

**Random programs.** 3,000 from `scripts/oracle/gen.ts`, with the prints of texts and floats turned into prints of
numbers and booleans: 923 run natively, 100 of them to a trap, and none differs. The compiler refuses 671 of the
rewritten ones, and 1,406 print a float or use `copysign`.

**Speed.** Milliseconds, best of 3 to 5, on one cloud machine. The wasm times include 34 ms in which wasmtime starts
and compiles; a native program starts in 0.3 ms. The ratio leaves the 34 ms out.

| benchmark | native | wasmtime | wasmtime, `-O` | native / `-O` |
|---|---|---|---|---|
| fib | 1062 | 1399 | 1510 | 0.72 |
| deeprec | 1524 | 1819 | 2039 | 0.76 |
| i64-accum | 312 | 490 | 403 | 0.85 |
| bitops | 413 | 485 | 489 | 0.91 |
| flatcall | 2081 | 2284 | 2269 | 0.93 |
| ackermann | 887 | 814 | 966 | 0.95 |
| bitcount | 273 | 296 | 309 | 0.99 |
| i32-accum | 313 | 351 | 350 | 0.99 |
| intdivmod | 376 | 412 | 413 | 0.99 |
| tailcall | 930 | 849 | 975 | 0.99 |
| flatcall-inlined | 2236 | 2280 | 2015 | 1.13 |
| mutual | 1232 | 1268 | 1107 | 1.15 |
| convert | 842 | 849 | 729 | 1.21 |
| lambda-hot | 269 | 242 | 255 | 1.22 |

The mean ratio is 0.97, against both wasm forms. These are small loops and calls, and say nothing about programs
that use memory.

## 3. The way to a compiler that builds itself

**What the compiler uses**, counted over its own build with the `-O` shape of the IR:

- 20,981 functions, 891,097 statements, 85,369 calls (10,279 in tail place), 905 module variables, 3,765 heap types.
- Records: 95,577 field reads, 7,945 new records, 5,519 field writes.
- References: 13,108 casts, 10,422 null checks dropped, 9,178 type tests, 7,003 null tests, 6,057 compares.
- Lists, 12 operations: 19,091 lengths, 18,094 reads, 9,630 list literals, 6,506 pushes, 928 writes; the other
  seven come to about 1,600.
- Strings, 15 operations: 4,870 compares, 2,175 joins, 432 appends, 418 slices; the other eleven come to about 180.
- Maps, 5 operations: 2,985 calls of helpers (find, keys, values, clear), 2,123 sets, 2,120 entry reads, 1,687 new maps,
  274 sizes.
- Numbers: whole numbers nearly throughout. 10 uses of linear memory. No SIMD, no atomics.
- **No host call at all.** The compiler imports nothing: the Rust host hands it the files and takes the module. A native
  one needs a small driver, whose Linux part is seven system calls: `open`, `fstat`, `read`, `write`, `close`, `mmap`
  and `exit`.

**What the collector needs.** 12,283 functions hold a reference over some call, 60,109 variables in all, so about five
in each such function. The register scan already knows which these are at each call, which is what a stack map lists.
A self-build allocates about 13.4 GB (measured under wasm for PR 14417), and at most 456 MiB live after a collection.
Programs of ordinary size need no collection, so the compiler can run natively, and be compared, before there is a collector.

**Steps.** Each can merge by itself, behind a hidden switch where it is native code. Steps 1 to 4 change no wasm byte,
or only where a benchmark agrees.

| | step | after | done when |
|---|---|---|---|
| 1 | Heap types as data: fields, parent, mutability. The wasm entry is written from it. | | same wasm bytes |
| 2 | First values of module variables, constant objects and the start order as data | | same wasm bytes |
| 3 | Encoder and ELF writer, with tests of their own | | tests decode each instruction form |
| 4 | Numbers and control, cleaned up from this spike | 3 | the programs of section 2 run nightly |
| 5 | Records, boxes, null, type tests and casts; memory handed out in a line and never freed | 1, 2, 4 | the test programs with records agree |
| 6 | Lists: the 12 operations and the flat list helpers | 5 | the same for lists |
| 7 | Strings: the 15 operations, literals, text prints; floats printed with `std:fmt`'s digits | 5 | the same for strings |
| 8 | Maps: the 5 operations over helpers that are IR already | 6, 7 | the same for maps |
| 9 | A driver in vl that reads the files and writes the module, over the system calls | 4 | it builds a program under wasmtime too |
| 10 | The compiler runs natively, without a collector | 8, 9 | same bytes as the wasm compiler on the test programs |
| 11 | Copying collector, with stack maps at calls | 5 | passes with a collection forced at every allocation |
| 12 | **The compiler builds itself natively** | 10, 11 | same bytes as the wasm compiler, twice in a row |

Side by side: 1, 2 and 3 at once; then 6, 7, 9 and 11, once 5 (or 4) is in. The longest chain is 3, 4, 5, 7, 8, 10, 12.

**To settle first.** How steps 6 to 8 get the operations' inner steps. Best is to write each once, in the IR, as the
shared helpers are, and to use it natively first. The wasm backend then takes it over one operation at a time, where its
code stays as good, and drops its own bytes. The other way, a second hand-written copy for native, leaves two copies of
every rule.

**What can wait.** The stored form of function values, names in place of wasm numbers, source lines in traps, and
MachIR. None of them stands before step 12.

**A risk that this trial doesn't answer.** `-O` leaves most inlining to `wasm-opt`, which native code doesn't have. Small
programs don't show it. Moving optimizations ahead of wasm helps here directly.

## Limits of the trial

- Written in one go and read by nobody else. It is not to be merged.
- Compared: standard output, exit code, and the engine's reason for a trap. Not compared: source lines, and the number in
  the message of a failed cast.
- Not tested: a processor without `lzcnt` and `popcnt`, which old ones lack.
- std has no way to mark a file executable or to run a program with a time limit; the script calls `chmod` and `timeout`.
