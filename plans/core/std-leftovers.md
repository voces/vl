# What the new core's chapters leave out: memory, SIMD, small integers, field walks, `extern`, exports

Status: reviewed by the study thread (`chapter-5-study-review.md`, part 4); the integrator accepted the order. From C113, 2026-12-24. Read-only study. Code: `tools/c113/leftovers/` (a copy of step 19 with start order and what is described here).

## Answer

- **Nothing here needs a new idea or a chapter of its own.** Memory, SIMD and atomics are one table; the rest fits chapters 2, 3 and 5.
- **Tried: memory, SIMD, number operations by width, `extern`.** About 200 changed or added lines take std's test programs from 404 to 492 of 578, and the repo's from 10,169 to 10,336 of 11,098.
- **Small integers matter most of what is left**: 137 repo programs that should run stop there. Chapter 1 already has the four types; chapter 3 has to read and write them as list elements.
- **My guess for all of it: 1,100 to 1,900 lines**, against the 7,000 of chapter 5.
- **Order**: number operations in chapter 2, small integers in chapter 3, the others in chapter 5. SIMD, `flat` types and field walks could wait longer without holding anything up.

## The parts

"Today" counts the lines of functions that mention the thing at least twice. It is a rough upper bound, since such functions do other work too.

| Part | Today | New core, guess | Measured in the throwaway | Repo programs that run |
|---|---:|---:|---|---:|
| Memory, atomics, SIMD | about 4,000 | 200 to 300 | about 115 | memory 109 of 135, SIMD 57 of 67 |
| Number operations by width (`std:math`) | not counted | 100 | about 20 | 24 std programs more |
| Small integers | not counted | 150 to 300 | none | 51 of 203 |
| Walks over a type's fields | 1,440 | 300 to 500 | none | 6 of 17 |
| `extern`, exports, host functions | 3,900 | 300 to 500 | about 50 | `extern` 9 of 9 |
| `__callsite__`, `flat` types | 150 and 250 | 100 to 200 | none | 0 of 4, 3 of 25 |

### Memory, atomics, SIMD
- **Rule**: a low-level operation is a name, its argument types, its result type and one WASM operation. Arguments are delivered to those types like any call's. Lane numbers and offsets must be literals.
- **Effect**: all of linear memory is one place. A load looks at it; a store, a grow and an atomic change it. The start-order rule then works unchanged: a `const` that reads memory doesn't move above a store.
- **Leave room for**: `v128` as a number type that is never converted, with its own global default and box. `new v128` needs nothing extra.
- **In the real core**: today's table (`check_intrinsics.vl:intrinsicOf`) already gives opcode, operand types and result, so the new core can read it and needs no list of its own. In the throwaway the name is enough to derive the operation, because it writes text.
- **Still open**: a getter may not call an atomic that waits (a rule for chapter 6), and an intrinsic used as a value.

### Number operations by width
- **Rule**: `min`, `max` and `abs` keep an integer type; the others are for floats. A literal takes the other argument's type, or the type wanted. Unsigned comparisons give `boolean`.
- **Leave room for**: the wanted type has to reach the arguments. Chapter 2 has this for operators.

### Small integers
- **Rule (T1.3)**: `u8`, `i8`, `u16`, `i16` are storage, never the type of a value. Reading such an element gives `i32`; writing takes an `i32` and keeps its low bits; a literal must be in range. A cast to one (`as? u8`, `as% u8`) is a range test or a wrap whose result is `i32`.
- **Leave room for**: a list's element type is not always the type its elements have when read. Every place in chapter 3 that takes an element's type must ask for the read type. Two lists of different widths are different types, also for `is`. **Corrected (C118):** `==` compares them by value where both are members of a union (`u8[]` with `i32[]`, not with `i64[]`), and refuses them side by side. Tried with real storage since: `chapter-3-containers.md`, part 4.
- **Measured**: with the four names simply read as `i32`, 89 of the 137 programs already pass. 23 print something else, all over the low bits or a cast, and the others are small gaps. So the rest of the language doesn't depend on them.

### Walks over a type's fields (T9.12)
- **Rule**: `for field f: F in T` is written out once per field while the instance is walked, with `F` bound to the field's type and `match F` decided then. The throwaway already decides `match T` that way, and it walks per instance, so no template step is needed.
- **Leave room for**: one source node walked several times in one instance. Whatever is recorded by node (types of sites, events, blocks) must also carry the field. **This is the one thing here that costs much if added late.** Chapter 2 should key what it records by node and copy, where the copy is 0 everywhere else. No construct walks a block twice in one instance yet, so chapter 2 needs one test that does it by hand.
- A record under construction (S2.3) needs definite assignment per field.
- Not tried. Of 17 repo programs with one, 6 run. No std module uses it, so it doesn't hold up std's tests.

### `extern`, exports and host functions
- **Rule**: an `extern` is a function with a signature and no body; its call is a run point for every export of the entry module, unless std declares that host function. An export is an instance at its written types, walked even if nothing calls it.
- **Effect**: a host call prints and may do anything the exports do. Its instances carry one more flag, "reaches the host".
- **Leave room for**: the list of the entry module's exports, known only when the last module is settled. Only the entry module's grading reads it, so no other module's answer depends on who imports it.
- **Still open**: strings and `u8[]` across the boundary, `extern let`, `extern` checks (4 programs that should be refused aren't), and the `.d.ts` output, which can stay as it is.

### `__callsite__` and `flat` types
- `__callsite__` as a default is the place of the call, so it is filled in where the default is. `std:test` and `std:panic` need it.
- A `flat` type gives sizes and offsets as constants. `mem_layout.vl` (155 lines) computes them today but reads the old emitter's state, so it needs a new source for the types.

## The holes in the start-order page, closed

Tried with 13 small programs, all right, and the repo's `extern` cases:
- **`extern` that calls back**: also through other functions and a lambda (`bad_deep`, `bad_value`).
- **The end of the top level**: it is a run point for the exports. **Today's compiler misses this**: `export function e(): i32 { return n }` with a `let n: i32` that is never assigned passes `vl check`.
- **Calls in unreachable code**: counted by the function's name, without walking the code. Walking it could raise types from code that never runs. Only calls by name are covered; methods and operators there still need it.

## What got worse

8 of the 13,391 repo tests, against 178 better. All 8 must be refused: 5 are checks on `extern` declarations and 3 are rules about what a getter may do.

## Order

| Chapter | Takes | Why there |
|---|---|---|
| 2 | Number operations by width; the key "node and copy" for everything recorded | Numbers are its subject, and the key can't be added cheaply later |
| 3 | Small integers | They exist only as list elements and `flat` fields |
| 5 | `extern`, exports, host functions, memory, `__callsite__`, field walks (after chapter 4's `match` on a type) | "std's own tests pass" ends this chapter. The walks could come later, since std has none |
| 5, or any time before the switch | SIMD, atomics, `flat` types | Nothing else depends on them, and with the table they are small |

Chapter 7 needs small integers (the compiler has about 600 `u8[]`). The compiler's own files import none of std's memory or SIMD modules.
