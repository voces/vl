# VL cross-runtime benchmark suite

Places VL in the performance landscape against two runtimes chosen to **bracket** it, and
finds every place VL is slower than it should be.

| runtime | role | what a gap means |
|---|---|---|
| **Rust** (rustc 1.96, `-O`) | the native ceiling | the ratio is VL's **headroom**, not a loss. 2-3x off native is respectable for WasmGC; **10x+ is a finding** |
| **node / V8** (24) | the closest peer — a JIT'd *dynamic* language | VL is statically typed and AOT-compiled. **VL losing to JS is a defect** |
| **V8←VL** | VL's own `-O` module run under node through the shared host imports (`vl run --engine=node`) | beside the node column it separates the compiler from the engine: a gap V8←VL shares is the compiler's code, one only `vl` shows is wasmtime's |
| **vl -O nochunk** | the `-O` module built with `VL_OPT_NO_CHUNK=1`, run under wasmtime | `vl build -O` splits long run-once loops into chunk functions so V8 tiers them up; wasmtime compiles ahead of time and only pays for the extra calls. Beside `vl -O` this column is the chunk step's cost on wasmtime, and it is the fair wasmtime number when comparing engines |
| **V8 TF←VL** | the same module under node with `--no-liftoff` | V8 has no on-stack replacement for wasm: a hot loop in a function called once stays in Liftoff, the baseline tier, so `V8←VL` reads Liftoff for most benches; this column reads TurboFan, what a long-running program reaches |
| **wat**, **wat V8**, **wat TF** | a hand-written WasmGC `main.wat` (assembled with `wasm-tools parse`) over VL's data representation, bounds checks kept, run under wasmtime, node and node `--no-liftoff` | `VL / wat` on the same engine is the compiler's share of a gap; only the benches that have a `main.wat` carry it (summary section "Hand-written WasmGC baseline") |
| **VL** | the subject | idiomatic spelling first; a hand-optimized variant only where the idiom measured slow |

> The project's explicit goal is that **users must not need hacks to get good performance.**
> A gap between the idiomatic VL spelling (`main.vl`) and a contorted fast one (`opt.vl`,
> `toplevel.vl`, `globals.vl`, ...) is a **DEFECT to file, never a tip to recommend.**
> The harness surfaces those as `IDIOM-GAP-<n>x` flags and a dedicated table.

---

## Layout

```
bench/
  run.sh                     the harness (this is the only executable; owns results/)
  meta.vl                    reads one meta.json for run.sh (expect files, void, axis, variants)
  report.vl                  writes results.json and summary.md from raw.ndjson
  README.md                  this file
  results/                   run output, untracked
    results.json             one record per benchmark per configuration
    summary.md               the human table
    raw.ndjson               every individual measurement, unaggregated
  <category>/<name>/
    main.vl main.rs main.js    the three idiomatic versions
    opt.vl | toplevel.vl | globals.vl | ...   OPTIONAL extra VL spellings
    meta.json                {"name","category","axis","n","expect",...}
```

`meta.json` keys the harness reads:

| key | meaning |
|---|---|
| `expect` | exact stdout every full-N runtime must produce |
| `expect<Variant>` | exact stdout for `<variant>.vl`, e.g. `expectOpt` for `opt.vl` (falls back to `expect`). A variant with an `await` runs in Node, beside `v8-vl` |
| `void` | a non-empty string **excludes** the benchmark from the sweep; the string is the reason and is reproduced verbatim in `summary.md` |
| `axis` | one-line description of what is being measured |

## The fuel ratchet

`scripts/bench-fuel.vl -- --check` (a `scripts/gate.sh` row) builds every benchmark's `main.vl` at
the small sizes `scripts/bench-fuel-sizes.json` substitutes and runs it under `VL_FUEL=1`. Its
`[fuel] program` count, a count of guest instructions and the same on every run, is checked
against `scripts/bench-fuel-baseline.jsonl`, red past +5% on any benchmark, and its output must
match. The whole check is a few CPU-seconds. A new benchmark needs a sizes entry; a rise a PR
earns is accepted with `--write-baseline` from a fixpoint seed in that PR.

## Running it

```sh
bench/run.sh                          # full sweep, 5 reps
BENCH_REPS=7 bench/run.sh             # more reps
BENCH_FILTER='arith/' bench/run.sh    # ERE over "<category>/<name>"
BENCH_QUICK=1 bench/run.sh            # 1 rep smoke test
BENCH_PIN=none bench/run.sh           # disable taskset pinning
BENCH_REPORT_ONLY=1 bench/run.sh      # rebuild results.json/summary.md from raw.ndjson,
                                      #   measuring nothing (for report changes)
```

| env | default | meaning |
|---|---|---|
| `BENCH_REPS` | 5 | timed runs per configuration |
| `BENCH_PIN` | `2-5` | `taskset -c` cpu list, or `none` |
| `BENCH_FILTER` | *(all)* | ERE matched against `<category>/<name>` |
| `BENCH_SKIP` | *(none)* | space-separated `<category>/<name>` list to skip |
| `BENCH_WORK` | `/tmp/vl-bench-work` | build artifacts (kept out of the repo) |
| `BENCH_OUT` | `bench/results` | output dir |
| `BENCH_TIMEOUT` | 300 | per-run wall clock cap, seconds |
| `BENCH_NOISE` | `arith/i32-accum` | benchmark used for the noise-floor repeat probe |
| `BENCH_REPORT_ONLY` | 0 | regenerate the report from an existing `raw.ndjson`, measure nothing |

The harness is **idempotent and cleanly re-runnable**: it rebuilds everything from source into
`BENCH_WORK` and rewrites `bench/results/` in place. Nothing outside `bench/run.sh`,
`bench/README.md` and `bench/results/` is written.

## Findings: chess and rts

Measured on `bc5a66ea` in one idle 4-core session, min of 5 interleaved runs, wasmtime 52.0.0-rc.1
and node 22.23.5. Variant sources and raw timings are outside the repo, in the C16 diagnosis.

- **games/chess**: the gap to node is wasmtime's. VL's `-O` module takes 2650 ms on wasmtime and
  1540 ms on V8, against 1850 ms for node's JS, so VL's code beats JS on the same engine. Rust's
  linear-memory wasm runs equally on both engines (1084 and 1067 ms), so the difference is WasmGC
  specific: wasmtime lowers each `array.get` to about 22 instructions (null check, length load,
  bounds compare, offset overflow checks) and hoists none of them out of loops. A 240M-read list
  loop takes 373 ms on wasmtime and 168 ms on V8. Allocation, GC, collector choice, division,
  inlining and chunking each cost under 5%.
- **games/rts**: the gap is mostly the shape of VL's `-O` output under wasmtime. Of the 729 ms
  between wasmtime (1491 ms) and V8 (762 ms), the V8-only chunk step costs 181 ms (the
  `vl -O nochunk` column), the `dist` leaf that `-O` leaves un-inlined in the hot scans costs
  273 ms, and wasmtime's WasmGC field and list access is the remaining 275 ms.

---

## Measurement protocol

**1. VL execution never contains compile time.** `vl run <file.vl>` compiles *and* runs in one
process (measured at 10-390ms of compile). Every VL execution number here comes from
`vl run <prebuilt.wasm>`; `vl build` time is a **separate column** in `summary.md`.

**2. `-O3` is verified to be real.** `vl build -O3` shells out to `wasm-opt`; when it cannot find
one it prints a note to stderr and **writes the unoptimized module anyway**. The harness exports
`VL_WASM_OPT=node_modules/binaryen/bin/wasm-opt`, and additionally `cmp`s the `-O3` module against
the `-O0` module — a byte-identical pair raises an `O3-NOOP` flag so the column can never silently
measure `-O0`. (This was a live bug in the first draft of the harness: without `VL_WASM_OPT`
every `-O3` number was an `-O0` number.)

**3. Medians of N ≥ 5 runs**, with min and max recorded for every configuration. `summary.md`
reports the median; `results.json` carries the full vector.

**4. Startup is measured and subtracted.** Every runtime is timed on an empty program
(`fn main(){}` / `function main(){} main()` / empty `.js`). All ratios in
`summary.md` are computed on **startup-subtracted (net)** times, so a 40ms benchmark compares
languages rather than process launchers. Raw times are kept in `results.json`. Any benchmark where
a runtime's startup exceeds 10% of its measured time is flagged `STARTUP><n>%(<runtime>)` — treat
that column as unreliable and re-size the benchmark.

**5. CPU pinning.** Default `taskset -c 2-5`. The box is a 24-thread i9-12900KF; under WSL2 the
kernel presents 12 uniform SMT cores, so there is no P/E asymmetry to defend against here, but
pinning still removes scheduler-migration noise. **Pinning to a single cpu was rejected**: node's
background optimizing-compiler and GC threads and wasmtime's helper threads would be squeezed onto
the same cpu as the mutator, which penalises exactly the runtimes VL is being compared against.
Four sibling hw threads (2 physical cores) is the compromise, and the choice is recorded in
`results.json` under `method.taskset`.

**6. stdout is verified on every single run.** Each timed run's stdout is `cmp`'d against
`expect` (or `expect<Variant>`). A mismatch aborts that configuration, records
`MISMATCH` with the offending output, and **no timing from it ever reaches the results table**.

**7. Failures are results.** A benchmark that will not build or run in a language gets a
`BUILD-FAIL` / `RUN-FAIL` row with the captured stderr rather than being skipped. A benchmark VL
cannot run is the most important row in the table.

**8. Dead-code elimination and folded loops** are the responsibility of each benchmark (every one
consumes and prints its accumulator, and each `meta.json` records an N-vs-2N or exact-work-ratio
scale check). Benchmarks that could not be made honest are marked `void` in their `meta.json` and
excluded here with the reason printed.

---

## Noise floor

Two independent reads, both in `summary.md`:

- **repeat probe** — after the sweep, one identical configuration (`BENCH_NOISE`, default
  `arith/i32-accum`) is re-run from scratch for VL, Rust and node; the report prints
  `|median₂ − median₁| / median₁`.
- **within-configuration spread** — `(max − min) / median` across every measured configuration in
  the sweep, at p50 / p90 / p99.

The reported **noise floor** is the larger of the two. **Differences smaller than the noise floor
are not differences** and must not be read as findings.

A third read guards against the specific failure mode of a shared box. Every sample >1.5x its own
configuration's median is counted as an **outlier**; the report prints how many samples and how
many configurations were affected. The distinguishing question is *broad noise or isolated
interference?* — if the affected configurations have exactly ONE bad sample each (the observed
pattern: 49 outlier samples across 49 of 253 configurations, one apiece), an unrelated process ran
on the box and the median of N absorbs it. Broad noise would instead show many outliers
concentrated in a few configurations, and would mean the medians are soft.

Because of that, `summary.md` carries a **`vl/node(min)`** column beside `vl/node`: the same ratio
computed on min-of-N instead of median-of-N. Min-of-N cannot be inflated by a noisy neighbour at
all. **The two columns agreeing is what makes a row trustworthy**; where they disagree by more
than the noise floor, believe neither and re-run. (In the recorded sweep they agree to within 3%
on every row, including all nine PRIORITY-LOSSes.)

This is not a hypothetical guard. A 1-rep smoke sweep taken minutes before the real one reported
`arith/intdivmod` VL at 2744ms and `strings/str-eq` VL at 4215ms; the 7-rep sweep puts them at
484ms and 1894ms. **Single-run numbers on this box are worthless** — the 1-rep read was 5.7x wrong.

---

## Verdict thresholds

Computed on startup-subtracted times.

### versus node — the peer that decides whether something is a defect

| ratio `vl / node` | verdict | reading |
|---|---|---|
| < 0.80 | **WIN** | VL is meaningfully ahead of a JIT'd dynamic language |
| 0.80 – 1.25 | **PAR** | inside the band where wasmtime-vs-TurboFan codegen noise lives |
| 1.25 – 2.00 | **LOSS** | a real gap; file it |
| > 2.00 | **PRIORITY LOSS** | a statically-typed AOT-compiled language should not be twice the cost of a JIT'd dynamic one |

*Why 1.25 for PAR:* it is comfortably above the measured within-configuration noise floor
(single-digit %) while still being tight enough that a genuine one-instruction defect — the
missing `return_call` in `recursion/tailcall`, worth ~2x — cannot hide inside it. Why 2.00 for
PRIORITY: at 2x the cause is never scheduling or a JIT warmup artifact; it is always a structural
one (a missing instruction, an unhoisted load, an unspecialized call, a boxing).

### versus Rust — headroom, not a loss

The `vl/rust` column is reported as **HEADROOM**. VL will not beat `rustc -O`; the question is how
far below it sits. Anything past **10x** is flagged `RUST-GAP-<n>x` as a finding. Note that
several `main.rs` files are **auto-vectorized** by LLVM (documented per-benchmark in
`meta.json:audit`) — on those the ratio is largely SIMD width, not scalar codegen quality, because
VL emits no SIMD. Read those with the audit note in hand.

### VL-internal flags

| flag | meaning |
|---|---|
| `IDIOM-GAP-<n>x(<variant>)` | `main.vl` is n× slower than a hand-spelled variant. **A defect, not a tip.** |
| `O3-GAP-<n>x` | `vl build -O3` is n× faster than the default build — the default is leaving that on the table |
| `O3-REGRESSION-<n>x` | `-O3` made it n× **slower** |
| `O3-NOOP` | the `-O3` module is byte-identical to `-O0` |
| `STARTUP><n>%(<rt>)` | that runtime's empty-program time is >10% of its measurement |

---

## Whole-program findings

Medians of 5 runs in ms, startup-subtracted, from one `bench/run.sh` sweep on a cloud VM
(rustc 1.98, node 22). `V8←VL` is VL's `-O` module under node.

| benchmark | rust | vl | node | V8←VL | vl/rust | vl/node | verdict |
|---|--:|--:|--:|--:|--:|--:|---|
| algorithms/lz77 | 283 | 685 | 712 | 502 | 2.42 | 0.96 | PAR |
| apps/lru-cache | 385 | 652 | 1800 | 593 | 1.70 | 0.36 | WIN |
| games/roguelike | 277 | 1749 | 1234 | 796 | 6.32 | 1.42 | LOSS |
| games/tower-defense | 590 | 1284 | 1936 | 727 | 2.17 | 0.66 | WIN |

- **games/roguelike, LOSS 1.42x node.** The same `-O` module under V8 runs at 0.65x node, so the
  gap is wasmtime's, not the compiler's. The hot loops read `boolean[]` and `i32[]` cells (the
  field-of-view lines and up to four breadth-first searches a turn), the array-read lowering where
  wasmtime trails V8 on games/chess and games/rts too. Disabling the `-O` loop chunking
  (`VL_OPT_NO_CHUNK=1`) leaves it unchanged.
- **apps/lru-cache** spends its time in map lookups and pointer relinking; VL's integer-keyed map
  beats JS's `Map` by 2.8x and sits 1.7x off Rust's slab.

---

## Known limits of these numbers

- **The sweep is PRELIMINARY.** It was taken on a shared box (loadavg ~3.8 from unrelated work).
  Prior audits recorded this machine swinging up to **2.5x under contention even with taskset**.
  Read the **ratios**, not the absolutes, and re-run on an idle box before publishing anything.
- Ratios use the *median* of N runs, not the min. A min-of-N is less contaminated by a noisy
  neighbour but also hides a runtime's own variance (GC pauses, JIT tiering); the full vector is in
  `results.json` if a min-of-N read is wanted instead.
- Compile times are measured with 3 runs, not `BENCH_REPS`, since they are never part of an
  execution number.
- `rustc -O` is `opt-level=3` for the *default* target (baseline x86-64 / SSE2), not
  `-C target-cpu=native`. Several audits record the native figure separately.
