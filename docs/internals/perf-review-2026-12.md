# PERF review, 2026-12 — strings, records, maps, JSON, measured

Measured 2026-12-01 on master `c6d9dee93` … `46c378e02`, wasmtime 49.0.5 through `vl-host`, a
4-vCPU Xeon at 2.1 GHz. Every row is **guest fuel** (`$VL_FUEL=1`, the gating measure), **wall** (best
of 3, engine startup subtracted) or an **allocation census** (`scripts/alloc-census.ts`), and says which.
Engine columns run the same `vl build` module: V8 through `bench/v8-run.ts`, JavaScriptCore through
`vl run --engine=bun` (Bun 1.4.4). Ranking is by measured gain × reach; a candidate whose measured
ceiling is under 1.5× on its own workload is parked.

It supersedes the string, number-printing, JSON and map sections of `perf-landscape.md` and
`perf-program.md` (each now carries a staleness header naming what moved).

## 0. Ranking

| # | lever | measured gain | reach | state |
| --- | --- | --- | --- | --- |
| 1 | std off code points (Q1–Q5) | 3.4–19× on the affected calls | every std string producer | **landed** (#11403, #11405, #11409, #11410) |
| 2 | no box for a union-parameter call (§1.3 d) | −2 of 4 allocations per `toString`; 66 → 52 ns | every union-parameter function; 8.1M boxes in the self-compile | routed to COV-IS (compiler-only) |
| 3 | `join`/`repeat`/`padFill` on bytes (Q4) | `join` is 9.6× the fuel of `+=` for the same text | `std:str` | next quick win |
| 4 | f64 digits straight into bytes | 162k `i32[]` digit lists per 10k-value run of `f64-format` | every fraction printed | next quick win |
| 5 | a fresh string as one object (§1.4 e) | −3.4 ns per fresh string, +0.5 ns per byte read, +1.7 ns per length or hash read: a net loss | every string op | **recommend no**; owner rules |
| 6 | engine allocation / codegen (§5) | wasmtime is 2× V8 on the same module | every program | not a host-config lever |
| 7 | lists: the self-compile's 80% (§6) | −7.3% allocations bought −0.15% fuel, no measurable wall | every list producer | growth landed (#11816); scalar replacement **parked** on its measurement |
| 8 | map walk without the copy (§3) | +0.006% self-compile; one O(n) copy per loop entry | 144 compiler loops, 152 case loops | low rank, assigned |

## 1. Strings: what is exposed versus what is represented

The representation is already right: UTF-8 bytes behind a header with a cached hash, O(1) slices
(`strings-design.md`, Stage 2c and Step 3). What lagged was the **exposure std used**: `std:fmt`,
`std:json`, `std:utf8` and most of `std:str` built an `i32[]` of code points and called
`fromCodePoints`, paying an allocation per element and a transcode at the end.

### 1.1 Landed this lane

| PR | change | fuel | wall (wasmtime) |
| --- | --- | --- | --- |
| #11403 Q1 | whole f64 below 2^53 → the integer printer | `f64-format` −44.9% | 2M whole `toString`: 3,968 → 206 ms |
| #11405 Q2 | `decodeUtf8` validates in place, copies once | `utf8-decode` −73% | 1,807 → 538 ms (node 717) |
| #11409 Q3 | `toJson` renders bytes | `json-render` −16% (strings −61%, objects −62%) | |
| #11410 Q5 | exact fast path for ≤15-digit fractions; layout in bytes | `f64-format` −82%; `json-render` 76.5M → 20.4M (−73%) | 2M fractions: 4,257 → 841 ms (node 227) |

Each was proved by a differential sweep against the previous `std` or against node `String(x)`:
400,000 values for Q5, 55,570 decode lines for Q2, 6,012 render lines for Q3.

### 1.2 Why `toString` is still behind JS

`toString(i32)`, 10M calls, per call. The stage programs are user-code copies of `renderI64`, each
printing the same total.

| stage | wall ns | fuel | allocations |
| --- | --- | --- | --- |
| digit loop (i64 `rem`/`div`, bounds-checked store) | 19.5 | 231 | 0 |
| string creation (`__str_from_bytes__`: header + backing + copy) | ~32 | ~54 | 2 |
| union parameter (`self: i32 \| i64 \| boolean \| f64` boxes the argument, then `is`-dispatches) | ~14 | ~18 | 2 |
| **total** | **66** | **303** | **4** |

A whole f64 adds ~13 ns of checks before the integer printer (79 ns, 4 allocations).

The same module on three engines (ns per call):

| probe | wasmtime | V8 | JSC (Bun) |
| --- | --- | --- | --- |
| `struct.new`, 3 fields | 14.8 | 5.8 | 18 |
| 6-byte string from bytes | 32 | 13.7 | 41 |
| digit loop, no allocation | 20.8 | 11.5 | 50 |
| `toString(i32)` | 65 | 31.7 | 97 |
| `toString(whole f64)` | 73 | 36 | 95 |
| native `String(i)` | — | 29 (node) | 49 (bun) |

**The answer:** VL's own `toString(i32)` runs at node's `String(i)` speed on V8. On wasmtime it is 2×
slower because the engine is (§5), and on every engine it pays four allocations where JS pays about
one. On this box Bun's native `String(i)` costs 49 ns, not the 8.4 ns #11283 measured on the
reporter's machine, so ratios here are against same-box native columns.

Three candidates were priced and parked:
- **(a) Write digits straight into the string's backing.** There is no intermediate allocation to
  remove (the digit buffer is a reused module-level `u8[20]`); it saves a 6-byte copy, ≤ 2 ns.
- **(b) Two digits per division via a 200-byte pair table.** Slower: 221 vs 203 ms digits-only,
  because the table reads are bounds-checked. A reciprocal multiply instead of `/10` gives 208 vs
  203: Cranelift already reduces the constant divide.
- **(c) Count the digits first, then allocate exactly.** There is no buffer allocation to resize.

### 1.3 (d) No box for a union-parameter call — routed

A call whose argument's static type is one arm of a union parameter calls that arm's instance and
passes the value unboxed. The ceiling, measured as the same render called directly, is 66 → 52 ns
and 4 → 2 allocations. The self-compile makes 4.04M union boxes and 4.04M value boxes (3.3% of its
241.6M allocations). It is a compiler change with no std API change (coordinator ruling), in COV-IS's
union-runtime lane. Acceptance includes the code-size delta, since an instance per arm can grow a
module.

### 1.4 (e) A fresh string as one object — for the owner

Today a string built from bytes is two objects: a header `{backing, start, len, hash}` and the
`(array i8)` backing. A slice is a header over a shared backing, which is what makes `slice` O(1)
(Stage 2b). Fusing a fresh string into one object saves one allocation per fresh string.

What it would buy, by allocation census:

| population | fresh string backings | all allocations | share |
| --- | --- | --- | --- |
| self-compile (`alloc-census.ts --self`) | 7,507,031 | 241,614,764 | 3.1% |
| all 52 benches at their ratchet sizes | 435,738 | 4,346,828 | 10.0% |
| `strings/int-format` | 300,001 | 1,200,002 | 25% |
| `collections/map-string` | 60,001 | 180,087 | 33% |

At wasmtime's ~13 ns per object that is ≤ 98 ms of the self-compile and up to a quarter of a
string-producing loop's allocations.

What it costs: WasmGC cannot put a variable-length byte array inline in a struct, so "one object"
makes the string type a union of a bare `(array i8)` (fresh, whole) and the view header (sliced),
and every string operation tests which it holds. A bare array has no field for the cached hash
either; the prototype keeps it in the array's first four bytes.

Measured on a hand-written WebAssembly prototype of both representations, the same operation mix
on each (`bench/findings/string-one-object/{two-objects,one-object}.wat`, assembled with `wasm-as --enable-gc --enable-reference-types --enable-bulk-memory` and run by `vl run`, best of 5, startup removed; each workload timed with the other two loops set to one iteration):

| workload | today: header + backing | one object | per operation |
| --- | --- | --- | --- |
| create a 6-byte string, read its length (10M) | 290 ms | 256 ms | −3.4 ns per fresh string |
| read bytes of a string (128M reads) | 320 ms | 386 ms | +0.5 ns per byte read (+20%) |
| read length and hash on a fresh/slice mix (20M) | 66 ms | 135 ms | +3.5 ns per pair (2×) |

V8 agrees in direction (−3 ns per fresh string, +13% per byte read, +1.8 ns per pair). The saved
allocation is worth 3.4 ns, not a whole object's 13, because the backing and the copy remain; every
read of every string pays the test. A 6-byte string read once and measured once already loses
about 1.3 ns net, and strings are read far more often than they are made.

**Recommendation: keep the two-object representation; (e) is a measured net loss.** The allocation
it targets is better removed where a string is not needed at all, as the digit buffer and the byte
writers (§1.1) do.

**The exposure question, as options with measured costs:**
1. **Builder.** `s = s + piece` is already linear and fast in a function and at module scope (200k
   pieces: 20.1M fuel, 11–12 ms, the same in both). The loop accumulator (D6) covers it. `join` over
   the same pieces costs 193.5M fuel (9.6×) only because `std:str` still builds code points, and Q4
   fixes that. **No new surface type is needed for building.** Recommend: optimisation only; no
   ruling needed.
2. **`s[i]` as a byte, `.length` as bytes.** Both are O(1) on the representation and cost nothing.
   The APIs that cost are the code-point ones std used internally (`fromCodePoints`, `for cp in s`
   over a whole string); after Q1–Q5 the remaining users are `std:str` (Q4), `std:utf16`,
   `std:base64`, and `std:json`'s parser (its escape path and `ptrSeg`). **No exposed API costs what the representation could otherwise win.** No ruling
   needed.
3. **(e) one-object fresh strings.** Measured above as a net loss. Recommend no change; the owner
   rules (coordinator to put it with this table).

## 2. Lists of records (#11303)

Twenty rounds of: push 10k records `{ id, score: f64, name }`, `std:array` sort by score then id,
sum the scores. Identical output on every engine.

| engine | wall |
| --- | --- |
| wasmtime (VL) | 69 ms |
| V8 (VL module) | ~33 ms after startup |
| node (JS) | 116 ms |

Fuel is 269.8M, of which the sort is 257M (the same program without the sort is 12.7M). The census
counts 200,000 records, 40 list headers and 520 backings: pushing grows the backing geometrically and
allocates no per-element box. **No gap to JS on this box**; #11303's 1.9× against Bun is not
reproduced here. Parked; the comparator-inlining note (−O3 at 1.2×) stays in #11303.

#11303's own bench, re-measured 2026-12-17 on master `0103d1569f0` (µs per call, median of 9
rounds; node 22 and Bun 1.4.4 in-process; default build, `-O` within 5%):

| case | node VL | node JS | Bun VL | Bun JS |
| --- | ---: | ---: | ---: | ---: |
| append 1000 interpolated records to a string | 63 | 42 | 298 | 316 |
| push 10,000 records, `sort`, scan | 404 | 630 | 917 | 796 |

- **Text:** at par on JavaScriptCore, the engine the issue measured (1.9× then). The node gap is
  V8's rope: each `+=` makes a cons string the bench never flattens, where VL copies the bytes.
- **Small copies:** writing a short literal part as per-byte `array.set` instead of `array.copy`
  is engine-split, so it is not built. Measured over 20M ops, ns per op:

  | bytes | V8 copy | V8 sets | JSC copy | JSC sets |
  | ---: | ---: | ---: | ---: | ---: |
  | 1 | 1.62 | 0.76 | 0.84 | 0.63 |
  | 4 | 2.79 | 1.49 | 0.77 | 1.17 |
  | 8 | 4.29 | 2.23 | 0.72 | 1.77 |

  Under wasmtime, sets are faster at 1 byte and slower at 4 and 8.
- **Records:** VL is faster than V8's JS; on JavaScriptCore the 1.15× left is the comparator's
  `call_indirect`, the comparator-inlining note above.

## 3. Maps

- **Copy-before-walk (#11206, D18114).** A `for` over `m.keys()`/`m.values()` copies the list before
  walking it. Bisected on fixpoint seeds as the whole +1.2% on `map-i32`/`map-string`/`set-ops` (the
  ratchet took it in #11409). The same-input self-compile costs +0.006% fuel
  (119,043,857,323 → 119,051,174,832); the compiler has 144 such loops, the cases 152. The fix —
  walk directly when the write-effect summaries prove the body cannot write that map — is assigned
  but ranks low: it matters only to programs looping over large maps.
- **`f64` keys (#11302)** are a capability refusal, not a cost. Ruled (coordinator, 2026-12-01; the
  owner may overrule): keys compare by SameValueZero, as JS `Map` does — every NaN is one key and −0
  is the key +0. Recorded in [spec T7.3](../spec/records.md#t7-3) with the implementing PR.
- The bench sweep (11-29) has `map-string` at 1.30× and `set-ops` at 1.58× deno; the census shows
  each `map-string` round allocates its keys as fresh strings (60k of 180k allocations), so (e)
  and (d) reach it.

## 4. JSON

`json-render` at the ratchet size: 91.1M on master before Q3 → 20.4M after Q3+Q5. The remaining
render cost is `numText`'s `fastDigits` digit list (item 4 of §0) and the `Json` union tests.
`parseJson` (#11294) is measured at `-O`, as every engine column is: a 17 KB array of 200
seven-field objects parses in 74 µs at `-O` against `JSON.parse`'s 60 (node 22, min of 21 rounds of
100, 2026-12-16), and in 87 µs in a plain build. The plain-build gap is call overhead `-O`'s inlining
removes (§9). Ablating the parser's `o[k] = v` gives 58 µs, yet 1,400 inserts into 200 maps alone run
at par with JS objects (20 against 19 µs), so the map rep is not the gap. The walk's cost is a
string-key map lookup per field plus union narrowing (§3, §1.3); its remedy is a typed decode.

Re-measured 2026-12-17 on master `0103d1569f0` at `-O`, node 22 in-process, compute alone (4,000
rounds of the `bench/strings/json-parse` document, minus a 0-round run of each side):

| | VL | `JSON.parse` |
| --- | ---: | ---: |
| parse | 92 µs | 70 µs |
| parse then walk 2 fields × 200 objects | 110 µs | 70 µs |
| walk alone, tree parsed once | 8 µs | ~0 |

- **Parse:** 1.3×. A node CPU profile puts 59% in `pValue` (object, array, number and whitespace
  code inlined into it), 10% in `pString`, 8% in GC, 5.5% in `__map_probe__` and 5% in `eatWord`.
- **Levers tried, no gain:** dropping the inlined `parseF64` slow path moved nothing; a tighter
  `eatWord` gave −3%, within the ±5% noise. Neither is built.
- **Walk:** most of the remaining gap. Typed decoding owns it: `fromJson<T>`, whose speed bar is
  [shape-walk](../architecture/proposals/shape-walk.md) Open questions entry 14. Nothing is built
  for the walk on the `Json` tree.

## 5. Engines

The same module runs about twice as fast on V8 as on wasmtime 49, including an allocation-free
arithmetic loop (11.5 vs 20.8 ns). From wasmtime's source (`func_environ/gc/copying.rs`),
`Collector::Auto` resolves to the copying collector, which bump-allocates **inline**. The host is
already on the fast path: auto ≈ tracing (148/152 ms on the record probe), against 606 ms for the
libcall-based reference counter. Measured with a scratch host behind environment overrides,
none of these moves any probe beyond noise:
- `gc_heap_may_move(false)`;
- a 4 or 8 GiB `gc_heap_reservation`;
- a 32 MiB guard;
- no growth reservation;
- `VL_ISA=x86-64-v3`;
- a 1 GiB initial heap (0 collections against 2).

The 2× is Cranelift's codegen and wasmtime's allocation sequence. **It is not a `vl-host` config
lever.** On the VL side the lever is the number of objects per operation — §1.3 and §1.4 — which
every engine charges for.

### Bench gaps that are the engine's, not the lowering's (PERF-5, 2026-12-04)

Read before filing one of these as a lowering defect. Ratios from `bench/results/summary.md` (the
2026-11-29 sweep, `eebe27fc8`); `V8←VL` runs VL's own module under deno, so a gap it shares is not
VL's code.

| bench | vl / deno | V8←VL / deno | what the module does |
| --- | ---: | ---: | --- |
| `arrays/reverse-inplace` | 3.65 | 3.28 | backing hoisted out of the loop, `ir_bce` removed VL's bounds checks; only wasm's own `array.get`/`array.set` checks remain |
| `arrays/matmul` | 2.68 | 2.03 | the same loop shape |
| `arrays/struct-soa` | 2.29 | 1.46 | the same loop shape |
| `arrays/fill-sum` | 2.25 | 1.94 | the same loop shape |
| `arith/i32-accum` (IDIOM-GAP 3.65× to `opt.vl`) | 1.55 | 1.66 | one accumulator; `opt.vl` unrolls into four, the instruction-level parallelism rustc gets by vectorizing; Cranelift does not vectorize |

These are Liftoff-tier and WasmGC array access on V8 and Cranelift codegen on wasmtime. A lowering
change would not move them; an IR-level unroll for `i32-accum` would be an optimizer feature, not a
fix.

## 6. Lists — the self-compile's allocation load

The self-compile's census is dominated by lists, not strings: 122,406,343 list headers and
70,427,552 list backings of 241,614,764 allocations (80%), against 12.9M string headers and 7.5M
string backings. A list is two objects, like a string: a header `{backing, length}` and an array
backing that `push` grows geometrically. The census also shows more headers than backings (52M
headers share or never fill a backing), which points at empty and short-lived lists.

| population | list headers | list backings | all allocations |
| --- | --- | --- | --- |
| self-compile | 122,406,343 | 70,427,552 | 241,614,764 |
| all 52 benches | 247,797 | 281,536 | 4,346,828 |
| `strings/f64-format` | 162,079 | 185,061 | 441,141 |

### Measured 2026-12-04 (PERF-5), and parked

Master `b343c1a0`'s seed, `alloc-census.ts --self --sites --by-fn`: 266,015,399 allocations, of which
137,411,572 list headers and 77,399,034 backings. **60,012,538 headers (22.6% of all allocations)
have no backing allocated in their function**: empty `[]` literals, which already share the
module's zero-length backing. They are scratch lists pushed only on a rare path (`narFitElemsOf`
12.05M, `elabLitKids`, `initJoinsWiderRecord`), read-only fallbacks (`m.get(k) ?? []`,
`nodeTyIxIn` 3.55M) and module-global resets (`g = []` per function).

- **Landed:** growth is max(4, 2·cap) (#11816), so `[x]` then a push skips the 2-slot backing:
  fuel −0.04%, allocations −0.60%.
- **Shared:** `ir_rec_sroa.vl`'s escape analysis is one walk (`aliasClass`, #11829) a list predicate
  can reuse. A split list cannot ride the record rewrite itself: list ops are their own IR nodes
  lowered through legacy's per-kind plans and the header has no record rep (coordinator, 2026-12-04).
- **Reach of list scalar replacement:** 938 of ~12.4K list literals split (747 `i32` lists); 866 are
  written, 72 read-only literals, **0** unwritten empty literals (those all escape through a return
  or a call). The functions holding one allocate 36.3M headers (upper bound); the top three, by
  hand, at least 19.4M.

**The payoff, measured as an upper bound** (the top three sites hand-split in a scratch build, fixpoint
seeds both sides, each compiling its own tree):

| row | master | hand-split | Δ |
| --- | ---: | ---: | ---: |
| allocations (`alloc-census.ts --self`) | 264,439,455 | 245,063,055 | −19.38M (−7.3%) |
| guest fuel | 131,651,098,143 | 131,459,209,815 | −0.146% |
| collections at 2 GiB / peak live | 21 / 1,469,144 KiB | 21 / 1,467,058 KiB | 0 / −0.14% |

Paired wall, eight interleaved pairs, copying collector from a 2 GiB heap:

| pair | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | median |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| wall Δ | −3.49% | +0.65% | +1.17% | −4.49% | +2.18% | −2.59% | +1.71% | −0.13% | +0.26% |
| user CPU Δ | −3.41% | +0.88% | +0.86% | −3.95% | +2.09% | −2.86% | +1.73% | −0.04% | +0.41% |

No measurable wall change: four pairs of eight fall. Short-lived headers bump-allocate inline and die
young, so neither the collection count nor the peak moves. **Caveat for any paired self-compile
timing:** set `VL_COMPILE_CACHE=0` and `VL_NO_CACHE=1`. With either on, a seed that compiled its own
tree before is answered from the cache in 0.1 s, and the pair is meaningless.

**Parked (coordinator, 2026-12-04):** list scalar replacement (B′), on this measurement: −7.3% of
allocations for −0.15% fuel and no measurable wall, against about +320 compiler lines. The empty-map
lever (3.29M of 4.6M maps never inserted into, −9.86M allocations at most) is the same class: the
map literal and set-body port out of `wasmEmit.vl` is worth doing as legacy retirement, never on its
perf. The self-compile's allocation count is not where its wall goes; the lane's next ranking is by
fuel, over the self-compile and user code together.

**Record-list flattening for every build: parked too (coordinator, 2026-12-04).** The proposal was to
move `-O`'s list flattening (inline-records-design.md §7) into the IR for plain builds. Measured first,
with flattening isolated by `VL_OPT_NO_FLAT=1` (program fuel, `vl run`, three wall runs each):

| bench | plain fuel | `-O` no-flat fuel | `-O` flat fuel | flat vs no-flat | wall no-flat / flat (s) |
| --- | ---: | ---: | ---: | ---: | --- |
| `arrays/struct-aos` | 12.55G | 12.04G | 17.07G | +42% | 1.24 1.25 1.23 / 1.30 1.80 1.81 |
| `collections/struct-array-scan` | 6.14G | 6.08G | 9.31G | +53% | 0.52 0.67 0.72 / 0.82 0.79 0.62 |
| `collections/live-set-churn` | 3.08G | 2.18G | 2.78G | +28% | 0.20 0.21 0.24 / 0.17 0.18 0.18 |

Soundness was never the obstacle: §1's type-level rule (never written, no `===`, a leaf, no boundary)
makes a copy indistinguishable from a share. Cost is: flattening trades three bounds-checked reads and
an index select per element for locality, and wins only on a pointer chase over a large live set.
Moving it into every build would spread a measured regression; `-O`'s own case is D18494.

## 7. Dead-function elimination's cost (#11214), measured and not landed

#11214 cost **+0.806G** of self-compile L2 fuel (+0.69%). It was measured from named seeds built from #11214 and its parent by one compiler, each compiling the same tree. The self-compile output shrinks by only **464 bytes**. The whole rise is `dfeLiveSlots`:
- two walks of the whole program tree, about 300M;
- name resolution through string stems and string-keyed maps, about 245M;
- the pass's own loop, about 230M.

With the pass disabled entirely (every slot kept), the self-compile costs 0.649G less than the shipped pass.

**Tried and dropped (coordinator ruling, 2026-12-02): neither version pays for its seed bytes.**

| version | L2 fuel | seed |
| --- | --- | --- |
| per-name memo (stems once per interned name; dense arrays for the `parsed` and `slotOf` maps) | −48M (−0.04%) | +616 B |
| one tree walk + memo (each reference charged to its innermost owning slot; liveness walks the lists) | −89.5M (−0.074%) | +1,860 B |

**Ruled out as unsound:**
- **Marking minted slots instead of walking.** A mark set by `collectFns` goes stale: the `??` lowering detaches a collected lambda (`tests/cases/expressions/coalesce-nullable-function.vl`, `__lambda_7`), so the walk's "no walk reaches it, so it is a root" cannot be replaced by a mark.
- **The one-walk version's first draft** charged references inside a slotless top-level generic to the roots. Those were `mk` in `tests/cases/closures/uncalled-hole-maker-returning-calling-lambda.vl` and `renderI64` in `tests/cases/std/test-fail-never.vl`. Its final form charges them to nothing.

**The cross-check.** The one-walk version, with `DFE_CROSSCHECK = true`, recomputes the old live set and fails loudly on any difference. It found **0 differences over 27,551 programs** (10,441 `tests/cases`, 17,110 bench and distilled corpus) and the self-compile, and its self-compile output is byte-identical. Both are kept in `scripts/dfe-one-walk/one-walk.patch`, so a retry starts from a proven-equal version.

What remains of the pass is one full-tree walk. Only recording function references during a walk that already resolves identifiers (the binder) would remove it, and a pass that removes 464 bytes from the self-compile does not justify edges recorded in bind and mono.

**Found on the way.** A `const X = false` guard is not folded: the guarded code ships in the seed (D18253).

## 8. The self-compile's peak live set

The self-compile's peak live set was **74.1%** of the 2 GiB copying heap. The check fails past 75% (CENSUS, #11429).

### Where it was

- **Instruments.** Two scratch-only instruments located it:
  - a census in a patched wasmtime 49 copying collector, which counts live objects by type at each collection;
  - a census of module-level table lengths and densities in a patched compiler.
- **When.** The peak falls during code payload, while the IR prebuild holds every function's IR.
- **What.** 58% of it was i32 list backings. 64 whole-program side tables are indexed by AST node (1.8M nodes), each grown by doubling to 2^21 slots (8 MB).
- **How full.** 35 of those tables were under 5% full, and 20 under 0.2%. The IR prebuild itself is about 100 MB: 932k nodes and 589k variables over 22,046 functions.

### What landed (R1)

The near-empty tables moved onto `compiler/sparse_table.vl`, which stores only the entries that differ from a table's declared default. Each table kept its reset point.

| PR | tables | peak live | L2 fuel |
| --- | --- | --- | --- |
| #11439 | 22 | 74.1% → 66.0% | −0.54% |
| #11446 | 10, plus gck's value column | 66.0% → 62.5% | −0.22% |

Both left the self-compile output byte-identical.

Six tables stayed dense, because each costs more than 0.1% L2 as a map:
- envDeclTop;
- narrowedFromTyIx and narrowedArmTyIx;
- nodeRepTyIx and nodeBoxTyIx;
- lckHead.

### Measured and not built

- **R3: shrink the surviving dense tables to exact length after the check.** About 7 MB. The table-length census at emit start and at the peak shows two groups:
  - 15 large tables are still appended during emit. A shrunk table regrows by doubling, from 1.8M to 3.6M slots, so shrinking them would *raise* the peak.
  - Of the 21 that are frozen after emit starts, the 15 cwIx* tables are allocated exact by `cwIxBuild`, so only 6 push-grown tables carry slack (about 1.2 MB each). Not built (coordinator ruling, 2026-12-02).
- **R2: retire check_write_scan's cwIx/cwFr family after the emit passes.** That saves 48 MB in the self-compile (62.5% → 60.2%), but the family is not dead there:
  - A loud debug arm on `cwIxBuild` after retirement fired on 1,333 of 27,551 corpus programs.
  - A last-reader probe finds about 40 functions reading the family during code payload. The largest are `scalarViewPairsSettled`, `recBuildHoldsElems` and `fieldValueFeOfIn` (about 1,300 programs each), then `elabLetAssigned` (1,032).
  - Between them they reach every one of the family's 28 tables.
  - Retiring the family means first banking those queries' answers before the retire point.
  - **Parked (coordinator ruling, 2026-12-02).** PEAK LIVE closed at R1, past the 10% headroom target.

  The functions reading the family during code payload, by how many of the 1,333 programs reach each (✓: the self-compile also reaches it):

  | reader | programs |
  | --- | --- |
  | check_fit_rules.scalarViewPairsSettled ✓ | 1,331 |
  | check_rec_rows.recBuildHoldsElems ✓ | 1,328 |
  | emit_classify.fieldValueFeOfIn ✓ | 1,305 |
  | emit_elab.elabLetAssigned | 1,032 |
  | emit_elab.elabDeclFnOf | 346 |
  | check_fit_rules.recEnclosingFn ✓ | 339 |
  | check_num_adopt.valueTailSplit ✓ | 88 |
  | check_relate_core.holeCallNodeTy | 18 |
  | check_nj_join.valueLitState | 18 |
  | check_relate_core.holeFnArgDecls, holeFnArgDecl | 13 |
  | check_covar_write.covarValueWriteState | 13 |
  | wasmEmit.emitRefListCopy | 12 |
  | check_covar_write.cwGrowAt, cwGrow, cwEscapedFields | 10 |
  | check_rec_fresh.recInferredFnOf ✓ | 7 |
  | check_covar_write.cwSplitStorage | 7 |
  | wasmEmit.emitRefListRetagSite | 6 |
  | check_covar_write.cwGrowRecv | 6 |
  | check_covar_write.cwPushIntoNamed, cwParamIsView, cwGrowCall, cwEscapeByPush | 4 |
  | check_store_rep.callBuiltTy ✓ | 3 |
  | wasmEmit.emitScalarListConvert | 2 |
  | emit_mono.monoArgClosedTyIn | 2 |
  | emit_elab.elabArgDeliveredTy, elabArgBuiltRep | 2 |
  | check_rec_fresh.recHeldDecl ✓ | 2 |
  | check_fit_rules.recBuiltReadTyAt ✓ | 2 |
  | emit_elab.eplSrcHolder, eplSlotPlaceOwn, eplSlotCallRecs, eplKeyFor, eplFrameOf | 1 |
  | check_width.wsCalleeDecl | 1 |
  | check_rec_fresh.recRetParamArg, recHeldRetDecl, recHeldElemDecl ✓ | 1 |
  | check_fit_rules.recReassignedBuiltTy, recElemVarList, recBuiltLeavesTy ✓ | 1 |

  Banking would answer these query sites, about 40 functions, before the retire point. The first three cover almost every affected program.

## 9. Inlining small leaf functions in a plain build: measured and not built

Proposed for #11294: inline functions under a size cap, with no loop and no recursion, in every
build, as `wasm-opt --inlining`'s default heuristic does at `-O`. Measured 2026-12-16 by building each
non-void bench's `main.vl` plainly and then with `wasm-opt --inlining` alone (`vl run --engine=node`,
best of 3, 58 benches): geomean **1.055, slower**, with 8 benches more than 10% faster and 14 more
than 10% slower. Re-run at best of 5:

| bench | plain (ms) | inlined (ms) |
| --- | ---: | ---: |
| `algorithms/lambda-hot` | 1032 | 630 |
| `strings/json-parse` | 117 | 111 |
| `algorithms/dispatch-table` | 699 | 709 |
| `algorithms/nbody` | 4040 | 8810 |
| `collections/record-sort` | 216 | 305 |
| `arrays/push-known-size` | 232 | 310 |

The slowdowns are V8's tiering: V8 has no on-stack replacement for wasm, so a hot loop in a function
that inlining grows stays in Liftoff longer. Applied to the compiler's own code, the same rule grows
the seed by 4.5% (8.27 to 8.63 MB). A plain build keeps its inlining to the IR inliner's straight-line
leaves (`compiler/ir_inline.vl`), and `-O` is where wider inlining belongs (coordinator, 2026-12-16).
