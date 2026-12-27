# What the new core's output must keep to be as fast as today's (C115, 2026-12-24)

## Short answer

- Today's compiler makes 29 choices before or outside the shared IR passes that change some program's speed by 5% or more. **Most need a syntax node or are written by `ir_build.vl`, so a core that hands `ir_unit.vl` straightforward IR loses them,** and every test still passes.
- With 18 of them off, the 75 benchmarks run 1.16 times the instructions on average (`-O`: 1.15), and 25 (`-O`: 19) are over 10% worse. The worst is 40 times (building a string).
- Chapter 2's bar is within 10% on **each** of 19 benchmark files. With the choices off, these miss it in time: `arith/i32-accum` (1.9 / 1.9, `-O` 1.3 / 1.3), `arith/f64-accum` (1.0 / 1.4) and `lambda-hot` (1.1 / 1.4). So number 2 below is needed to pass Stop 1. **`recursion/tailcall` does not notice lost tail calls;** c2-tail-call does.
- 25 small programs hold today's counts: `tools/stop1/speed/`, checked by `counts.vl` there in 12 seconds. A compiler with the choices off is caught on 39 of its 50 rows.

**How it was measured.** Each choice was switched off in a copy of today's compiler, or, marked *twin*, the program was rewritten to do by hand what a plain compiler would. Times are the slowdown without the choice, **wasmtime / V8**, on a program made to rest on that choice, so they are upper ends and not averages. Master 49c699b8; noise about 5%.

## Chapter 2: numbers, strings, loops, functions

| # | Choice | Slower without it, plain | `-O` | Program |
|---|---|---|---|---|
| 1 | A `for` with few constant trips is written out (at most 16 trips and 640 nodes, no call, closure or write of the variable) | 1.6 / 2.1 | 1.4 / 1.9 | c2-constant-trips |
| 2 | A small counting loop runs several turns per test | 1.0 / 1.5; lists 1.3 / 1.6 | 1.0 / 1.0; lists 1.2 / 1.4 | c2-tiny-loop, c3-list-read |
| 3 | Small functions are copied into their callers in plain builds | 1.3 / 1.3 | same bytes | c2-small-call |
| 4 | A module `const` with a known value is that value, not a global read (*twin*) | 1.9 / 2.0 | 2.0 / 1.9 | c2-module-const |
| 5 | A top-level variable no function reads is a local, not a global (*twin*) | 1.1 / 2.0 | about 1.0 | c2-top-level-loop |
| 6 | One body per argument type, not one body on a union (*twin*) | 3.3 / 2.7 | same bytes | none, see below |
| 7 | A call in return position is marked as a tail call | runs out of stack | same | c2-tail-call |
| 8 | `s = s + x` grows `s` in place, for a parameter or a global too | 470 / 440 | 240 / 450 | c2-string-append-parameter |
| 9 | `a + b + c` and a template build one string, not one per `+` | 2.3 / 1.1 | 3.0 / 3.8 | c2-string-chain |
| 10 | An integer in a template is written straight into the result | 1.5 / 1.2 | 1.4 / 1.5 | c2-template-int |
| 11 | A comparison with a short string literal compares whole words | 2.1 / 1.7 | 2.0 / 1.7 | c2-string-literal-eq |
| 12 | A loop reads a string's (or list's) bytes, start and length once, before it starts | 1.5 / 1.4; lists 1.1 / 1.1 | 1.3 / 1.2 | c2-string-bytes, c3-list-read |

What chapter 2 must decide:

- **1, 2, before the first loop is written:** give every `for` over a range the shape in "Loop shape" below, and call `irLoopShape` when closing it. The IR finds what to unroll, but `ir_build.vl` writes the copies (`unrolledMain`, `copyPrologue`) from the syntax tree. The core needs a writer that copies the loop's IR with fresh temps. Number 1 falls out of the same writer.
- **3, when units are designed:** the inliner skips instructions with no syntax node (`irAt < 0`) and doesn't see across units. Either the core gives its instructions a place and offers its small functions to the inliner, or it types a small callee straight into the caller. Limits today: 16 statements, 26 with records.
- **4, 5, with module variables (step 5 of the walk):** keep a constant's value in the module's record, so an importer can use it, which makes that value part of what an importer asked. Note which module variables any function reads.
- **6, settled by the walk's design:** a body per argument type. It is listed because sharing one body between types to save compile time would cost this. No program rests on it, as it can't be lost by accident.
- **7, with the first `return`:** mark the call when nothing runs after it.
- **8, with the first string `+`:** without in-place growth, building a string takes the square of its length. The simplest single rule is today's `strSiteArmsAt`: remember, per place in the code, the last string built there and grow it if it is still the last. Today's second rule, for a local that is only appended to, halves the objects made (benchmark `concat-build` 1.4 / 1.1) and can come later.
- **9, 10, with templates:** gather the whole chain before emitting. An integer hole stays an integer up to the string builder.
- **11, 12:** `strEqLitOf` and `loopOpen` ask for a syntax node. Say in the IR that the operand is a literal, and that the loop doesn't change the value, or read the three fields before the loop in the core.

**Loop shape.** The passes only recognise: the test at the top, after nothing but lets; it leaves on `v < b` or `v <= b`, with `b` a variable or a constant, not a temp; last, `t = v + 1; v = t; br`. The counter is an `i32`. A list's length must be in a variable. Another shape is correct and silently slower.

## Chapter 3: lists, records, maps

| # | Choice | Slower without it, plain | `-O` | Program |
|---|---|---|---|---|
| 13 | Elements, fields and map values of a known type are stored without a box (*twin*, elements) | 8.4 / 3.7 | 5.7 / 3.3 | c3-list-read |
| 14 | `u8[]` takes one byte an element (*twin*, `i32[]`) | 3.1 / 2.4 | 2.8 / 3.4 | c3-byte-list |
| 15 | A loop that copies one list to another is one block copy | 16 / 110 | 10 / 15 | c3-copy-loop |
| 16 | A loop over a constant list is written out | 1.9 / 1.9 | 2.4 / 2.0 | c3-constant-list |
| 17 | A loop over a literal makes no list | 1.8 / 1.7 | 1.7 / 1.5 | c3-literal-walk |
| 18 | A list pushed to in a counted loop starts at its final size | 3.8 / 5.3 | 4.0 / 3.6 | c3-counted-push |
| 19 | `i32` map keys are hashed as integers (*twin*, string keys) | 2.8 / 2.3 | 3.1 / 2.8 | none |
| 20 | A map no code deletes from skips the check for deleted entries (*twin*) | 1.2 / 1.1 | 1.5 / 1.3 | none |
| 21 | `for k, v in m` walks the entries, with no list of keys and no lookups (*twin*) | 2.6 / 2.1 | 3.0 / 4.8 | c3-map-walk |
| 22 | `m[k] ?? d` makes no box for the missing case (*twin*) | 2.2 / 2.1 | 1.4 / 1.6 | c3-map-default |
| 23 | `-O`: a record passed to or returned from a function goes as its fields | no effect: the object is made today too | 1.7 / 1.8; returned 2.6 / 3.0 | c3-record-argument, c3-record-local |
| 24 | `-O`: a list of small records holds the fields side by side | no effect | 1.5 / 1.8 | c3-list-of-records |

What chapter 3 must decide:

- **13, 14, 19, already in chapter 1's storage rules:** check that the storage a list, field or key gets is the plain one wherever its type is one number, string or record type.
- **15 to 18, with `for` over a list:** 15 needs only the loop shape above plus `copyPrologue`. 16 and 17 need the walk to know that a list's elements are constants, or that a literal is used only by the loop. 18 needs the trip count and the pushes in one place (`listReserveSizedOf`).
- **20, before maps:** today this is a scan of the whole program. Under the core's rules it is a fact of a module's record ("deletes from a map of this type"), answered when the program is put together.
- **21, 22, with maps:** write both as their own forms. The general form of `m[k]` is an `X | null`, which boxes a number.
- **23, 24, before chapter 3's `-O` numbers:** `ir_flat`, `ir_rec_value` and `ir_rec_writes` skip core units because they need every use in the program. Either they learn to read units, or `-O` on records is slower. **This is the largest open question here**, because both conflict with building one module at a time: how a record travels depends on every caller.

## Chapter 4: unions and function values

| # | Choice | Slower without it, plain | `-O` | Program |
|---|---|---|---|---|
| 25 | A function taking a lambda is copied for each lambda passed, in plain builds too | 1.5 / 3.7 | 2.3 / 2.5 | c4-closure-argument |
| 26 | A stored function that captures nothing is called through a number, not an object | 2.2 / 1.5 | 1.8 / 2.2 | c4-stored-function |
| 27 | A `const` bound to a lambda is called directly (*twin*) | 1.1 / 1.3 | 1.2 / 1.2 | none |
| 28 | A union of literals (`"a" \| "b"`) is a small number (*twin*, strings) | 3.9 / 2.8 | 4.3 / 3.4 | c4-literal-union |
| 29 | A constant put in a union is one shared box | 1.6 / 1.1 | 1.4 / 2.4 | none |

- **25** also reads the whole program today. In the core it fits "a body per argument type", if the lambda's identity is part of the argument type.
- **26, 28** are storage rules, so they belong in the chapter 4 brief before any code. **27, 29** are small and local.
- An `i32 | null` returned from a function makes a box for each value today as well, so matching today needs nothing better there.

## What the shared passes give the core for free

Turning these off costs a lot, but they work on named IR operations and need no syntax node: splitting a local record into its fields (3.7 / 3.9 on c3-record-local), string slices without a copy (2.5 / 2.3 on c2-string-literal-eq), removing bounds checks (up to 1.3 / 1.7, **only** with the loop shape above), sharing a quotient and remainder, dead code, and the byte writer's small rewrites (up to 22% of instructions). They need `RListGet`, `RListLen` and the other named operations: with plain wasm operations all of this is lost.

## The core's `-O` against today's (CORE-7c, 2026-12-25)

Measured at #14011's head 348b693cf1, on master a3e9563034 (the table itself one merge earlier, 0be8aaba06): the 49 first-stop benchmarks the core builds, both compilers at `-O`.

- **Instructions:** 0.93 of today's on average (geometric). **Bytes:** 1.085 times (73,439 to 79,673). 15 modules are the same, byte for byte.
- **Time, clearly slower:** three rows, all on V8. On wasmtime none held up when timed again.

| Row | V8 | Why | Whose |
|---|---|---|---|
| struct-array-scan/main | 0.9 to 1.0 (was 1.8) | lists of small records are flat now | done 2026-12-25 |
| struct-aos/main | 0.9 to 1.1, V8 is noisy (was 1.4) | the same | done 2026-12-25 |
| str-eq/opt | 1.2 to 1.3, gone with the next PR | the walk sliced each string before a loop, with the clamping of `slice` | CORE-7c, `strings.vl:overViews` goes |

- **Noise:** the control (today's program run again) strayed by up to 20%, in a few rows more. Rows flagged once and not again: fib, char-scan, floatops, i64-accum, intdivmod/opt (now the same module). Trust instructions first.
- **Where the bytes come from:** loops the core unrolls and today's compiler leaves rolled (bitops, bitcount, floatops, f64-accum/main_global), each with fewer instructions.

Small programs (`tools/stop1/speed/counts.vl`), `-O`, against today's:

| Program | Instructions | Objects | Why |
|---|---|---|---|
| c3-record-local, c3-record-argument | 1.00 | 0, as today | small records cost no object |
| c3-two-layouts | 3.00 | same | a value of several layouts is read through a function (choice of chapter 1); time 1.4 to 1.6 on wasmtime, 1.1 to 1.4 on V8 |
| c3-constant-list, c3-literal-walk | 1.00 | 0, as today | choices 16 and 17, #14040 |
| c3-counted-push | 1.38 | same | today keeps the length in a local during the run; time 1.4 on wasmtime, 1.0 on V8 |
| c3-two-layouts-twin | 1.11 | 1,010, today 9 | the list is not flat |
| c3-list-of-records | 1.28 | not recounted | flat; time 1.0 |

**Plain builds, with #14040:** c3-record-local 0.87 and no objects; c3-constant-list 1.19; c3-literal-walk 1.09 and no objects; c3-counted-push 1.25; c3-map-walk 1.31, time 1.0 on wasmtime and 1.13 on V8.

**75 benchmarks at 1232c515a6** (C158, `tools/c158/res/`), averages new against today: plain 0.97 on wasmtime, 0.93 on V8, 0.99 of the instructions; `-O` 0.96, 0.95, 0.95. Slower when timed again alone:

| Benchmark | Slower | Why |
|---|---|---|
| arith/convert `-O` | 1.9 on V8 | the cast converted the number back to test it; #14051 brings it to today's time |
| strings/concat-build plain | 1.4 on both | the append tests that `s` ends its buffer, and the slice makes an object |
| collections/record-sort | 1.3 on V8 | its fill loop: c3-counted-push above |
| collections/struct-array-scan/opt | 1.25 on wasmtime | not looked into |
| games/raycast-fps | 1.2 on V8 | each cast held its own error report, so the function around it was not copied into its caller; #14051 brings it to today's time |
| strings/char-scan | 1.2 (`-O` on wasmtime, globals on V8) | not looked into |
| arrays/push-known-size | 1.15 on both | c3-counted-push above |

All rows (instructions as a ratio, then bytes today and in the core):

| Benchmark | Instructions | Today | Core | |
|---|---|---|---|---|
| algorithms_lambda-hot_opt | 1.00 | 1077 | 1077 | same |
| algorithms_mandelbrot_main | 1.00 | 3075 | 3060 |  |
| arith_bitcount_main | 0.76 | 262 | 580 |  |
| arith_bitops_main | 0.77 | 335 | 826 |  |
| arith_f64-accum_main | 1.00 | 720 | 720 | same |
| arith_f64-accum_main_global | 0.60 | 319 | 720 |  |
| arith_floatops_main | 0.85 | 463 | 1561 |  |
| arith_i32-accum_main | 1.00 | 478 | 478 | same |
| arith_i32-accum_opt | 1.00 | 391 | 391 | same |
| arith_i64-accum_main | 1.00 | 248 | 248 | same |
| arith_i64-accum_main_global | 1.00 | 252 | 248 |  |
| arith_intdivmod_main | 1.00 | 283 | 283 | same |
| arith_intdivmod_opt | 1.00 | 283 | 283 | same |
| arith_mixed-width_main | 1.00 | 930 | 930 | same |
| arrays_fill-sum_main | 1.00 | 1214 | 1146 |  |
| arrays_fill-sum_toplevel | 1.00 | 1318 | 1303 |  |
| arrays_push-growth_main | 1.00 | 1091 | 1023 |  |
| arrays_reverse-inplace_main | 1.00 | 1403 | 1389 |  |
| arrays_reverse-inplace_toplevel | 1.00 | 1519 | 1504 |  |
| arrays_struct-aos_main | 0.83 | 1218 | 1063 |  |
| arrays_struct-soa_main | 1.00 | 1805 | 1737 |  |
| collections_map-i32_main | 1.00 | 3086 | 3074 |  |
| collections_map-i32_toplevel | 0.97 | 3112 | 3074 |  |
| collections_map-record_main | 1.00 | 3419 | 3394 |  |
| collections_struct-array-scan_main | 0.73 | 1443 | 1299 |  |
| collections_struct-array-scan_opt | 1.00 | 2132 | 2118 |  |
| collections_struct-field_main | 1.00 | 1193 | 1193 | same |
| collections_struct-field_toplevel | 0.54 | 1025 | 1193 |  |
| games_falling-sand_main | 1.00 | 5077 | 5078 |  |
| recursion_ackermann_main | 1.00 | 312 | 312 | same |
| recursion_deeprec_main | 1.00 | 397 | 397 | same |
| recursion_deeprec_opt | 1.00 | 397 | 397 | same |
| recursion_fib_main | 1.00 | 174 | 262 |  |
| recursion_flatcall-inlined_main | 1.00 | 823 | 648 |  |
| recursion_flatcall_main | 1.00 | 445 | 445 | same |
| recursion_flatcall_opt | 1.00 | 445 | 445 | same |
| recursion_mutual_main | 1.00 | 506 | 506 | same |
| recursion_tailcall_main | 1.00 | 390 | 394 |  |
| recursion_tailcall_opt | 1.00 | 277 | 281 |  |
| strings_char-scan_globals | 1.00 | 2380 | 2597 |  |
| strings_char-scan_main | 1.00 | 2344 | 2597 |  |
| strings_keyword-match_main | 1.00 | 4954 | 5268 |  |
| strings_slice-extract_main | 0.70 | 2436 | 3462 |  |
| strings_slice-extract_opt | 0.41 | 2237 | 2745 |  |
| strings_str-eq_main | 1.00 | 3487 | 3598 |  |
| strings_str-eq_opt | 1.10 | 3630 | 4650 |  |
| strings_substr-search_main | 1.00 | 3528 | 4100 |  |
| strings_token-count_globals | 1.00 | 2571 | 2788 |  |
| strings_token-count_main | 1.00 | 2535 | 2788 |  |

## Tried and dropped, under 5% or no gain

- A jump table for `match` on integers: faster without it (0.8 / 0.9). Don't rebuild it.
- `T | null` for records as a nullable reference, captured values as fields and folded constant arithmetic: no time difference in plain builds beyond one V8 case (1.2 for the first).
- Quotient and remainder sharing: no benchmark moves 5%.
- `i32` instead of `i64` for a counter: 1.1 / 1.2 plain and nothing at `-O`. The language's typing rules decide it anyway.

## Limits

- "Off" for a *twin* is my guess at what a simple compiler would write; the core may do something else.
- CORE-2a isn't merged. What a unit loses was read from its boundary page and the code, not by running a unit.
- The choices were switched off one at a time, except for the total at the top, which leaves out the twins and `u8[]`.

### Tried and dropped: a string's header held across calls (2026-12-25)

A loop that indexes a string and calls a function that isn't inlined reads the string's header each turn (`ir_hold.vl`, `irWritesOnly` stops at the call), as today's compiler does. Holding it there is sound for a string in a plain local, and is written: `tools/core7c/hold-across-calls.patch` (+24 lines).
Not shipped: it changes none of the 50 benchmarks the core builds, and the two hand-written loops disagree. After / before, pinned to one core, 14 alternating rounds, mean of the 4 fastest:

| program (tools/late-reviews/14019) | wasmtime | V8 | wasmtime `-O` | V8 `-O` |
|---|---|---|---|---|
| call.vl | 0.96 | 0.95 | 0.97 | 0.96 |
| big.vl | 0.87 | 1.42 | 1.02 | 1.14 |

big.vl's code has strictly fewer instructions after, so V8's own choices make the loss; the cause was not looked for. Not checked on random programs.

## Flat lists of small records in the new core (2026-12-25)

- Choice 24 works for units: `ir_flat.vl:flatDecideUnits`. Random programs: tools/core7c/flatl.vl, counted with flatcount.py.
- In #14037: `a + b`, `xs.slice(..)` and a spread of a list from a parameter, field or shared variable are one array copy where the program stores no narrower records in that slot; `unit.vl:factOf` decides. A program that only copies such lists: plain 318 to 81 ms on wasmtime, 503 to 115 on V8 (today 75 and 119). `xs.push(...ys)` into such a list still goes element by element.
- c3-two-layouts with 100 times the rounds, so that start-up is a small part (ms, wasmtime / V8): today plain 127 / 279, `-O` 129 / 156; core plain 1,146 / 607, `-O` 1,439 / 287. The core's types were open (`sub`), so a failed `ref.test` looked up supertypes. Final types (#14044; the object of a function stays open): plain 366 / 509, `-O` 438 / 217.
- Not worth going further there: none of 162 programs from bench and tests/cases that the core builds reads a value of several layouts (2026-12-25). By hand, letting the wider record extend the narrower one took the loop from 312 to 188 ms (wasmtime) and 592 to 453 (V8); a cast and test in one instruction gained nothing.

## Fills, appends and module variables (#14054, 2026-12-25)

Instructions, core on master / with #14054 / today's compiler: gscale-view `-O` 22.61G / 18.41G / 18.41G; push-known-size `-O` 1,814M / 1,526M / 1,622M, plain 2,296M / 2,109M / 2,066M; concat-build `-O` 676M / 590M / 580M, plain 759M / 688M / 642M; record-sort `-O` 1,593M / 1,553M / 1,558M. Times were not measured. Nothing else in bench/ moves by 0.1% (data/bench-fuel-14054.txt).

- Tried and dropped: giving a list that nested loops fill its room, but keeping plain pushes: push-known-size 1,814M to 1,957M at `-O`, 2,296M to 2,825M plain. The gain comes from storing at a counter.

## Set variables, slices in joins and unchecked fills (bundle set-locals, next PR, 2026-12-25)

Plain builds, core with #14054 / with this / today: arm-read-wide 197M / 174M; roguelike 16.24G / 15.43G; rts 21.00G / 20.10G; tower-defense 13.56G / 12.94G; nbody 82.5G / 78.6G; treewalk 3.96G / 3.80G / 3.48G; concat-build 688M / 663M / 642M; dispatch-table 7.55G / 7.35G / 6.35G; c3-counted-push 1,092M / 831M / 852M. push-known-size `-O` 1,526M / 1,411M / 1,622M. rts `-O` takes 1.7% more instructions and the same time. All rows: data/bench-fuel-set-locals.txt.

- A unit's local of a reference used to be declared nullable and checked at each read. Producers must type function parameters, results and fields that are never null as non-null, or a store into such a local is an invalid module.
- What is left in treewalk and struct-alloc is copying between locals, which costs nothing once compiled. dispatch-table counts more instructions than today and takes no longer (V8 `-O` 0.29 s against 0.53 s), since the core tests the function's number and calls it directly.

## Element reads in unrolled loops and map walks (#14066, 2026-12-25)

Instructions, core before / with this / today: c3-map-walk 826M / 682M / 683M; c3-list-of-records 434M / 404M / 403M, `-O` 596M / 466M / 466M; c3-list-read 633M / 543M / 633M; arrays/fill-sum 14.86G / 13.26G. No benchmark takes more (data/bench-fuel-14066.txt). Random programs: tools/core7c/loops.py DIR.

- A read whose list header is held and whose index is proven puts the array on the stack before the index; written the other way round, each copy of an unrolled body stashes its index in a local, and binaryen can't fold a flat list's lane offsets.
- Left alone: c3-constant-list plain (1.19 in instructions, about 3% in time on both engines); c4-literal-union (1.84 / 1.50 in instructions; time level on V8, about 1.3 on wasmtime), which follows chapter 4's choice of shared strings.
- To see what binaryen gets: `VL_WASM_OPT` set to a script that copies its first argument before calling the real wasm-opt.

## Values in unions, and strings in str-build (2026-12-25)

Times against today's compiler, before / after (pinned, 9 alternating rounds): arm-read plain 1.34 / 1.04 wasmtime, 1.19 / 1.12 V8; `-O` 1.29 / 1.05 and 1.21 / 1.02; arm-read-wide plain 1.35 / 1.08 and 1.27 / 1.12, `-O` 1.24 / 1.17 and 1.23 / 0.98. A record behind a box cost a load and a cast at each read.
- Each box type is one member's own and final, so a test is one compare. The boxes of lists, maps and functions extend one open type, read where the member isn't known.
- str-build: 474M / 453M plain (today 430M), `-O` 402M / 384M (today 368M); in time 1 to 7% over today's.

## Flags in bytes, and fewer values in variables (bundle c117-boolean-lists, 2026-12-25)

`boolean[]` is on `u8[]`'s type. Time, new / before (wasmtime, V8): sieve over 5 million flags 0.68, 0.71; making a list of 2,000 flags 0.37, 0.60; reads and writes over 1,024 flags 0.97 to 1.07, 0.89 to 1.07. Roguelike on wasmtime varies by 20% between runs: compare the fastest of 16.
- `x + (if ..)` made the lowering write the function again with every value in a variable ("operand above a valued if's value"): 75 of 1,079 sampled programs, 2 now ("stack value read out of order"). keyword-match: 6% fewer instructions, 0.93 and 0.97 in time.

## Times against today's compiler, all benchmarks (core at c7ceca21, 2026-12-25)

Fastest of 4 alternating rounds, three at once; geometric mean of core / today over 118 programs: plain 0.982 wasmtime, 0.964 V8; `-O` 0.997 and 0.985. Rows: data/bench-times-core-vs-today-1225.txt. Single rows are noisy (identical files up to 1.27): retime one alone before believing it. Of 44 rows over 1.06, the retimed ones that stayed slow had the same code but for function numbers (fib, mandelbrot, reverse-inplace), so that is noise or code placement. unions/arm-read `-O` on wasmtime stays at 1.15. json-render isn't built.

## Against JavaScript and Rust on V8, `-O` (2026-12-26)

Start-up taken off, fastest of 3. Rust is the benchmark's `main.rs` built for wasm32-wasip1 at opt-level 3. Rows: data/bench-core-vs-rust-v8-1226.txt.

- JavaScript, 73 programs: the core is slower in three: arith/convert 1.97, strings/str-eq 1.40, arith/floatops 1.08. str-eq compares 8 bytes at a time by hand, V8's own strings use vector instructions; nothing to gain without bulk compares in WASM.
- Rust, 62 programs: more than 10% slower in tailcall 3.3, bitcount 1.9 (Rust adds in 32 bits and widens once), tiny-db 1.8 and chess 1.3 (causes in RANKED.md), struct-array-scan 1.8 (below), push-growth 1.7 (the engine clears each new array), fill-sum 1.5 (the loop is minimal; what is left is V8's own index check), lambda-hot 1.4, map-filter-reduce 1.3, fib 1.3, kv-pubsub 1.2. treewalk showed 2.3 once and is level with today's: noise.
- **Float to i32** (#14110): `i32.trunc_f64_s` behind the range test in place of the saturating one, and one range test (`abs(x + 0.5) < 2^31 + 0.5`) for a number from `floor`, `ceil` or `nearest`. After / before: `trunc(x) as! i32` 0.74 V8, level on wasmtime; `floor(x) as! i32` 0.79 V8, 0.98 wasmtime. Tried and left: to i64 (the trapping one is 6% slower on V8), one test for `x as! i32` without rounding (slower on wasmtime), `abs(x) < 2^31` with a second test behind it (wasm-opt merges the two and it gets slower, whatever the shape).
- **Late reads of flat lists** (`ir_flat_late.vl`, same bundle): struct-array-scan loads `c` only in the arm that uses it. Instructions 0.87; time 0.64 wasmtime, 0.97 V8. No other benchmark changes. Random programs: tools/core7c/late.vl.

## Plain builds: numbers that may be null, constants in unions (2026-12-26, branch `shape`)

- Row 29 is done: a constant put in a union, or where null fits, is one object of the module (`ir_lower.vl:rawConstBox`). In a function of over 2,000 statements each is made in place: 32,000 constants in one table took 12.8 s to build against 1.9 when they were shared.
- A number that may be null in a variable of one function is two variables (`core/null_numbers.vl`). A loop over such values: plain 0.79 V8, 0.80 wasmtime; `-O` 0.65 and 0.69 (one hand-written program, fastest of 3).
- 76 benchmarks, plain: 15 change, files 11% smaller in total, times level (geometric mean 0.996 wasmtime, 1.005 V8).
- Random programs: tools/core-null-numbers/ (gen.vl, cmp.sh), 900 with no difference. Today's compiler traps on one of them (program 78), so compare with the core before the change.
- Left: a constant test in an `if` that gives a value, in a loop and in `&&` keeps the ruled-out code in plain builds; `hits = hits + 1` counts as a read of `hits`; casts of constants and `1.0 / -0.0` aren't folded.
