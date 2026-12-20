# Profiling the compiler

## Guest sampling (`VL_PROFILE_GUEST`)

`VL_PROFILE_GUEST=<out.json>` samples the compiler guest (~1 ms epoch interrupts) and writes a Firefox-profiler JSON. Build a `--names` seed first so frames carry names instead of `wasm-function[N]` (never ship a `--names` seed):

```sh
vl build compiler/entry.vl -o /tmp/names.wasm --names --compiler build/vl-compiler.wasm
VL_PROFILE_GUEST=/tmp/p.json vl check compiler/typecheck.vl --compiler /tmp/names.wasm
vl run scripts/profile-rank.vl -- /tmp/p.json 20   # rank by SELF time
```

- **Hangs (`VL_PROFILE_GUEST_SIGINT=1`)**: unix only (`tests/vl/profile_sigint.test.vl`). With `VL_PROFILE_GUEST`, `timeout -s INT 20 vl ...` traps at the next sample, prints the guest backtrace, and writes the profile (inclusive time shows the looping frame).
- **Every host entry supports it**: `check`, `build`, `run`, `fmt`, `test`, and `--batch`/`--json`. Profile the exact command you care about (`vl build` skips lint; `vl run`/`vl test` profile the compile, not the emitted user program; avoid `-O` when profiling emit since `-O` records only the in-guest optimizer store).
- **First profiled run re-JITs** the seed to its own `.cwasm` sidecar (~10 s once, milliseconds after).
- **Worktree `std:`**: always set `VL_STD="$PWD/std"` on secondary worktrees.
- **Reading profiles**: rank by SELF time, not inclusive. When `__str_eq__` is high, use `vl run scripts/perf/profile-parents.vl -- <p.json> <func>` or `scripts/perf/profile-callers.vl -- <p.json>` to charge helper samples to their caller.

## Allocation, GC, fuel, and checker stats

- **Allocation profile**: set `VL_PROFILE_GUEST_ALLOC=1 VL_COMPILE_GC=null` and rank by bytes with `vl run scripts/profile-rank.vl -- <p.json> 30 --alloc` (read INCL). Under `VL_FUEL=1 VL_COMPILE_GC=null`, `vl build` also prints `[alloc] guest: <bytes>`.
- **Compile GC**: default is copying from a 256 MiB first heap (`VL_COMPILE_GC=copying|null`, `VL_COMPILE_GC_HEAP=<size>`, `VL_GC_STATS=1` prints collection count, peak live, and live at compile end). Self-compile scripts pin copying from a 2 GiB first heap (`scripts/self-compile-gc.sh`).
- **Fuel per phase**: `VL_FUEL=1 VL_PROFILE_GUEST_FUEL=1` weights samples by guest fuel; summarize with `vl run scripts/perf/profile-phases.vl -- <p.json> --fuel <n> --weighted`. `scripts/self-compile-time.sh --phases` prints this split. Under `VL_FUEL`, compile pools are off so totals are deterministic; grade multi-file fuel at `VL_JOBS=1` with caches off.
- **Checker cost**: `VL_CHECK_COST=1` prints pass counts, restart causes, and type-arena size vs distinct/solved rows (`compiler/check_stats.vl`).

## Comparing CPU between two seeds

- **Interleave rounds**: run `base, candidate, base, candidate...` inside one quiet session (at least 5–9 rounds; use `scripts/perf/wall-ab.vl` for Hodges-Lehmann 95% CI, or `scripts/perf/cache-reading.vl` for Cachegrind estimates). Never run all base builds before all candidate builds.
- **Report**: user + sys CPU, median, min/max (and each pair's sign for claims under 10%), and name the heap (`VL_COMPILE_GC_HEAP`).
- **Fuel is not CPU**: guest fuel excludes GC and cache effects. Check `VL_GC_STATS=1` alongside fuel. Do not use a guest profile as a wall timer.

## Function coverage (`scripts/fn-coverage.vl` / `.ts`)

Exact execution coverage over a `--names` seed instrumented with binaryen `--log-execution`:

```sh
vl build compiler/entry.vl --names -o /tmp/names.wasm
node scripts/fn-coverage.ts --names /tmp/names.wasm --jobs 4 --out /tmp/never.json
vl run scripts/fn-coverage.vl -- --names /tmp/names.wasm --matrix --jobs 4
```

Read the output as coverage, not proof of dead code (CLI/lint/fmt/LSP/opt entries, env-gated instruments, and `emitFail` arms may not fire).

## Performance guards

- **Every per-PR gate is deterministic**: guest fuel plus allocation counts/field bytes (`scripts/alloc-census.ts`). Wall time is never a per-PR gate; paired interleaved wall runs decide whether an optimization is kept.
- **`tests/vl-scaling/scaling_shape.test.vl`**: doubling-ratio pairs along compiler axes (functions, types, unions, call sites, closures, callback slots, modules, generic pins, covariant bindings), graded by `$VL_FUEL=1` ratio (runtime string-append pairs stay on CPU).
- **`arena-scan-outside-pass`** (`compiler/lint.vl`): `vl check --budget scripts/scan-budget-baseline.json` ratchets whole-arena scans outside pass functions (downward only).
- **`scripts/self-compile-time.sh`**: gates L2 self-compile fuel at `+1%` over base master's L2 and `1.5x` over `scripts/self-compile-baseline.json` (plus allocation tier). Accepted rises update the baseline from a fixpoint seed and append a line to `scripts/self-compile-ledger.txt`. Note: a `Map.delete` anywhere in `compiler/*.vl` reserves the map-delete family program-wide (~+0.5% fuel); prefer a stack or tombstone.
- **`scripts/plumb-shape-cost.vl`**: compiles a generated 2 MB unit (`scripts/perf/gen-plumb-shape.vl`, main and `--shape tail`) against `scripts/plumb-shape-baseline.json`, gating guest fuel (`+5%`) and live at compile end (`+5%`), with peak live and RSS printed as readings. Update with `--write-baseline` on a quiet box.
- **`scripts/bench-fuel.vl`**: gates generated-code fuel and allocation rows at `+5%` per benchmark; a fall past a bar requires `--write-baseline` from a fixpoint seed.
