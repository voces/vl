# Performance program — CI, compiler, tools

> **Current state.** Strings are UTF-8 with a cached hash, so the header's `(array (mut i32))` string and its 33.6% string-layer share, §2's `__str_eq__`/`__str_hash__` profile, §3's "not on this list: UTF-8" bullet, §15's `emitStrHashFnCode` code paths and §19's "cache untouched" describe the earlier layout. Current measurements: `perf-review-2026-12.md`.

Measured 2026-07-29 on master `883dca44`. Two questions were asked: why has CI
crept back to ~1:45, and where does the compiler's own time and memory go. They
have **different answers and almost disjoint fixes**, which is the first finding:

- **CI wall clock is not compiler speed.** `ci-native`'s critical path is
  dominated by cache restores, a cargo build nothing downstream consumes, and
  ~1,600 serial process spawns. The self-compile itself is 9 s of an 89 s job. A
  compiler 10% faster would move CI by under a second.
- **The compiler's own cost is the STRING layer, and it is not flat-able.** 33.6%
  of a self-compile is string primitives and string-keyed probes; VL's `string` is
  `(array (mut i32))`, a GC array at 4 bytes per code point. `flat` records
  (P1.2) are a *declaration* feature over linear memory and do not touch it.

Numbers below are reproducible; each headline names its probe.

---

## 1. CI forensics

### 1.1 Method

`gh api` over every `master`-push run of the `CI` workflow since the repo's first
(2026-06-05): **1,317 runs enumerated, 1,308 with job data, 2,333 successful
jobs**, with per-STEP start/end timestamps. (The list endpoint caps a query at
1,000 results, so the window is fetched in two passes split on `created`.) Runs
where the docs-only gate skipped the heavy steps are excluded ("FULL runs"),
leaving **977 `ci-native`** and **1,239 `ci`**. All figures are medians of
FULL successful runs unless stated. Every job in the window ran on
`ubuntu-latest` — **no runner-hardware change is in this data**.

### 1.2 The current 89 s, decomposed

Last 30 FULL master-push `ci-native` runs (07-28 → 07-29): job **p50 89 s, p90
106 s, max 107 s** — the "1:45 territory" is the p90.

| step | median s | share |
| --- | ---: | ---: |
| Native binary suites (corpus alignment, build -O, vl CLI) | 27 | 30% |
| Cache cargo + vl-host target (restore ~1.2 GB) | 17 | 19% |
| Verify embedded-seed build (`cargo build --features embed-seed`) | 15 | 17% |
| Refresh seed + native fixpoint (the self-compile + ladder) | 9 | 10% |
| `actions/checkout` | 4 | 4% |
| Editor features on the wasm compiler | 3 | 3% |
| Corpus oracle on the wasm compiler | 3 | 3% |
| `setup-deno` | 2 | 2% |
| set-up + 4 cache steps + post-steps | ~5 | 6% |
| **sum of step medians** | **85** | |

The `ci` job is **not** a lever: p50 22–24 s, no step over 5 s. Note its
`Test (.vl corpus)` step is 1–2 s — every seed-backed test self-ignores there (no
seed in that job), which is why `ci-native` carries the corpus.

### 1.3 The creep, attributed

`ci-native` p50 by day (FULL master-push runs):

| period | p50 | what changed |
| --- | ---: | --- |
| 06-13 → 06-17 | 75–88 s | the job was: build host → refresh seed → fixpoint. Nothing else. |
| 06-18 | 130 s | **self-lint added as a serial step** (42 → 54 s over the following weeks) |
| 06-19 → 07-08 | 138 → 194 s | + native binary suites (17 → 26 s); + the pinned-seed **rep-fuzz check (~85 s)** |
| 07-19 → 07-21 | 181–185 s | steady state |
| 07-22 | **117 s** | #972 dropped the rep-fuzz check from CI (its findings live as entombed tests) |
| 07-23 → 07-24 | 110–113 s | self-lint moved to a backgrounded step (0 s on the critical path) |
| 07-25 | **78 s** | #1090's `.cwasm` fix: refresh+fixpoint 35 → 7 s, native suites 24 → 9 s |
| 07-26 → 07-27 | 70–74 s | the floor |
| 07-28 | 82 s | |
| 07-29 | 89 s (p90 106) | **#1216 put the WHOLE corpus in the native-align gate** |

**Top 3 growth contributors, with numbers:**

1. **Native binary suites: 10 s → 27 s (+17 s).** Two causes, both deliberate.
   #1216 (07-27) replaced the align gate's opt-IN whitelist (343 of ~1,170 cases)
   with discovery over the whole corpus; and the corpus itself grew **1,306 →
   1,705 cases in four days** (07-25 → 07-29). This is coverage the project wants;
   the fix is to stop paying for it serially (§1.4).
2. **Cache cargo + vl-host target: 6 s (June) → 17 s.** Pure cache growth — the
   ~1.2 GB target dir's restore scaled with wasmtime. It peaked at 22 s on 07-25.
3. **Verify embedded-seed build: 3 s (June) → 15 s.** A `cargo build --release
   --features embed-seed` that runs on EVERY push: `build.rs` declares
   `rerun-if-changed` on the seed, which the refresh step rewrites earlier in the
   same job, so the crate rebuild + link is never cached away.

**Correlations tested and REJECTED as causes:** runner hardware (constant
`ubuntu-latest` throughout); compiler binary growth (1.05 → 1.11 MB is 6% and the
self-compile step *fell* 34 → 9 s over the window); seed fetch (1 s, cached);
cargo build (skipped on 97.9% of runs, see below); checkout (2 → 4 s).

### 1.4 Cache hit rates

| cache | hit rate / cost | evidence |
| --- | --- | --- |
| `vl-bin` (the finished `vl`) | **97.9%** (377/385 FULL runs since 07-15) | "Build vl-host (native tool)" registers `skipped` |
| cargo + target dir | effectively always (restore 17 s, post-save 0–1 s) | a save would show in the Post step |
| seed pair | exact on most runs; p50 10 s / **p90 36 s / max 42 s** for refresh+fixpoint | a restore-keys (stale-seed) hit climbs extra ladder rungs |
| Deno modules | 1 s | |

The `vl-bin` number is the load-bearing one: **on 97.9% of runs nothing in
`ci-native` runs cargo at all**, yet the job restored a 1.2 GB target dir anyway —
because the embedded-seed step at the end was its only consumer.

### 1.5 What shipped (this PR)

Both changes leave the compiler **byte-identical** (`git diff master` touches only
`.github/` and `tests/`; the branch-built compiler `cmp`s equal to the seed built
from master source, 1,111,882 bytes).

**(a) `ci-embed-seed` — a third parallel job.** The distribution build moves out of
`ci-native`. It asserts exactly what it asserted before (the `--features
embed-seed` crate compiles, the binary runs with no on-disk seed, its Cranelift
cache materializes and is reused) against a cached-or-fetched seed rather than the
freshly refreshed one — every one of those assertions is about the distribution
*mechanism*, and the seed's own correctness is proven by the fixpoint ladder in
`ci-native`, which is where that gate belongs.

**(b) The cargo/target restore is gated on the `vl-bin` cache missing.** The binary
cache is now restored FIRST; on a hit, `ci-native` runs no cargo and skips the
1.2 GB download. Cold paths are unchanged: any input that busts the cargo key
(rustc, `Cargo.lock`, `Cargo.toml`) also busts the `vl-bin` key, so the miss path
restores, builds and saves exactly as before. `ci-embed-seed` restores that cache
**restore-only**, so it can never write a `--features embed-seed` target dir under
the shared key.

**Expected:** −32 s from `ci-native`'s critical path (17 + 15). Measured in §1.5.1.

**(c) The native-align suite's `vl check` legs are pooled.** Deno runs the tests in
one file sequentially, so an awaited spawn per case was a strictly serial chain of
**1,618 `vl check` processes**, each paying process + wasmtime engine + seed
`.cwasm` deserialize (~6 ms) before compiling anything. That chain, not the
compiling, was the step's cost. The spawns now go through a bounded gate
(`min(cores, 8)`) and are prefetched from the existing setup fixture; each test
still awaits its OWN memoized result, with the same command, environment and
assertion.

**Measured, interleaved min-of-3 on a quiet box** (`SELFHOST_NATIVE_ALIGN=1 deno
test --parallel tests/selfhost_native_*_test.ts tests/vl_*_test.ts`, `.cwasm`
warm):

| | run 1 | run 2 | run 3 | verdict |
| --- | ---: | ---: | ---: | --- |
| master | 13,717 ms | 13,084 ms | 14,159 ms | 1,797 passed / 0 failed |
| pooled | 4,763 ms | 4,640 ms | 4,739 ms | 1,797 passed / 0 failed |

**2.8× on a 24-core box.** On the 4-core CI runner the ceiling is lower. I
predicted 27 s → ~10–12 s from this; §1.5.1 measured 15–21 s over four runs. Recorded as a miss:
a local speedup does not transfer, and four cores plus the still-serial
`vl run --batch` waves ahead of the pool are the reason.

### 1.5.1 What the runner actually did

Four runs on the real 4-core runner (PR #1311, runs `30478660499`, `30479027419`,
`30479227774`, `30479647563`):

| job | run 1 | run 2 | run 3 | run 4 | notable steps |
| --- | ---: | ---: | ---: | ---: | --- |
| `ci` | 20 s | 22 s | 22 s | 17 s | unchanged |
| **`ci-native`** | **42 s** | **50 s** | **49 s** | **44 s** | native suites **19 / 20 / 21 / 15 s** (was 27); cargo+target restore **skipped** all four; embed build gone |
| `ci-embed-seed` | 74 s | 43 s | 42 s | 46 s | restore 16–17 s + `cargo build --features embed-seed` **48 / 16 / 19 / 7 s** |

**`ci-native` 89 s p50 → 42–50 s** (median 46). The gate that blocks a merge
decision is back under a minute, and the workflow's WALL CLOCK (the max over the
three jobs) is 89 → ~50 s.

Note the spread on this fleet: the same `cargo build` reads 7–48 s across four
runs, and the native-suites step 15–21 s. **Any CI step-level claim here needs
several samples**; a single reading cannot distinguish a change from the runner.

**Runs 2 and 3 corrected run 1, and the correction is the point.** On run 1 the
embed job's `cargo build` read 42.58 s and I filed `ci-embed-seed` as the new
critical path with a structural cause attached (`build.rs` emits
`cargo:rustc-env=VL_SEED_KEY=<hash of the seed>`, so a changed seed invalidates
the crate fingerprint every push). Runs 2 and 3 read **16 s and 19 s** for the
same build — in line with the 15 s median it had inside `ci-native`, and with the
13.77 s master reading I had called "variance or something not yet found". It was
variance. The recompile is real and does happen every push; it is
~17 s, not ~48 s, and it does not make this job the critical path. **One
observation was enough to name a cause and not enough to size it** — which is why
item 8 of §3 demands several samples before anyone acts on it.

**And the cause named in that same breath was wrong, which one observation was also
not enough to settle.** `VL_SEED_KEY` is not why the crate recompiles; §20 measures it.

**The one qualification that survived both samples: the pooling gave −8 s on CI,
not the −15 s the local 2.8× predicted** (27 → 19/20 s). Four cores cap it, and
the `vl run --batch` waves are still serial ahead of the pool. A local number is
not a CI number.

### 1.6 Gate

Fresh `scripts/fetch-seed.sh`; `refresh-compiler.sh --prove-fixpoint` (the seed IS
the fixpoint, 1 compile); `native-fixpoint.sh` (stage3 == stage4, 1,111,882
bytes); `SELFHOST_NATIVE_ALIGN=1 deno task test` → **3,594 passed / 0 failed / 7
ignored**, the ignored set identical to master's (all seven in
`cases_wasm_test.ts`); `lint-self.sh` clean; `rep-fuzz-check.sh` exact (1
baselined, 0 new, 0 stale).

**Corpus A/B and fuzz A/B are VACUOUS here and are reported as such rather than
banked as green:** they compare two compilers, and this branch builds a
`cmp`-identical one. Running them would profile the same binary twice (the trap
recorded as method note 14 in the profiling memory).

**The test change is sabotage-verified, and the two halves of its memo key do not
verify the same way.** Collapsing the key so every case reads one shared result
reddens the suite loudly (260 of 1,646 fail). Collapsing it to drop the
`--codegen` flag stays GREEN — not a hole, but a property of the tier partition
(a case lands in exactly one tier, so no case is ever checked both ways). The flag
stays in the key because it makes the memo correct rather than accidentally
correct; the comment in the file says so, so nobody deletes it on a green run.

---

## 2. The compiler profile, re-baselined

Guest sampling profiler (`VL_PROFILE_GUEST`) — this runs under **wasmtime**, so its
self-% shares are NATIVE shares, not V8's. Recipe:

```sh
vl build compiler/entry.vl --compiler build/vl-compiler.wasm --names -o named.wasm
# warm named.wasm's .cwasm sidecar once, then:
VL_PROFILE_GUEST=prof$i.json vl build compiler/entry.vl --compiler named.wasm -o /dev/null
```

Six warm runs aggregated, **13,452 samples**, `$mNN` module suffixes stripped.

| % self | % incl | fn | note |
| ---: | ---: | --- | --- |
| 25.19 | 25.19 | `__str_eq__` | |
| 4.82 | 4.82 | `fnStmtsPosOf` | linear scan of `fnStmts`, then `monoOrigNode` |
| 4.75 | 4.75 | `__str_hash__` | 4.64 of it under `__map_probe__` |
| 4.71 | 4.80 | `nameNamesFunction` | scans the WHOLE node arena per call |
| 4.56 | 4.56 | `modSrcPush` | one host call per source code point |
| 2.62 | 7.50 | `tokenize` | |
| 2.62 | 11.13 | `__map_probe__` | string-keyed map probe |
| 2.17 | 2.17 | `tyTopIndexOf` | |
| 1.19 | 1.19 | `peek` | |
| 1.02 | 4.64 | `capScan` | |
| 1.01 | 1.01 | `daSnapshot` | definite-assignment snapshot per function |
| 1.00 | 1.00 | `__str_concat__` | |
| 0.98 | 2.59 | `modRenamed` | |
| 0.97 | 0.97 | `advance` | |
| 0.90 | 0.90 | `rbyteAt` | one host call per EMITTED byte |
| 0.75 | 0.75 | `wU8` | |
| 0.73 | 0.73 | `mkTok` | |
| 0.71 | 4.51 | `vcLoadToks` | |
| 0.68 | 1.87 | `capIsBound` | |
| 0.67 | 5.56 | `vcLoadToksMod` | |

**Delta vs the last recorded baseline** (master `8d2471e`, post-D-RET/leg-C): the
cost centre has **not** moved. `__str_eq__` 25.93 → 25.19, `__str_hash__` 5.33 →
4.75, `__str_concat__` 1.01 → 1.00, `fnStmtsPosOf` 4.17 → 4.82, `modSrcPush` 4.88
→ 4.56. The destringify slices that landed since are correctness work and read as
such: **~0% of runtime moved.** That is the standing correction restated with
fresh numbers, not a new finding.

**The identifier-interning arc, re-derived.** Splitting `__str_eq__`'s 25.19% by
the class of thing its caller is comparing (probing one frame up through
`__map_probe__` to its own caller):

| consumer class | share of all samples |
| --- | ---: |
| **SYMBOL / IDENTIFIER** (scope slots, capture tables, module rename tables, struct FIELD names, function/global index maps, keyword classification) | **19.10%** |
| TYPE names (variant/struct index, rep-tree spellings, literal-union aliases) | 6.08% |

Top symbol-side consumers: `modRenamed` 1.26, `capIsBound` 1.18,
`__map_probe__<fnIndexOf>` 1.01, `__map_probe__<globalIndexOf>` 0.88,
`paramTypeNode` 0.76, `scopeSlotOf` 0.69, `objFieldType` 0.67, `keywordKind` 0.66,
`exportSlotOfTarget` 0.62, `declaredSlotOf` 0.62. The memory file's 21.49/4.44
split re-derives to 19.10/6.08 — the classification boundary moved slightly, the
conclusion did not: **interning identifiers to i32 symbol IDs is still the largest
single compiler-side arc, and it is a different layer from the destringify (type)
program.**

### 2.1 Allocation census

**Whole-program volume (the honest headline).** `vl build` runs the compile engine
under the NULL collector — nothing is ever reclaimed — so for it peak RSS *is* total
allocated, to page granularity. Per-process `wait4` rusage, min of N, quiet box:

| workload | wall | peak RSS |
| --- | ---: | ---: |
| `vl build tiny.vl` (seed-load floor) | 6 ms | **16.3 MB** |
| `vl build compiler/entry.vl` (self-compile) | 1,950 ms | **510.8 MB** |
| ~~`vl check compiler/entry.vl`~~ | ~~969 ms~~ | ~~**649.5 MB**~~ |

**~0.5 GB of never-freed GC heap to compile `compiler/*.vl` — 100,238 lines /
4.56 MB — i.e. ~5 KB of heap per source LINE, or ~112 bytes of heap per source
BYTE.**

**The `vl check` row is STRUCK, and it does not mean the number was wrong — it
means the ENGINE under it no longer exists.** That row was measured while
`cli_pump` (the `check`/`fmt`/`test` driver) still built its engine with
`Collector::Null`, so peak RSS was total allocated for it too. `cli_pump` moved to
a COLLECTING collector four days later, for an unrelated correctness reason (a
directory walk under the null collector died with `allocation size too large`), and
that silently retired the entire premise: **`vl check` no longer runs under the
never-free collector, so its peak RSS is not its total allocation and is not
comparable to `vl build`'s.** Re-derived on the current base it is **282.8 MB —
44% BELOW `vl build`, not 27% above.** §18 closes item 6 on that measurement, and
records the tradeoff the collector switch bought.

**Static census by heap type** (`wasm-tools print` over the compiler binary; 4,748
allocation instructions across 645 functions):

| n | opcode | heap type | what it is |
| ---: | --- | --- | --- |
| 2,573 | `array.new_fixed` | `(array (mut i32))` | a literal of the shape a **string** takes — VL's `string` and its `i32[]` share this heap type, and the compiler's literals are overwhelmingly strings |
| 1,693 | `array.new_default` | `(array (mut i32))` / `(array (ref null …))` | list backing (growth) |
| 1,560 | `struct.new` | `{backing, len, cap}` | the list wrapper |
| 1,205 | — | `(array (ref null (array (mut i32))))` + wrapper | `string[]` backing and its wrapper |

**The structural finding: VL's `string` is `(array (mut i32))` — 4 bytes per code
point.** That single fact explains the whole top of the profile. `__str_eq__` at
25% is an element-wise compare over 4× the bytes ASCII needs; `__str_hash__`
likewise; the compiler's own 4.6 MB of source becomes an 18 MB i32 array before it
is a string. `memory-gc-design.md` §2.2 already records the trade (i8/UTF-8 is 4×
denser and strictly *less* scannable under WasmGC's no-SIMD/no-reinterpret rules)
and it is not re-opened here.

The two hottest allocation-weighted functions by static site count × self-time are
`tokenize` (24 sites, 2.62% self) and `capScan` (10 sites, 1.02% self); after that
the census is diffuse. **There is no single allocation hotspot to cut** — the
volume is the string representation and the per-push list growth, not one
mis-written table.

### 2.2 The `flat` records lever — verdict: not the compiler's lever, and the real one is next door

The hypothesis was that `flat` record layouts (P1.2) could cut the compiler's GC
over-allocation. Measured, it does not, for two independent reasons:

1. **`flat` is a declaration feature.** Per `flat-records-design.md` §0 it ships as
   checker-side validation plus a constant fold of `T.size` / `T.field`; **zero
   emitter lines**, and a `flat type` emits byte-identically to the same
   declaration without it. Nothing is stored flat by declaring it flat. Storing a
   table flat means hand-writing `__load_i32__`/`__store_i32__` accessors over
   `std:buffer` — and there is no `__store_i8__`/`__store_i16__` at all
   (`memory-gc-design.md` §1.2), so a packed row cannot even be written.
2. **It would target the smaller half.** The flat-able surface in the compiler is
   the fixed-width i32 sidecar tables. Their readers total ~10% of self-time
   (`fnStmtsPosOf` 4.82, `tyTopIndexOf` 2.17, `capScan` 1.02, `daSnapshot` 1.01,
   `pushScope` 0.22, …). The string layer — `__str_eq__` 25.19 + `__str_hash__`
   4.75 + `__map_probe__` 2.62 + `__str_concat__` 1.00 = **33.6%** — is 3× larger
   and is NOT flat-able: moving strings to linear memory is the write-our-own-GC
   project that `memory-gc-design.md` §3 evaluates and rejects.

**But the owner's instinct points at a real, adjacent, already-designed win.** The
flat/linear-memory tier's payoff in the compiler is not record layouts, it is the
**host↔guest byte staging**:

- `modSrcPush` is **4.56% self, the 5th hottest function**, and it is *one host
  call per source code point*. `rbyteAt` (0.90% self) is one host call per emitted
  byte. `memory-gc-design.md` §1.3 measures staging at ~10% of a self-compile.
- **The host half is already written.** `scripts/vl-host/src/main.rs`'s `StrIn`
  probes for `<name>Reserve(n)` and for an exported `ioMem` + `<name>Load(count)`,
  and falls back gracefully to per-code-point pushes. The comment says it: "no
  seed exports these yet."
- **The blocker just moved.** #1170 (07-26) landed linear memory that grows, reads
  at every width, and is visible to the host. What remains is compiler-side:
  force the memory section, export it as `ioMem`, and add the
  `srcReserve`/`srcLoad`/`modSrcReserve`/`modSrcLoad`/`modKeyReserve`/`modKeyLoad`
  exports that append UTF-32LE from it.
- It needs **no host change and no ABI break**: an old seed simply does not export
  them and takes the existing path. No A/B seed split.

That is item 1 of §3. **It shipped; §6 records what it cost, what it bought, and
the one clause above that was wrong** — "export it as `ioMem`" is not something a
`.vl` file can do, so the host's probe was widened by one line. The seed-split
half of the claim held: no split was needed.

---

## 3. The program, prioritized

Expected win / cost / risk / measurement plan per item. Shares are of a
self-compile unless stated.

| # | item | expected | cost | risk | how it is measured |
| --- | --- | --- | --- | --- | --- |
| 1 | ~~**Bulk host↔guest staging, IN**~~ — **SHIPPED, §6.** `srcLoad`/`modKeyLoad`/`modSrcLoad`/`cliResultLoad` + the memory the emitter exports; the host's batched path activates itself | predicted −4.6% self (`modSrcPush`); **got** `modSrcPush` 4.74 → 0.00 self, `modSrcLoad` 2.23 self, and the host's staging phase 192 → 135 ms | one host LINE (the memory probe) + 4 compiler-side exports; the fallback was already written | low — old seeds fall back, no seed split (**held**) | profile self-% of `modSrcPush` (target ≈0); the host's own `[profile] stage_program` phase; wall clock is too noisy alone |
| 1b | ~~**…and OUT**~~ — **SHIPPED, §7.** `rbyteStore` (bytes, packed 4/word) + `cliCmdDataStore` (code points); the guest writes the same window and the host copies out | `[profile] readback` 17 → **1 ms**; `vl fmt compiler` 4,520,527 host calls → 290 and 520 → **453 ms** (−12.9%) | 2 compiler-side exports + 2 host structs; NO host probe change (`io_mem` was already there) | low — same 2×2 fallback, no seed split (**held**) | the `readback` phase; a `$VL_HOSTCOUNT` per-channel call counter; and the payload-free `vl fmt --check` as the control (run it to the same N) |
| 2 | **Intern identifiers to i32 symbol IDs** — **THE TABLE AND PHASE 3 SHIPPED, §9.** `compiler/symbols.vl` + the arena-node carrier + the eight notifications; the three whole-program name→index maps are sym-indexed dense arrays. **Phases 4 (checker scope chain) and 5 (`modRenamed`, 1.82%) remain.** §9.7 re-derives phase 4 on the shipped base and CORRECTS it: `lookup` is 0.41% self / 2.60% inclusive, not 2.83% self, so the reclaimable probing is ~2.2% (~2.5% for the whole `T.scopes` family) — and its coverage blocker is now retired by two corpus cases | re-baseline confirmed the phase table (3 = 6.32% vs 6.2 predicted, 4 = 4.73% vs 4.4, 5 = 1.63% vs 1.6); phase 3 delivered **−4.5%** of a self-compile and **2,466,975 → 479,079 string-keyed probes** | large | medium-high — **the suite and the six-channel corpus are the witnesses; the ladder is BLIND to all eight name-writer poisons** (§9.6.1 corrects §9.6's filed column) | the consumer-class split per the design's §7 probes; the both-implementations count in §9.4 |
| 2b | ~~**the four avoidable costs the re-baseline found**~~ — **SHIPPED, §8.** `retCapturedMapShape`'s per-return capture re-walk, `emitReturnValue`'s four un-hoisted `fnStmtsPosOf` calls, `nameNamesFunction`'s whole-arena rescan, `parentLetOf`'s double probe, `keywordKind`'s 19-way chain | **−10.7%** of a self-compile (interleaved min-of-15) | five local rewrites, no new data structure | low — all five are strict behaviour-preserving rewrites with the argument at the site | wall clock with `vl check`/`vl fmt` as flat controls at min-of-21; per-function samples PER RUN |
| 3 | ~~**`nameNamesFunction`: index the arena once**~~ — **SHIPPED, §8.3.** Incremental fold with a high-water mark | 2.64% self → **0.07%** | small | the invalidation was the whole question and the answer is three facts pinned at their sites | as filed |
| 4 | ~~**`fnStmtsPosOf`: an index at the writers**~~ — **SHIPPED, §17, and NOT as filed.** No index was built: every one of the scan's 22,612 calls re-derives a `fnStmts` position its own caller is standing on. `emitCurFnPos` carries `emitCodeSection`'s loop index; `mapRetExprShape`/`retCapturedMapShape` take the position their callers already spell `fnStmts[fe]` | 3.09% self → **0.01%**; a 1,600-frame ladder **48.9% → 3.7% self, −49.8% of the whole compile** | small — one global, one parameter, four call sites | low — no new table, no invalidation surface; the writers were never touched | 12 interleaved warm guest profiles per leg; a counting build for the call/step census; CPU-ms with emitted bytes asserted md5-identical first |
| 5 | **Native-align: batch the `vl check` legs** the way RUN/TRAP is batched | the pooled version (shipped) took 27 → 19 s on CI; a `vl check` batch mode would take the remaining ~1,600 process spawns to a handful, and the 4-core cap stops applying | medium: a host `check --batch` mode + per-case verdict files | medium — the per-case verdict is the gate; a batch that blurs verdicts weakens it | the interleaved A/B in §1.5, plus the memo-key sabotage |
| 6 | ~~**`vl check` allocates more than `vl build`** (649 MB vs 511 MB) while doing less~~ — **CLOSED, §18: the gap is GONE and its SIGN is inverted.** `vl check compiler/entry.vl` peaks at **282.8 MB** against `vl build`'s **504.6 MB**. The filed row was measured while `cli_pump` still used `Collector::Null`; the pump took a collecting collector four days later for an unrelated reason and closed this incidentally. The premise "in the LSP's own path" was also wrong — the LSP instantiates the seed in V8, never through the Rust host. **The excess allocation is real and still there** (`VL_PUMP_GC=null vl check` = 680.0 MB, +175 MB over `build`), it is simply no longer RESIDENT | filed 138 MB; **measured −221.8 MB** (check is 56% of build) | one measurement, no patch | none | fresh-child `wait4` per §2.1 — **with each collector class's sidecar warmed first**, or the cold-compile of §18.2 fabricates ~610 MB for a five-line file |
| 7 | **Editor latency**: `vl check` on one compiler file is 231 ms | the LSP path; see §4 | unquantified | — | the §4 table |
| 8 | ~~**`ci-embed-seed` recompiles the whole crate every push** — `build.rs` emits `cargo:rustc-env=VL_SEED_KEY=<hash of the seed>`, so a changed seed invalidates the crate fingerprint by construction~~ — **REFUTED, §F7. The symptom is real and the CAUSE named here is not.** Cargo's own dirty reason is `stale: changed …/build/vl-compiler.wasm`, an MTIME comparison against `cargo:rerun-if-changed`; removing the baked key entirely and computing it at run time leaves a same-bytes `touch` recompiling exactly as before (3.7 s, `Compiling vl: 1`). The directive cannot go: dropping it makes the touch free (0.2 s) and silently ships a STALE seed — a 4 KB-larger seed on disk, the old one still in the binary, cargo reporting success | **zero.** Six master runs: `ci-embed-seed` 47–92 s against `ci-native`'s 156–204 s, so its whole 17–24 s cargo step is off the critical path — and the dev build and `ci-native` never recompile at all (0.1 s, nothing compiled), because `build.rs` returns before emitting any `rerun-if-changed` without the feature | **NOT SMALL AND NOT AVAILABLE**: the only change that meets the criterion is the unsafe one, and the filed one costs +0.85 ms per invocation of a distributed binary (item 4's measured 4-lane figure) to buy nothing | the four-candidate ablation and the six-run CI table, §20 |

**Explicitly NOT on this list, and why:**

- **Interning TYPE names** — 6.08%, and the destringify program is already the
  right vehicle for it. It is the smaller half of the split; do not do it first.
- **More destringify slices sold as speed.** Measured again above: the profile did
  not move across the slices since `8d2471e`. Destringification is a CORRECTNESS
  program. D-RET (#1087) was the one real perf win because that function was
  genuinely hot.
- **`flat` record conversion of compiler tables** — §2.2.
- **A different collector for the compile engine** — `memory-gc-design.md` §4.2
  already measured it: `none` 2.59 s, `tracing` 3.92 s, `refcount` 19.28 s. The
  shipped choice is right.
- **UTF-8 / i8 strings** — `memory-gc-design.md` §2.2: 4× denser, strictly less
  scannable, and it is a whole-language change, not a compiler change.

---

## 4. LSP / tools latency

Per-process `wait4` rusage, min-of-N, quiet box (load ≈ 1.4–5), `.cwasm` sidecar
**warm**.

| task | wall | peak RSS |
| --- | ---: | ---: |
| `vl check tiny.vl` (1 fn — the floor) | **5 ms** | 15.1 MB |
| `vl build tiny.vl -o /dev/null` | 6 ms | 16.3 MB |
| `vl check compiler/typecheck.vl` (one 21,947-line file) | **231 ms** | 188.6 MB |
| `vl check compiler/entry.vl` (26-file graph) | 969 ms | 649.5 MB |
| `vl build compiler/entry.vl` (self-compile) | 1,950 ms | 510.8 MB |
| `vl fmt --check compiler` (whole tree) | 559 ms | 508.8 MB |
| `vl fmt --check std` | 11 ms | 18.5 MB |
| `vl check std` (directory) | 15 ms | — |

**Every `check`/`fmt` row above predates the pump's collector switch and no longer
describes the shipped binary** — §18. Those are `cli_pump` commands, and the pump
now runs a COLLECTING collector, which moves both columns and in OPPOSITE
directions. Same box, same minute, interleaved fresh-child min-of-5 (§18.1):

| task | wall | peak RSS |
| --- | ---: | ---: |
| `vl check compiler/entry.vl` (27-module graph) | 2,387 ms | **282.8 MB** |
| … the same, `VL_PUMP_GC=null` (the engine the 969/649.5 row had) | **891 ms** | 680.0 MB |
| `vl build compiler/entry.vl` (self-compile, `Collector::Null` at the time; copying from a 2 GiB heap since D4942) | 1,497 ms | 504.6 MB |
| `vl check compiler/typecheck.vl` | 450 ms | **151.0 MB** |
| `vl fmt --check compiler` (whole tree) | 577 ms | **150.7 MB** |
| `vl check tiny.vl` / `vl build tiny.vl` (the floors) | 6 / 7 ms | 20.1 / 20.2 MB |

**The pump's collector costs `vl check compiler/entry.vl` ~2.7× its wall to save
~2.4× its peak** (891 → 2,387 ms for 680.0 → 282.8 MB). That is the right trade for
a directory walk — which is what forced it, and which cannot finish at all without
it — and the wrong one for the single-file editor path, which is items 7 and 5
territory. `VL_PUMP_GC` is the dial and it is already wired; nothing here proposes
turning it.

Reading: **the single-file LSP path is fine at the small end and the seed-load
floor is 5 ms**, so per-keystroke checking of an ordinary file is not the problem.
The 231 ms for one large compiler file, and the 969 ms whole-graph check, are what
an editor would feel on a big project — and both are §3's items 2–4 territory.
`vl fmt` over the whole compiler tree at 559 ms is comfortably inside a save-hook
budget.

**§6 and §7 both move this table**, and in the same direction for the same reason
— they pay in proportion to bytes crossing the boundary per unit of work, which is
why `vl fmt` moves most and `vl check` barely at all. Re-measured on the same box
after both (interleaved min-of-21, `.cwasm` warm, load 0.5): `vl fmt compiler`
(whole tree, to stdout) **453 ms**, `vl fmt compiler/typecheck.vl` **99 ms**,
`vl fmt --check compiler` 438 ms, `vl check compiler/entry.vl` 814 ms,
`vl check compiler/typecheck.vl` 199 ms, `vl check tiny.vl` 4 ms, and the
self-compile 1,566 ms. These are a quieter box than the 559/231/969/1,950 row
above, so read the A-vs-B columns in §7.3 rather than differencing across
sections.

**COLD vs WARM, measured — and the "~10×" I first wrote is wrong for the case that
matters.** Deleting `build/vl-compiler.wasm.*.cwasm` and re-running the same command:

| task | cold | warm | ratio |
| --- | ---: | ---: | ---: |
| `vl build tiny.vl` | **1,850 ms** | 6 ms | **290×** |
| `vl check compiler/typecheck.vl` | 1,968 ms | 222 ms | 8.9× |

The cold cost is a **constant ~1.85 s** — the Cranelift compile of the ~1.1 MB
seed — so the RATIO is entirely a function of how small the real work is, and it
is worst exactly where an editor lives. That is the reason the shipped binary's
embedded-seed cache is gated in CI at all (see `ci-embed-seed`), and the reason
a "the sidecar makes it 10× slower" rule of thumb should not be quoted: it is 290×
for a one-function file.

---

## 5. Re-verifying each headline

| headline | probe |
| --- | --- |
| CI step decomposition | `gh api repos/voces/vl/actions/runs/<id>/jobs` — step `started_at`/`completed_at`; take medians over FULL runs (a docs-only run skips the heavy steps and drags every median down) |
| `vl-bin` hit rate 97.9% | count `"Build vl-host (native tool)"` steps whose `conclusion` is `skipped` |
| the align-suite A/B | `SELFHOST_NATIVE_ALIGN=1 deno test --parallel tests/selfhost_native_*_test.ts tests/vl_*_test.ts`, interleaved, min of 3, on a box whose load you state |
| the memo is not cross-contaminating | collapse the memo key to drop `rel`; the suite must fail (260/1,646). Dropping the `--codegen` half stays green **for a stated reason** — read the comment before concluding it is untested |
| profile top-20 | the `VL_PROFILE_GUEST` recipe in §2; ≥5 warm runs, strip `$mNN`, and **re-baseline before targeting** — shares move as work lands |
| `__str_eq__` consumer split | walk each `__str_eq__` sample one frame up (two, through `__map_probe__`) and classify the caller |
| ~0.5 GB per self-compile | `wait4` rusage `ru_maxrss` on a FRESH child per measurement. `getrusage(RUSAGE_CHILDREN)` is a cumulative high-water mark and will report the max over every child so far. **Two further hazards, both of which manufacture a ~600 MB reading for a FIVE-LINE file, so measure `tiny.vl` in the same harness as the CONTROL and require it to stay at the ~20 MB floor** (§18.2): (a) the seed is compiled once per engine config — since 2026-10-14 `vl check`/`fmt`/`test` and `vl build`/`run` share one copying config, while the null collector (`run --batch`, `$VL_COMPILE_GC=null`) and each `$VL_FUEL=1` collector have their own. Each config has its OWN `<seed>.<engine tag>.cwasm`, so alternating them is warm — but a config whose sidecar has never been written still pays one Cranelift compile of the ~1.2 MB seed, and that lands on whichever row runs first. Warm every command you are about to measure before taking the first reading, and treat a ~600 MB five-line file as the tell that one was not; (b) `vl check`'s peak is collector-dependent and is NOT its total allocation — use `VL_PUMP_GC=null` if total allocation is what you meant |
| `vl check` peaks at 282.8 MB, not 649.5 | that is the pump's COLLECTING collector, live since `36eb2e15`. `git show feac41f0:scripts/vl-host/src/main.rs` — the commit that filed 649.5 — shows `cli_pump` on `gc_engine(Collector::Null)`; re-running that exact config today (`VL_PUMP_GC=null`) reads 680.0 MB, so the filed number was never a RUSAGE artifact |
| `string` is `(array (mut i32))` | `wasm-tools print build/vl-compiler.wasm` and read the type section; `array.new_fixed` of it is a string literal |
| cold vs warm sidecar | delete `build/vl-compiler.wasm.*.cwasm` and re-run the SAME command. The cost is a constant ~1.85 s, so quote it as a constant, never as a ratio — the ratio is 290× on a one-function file and 8.9× on a 22 K-line one |
| compiler byte-identity of a CI-only change | `git diff master --name-only -- compiler/ std/ scripts/` is empty, and `vl build compiler/entry.vl` `cmp`s equal to the seed |
| §6's staging cut | `VL_PROFILE=1 vl build compiler/entry.vl --compiler <seed>` and read the `[profile] stage_program` line; interleave the two seeds, min of 9, state the load |
| §6's fallback matrix | the same phase timer across the 2×2 of {old,new} host × {old,new} seed — exactly one cell is fast, and all four outputs `md5` equal |
| §6's V8 leg | `node` a fresh `WebAssembly.Instance` and stage the same 4.57 M code points twice: `modSrcPush` per point vs `new Int32Array(memory.buffer)` + `modSrcLoad` |
| §7's per-channel OUT costs | compile a throwaway `vl` with an `AtomicU64` per channel bumped at each `<name>At` call site and dumped under `$VL_HOSTCOUNT`; drive `vl build compiler/entry.vl`, `vl fmt compiler`, `vl fmt <one file>`, `vl check`, `vl check --json`, `vl test`, and a build with 300 type errors |
| §7's read-back cut | `VL_PROFILE=1 vl build compiler/entry.vl --compiler <seed>` and read `[profile] readback`; interleave the two seeds, min of 11 |
| §7's `vl fmt` cut | interleaved min-of-15 wall clock of `vl fmt compiler` on both seeds — and `vl fmt --check compiler` at min-of-**21** as the payload-free control (it reads a false +2.4% at min-of-9) |
| §7's fallback matrix | the same `readback` phase across {old,new} host × {old,new} seed — exactly one cell is 1 ms, all four md5s equal; plus a Node harness that prints `rbyteStore NOT EXPORTED` for the master seed |
| §7's "the corpus cannot see the string channel" | run sabotage B (`cliCmdDataStore` drops one code point at a 16,384 seam) as the corpus A/B's B leg: **0 diffs over 1,712 files × 6 fields**, while `tests/selfhost_native_bulk_readback_test.ts` names the chunk size |
| §9's phase re-baseline (3 = 6.32 / 4 = 4.73 / 5 = 1.63) | the §2 recipe at ≥12 warm runs, then walk each string-primitive sample up past the primitives to its first real consumer and sum the phase's members |
| §9.2's "the string-wrapper conversion is a WASH" | build the intermediate (maps converted, every caller still passing a string) and read `sidOf` + `sidLookup` as consumers — they sum to what `globalIndexOf` + `fnIndexOf` + `parentLetOf` cost, to within 0.01 points |
| §9.4's probe counts and the ZERO divergences | one throwaway compiler keeping the OLD `{[string]: i32}` maps alive beside the new arrays, answering every query BOTH ways and comparing, reporting through `return emitFail("COUNTPROBE …")` at the end of `emitProgram` |
| §9.4's 95.1% carrier hit rate | `sidOfNode` calls vs fills in that same instrument — it is R3's whole justification and it is two counters |
| §9.5's −4.5% | the INTERLEAVED profile A/B (14 runs per leg, samples PER RUN), corroborated by min-of-41 wall clock. **Do not quote a single wall clock**: four runs read −2.0 / −3.7 / −4.2 / −5.6% and one control read +2.6% |
| §9.6's poison columns | apply the poison, build with the GOOD seed, `cmp` compile(X, source) against X — and put the good seed BACK before the next poison (§8's harness bug). **The "ladder is the only witness for six poisons" reading was WRONG and §9.6.1 retracts it**: the ladder is blind to all eight name-writers. Include a provably-unreachable poison as a CONTROL — a column that reads identically in every row is a claim about the harness |
| §9.6's four "0 real" suite columns | read the failure MESSAGE, not the count: `glob match took …ms` and `--jobs 4 … ratio 0.75` are load-induced timing tests, and the same suite on the same tree is 3,610/0 |

---

## Item log (condensed)

The shipped and refuted items (§6 onward) were condensed on 2026-12-04 (coordinator ruling): each
section keeps its heading, so a `§N` citation still resolves, and its text is at [this commit](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/perf-program.md?plain=1).
The live list is §3.

## 6. Item 1 shipped — bulk source ingestion over linear memory

Full text: [perf-program.md at `b343c1a01a1f`, line 515](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/perf-program.md?plain=1#L515).

## 7. Item 1's mirror — bulk result read-back over linear memory

Full text: [perf-program.md at `b343c1a01a1f`, line 780](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/perf-program.md?plain=1#L780).

## 8. Item 2 — the identifier-interning arc: re-baselined, designed, and RE-ORDERED

Full text: [perf-program.md at `b343c1a01a1f`, line 1073](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/perf-program.md?plain=1#L1073).

## 9. Item 2's PAYING PHASE — the table ships, and phase 3 converts

Full text: [perf-program.md at `b343c1a01a1f`, line 1247](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/perf-program.md?plain=1#L1247).

## 10. The TOKKIND slice — the vocabulary was never the lever, the COMPARE was

Full text: [perf-program.md at `b343c1a01a1f`, line 1590](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/perf-program.md?plain=1#L1590).

## 11. The storage class of a top-level binding — a script's loop stops being 4x slower than a function's

Full text: [perf-program.md at `b343c1a01a1f`, line 2110](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/perf-program.md?plain=1#L2110).

## 12. PERF item P1 — `return_call` in tail position, and the flag the host does not set

Full text: [perf-program.md at `b343c1a01a1f`, line 2332](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/perf-program.md?plain=1#L2332).

## 13. PERF item P2 — a closure's code pointer stops being a `funcref`

Full text: [perf-program.md at `b343c1a01a1f`, line 2589](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/perf-program.md?plain=1#L2589).

## 14. PERF item P5 — the list header stops being re-read once per element access

Full text: [perf-program.md at `b343c1a01a1f`, line 2859](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/perf-program.md?plain=1#L2859).

## 15. PERF item P7 — and it is NOT the item that was filed

Full text: [perf-program.md at `b343c1a01a1f`, line 3089](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/perf-program.md?plain=1#L3089).

## 16. Item F3 — the module merge's rename table, sid-indexed

Full text: [perf-program.md at `b343c1a01a1f`, line 3202](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/perf-program.md?plain=1#L3202).

## 17. Item F4 — `fnStmtsPosOf`, and the index that never had to be built

Full text: [perf-program.md at `b343c1a01a1f`, line 3350](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/perf-program.md?plain=1#L3350).

## 18. Item F6 — the 138 MB gap, its sign, and the two ways to re-derive it wrong

Full text: [perf-program.md at `b343c1a01a1f`, line 3551](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/perf-program.md?plain=1#L3551).

## 19. Item G1 / P7b — the hash CACHE, re-priced. The 4.6× is a 1.88×, and the cache is not what pays.

Full text: [perf-program.md at `b343c1a01a1f`, line 3685](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/perf-program.md?plain=1#L3685).

## 20. Item 8 / ROADMAP row 13 — REFUTED. The symptom is real, the cause is not, and the filed fix is unsafe in the one form that works

Full text: [perf-program.md at `b343c1a01a1f`, line 3881](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/perf-program.md?plain=1#L3881).
