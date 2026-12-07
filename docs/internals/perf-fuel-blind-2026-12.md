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
| `scripts/perf/wall-ab.vl` | two commands run interleaved: per-arm median, min and max of wall and CPU, the Hodges-Lehmann shift with its exact 95% interval, and the exact Mann-Whitney p (§2.1) |
| `scripts/perf/cache-reading.vl` | one compile under Cachegrind with fixed caches: instructions, data references, L1 and LL misses; deterministic (§5) |

Profiles: `scripts/perf/guest-profile.sh` builds the `--names` seed. The fuel profile is the
same build under `VL_FUEL=1 VL_PROFILE_GUEST_FUEL=1`. Self-compile at master `b2104017`:
132.92G fuel, 41 to 42 s wall, 30 collections, 1.53 GB peak live.

## 2. The patterns, ranked by what a fix buys in wall time

| # | pattern | time % | fuel % | measured lever |
| --- | --- | ---: | ---: | --- |
| 1 | a call frame per trivial accessor (`nodeAt`, `tyAt`, `colAt`, ...) | 11.42 (accessors) | 12.04 | inlining callees of 20 or fewer operators: **-3.1% wall (95% CI -3.8 to -2.2), +1.03% fuel** |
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
sizes 0, `--inlining` only). `scripts/perf/wall-ab.vl` ran each seed compiling
`compiler/entry.vl` nine times, interleaved, after a warm round; both arms write the same bytes.

| seed | functions | wall median (min to max) | CPU median | fuel |
| --- | ---: | --- | ---: | ---: |
| working seed | 23,596 | 41.99 s (41.48 to 42.38) | 42.06 s | 132,918,364,671 |
| tiny callees inlined | 19,493 | 40.64 s (40.22 to 41.40) | 40.68 s | 134,294,545,929 |

Wall time: -3.07% (95% CI -3.80% to -2.23%), exact Mann-Whitney p < 0.0001, with the two ranges
apart. CPU: -3.22% (95% CI -3.83% to -2.27%). Fuel rises by 1.03% because an inlined body spends
operators on its arguments. Wall time falls because a real call costs a frame and register
spills, while fuel charges it one operator. A fuel ratchet would refuse this change.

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
`incremental-compilation-design.md`). The binaryen bound in §2.1 (-3.1% wall) is what the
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
   interface-hash half (§2.1's -3.1%).
2. Integer-keyed maps keyed by node index to dense or presized storage, after a census of which
   ones rehash (§2.3).
3. Strings: a skip table for the core `indexOf` past a haystack length; a word-readable backing
   for `__str_eq__` (§3).

## 5. A deterministic, cache-aware reading: Cachegrind on the native host

`scripts/perf/cache-reading.vl` runs one compile under `valgrind --tool=cachegrind
--cache-sim=yes --smc-check=all`, with the simulated caches fixed (I1 32 KiB, D1 48 KiB, LL 8 MiB),
and reports instructions (Ir), data references, L1 and LL misses, and Cachegrind's rough cycle
guide `Ir + 10 * L1 misses + 100 * LL misses`.

**It works with wasmtime's code.** Two settings are needed:
* `--smc-check=all`, for the JIT-compiled and loaded code;
* `VL_ISA=x86-64-v3`, because valgrind 3.22 does not emulate this CPU's AVX-512. A seed compiled
  for it under valgrind gets a different cache key and is JIT-compiled again under emulation,
  where the reading would be Cranelift's. The script warms the seed natively under that ISA first.

Output bytes are identical to a native build.

**It is deterministic enough to gate.** Two runs of the same `json-render` compile differ by
1,582 of 1.13G instructions (1.4e-6) and by 219 of 2.71M D1 misses (8e-5). The collector's epoch
timer is the only clock in the run.

**It sees what fuel does not.** The §2.1 pair, compiling `compiler/parser.vl`:

| reading | working seed | tiny callees inlined | change |
| --- | ---: | ---: | ---: |
| fuel | 2,745,913,687 | 2,775,950,342 | +1.09% |
| Cachegrind Ir | 8,045,297,833 | 7,762,949,215 | -3.51% |
| Cachegrind D refs | 2,861,455,907 | 2,723,824,873 | -4.81% |
| D1 misses | 17,017,064 | 17,202,541 | +1.09% |
| LL data misses | 6,831,697 | 6,931,880 | +1.47% |
| wall, `wall-ab.vl`, 15 runs | 657.5 ms | 634.5 ms | -3.50% (95% CI -9.91 to -0.63) |

The reading agrees with wall time where fuel moves the wrong way. It agrees in one deterministic
run, where wall time at this size needs 15 runs and still leaves an interval nine points wide.

**Why it differs from allocation counts**, which were tried beside fuel and did not help.
* An allocation count measures bytes requested. The collector's time tracks live bytes with no
  per-object term (arch-perf §2), so the count predicts neither collector time nor locality.
* Cachegrind counts the instructions the host actually executes, the collector's included, since
  it runs in the process. It also replays every data access against a fixed cache.
* So it sees call frames (instructions), scattered and swept tables (misses), and the collector.

**What it costs.**
* About 110x a native compile: 69 s for `compiler/parser.vl` (0.63 s natively) and 25 s for a
  small bench. The self-compile would take about two hours, so the reading needs a mid-size input.
* It runs on x86-64 Linux only. A wasmtime or valgrind upgrade moves every number, so the baseline
  is re-read at each host bump.
* LL misses are a simulation of one fixed cache, not of the runner's own.

**Proposal.** CI reads the base's and the head's `compiler/parser.vl` compile: about 140 CPU-s, or
70 against a cached base reading. It grades the `est` column with a tolerance of 0.05%, about
600 times the measured run-to-run noise. Fuel stays the tripwire. It runs beside fuel, not in its
place, until a few weeks of PRs show the two disagree only where wall time sides with Cachegrind.
The coordinator rules on the gate.
