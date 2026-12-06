# Allocation census, 2026-11

What VL programs and the compiler allocate, by kind. The instrument is `scripts/alloc-census.vl`
(a module rewrite; the compiler is untouched) and its driver `scripts/alloc-census.ts`. It closes
D17919's measurement gap for anything run on V8; it does not add a counter to the native host.

## Method

`alloc-census.vl in.wasm out.wasm` appends two mutable i64 globals per kind (count, field bytes),
exports them as `__ac_c_<kind>` / `__ac_b_<kind>`, and bumps them after every `struct.new`,
`struct.new_default`, `array.new`, `array.new_default`, `array.new_fixed`, `array.new_data` and
`array.new_elem` in a function body. Struct bytes are the static field sizes; a dynamic array's are
its length (kept in one scratch local by a `local.tee`) times its element size. Object headers are
excluded, so bytes undercount the engine's footprint by about one header per allocation. Global
initializers (the string literal pool, constant lists) are one-time and not counted.

The kind is read from the type's SHAPE, not its name:

| kind | shape |
| --- | --- |
| union_box | struct `[i32 immutable, anyref]` (variant tag, payload) |
| value_box | struct of one immutable non-ref field (a boxed scalar) |
| string | 4-field struct whose first field refs an i8 array |
| string_bytes | i8 array |
| list | struct `[mut ref array, i32, i32]` (backing, length, capacity) |
| list_backing | any other array |
| map | struct of 4 or more refs to arrays or list headers |
| closure | struct `[structref, i32, …]`, plus env types: the `ref.cast` targets of functions whose first parameter is `structref` |
| record | any other struct |
| other | none of the above |

`alloc-census.ts <prog.vl>...` builds each program, rewrites it, runs both modules on V8 and compares
their output; `--self <seed> <entry>` rewrites a seed and compiles `entry` with both, comparing the
emitted bytes.

## Trust checks

1. **Known-count control**, `tests/fixtures/alloc-census/control.vl`, one of each kind, counted by
   hand: union_box 1, record 2, closure 2 (closure and env), string 1, string_bytes 1 (4 B), list 1,
   list_backing 1 (8 B). The instrument reads exactly that.
2. **The "other" share is 0** on every row, benchmarks and self-compile, by count and by bytes.
3. **Instrumented output equals uninstrumented output** on all 48 benchmarks (`sameOutput`), and
   the instrumented seed emits a byte-identical compiler.

D17919's own repro reads 100,000 lists and 100,000 backings, 1.2 MB of backing bytes, as its
source predicts.

## Results

The 48 benchmarks under `bench/` at `scripts/bench-fuel.vl` sizes, and the self-compile (the current seed compiling `compiler/entry.vl`). 17 benchmark rows
allocate nothing in their bodies.

| benchmark | union box | value box | string | str bytes | list | list backing | map | closure | record | other | total | bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| algorithms/binarytrees | 19 | 19 | 26 | 27 | 1 | 0 | 0 | 0 | 674,478 | 0 | 674,570 | 5,396,825 |
| algorithms/dispatch-table | 0 | 0 | 0 | 0 | 2 | 2 | 0 | 0 | 4 | 0 | 8 | 88 |
| algorithms/lambda-hot | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| algorithms/mandelbrot | 0 | 0 | 0 | 0 | 1 | 5 | 0 | 0 | 0 | 0 | 6 | 508 |
| algorithms/map-filter-reduce | 0 | 0 | 0 | 0 | 5 | 50 | 0 | 0 | 0 | 0 | 55 | 6,056,460 |
| algorithms/nbody | 0 | 0 | 20 | 6 | 1 | 1 | 0 | 0 | 5 | 0 | 33 | 698 |
| algorithms/spectralnorm | 0 | 0 | 11 | 4 | 3 | 21 | 0 | 0 | 0 | 0 | 39 | 12,437 |
| arith/bitcount | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| arith/bitops | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| arith/convert | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| arith/f64-accum | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| arith/floatops | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| arith/i32-accum | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| arith/i64-accum | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| arith/intdivmod | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| arith/mixed-width | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| arrays/binsearch | 0 | 0 | 0 | 0 | 1 | 16 | 0 | 0 | 0 | 0 | 17 | 1,048,572 |
| arrays/fill-sum | 0 | 0 | 0 | 0 | 1 | 17 | 0 | 0 | 0 | 0 | 18 | 2,097,148 |
| arrays/matmul | 0 | 0 | 0 | 0 | 3 | 39 | 0 | 0 | 0 | 0 | 42 | 786,372 |
| arrays/push-growth | 0 | 0 | 0 | 0 | 4 | 64 | 0 | 0 | 0 | 0 | 68 | 4,194,288 |
| arrays/push-known-size | 0 | 0 | 0 | 0 | 20,002 | 20,002 | 0 | 0 | 0 | 0 | 40,004 | 2,800,280 |
| arrays/reverse-inplace | 0 | 0 | 0 | 0 | 1 | 17 | 0 | 0 | 0 | 0 | 18 | 2,097,148 |
| arrays/sort-heap | 0 | 0 | 0 | 0 | 1 | 15 | 0 | 0 | 0 | 0 | 16 | 524,284 |
| arrays/struct-aos | 0 | 0 | 0 | 0 | 1 | 16 | 0 | 0 | 100,000 | 0 | 100,017 | 2,648,572 |
| arrays/struct-soa | 0 | 0 | 0 | 0 | 4 | 64 | 0 | 0 | 0 | 0 | 68 | 4,194,288 |
| collections/live-set-churn | 1 | 1 | 2 | 3 | 2 | 15 | 0 | 0 | 800,000 | 0 | 800,024 | 10,124,384 |
| collections/map-i32 | 0 | 0 | 0 | 0 | 3 | 56 | 1 | 0 | 0 | 0 | 60 | 2,097,040 |
| collections/map-string | 30,000 | 30,000 | 60,000 | 60,001 | 5 | 78 | 1 | 0 | 0 | 0 | 180,085 | 2,714,100 |
| collections/set-ops | 20,000 | 20,000 | 40,000 | 40,001 | 7 | 102 | 2 | 0 | 0 | 0 | 120,112 | 2,378,436 |
| collections/struct-alloc | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 520,895 | 0 | 520,895 | 4,167,160 |
| collections/struct-array-scan | 0 | 0 | 0 | 0 | 1 | 16 | 0 | 0 | 100,000 | 0 | 100,017 | 2,648,572 |
| collections/struct-field | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 4 | 0 | 4 | 48 |
| collections/word-freq | 2,000 | 2,000 | 43,600 | 5,201 | 5 | 57 | 1 | 0 | 0 | 0 | 52,864 | 939,598 |
| recursion/ackermann | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| recursion/deeprec | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| recursion/fib | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| recursion/flatcall-inlined | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| recursion/flatcall | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| recursion/mutual | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| recursion/tailcall | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| recursion/treewalk | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 32,767 | 0 | 32,767 | 393,204 |
| strings/char-scan | 0 | 0 | 1,946 | 12 | 0 | 0 | 0 | 0 | 0 | 0 | 1,958 | 2,828,896 |
| strings/concat-build | 0 | 0 | 200,000 | 180 | 0 | 0 | 0 | 0 | 0 | 0 | 200,180 | 3,564,680 |
| strings/int-format | 300,000 | 300,000 | 300,000 | 300,001 | 1 | 0 | 0 | 0 | 0 | 0 | 1,200,002 | 10,226,698 |
| strings/slice-extract | 0 | 0 | 402,035 | 11 | 0 | 0 | 0 | 0 | 0 | 0 | 402,046 | 7,133,152 |
| strings/str-eq | 0 | 0 | 4,096 | 96 | 5 | 10 | 0 | 0 | 0 | 0 | 4,207 | 72,172 |
| strings/substr-search | 0 | 0 | 32,815 | 22 | 1 | 3 | 0 | 0 | 0 | 0 | 32,841 | 3,347,236 |
| strings/token-count | 0 | 0 | 1,966 | 12 | 0 | 0 | 0 | 0 | 0 | 0 | 1,978 | 2,829,216 |
| **total (48)** | 352,020 | 352,020 | 1,086,517 | 405,577 | 20,061 | 20,666 | 5 | 0 | 2,228,153 | 0 | 4,465,019 | 87,322,560 |
| **self-compile** | 39,248,334 | 3,849,771 | 11,797,750 | 7,098,043 | 106,488,775 | 60,398,667 | 3,596,884 | 0 | 14,467,789 | 0 | 246,946,013 | 6,483,612,466 |

### The self-compile, by kind

| kind | count | share | field bytes | share | B per alloc |
| --- | ---: | ---: | ---: | ---: | ---: |
| list | 106,488,775 | 43.1% | 1,277,865,300 | 19.7% | 12.0 |
| list_backing | 60,398,667 | 24.5% | 4,022,384,816 | 62.0% | 66.6 |
| union_box | 39,248,334 | 15.9% | 313,986,672 | 4.8% | 8.0 |
| record | 14,467,789 | 5.9% | 222,948,088 | 3.4% | 15.4 |
| string | 11,797,750 | 4.8% | 188,764,000 | 2.9% | 16.0 |
| string_bytes | 7,098,043 | 2.9% | 282,096,578 | 4.4% | 39.7 |
| value_box | 3,849,771 | 1.6% | 15,399,084 | 0.2% | 4.0 |
| map | 3,596,884 | 1.5% | 160,167,928 | 2.5% | 44.5 |
| closure, other | 0 | 0% | 0 | 0% | — |
| **total** | **246,946,013** | | **6,483,612,466** | | |

**The self-compile's allocation volume is now known**: 246.9M allocations and 6.48 GB of field
bytes, plus about 247M object headers. The benchmarks differ in mix: records are 49.9% of their
count and 26.1% of bytes, strings and their bytes 33.4% of count, and every one of their 352,020
union boxes wraps a value box (one benchmark, int-format, is 300k of them).

## Levers

Ranked by what the self-compile would lose; the benchmarks agree on 3 and add records.

1. **List backing bytes: 62% of bytes, 24.5% of count.** A backing averages 66.6 B; how
   much of that is growth copies the census does not say (it counts the copy, not its cause). Fixing items: presize a
   backing where the final length is known (a `map`/`filter` over a list, a literal, a builder whose
   bound is in the loop), and grow by doubling everywhere. Win: a share of the 4.0 GB, collector
   time first; measure growth copies before estimating.
2. **List headers: 43.1% of count.** 106.5M headers for 60.4M backings: 46M more headers than
   backings, so at least that many headers share a backing or have none. The census cannot tell which: it
   counts a header's `struct.new`, not where its backing came from, so a slice or view, a header
   copy, a `map` result over a reused array, and a backing made once in a global initializer
   (not counted) all read the same.
   Fixing items: one shared empty list, and scalar replacement of a header that does not escape
   the function (list-header hoisting). Win: up to about 46M allocations, 19% of count, from those
   headers alone.
3. **Union boxes: 15.9% of count, 4.8% of bytes.** At most 3.85M of the 39.2M boxes can wrap a
   value box, so at least 35.4M box a payload that is already a reference. Fixing item: union
   unboxing with a hidden variant id (`union-unboxing-design-2026-11.md`), phase 1 the all-record
   unions; for the benchmarks, unboxed nullable scalars (i31ref) for the box-of-a-value-box shape.
   Win: up to about 35M allocations (14% of count) and 314 MB of fields, before headers.

Below the top 3: records (5.9% of the self-compile, the benchmarks' first kind by count; scalar
replacement of non-escaping records) and strings (7.7% of count and 7.3% of bytes together; a string
builder for concatenation in loops).

The per-kind tables above attribute nothing to a function; `--sites`, below, attributes list
backings by allocating function.

## List backings by site (2026-11-29)

`alloc-census.vl --sites` gives every function that allocates a list backing its own counters, and
`--calls-to` counts each function's calls to the `__grow_*` helpers; `alloc-census.ts --sites` names
both from the module's name section. A grow helper allocates a list's first backing at 4 elements
and doubles the capacity after that, so its allocations under 8 elements are its first backings
and the rest are growth copies. Control: `tests/fixtures/alloc-census/grow.vl` (9 backings, 8,176
B, one first backing, 9 calls from `build`), pinned by `tests/vl-scripts/alloc_census_sites.test.vl`.

The self-compile, the master fixpoint seed (`--names` build) compiling `compiler/entry.vl`, read the
same with its `-O` form (`--no-inline=* -O`, as `optimize-seed.sh` writes it, plus `-g` for names;
`-g` leaves the code byte-identical). The two agree to within 4 allocations and 512 B of
4,187,515,360: binaryen's `-O` removes no backing and no growth copy, so a fix here is not one the
optimizer already makes.

| list backings | allocations | bytes | share of backing bytes |
| --- | ---: | ---: | ---: |
| all | 63,548,568 | 4,187,515,360 | 100% |
| `__grow_*`, first backings | 24,564,047 | 367,501,328 | 8.8% |
| **`__grow_*`, growth copies** | **6,993,900** | **2,280,674,920** | **54.5%** |
| map internals (`__map_set_*`, `__map_resize_*`) | 6,610,818 | 776,466,976 | 18.5% |
| every other site | 25,379,803 | 762,872,136 | 18.2% |

Growth copies are 2.28 GB, about a third of the self-compile's 6.76 GB of field bytes. Most lists
that push never grow: the 24.6M first backings are four times the 7.0M copies, so the copy bytes
come from a minority of lists that grow far.

The largest single sites:

| function | allocations | bytes | first |
| --- | ---: | ---: | ---: |
| `__grow_0__` | 28,851,547 | 2,370,204,056 | 22,514,046 |
| `__map_set_1__` | 5,201,812 | 376,710,160 | 3,816,844 |
| `__map_resize_i32__` | 242,320 | 264,003,072 | 0 |
| `irFnNew` (ir.vl) | 851,725 | 109,020,800 | 0 |
| `cwIxBuild` (check_write_scan.vl) | 15 | 102,807,460 | 0 |
| `__grow_1__` | 1,153,832 | 97,830,984 | 754,195 |
| `nodeKidsOf` (ast.vl) | 15,215,891 | 95,760,908 | 15,215,891 |

The callers of the grow helpers, of 32,246,901 calls (first backings included):

| function | calls | share |
| --- | ---: | ---: |
| `nodeKidsOf` (ast.vl) | 4,080,967 | 12.7% |
| `elabResMayHoldAt` (emit_elab.vl) | 2,538,822 | 7.9% |
| `flattenVariantsInto` (tyquery.vl) | 2,185,474 | 6.8% |
| `unionMembersInto` (check_types.vl) | 1,377,865 | 4.3% |
| `tyReachesEmptyHoleIn` (check_types.vl) | 997,372 | 3.1% |
| `asvPassSlot` (emit_rewrite.vl) | 961,884 | 3.0% |
| `elabKeyAtPos` (emit_elab.vl) | 888,269 | 2.8% |

The rest is a long tail: the top 7 callers make 40.4% of the calls.

What the split says for a fix:
- **The lever is growth copies, not first backings.** A list presized to its final length skips
  every copy; one whose length is not known pays them. The caller table is where the pushes
  that grow are, but a call count is not a byte count: a caller's share of the 2.28 GB needs its
  final lengths, which these counters do not record.
- **`nodeKidsOf` is the first spelling to look at.** It allocates 15.2M small lists directly and
  makes the most grow calls, building a node's children, whose count the node already knows.
- **Map internals are their own lever** (18.5%): `__map_set_*` and `__map_resize_*`, a table that
  grows by rehashing. A presize there is a map-capacity question, not a list one.
- **The big direct sites are few allocations of huge backings** (`cwIxBuild`, 15 allocations,
  103 MB): tables sized to the program, not growth.
