# What fuel does not show (2026-12)

The fuel ratchets count wasm operators. This page measures the cost they cannot see: wall
time the self-compile spends that its fuel does not account for, and the patterns that cause it.
It continues [`arch-perf-2026-12.md`](arch-perf-2026-12.md) (representation, live set,
`phase-life`) and [`perf-review-2026-12.md`](perf-review-2026-12.md) (strings, lists).

Box: the cloud container, 4 vCPU Xeon, 2 MiB L2 per core, a 480 MiB L3 slice, no PMU
(`perf_event_open` refuses every hardware event), so there are no cache-miss counts. The
instruments below substitute wall time at constant fuel. The large L3 holds the whole compiler
arena, so every penalty measured here is a lower bound for a laptop-class 16 to 32 MiB L3.

## 1. Instruments

| instrument | what it answers |
| --- | --- |
| `scripts/perf/time-vs-fuel.vl` | a wall-time profile beside a fuel-weighted one of the same command; self shares per leaf and per pattern family, ranked by the gap |
| `scripts/perf/sweep-cache.vl` | ns per node of an arena sweep at constant fuel, from inside L2 to past it, for `is` per slot, a kind column, and a per-kind index |
| `scripts/perf/node-kinds.vl` | the node-kind population of a parse (the self-compile's: `-- compiler/*.vl`) |
| a wall A/B of two seeds that produce the same bytes | a change fuel scores one way and time the other (§2.1) |

Profiles: `scripts/perf/guest-profile.sh` builds the `--names` seed. The fuel profile is the
same build under `VL_FUEL=1 VL_PROFILE_GUEST_FUEL=1`. Self-compile at master `b2104017`:
132.92G fuel, 41 to 42 s wall, 30 collections, 1.53 GB peak live.

## 2. The patterns, ranked by what a fix buys in wall time

| # | pattern | time % | fuel % | measured lever |
| --- | --- | ---: | ---: | --- |
| 1 | a call frame per trivial accessor (`nodeAt`, `tyAt`, `colAt`, ...) | 11.42 (accessors) | 12.04 | inlining callees of 20 or fewer operators: **-5.2% wall, +1.03% fuel** |
| 2 | whole-arena sweeps for one rare kind | 5.35 (sweeper self + their `nodeAt`) | 4.80 | a per-kind index: **48x fewer ns per arena node** at a 1 in 100 match rate, 4M nodes |
| 3 | integer-keyed hash maps that keep growing | 9.88 (all map ops) | 8.48 | the most stalled family (time/fuel 1.17); `__map_resize_i32__` alone 2.36 / 1.64 |
| 4 | the collector | outside both | outside both | `phase-life` (arch-perf §12): its time tracks live bytes |
| 5 | phase structure | per phase, time and fuel agree within 5% | | no phase is singularly memory-bound on this box |

### 2.1 Call frames: fuel scores inlining as a loss

`nodeAt` is 14 operators: a global read, a field read, a bounds check and the array read. Its
8.95G fuel at about 15 per call is about 600M calls, so each of the 1,878,363 nodes is read
about 320 times per self-compile. `tyAt` has the same shape and about 390M calls.

The A/B: the working seed, and the same seed through binaryen's inliner restricted to callees
of 20 or fewer operators (`--always-inline-max-function-size=20`, flexible and one-caller
sizes 0, `--inlining` only). Each seed compiled `compiler/entry.vl` twice after a warm run;
both arms produce the same output bytes.

| seed | functions | wall (two runs) | fuel |
| --- | ---: | --- | ---: |
| working seed | 23,596 | 41.52 s, 40.89 s | 132,918,364,671 |
| tiny callees inlined | 19,493 | 38.87 s, 39.26 s | 134,294,545,929 |

Fuel rises by 1.03% because an inlined body spends operators on its arguments. Wall time falls
by 5.2% because a real call costs a frame and register spills, while fuel charges it one
operator. A fuel ratchet would refuse this change.

Two routes were measured closed:
* wasmtime's own inliner (`Config::compiler_inlining`, wasmtime 49) cannot compile the seed: it
  ran out of the container's 15 GB during the JIT;
* the published seed's binaryen `-O` keeps inlining off, because a fully inlined seed needs about
  twice the V8 stack ([`optimize-seed.sh`](../../scripts/optimize-seed.sh)). An inliner capped at
  tiny leaf callees removes frames and adds none, so that reason does not bind it. Each seed and
  each `vl build` output would need it, not only the published one.

### 2.2 Arena sweeps

`compiler/*.vl` holds 65 loops of the form `while i < P.nodes.length { nodeAt(i) ... i = i + 1 }`
(a pattern match; `for` forms and walks that use the arena length as a bound are not counted). The
kinds they select are mostly rare. Population over the self-compile's parse
(`node-kinds.vl`): `Ident` 31.3%, `BinExpr` 10.8%, `Call` 7.9%, `TypeRef` 3.9%, `LetDecl`
3.9%, `FuncDecl` 1.24%, `Paren` 0.65%, `ObjLit` 0.12%, `TypeDecl` 0.03%.

`sweep-cache.vl` (ns per arena node per sweep; fuel is constant across each row's sizes):

| nodes | match rate | `is` per slot | kind column | per-kind index |
| ---: | ---: | ---: | ---: | ---: |
| 16,000 | 1/5 | 3.66 | 3.23 | 0.84 |
| 1,000,000 | 1/5 | 5.34 | 4.50 | 1.73 |
| 4,000,000 | 1/5 | 7.88 | 9.32 | 5.43 |
| 16,000 | 1/100 | 2.11 | 1.71 | 0.04 |
| 1,000,000 | 1/100 | 4.14 | 2.25 | 0.13 |
| 4,000,000 | 1/100 | 9.35 | 2.53 | 0.20 |

* The `is` sweep costs 4.4x more per node at 4M nodes than at 16K at a 1 in 100 match rate, and
  2.2x more at 1 in 5, for the same fuel.
* A kind column does not help at a 1 in 5 match rate, because the matches still touch most
  cache lines.
* An index of the slots of one kind wins at every size and rate.

The self-compile's arena is 1.88M nodes, past L2.

### 2.3 Maps

Map operations are 9.88% of time and 8.48% of fuel, spread across hundreds of callers; no caller
holds more than 0.22% of the run. Rehash (`__map_resize_i32__`) is the one leaf whose time
exceeds its fuel by 44%: a rehash walks a whole old table that is out of cache. The tables that
rehash most are integer-keyed, which `scripts/perf/profile-parents.vl __map_resize_i32__` shows
are spread over 15 or more registries at 0.05 to 0.15% each. The lever is the map
representation, not a site. `sparse_table.vl` exists. A grown-once integer map keyed by node
index is the case where a dense column or a presized table avoids every rehash.

### 2.4 Phases

`scripts/perf/profile-phases.vl` over both profiles. Time % and fuel % of the whole build:

| phase | time % | fuel % |
| --- | ---: | ---: |
| `checkProgram` | 38.59 | 36.77 |
| `elabPrepare` | 7.83 | 7.68 |
| emit passes | 7.98 | 8.16 |
| code payload | 35.55 | 35.10 |
| `emitModule`, other | 5.08 | 6.39 |

No phase is much more memory-bound than another. With the arena past L2, every phase is
equally exposed, so the cost is in how many walks there are (§2.2) and in call frames (§2.1),
not in one phase's layout.

## 3. Strings

The string representation, interning and builders stand where `perf-review-2026-12.md` left
them, re-measured against the self-compile and the string benchmarks
(`bench/results/summary.md`, ratios to deno).

* **Compiler.** String equality and hashing are 2.79% of time and 2.61% of fuel. Building
  (concatenation, `fromCodePoints`, UTF-8) is 0.24%. Building is no longer a compiler cost.
  Equality is bounded by interning stage (i)/(ii) of arch-perf's cut list.
* **`__str_eq__`** already runs eight byte pairs a turn through one xor/or test
  (`compiler/ir_helper.vl:irStrEqFnCode`), the unrolled rung of
  `bench/findings/bench-strings-str-eq.md`. What remains is one bounds-checked `array.get` per
  byte, which WasmGC cannot widen. str-eq is still 6.7x deno. Wider reads need a backing
  WasmGC can read a word of at a time, which is a representation change.
* **`indexOf`** lowers to an inline skip loop on the needle's first byte, then a verify
  (`compiler/wasmEmit.vl:strIndexOfTail`); substr-search is still 3.8x deno. Each skipped byte is
  one bounds-checked load, and every first-byte hit starts a verify. A Horspool skip table
  measured 3.13x on the benchmark (`bench/findings/bench-strings-substr-search.md`), but it costs
  a 256-entry table per call, so it pays only past a haystack length.
* **json-render** is 4.4x deno and json-parse 3.1x, with the costs perf-review §4 names
  (`fastDigits`, per-byte list stores). The typed decoder is lane SHAPE's.

## 4. The mechanisms, built and measured

Each was built on a branch and measured on the self-compile. Neither lands as it stands.

**Inlining trivial callees through the IR inliner** (`compiler/ir_inline.vl`). The inliner already
copies small same-module callees, in a build no `-O` follows. A shadow count over the self-compile
(`VL_IR_SHADOW=1`, with a probe row per verdict of its general rule) shows how far it reaches:

| verdict of the general rule | functions |
| --- | ---: |
| refused at a statement that is a call | 7,913 |
| refused at an `if` | 5,545 |
| refused at a right side outside the whitelist | 4,542 |
| refused at another statement kind | 2,130 |
| refused at a field read off a temp | 1,553 |
| refused at an effect | 1,046 |
| copyable | 399 |

`nodeAt` and `tyAt` are refused at the field read off a temp (`P.nodes`, `T.tys`). Admitting
global reads and list reads, carrying the callee's global rows across `irCompact`, and lifting the
one-module rule reaches a fixpoint seed, but it still copies neither accessor. That prototype
measures -1.2% wall (41.66 s and 41.44 s against 41.98 s and 42.15 s). Copying `nodeAt` needs the
field read off a global's temp lowered at a row in the caller, where today the callee reads it
off the frame. That is the IR and legacy lowering seam (`irRecvRow`), which the #11060 lanes
are moving. The cross-module half also needs a leaf export's body counted as interface in
`iface_hash.vl`, so a dependent's copy is rebuilt when the body changes (S5 of
`incremental-compilation-design.md`). The binaryen bound in §2.1 (-5.2% wall) is what the
finished mechanism buys.

**A per-kind node index** (`nodeNextOfKind(k, from)` over a kind column and per-kind slot lists,
kept at `ast.vl`'s write funnel, with replacements merged lazily per kind). It converted 13
sweeps outside the frozen files, one of them over two kinds. Output stayed byte-identical and a fixpoint, but
self-compile fuel rose 0.3% and wall time did not move. Building the index costs 294M fuel once.
The sweeps it can serve cost only about 860M fuel in all (0.65%) on master. The hot sweeps
(`collectAnnShapes`, `collectCloSigs`, `collectU`) select through a helper or several kinds,
which a kind index cannot answer. §2.2's microbenchmark stands; the compiler's current sweep
population is too small for it to pay.

What is left, in order:
1. The IR inliner's field read off a global's temp, once the lowering seam settles, then the
   interface-hash half (§2.1's -5.2%).
2. Integer-keyed maps keyed by node index to dense or presized storage, after a census of which
   ones rehash (§2.3).
3. Strings: a skip table for the core `indexOf` past a haystack length; a word-readable backing
   for `__str_eq__` (§3).
