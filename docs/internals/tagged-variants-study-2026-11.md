# Tagged variants — options and measurements for revisiting "unions stay structural"

**A study, not a build.** No language change is decided here. The owner keeps
the 2026-11-14 ruling until L2 lands (ROADMAP item 24, owner ruling 2026-11-29);
this note is the evidence that revisit asks for. Briefed by the coordinator
2026-11-29, written by lane COV-IS.

**Headline.** The cost a record union pays today is the BOX, not the absence of
a nominal tag. Removing the box — an optimizer change with no syntax — buys
**1.6–1.9× on construction (wasmtime), 1.5–2.2× (V8, best unboxed variant), and
2.1× on object size**. A literal discriminant field is not needed to get it, and
is present in too few unions to key on: **0 of 7 record unions in the compiler,
0 in std, 44 of 547 in `tests/cases`**. What the lowering does need is an `i32`
it can dispatch on: a `ref.test` ladder with no tag degrades with member
position on wasmtime (9.3 ns for the last of 8 members against 2.4–3.4 ns for a
tag read). Recommendation: option **(1′)** below — unbox all-record unions,
every member record carrying a hidden variant id — with (2) and (3) adding
semantics this measurement does not ask for.

## 1. What a record union costs today

Read off `vl build` of `type U = A | B | C | D` (four records, `is` chain), not
inferred:

- a union value is a box `(struct (field i32) (field anyref))` around the
  member's own struct: **two allocations per value**;
- `is A` is `struct.get $box 0` (the tag) compared to a constant, then the
  payload is `ref.cast (ref $A) (struct.get $box 1 …)`: **two dependent loads
  and a cast** per test;
- members whose layouts are identical and whose names agree collapse onto one
  heap type (`buildVariantTwins`): `{kind: "a", v: i32} | {kind: "b", v: i32}`
  shares one payload struct, and `is A` then also compares the payload's `kind`
  field — the box tag is redundant there.

`unboxed-union-rep-design.md` refused an unboxed rep in favour of sinking the
box's construction (§6), and refuted dropping the tag for a `ref.test` ladder
(its candidate f) on two facts: `==` over two unions compares tag to tag, and
twins share a heap type. Both facts stand, and both are answered by keeping an
`i32` id — on the member, not on a box (§4).

## 2. The measurement

`bench/tagged-variants/` generates five lowerings of a K-member record union
(`gen.ts`) and times a dispatch loop and a construction loop over a 1024-slot
ring (`run.ts`; `size.mjs` for bytes per value). Every cell of every variant
prints the same result.

| variant | value                                                         | `is`                                  |
| ------- | ------------------------------------------------------------- | ------------------------------------- |
| **q**   | today: box `{i32 tag, anyref}` + member struct                | tag compare, payload load, `ref.cast` |
| **s1**  | member struct only, final subtypes of an empty base           | `br_on_cast` chain, no tag            |
| **s2**  | member struct only, an `i32` id in field 0 of a common base   | id compare chain, `ref.cast`          |
| **s2t** | as s2                                                         | `br_table` on the id, `ref.cast`      |
| **s3**  | one shared struct, the id (a literal discriminant) in field 0 | id compare, no cast                   |

Engines: V8 15.0 (node 22; median of 5 calls after a warm-up), wasmtime via
`vl run` (minimum of 3 walls at N = 50 M, less N = 0, over N). Each cell is the
**median of three full grid runs**. Box: 4 cores; no gate, build or agent of
this lane running; 1-minute load 1.1–1.9 falling from a gate run that had just
finished. V8 cells vary by up to ±30% between runs; wasmtime cells by under ±5%.
ns per iteration:

| K | dist  | op    |  q V8 | s1 V8 | s2 V8 | s2t V8 | s3 V8 |  q wt | s1 wt | s2 wt | s2t wt | s3 wt |
| - | ----- | ----- | ----: | ----: | ----: | -----: | ----: | ----: | ----: | ----: | -----: | ----: |
| 4 | hot0  | build | 12.77 |  8.33 |  8.44 |   8.83 |  8.40 | 18.86 | 10.92 | 10.65 |  10.96 | 10.97 |
| 4 | hotL  | build | 18.94 |  9.26 |  9.02 |   8.88 |  8.50 | 19.39 | 10.66 | 11.03 |  10.85 | 10.33 |
| 4 | mixed | build | 14.63 | 10.03 |  9.24 |   9.59 | 10.12 | 18.59 | 10.49 | 10.64 |  10.94 | 10.79 |
| 4 | hot0  | run   |  1.30 |  1.04 |  1.18 |   2.04 |  1.38 |  3.62 |  3.06 |  2.92 |   3.47 |  2.54 |
| 4 | hotL  | run   |  1.50 |  2.39 |  1.32 |   1.46 |  1.15 |  4.54 |  5.69 |  3.20 |   3.61 |  2.64 |
| 4 | mixed | run   |  1.98 |  1.91 |  1.73 |   2.37 |  1.57 |  3.78 |  4.58 |  3.33 |   3.64 |  3.42 |
| 8 | hot0  | build | 15.71 | 10.91 |  9.41 |  10.74 |  9.20 | 19.06 | 10.53 | 11.06 |  10.54 | 10.99 |
| 8 | hotL  | build | 15.97 | 15.61 | 12.55 |  12.68 | 10.64 | 19.30 | 10.82 | 12.04 |  10.89 | 11.60 |
| 8 | mixed | build | 19.36 | 12.94 | 11.38 |  11.69 | 11.38 | 18.78 | 10.69 | 11.25 |  10.78 | 11.15 |
| 8 | hot0  | run   |  2.81 |  2.66 |  2.53 |   3.06 |  2.05 |  3.69 |  2.95 |  2.99 |   3.37 |  2.44 |
| 8 | hotL  | run   |  2.94 |  9.21 |  2.92 |   2.31 |  4.81 |  4.92 |  9.28 |  4.17 |   3.44 |  3.06 |
| 8 | mixed | run   |  3.50 |  4.38 |  3.51 |   2.92 |  4.08 |  4.28 |  5.75 |  3.72 |   3.79 |  3.21 |

Size (V8 heap, 2²⁰ retained values, the ring's slots subtracted): **q 60 bytes
per value, every unboxed variant 28**. Module bytes (these modules, K = 4 / 8):
q 482 / 708, s1 428 / 597, s2 458 / 660, s2t 448 / 618, s3 408 / 562 — the box
costs one type and K payload types.

What the table says:

1. **Construction is where the box costs**: one allocation instead of two,
   1.6–1.9× on wasmtime at every cell, 1.5–2.2× on V8 for the best unboxed
   variant of each cell.
2. **Dispatch is a wash on V8 and a ~15–30% win on wasmtime** for any lowering
   that reads an `i32` id (s2, s2t, s3): one load less than q. V8 already hides
   q's second load.
3. **A `ref.test` ladder is the wrong dispatch on wasmtime**: s1 is the slowest
   variant at the last member (5.7 ns at K = 4, 9.3 ns at K = 8) and degrades
   linearly with position; a `br_table` on an id (s2t) is flat in position. The
   tag is worth keeping — on the value.
4. **A literal discriminant (s3) is the cheapest `is`** (no cast), but only
   where the members share one layout, which is exactly the twin case today's
   box already pays for.

## 3. The populations

Scanner: named `type U = A | B | …` aliases whose members are all record types,
comments stripped; inline anonymous unions are not counted.

| population     |                     named unions | all-record | with a distinct literal field on every member |
| -------------- | -------------------------------: | ---------: | --------------------------------------------: |
| `std/`         | 1 (`IoResult = IoError \| null`) |          0 |                                             0 |
| `compiler/`    |                                9 |          7 |                                         **0** |
| `tests/cases/` |                              585 |        547 |                                        **44** |
| `bench/`       |                                0 |          0 |                                             0 |

The compiler's own variants are the largest population and the hottest: `Node`
(39 members), `Rhs` (128), `IrNode` (23), `RepNode` (11), `Ty` (11), `Opnd` (3),
`PushRecv`/`StorePlace` (4), `HeldPlace` (3), discriminated by shape —
`ast.vl`'s header requires distinct field prefixes for exactly that — with
**18,272 `is <Type>` tests** in `compiler/` (4,869 on `Ty` kinds alone). None
carries a literal discriminant, by design. std's error records (`IoError`,
`JsonError`, `Base64Error`, `Utf8Error`) are single records, not union members;
their `kind` fields are literal unions _inside_ one record. `is IoError`-style
tests: 130 sites in std and the tests.

## 4. The options

**(1) Optimizer only, keyed on a literal discriminant.** Lower a union whose
members each carry a distinct literal field to subtypes of one base, `is` on the
discriminant a field read. Semantics unchanged. It reaches 0 compiler unions and
44 of 547 test unions, so it buys almost nothing.

**(1′) Optimizer only, keyed on "every member is a record".** Every record type
that is a member of some union (a whole-program fact under the closed-world
build) carries a hidden `i32` variant id in field 0 and subtypes one module-wide
base `(sub (struct (field i32)))`; a union value is the member's own reference
(`(ref null $base)`), no box. `is A` is the id compare (s2) or a `br_table`
(s2t) then the cast the payload read needs; a literal-only twin pair keeps
sharing a heap type and differs by the id each construction site writes (s3's
no-cast read, where every member shares the layout). The prior study's two
facts: union `==` compares ids as it compares box tags today; twins are told
apart by the id, not the heap type. Widening `A → U` is free (no allocation);
narrowing is a cast. Mixed unions (a record beside a scalar, a string, a list, a
function) keep today's box: they are not all-record. Cost: 4 bytes on each
member record, and a field every record constructor of a member type writes.

**(2) Nominal sugar.** A declaration form desugaring to a structural member with
a hidden brand field the user cannot spell; lowering is (1′)'s, the brand being
the variant id. Semantics change: `{code: 1, msg: "x"}` no longer passes
`is IoError`, so a literal stops being assignable to a branded type without its
constructor — inference of an object literal against a union of branded members
needs the constructor named, and every std error type that became one would
break its literal construction sites (the 130 `is` sites survive; the literals
do not). The performance is (1′)'s, so the brand pays for semantics alone.

**(3) True nominal variants.** Declared sum types with constructors and
exhaustive `match`; identity by declaration, not shape. Same lowering, same
numbers; a second type discipline beside the structural one, every structural
rule (assignability, the record solve, the variant twins, `is` by shape) asked
again of it.

| option              | semantics                               | perf vs today                                              | size                  | implementation                                                                                                                     | L2                                                                                                                                                        |
| ------------------- | --------------------------------------- | ---------------------------------------------------------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| (0) status quo      | structural, boxed                       | —                                                          | 60 B/value            | none                                                                                                                               | one box type crosses a module boundary unchanged                                                                                                          |
| (1) literal-keyed   | unchanged                               | (1′)'s, on 8% of test unions and 0 compiler unions         | 28 B where it applies | (1′)'s machinery, gated by a population that is nearly empty                                                                       | as (1′)                                                                                                                                                   |
| **(1′) all-record** | **unchanged**                           | **build 1.6–1.9× wt, 1.5–2.2× V8; `is` ±0 V8, −15–30% wt** | **28 B/value**        | a rep change: the union box is read at 244 sites in 8 compiler files (193 in `wasmEmit.vl`), the IR's box at 4; rep-fuzz mandatory | the variant id and a member's base become part of an exported record's layout: decide before L2 freezes interfaces, or freeze the id assignment with them |
| (2) nominal sugar   | brand: a literal is not a branded value | (1′)'s                                                     | (1′)'s                | (1′) + a declaration form, a hidden field the checker forbids spelling, constructor inference                                      | the brand's identity is an interface entry                                                                                                                |
| (3) true nominal    | a second type discipline                | (1′)'s                                                     | (1′)'s                | a new type kind through the checker, the record solve and the rep layer                                                            | a new kind in every interface                                                                                                                             |

## 5. Recommendation

**(1′), when the owner revisits after L2**, and say plainly: an optimizer change
with no language change captures all the performance measured here — the box is
the cost, and it comes off without a discriminant and without a brand. (2) and
(3) buy semantics (a literal that does not pass `is IoError`), not speed; they
should be argued on those semantics alone. Two constraints for whoever builds
(1′): dispatch on the `i32` id (`br_table`), never a `ref.test` ladder —
wasmtime makes the ladder linear in member position — and settle the id's place
in an exported layout with L2, since an interface that freezes a layout freezes
that field.

## 6. Re-running

    deno run -A bench/tagged-variants/run.ts            # the grid, one JSON line per cell + table
    TV_RING=1048576 deno run --allow-env bench/tagged-variants/gen.ts 4 q mixed > q.wat
    ./node_modules/.bin/wasm-as -all q.wat -o q.wasm && node --expose-gc bench/tagged-variants/size.mjs q.wasm

Run it alone: V8's cells move by a third under load.
