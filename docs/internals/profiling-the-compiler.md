# Profiling the compiler

`VL_PROFILE_GUEST=<out.json>` samples the compiler guest (~1 ms epoch interrupts) and writes a
Firefox-profiler JSON. Frames read `wasm-function[N]` unless the SEED carries a name section,
so build the seed with `--names` first — and profile with that seed, never ship it.

```sh
vl build compiler/entry.vl -o /tmp/names.wasm --names --compiler build/vl-compiler.wasm
VL_PROFILE_GUEST=/tmp/p.json vl check compiler/typecheck.vl --compiler /tmp/names.wasm
vl run scripts/profile-rank.vl -- /tmp/p.json 20   # rank by SELF time
```

**A HANG: `VL_PROFILE_GUEST_SIGINT=1`.** Beside `VL_PROFILE_GUEST`, a SIGINT (`timeout -s INT 20 vl
...`) stops the guest at its next sample with a trap, so a compile that never ends prints the guest's
backtrace (a `--names` seed names the frames) and writes the profile; inclusive time in it shows the
looping frame where the trap's innermost frame is only where the sample landed. Off by default, and
unix only (`tests/vl/profile_sigint.test.vl`).

**EVERY ENTRY THE HOST DRIVES TAKES IT** — `check`, `build`, `run`, `fmt`, `test`, and the
`--batch` / `--json` forms. The sampler is a per-STORE epoch-deadline callback
(`arm_guest_profile` in `scripts/vl-host/src/main.rs`), so it fires whenever guest code is on
the stack, however many times the host crossed into it: one profile covers the CLI pump's whole
command loop the same way it covers `build`'s single `compileSrc`. Profile the command you
actually mean — `vl build` is a poor proxy for `vl check`, which runs the LINT that `build`
never reaches (0.12 vs 0.84 CPU-s on one 17,600-line file).

**ALLOCATION, NOT TIME: `VL_PROFILE_GUEST_ALLOC=1`.** The host then weights each sample by the
bytes its resident set grew since the previous one. Under the null collector, which never frees,
that growth is what the compiler allocated, so `profile-rank.vl -- <p.json> 30 --alloc` ranks
functions by bytes. Read the INCL column: a sample's leaf is whatever ran when the epoch ticked,
which is not always the allocator. Under `VL_FUEL=1`, `vl build` also prints `[alloc] guest:
<bytes>`, the resident growth across the compile call, and `tests/vl-scaling/scaling_shape.test.vl`
grades it under `VL_COMPILE_GC=null`. The default compile collector is COPYING (since
2026-10-07), so an allocation profile or `[alloc]` reading needs `VL_COMPILE_GC=null` set
by hand; under copying the resident set stops growing once the heap is sized. Under null
everything a compile allocates counts against one 4 GiB heap, and sunpa's `game.vl` filled it
(D3737). A table reset per function and regrown to the program's size costs the heap its full
size each time, even where it costs little fuel.

**WHICH COLLECTOR, AND WHAT IT COSTS.** `vl build` and `vl run` compile under the copying
collector from a 256 MiB first heap; `VL_COMPILE_GC=null` and `=copying` are the overrides,
`VL_COMPILE_GC_HEAP` sets the first heap, and `VL_GC_STATS=1` prints the collection count and
the peak live set. The self-compile scripts pin copying from a 2 GiB first heap
(`scripts/self-compile-gc.sh`): CPU level with null, 45% less memory, and a cap on the live set
rather than on total allocation, which null's self-compile had grown to 85% of. Copying is the
compile default at every size because null holds every byte a compile allocates (2.4 GB for a
260 KB entry over a 2 MB graph) and, with a warm seed sidecar, copying is no slower; an entry-file
threshold could not see the import graph. The first heap is 256 MiB because one just above twice the
live set re-collects over and over, and each distinct value costs another seed sidecar.

Notes, each of which cost something to learn:

* **`vl run` profiles the COMPILE, not the program it emitted.** The user program runs on a
  second engine under a real collector, and one `GuestProfiler` may only carry modules from
  one engine. Same for the modules `vl test` runs.
* **The first profiled run against a given seed re-JITs it.** Epoch instrumentation is a
  compilation setting, so it is part of the engine's precompile compatibility hash and lands
  the profiled seed at its OWN `.cwasm` sidecar — ~10 s once, milliseconds after that. A
  normal run never reads it. The merge-gate guard is still `tests/vl-scaling/scaling_shape.test.vl`'s
  ratio, because a ratio needs no seed built with `--names`.
* **Rank by SELF time, not inclusive.** A whole-arena scan called from one place shows up as
  ~all self; a dispatcher shows up as ~all inclusive. `profile-rank.vl` prints both.
* **`__str_eq__` high in the list is a symptom, not a site** — it is the name-keyed
  registries (`isUName`, `variantIndexOf`, `declaredSlotOf`, `__map_probe__`) doing linear
  lookups. `vl run scripts/perf/profile-parents.vl -- <profile.json> <func>` ranks the
  immediate PARENT frame of every sample whose leaf is a given function, to find whose loop
  it is. `profile-callers.vl -- <profile.json>` charges every helper sample to its first
  non-helper ancestor instead, which is the caller a cut has to change.
* **`-O` hides the compile from the sampler**: a profiled `-O` build records only the in-guest
  optimizer's store, so profile a plumb unit without `-O`.
* **`VL_STD=<worktree>/std`** on every worktree probe — the host resolves `std:` from the
  BINARY's checkout, which is the main repo's.

**FUEL, PER PHASE: `VL_PROFILE_GUEST_FUEL=1` under `$VL_FUEL=1`.** Each sample then weighs the
fuel burned since the one before, and the weights sum to the run's `[fuel] guest` total
(`tests/vl/profile_fuel_weight.test.vl`). `vl run scripts/perf/profile-phases.vl -- <p.json>
--fuel <n> --weighted` sums them per pipeline phase. Two runs of one seed agree to 0.01G per phase,
where the sample shares move by a point or more with box load. `scripts/self-compile-time.sh`
prints this split on every gate run (the pair's stage 4 is profiled this way) and under
`--phases`. It prints, never grades: the 1% tier stays on the total. A host that predates the flag
writes time weights; `--weighted` sees their total miss the fuel and falls back to sample shares,
and says so. Under `$VL_FUEL` the root and compile pools are off and every root checks in one instance (one
predicate, `compile_pool_allowed`, gates both), because a pooled check serves roots from a worker's
memo depending on scheduling, so the total would count the schedule rather than the work. An
unpooled reading is therefore not comparable with a pooled baseline.

**CHECKER COST: `VL_CHECK_COST=1`.** Each compile prints `[check-cost] <path>:` rows: `passes N`, one
`pass <cause> N` per cause of a full check pass (`first`, `pin:<phase>`, `settle:<phase>`,
`wsDecline`, `deepIs`, `etaAgain`), and `arena rows R distinct D solved S`, the type arena's size beside its
structurally distinct rows (`compiler/check_stats.vl`). Measured 2026-11-28 (#10525): the
self-compile runs one pass, and its arena holds 181,000 rows, 27,110 distinct by their stored
children (the merge interning can reach) and 10,706 with solved holes read through.

## Comparing CPU between two seeds: interleave, and read the ranges

* **Interleave the builds.** A round builds every configuration once (base seed, candidate
  seed, and any untriggered control), and the rounds repeat; never run all of one seed's builds
  before the other's. On D16553 a sequential median of 10 read 39.00 s against 38.88 s, and the
  same comparison interleaved read 35.51 s against 31.72 s: the box's load drifted between the
  two blocks and hid a 3.8 s win.
* **Report user plus sys, the median, and the min and max.** A win is outside noise when the
  candidate's max is under the base's min, or the medians differ by several times the spread.
* **Name the heap.** The self-compile runs at `VL_COMPILE_GC_HEAP=2G`, a user build at the
  default first heap, and the two can disagree: D16553 measured both.
* **Fuel is not CPU.** Guest fuel counts instructions and leaves out collection, so a change
  that adds a copying collection or grows the live set costs more CPU than its fuel says, and a
  cut of cheap loops saves less. `VL_GC_STATS=1` prints the collection count and peak live set,
  and `vl build` adds the live set at compile end.
* **A guest profile is not a timer at this size.** Two profiles of the same L2 build differed
  by about 6% in sample count; use it to say where time goes, not how much a change saved.

## The instruments under `scripts/perf/`

One line per file, taken from its own header, plus the PR it names (blank where the header
names none). Re-derive rather than trust this table going stale: every file's header is the
source of truth, this is a copy of it.

| file | what it measures | cites |
| --- | --- | --- |
| `check-scaling.sh` | Is `vl check` linear in file length across four doubling sizes; reads the ratio (2 = linear, 4 = quadratic). | |
| `ci-history.sh` | The `ci-native` job's real duration on GitHub's runners per master push, with a per-step breakdown for the newest run. | |
| `ci-native-time.sh` | Times the `ci-native` job exactly as `ci.yml` runs it, reporting CPU beside wall since the box is shared. | |
| `ci-steps.sh` | Per-step seconds of a given `ci-native` job id (from `ci-trend.sh`), so growth attributes to the step that grew. | |
| `ci-trend.sh` | The `ci-native` job's duration sampled one week apart, so "it used to be less" is a number rather than a memory. | |
| `corpus-growth.sh` | What grew — corpus cases, ci-native test files, `Deno.test` count, compiler lines — sampled weekly off master. | |
| `count-vl-spawns.sh` | Exact count + argv of every `vl` subprocess a ci-native step launches. | |
| `deep-is-second-pass.sh` | What the deep-`is` second pass costs: A/B the same file with and without one deep `is`. | #2406 |
| `deno-test-overhead.sh` | The fixed cost of a `Deno.test` case, and of a `deno test` process. | |
| `guest-profile.vl` | Guest-profiles a compile and ranks by SELF time, building the `--names` seed once and reusing it. | |
| `host-load-costs.sh` | What each host pays to get the seed executable, and the deep-`is` gate's own witness. | |
| `lsp-keystroke.ts` | One LSP keystroke in two views (RAW push vs CHECKER incremental); read the ratios, not the wall times. | |
| `module-graph-check.sh` | The cost of ONE module-graph check — what the LSP pays per keystroke (`check` then `lint`). | |
| `oracle-abi-probe.ts` | Where the corpus oracle's seconds go, split by cost centre (intake, `checkSrc`, `lintSrc`, `compileSrc`, read-back, V8 run). | |
| `oracle-shard-spike.sh` | Spikes sharding the corpus oracle's one test file across concurrent processes, to size what splitting it would buy. | |
| `parallel-jit-storm.sh` | Whether the ci-native step pays N concurrent seed JITs at its start. | |
| `per-program-cost.sh` | Per-PROGRAM cost of the compiler in lines and host phases, across three sizes and three std footprints. | |
| `profile-parents.vl` | Ranks the immediate PARENT frame of every sample whose leaf is a given function, to find whose loop it is. | |
| `profile-callers.vl` | Charges every sample whose leaf is a `__` runtime helper to its first non-helper ancestor, with a column per helper, to find who pays for `__str_eq__` and the map probes. | |
| `profile-phases.vl` | Attributes a `VL_PROFILE_GUEST` profile to the module pipeline's PHASES rather than its functions. | |
| `seed-jit-cost.sh` | COLD vs WARM: what a `vl` process pays to get the seed executable (Cranelift JIT vs `.cwasm` deserialize). | |
| `seed-sections.sh` | Section sizes of the seed, and its growth over the last N days of master. | |
| `string-build-bench.sh` | What `s = s + piece` in a loop costs today against std's code-point builder; doubling N reads the complexity class. | |
| `string-concat-sites.vl` | Counts the two O(n²) string-concatenation shapes in `compiler/*.vl` + `std/*.vl`. | |
| `vl-fixed-cost.sh` | The FIXED cost of one `vl` process: argv-only, a warm `.cwasm` deserialize, and a cold JIT of the seed. | |

## Which functions a corpus never runs: `scripts/fn-coverage.vl` and `.ts`

Exact, not sampled. It instruments a `--names` seed with binaryen's `--log-execution`, drives
`compileSrc` over each program with the module graph loaded, and lists the functions no logged id
fired in, by module. The VL script drives the seed as a `std:wasm` "recorder" guest, the
TypeScript under Node; their output is byte-identical. Over the default population the
TypeScript costs about a quarter less CPU, so it runs that; with `--matrix` the VL costs no more,
so it runs that. Run the VL from the checkout root:

    vl build compiler/entry.vl --names -o /tmp/names.wasm
    node scripts/fn-coverage.ts --names /tmp/names.wasm --jobs 4 --out /tmp/never.json
    vl run scripts/fn-coverage.vl -- --names /tmp/names.wasm --matrix --jobs 4

`--matrix` adds the capability-matrix templates' cell programs, generated with
`capability-matrix.vl --generate` (written, not graded); the tree holds those only as templates.

Over the default population (every `.vl` under `tests/`, `std/`, `scripts/` and `bench/`, plus
`compiler/entry.vl`, 22,964 programs), 2,944 of 18,860 functions
never ran on 2026-11-18. With `--matrix` (1,534 templates, 88,018 more programs) it is 2,889. The 55
the matrix reaches are mostly emit and checker arms of capability positions, among them 3
record-adoption functions in `check_fit_rules.vl`. Read the list as coverage, not deadness:
- the CLI, lint, fmt, LSP and optimiser entries are not driven;
- an env-gated instrument never fires;
- an `emitFail` refusal never fires on a corpus that holds no emit reject.

A deletion still needs its own argument that the code is unreachable.

## Measured 2026-09-02 (#2419)

Self-compile before the memo, 28,755 guest samples: `moduleHasUnionAs` 29.8% self time and
`moduleHasNumCast` 29.4% — each a whole-arena scan asked once per emitted function (4,399
functions, no union-`as` in the compiler, so every scan ran to the end) — and
`fieldClosureFeOfRecv` 12.8%, scanning to prove an answer `fnValUsed` already gave. After:
master's source compiles in 11 s by the memoised compiler versus 43 s by master's own fixpoint
at load 13 (116 s → 6 s on an idle box), byte-identical output.

## Measured 2026-09-03 (D1514) — the SECOND instance of the class, and the one no guard saw

#2419 was a module-wide predicate re-derived once per emitted FUNCTION. The `??`-merge
family is the same shape one rung deeper and three levels nested: `anonLeafCloSlotMark` asks
`anonLeafParamFnTarget` per callback-typed parameter, that asks `anonLeafParamFnTargetAt` per
`Param` of the name, and that scanned every `Call` asking `anonLeafCallMayTarget`, which asks
`anonLeafOneDeclNamed` — a whole-arena scan — per candidate. On the witness (four lines
importing `std:fs` and `std:array`) the emitter's self time was `anonLeafOneDeclNamed` 59.2%,
`__str_eq__` 17.3%, `anonLeafFnValueNames` 11.4%, `anonLeafFnValueTargetGo` 10.5%, with
`anonLeafParamFnNamesAt` at 97% INCLUSIVE. `vl check` 0.02 s against `vl build` 5.0 s.

**The pattern the fix takes is an INDEX, not a memo.** A prefix memo (`modUnionAsSeen`) is
right for a predicate whose answer only grows; it is wrong here, because "is this call wild"
and "is this name used as a value" are whole-arena facts that a suffix can change. So
`anonLeafIxBuild` REBUILDS, once per program, and every reader takes a list by key in the same
arena order the scan produced. Byte-identical seed; the corpus oracle fell 14.5 s to 2.3 s.
**Neither guard below fired**: the compiler's own source declares no callback-typed parameter,
so the self-compile never paid it, and the shape family had no axis for the entity. That axis
(`callback slots`) is the third guard's new row, and it is what a second instance of a class
owes.

## Measured 2026-09-05 — the third instance, and the one whose comment named the wrong table

`tests/vl-scaling/scaling_shape.test.vl`'s `generic pins` axis carried a bar of 9.0 and a comment
saying `collectA` "interns each pin through `tyTopIndexOf` … a linear scan of the type-name
registry". It does not: `tyTopIndexOf` is a per-character bracket walk over a *string* with no
table, and `grep -c tyTopIndexOf compiler/emit_collect.vl` is 0 — `perf-opportunities-2026-09.md`
§B4 established that a day earlier and the comment went on asserting it. The axis is the
#2419 shape one phase further out: `monoRebuild` re-runs FOUR whole-program passes once per
minted instance, and again after that instance's body walk.

The many arm at 200 / 400 / 800 pins, guest samples (`--names` seed, `profile-rank.py`):

| frame | 200 | 400 | 800 | one arm (400) | samples 200 → 800 |
| --- | ---: | ---: | ---: | ---: | ---: |
| **total samples** | 1,244 | 4,910 | 19,157 | 630 | ×15.4 for ×4 the pins |
| `monoRebuild` incl | 63.2% | 72.4% | 79.5% | **0.0%** | 786 → 15,234 (×19.4) |
| `collectA` incl | 58.7% | 66.5% | 71.8% | 1.8% | 730 → 13,763 (×18.9) |
| `collectTyParamNames` self | 16.2% | 18.0% | 20.0% | 0.5% | 201 → 3,828 (×19.0) |
| `collectA` self | 15.7% | 17.7% | 18.9% | — | 195 → 3,619 (×18.6) |
| `__str_eq__` self | 11.7% | 10.7% | 11.2% | 17.1% | 145 → 2,151 (×14.8) |
| `globalCellKind` self | 7.3% | 7.6% | 7.9% | — | 91 → 1,515 (×16.6) |
| `tyTopIndexOf` self | 3.6% | 4.6% | 4.8% | — | 45 → 918 (×20.4) |

Every share is roughly flat and every count is ×16–20 for ×4 the pins: the whole many-arm
compile is quadratic, not one frame inside it, which is what a per-entity whole-program pass
looks like. `collectA`'s own children at 800 are `collectTyParamNames` 27.8%, self 26.3%,
`forceNestedCloSigReps` 10.8%, `__str_eq__` 8.3%, `nulScalarListKindOfNode` 7.5% — annotation
text work, spread thin, with no registry under it.

**The fix is a stamp, not an index.** All four passes read the arena and nothing else, so
`monoRebuild` skips when `P.nodes.length + fnStmts.length + fnParent.length + monoArenaTick`
has not moved, `monoArenaTick` counting the ten in-place writes `emit_mono.vl` makes to a node
field or an `fnStmts`/`fnParent` slot. `collectTyParamNames` additionally resumes from
`genTyParamSeen` rather than rescanning. After: 7,850 samples at 800 pins (0.41×),
`monoRebuild` 58.9% inclusive, `collectTyParamNames` 0.03% self, axis bar 9.0 → 6.0. What is
left is `globalCellKind` at 16.0% self, reached from `exprIsClosure`: it has a memo, and the
same arena growth stamps it stale once per instance.

## Measured 2026-09-05, second pass — a memo whose INVALIDATION was the quadratic

Re-profiling the same many arm on the post-#2594 seed, `globalCellKind` is the top self frame
(18.5% at 400 pins, 18.3% at 800, 0.3% on the one arm) and 99.6% of its leaf samples have
`exprIsClosure` as their immediate parent. **The re-derivation is not what costs**:
`globalCellKindGo`, the ladder underneath, is the leaf of **0 samples of 5,885**, and
`globalCellKind`'s inclusive share (18.57%) is its self share (18.27%) plus a rounding error.
The whole cost is in the memo's own body — `while gckHave.length <= letIx { push; push }`,
re-growing a column indexed by ARENA INDEX from empty after every invalidation, and the
monomorphizer invalidates once per minted instance.

So the fix is neither a narrower key nor an index: the memo's inputs really are the arena, and
the conservative stamp is right. What was wrong was **dropping the columns to forget them**. A
generation counter forgets in O(1) — a slot is a hit only while `gckHave[letIx] == gckGen` —
and the columns are allocated once for the whole compile. After: `globalCellKind` 1,075 → 8
self samples at 800 pins (18.27% → 0.12%), the many arm 5.38 s → 3.74 s (0.70×, min of three
interleaved), and the axis ratio 0.81× master over nine interleaved pairs. **The bar does not
move**: 0.81× of a bar-6 axis is not a decisive fall, and the worst candidate reading in ten
rounds was 4.81 at box load 226.

What is left is `collectA` (`compiler/emit_collect.vl`) at **62.6% inclusive** under
`monoRebuild`'s 71.4%. #2594's stamp removes only the DUPLICATE rebuild — minting an instance
moves the arena for real, so the pass still runs once per instance, and it is a full reset and
re-mint of the ref-list / map-value / annotation row tables rather than a prefix a suffix scan
could extend.

## Measured 2026-09-05, third pass — the pass resumes on the arena prefix

`collectA` re-profiled on 964b5050b is 52.4% inclusive at 400 pins and **63.8% at 800**, with
no hotspot under it: self 35.8% of its own inclusive, `forceNestedCloSigReps` 13.1%,
`nulScalarListKindOfNode` 10.3%, `__str_eq__` 9.5%. The cost is the WALK, so the fix is to walk
less of it.

**It has three phases and only the middle one is a function of an arena prefix**: the union
member re-marks run first, the arena walk second, the field-table re-derivation last. The walk
extends — rows only append, dedup is by key, the flags are monotone, `annRlSlot` is node-keyed.
The field tail does NOT, because a row's index is its slot and box tags are positional, so a
resumed walk's new rows have to land ahead of it: the resume pops back to the length recorded
right after the walk and re-derives the tail. Table by table, and the registry-growth
invalidation rule: `docs/internals/perf-opportunities-2026-09.md` B7.

**The resume is armed by `monoRebuild` and by nothing else.** Only this module's arena writes
are enumerated; the rewrite and annotation-synthesis passes between the pass table's two
`collectA` rows edit nodes in place and write `arrLitCommitName`, which the walk reads. A
version without the arming moved two of 2,975 `tests/cases` modules — one built-to-refused,
one different bytes — which is what the fixture identity sweep is for.

After, at 800 pins: 3,528 guest samples → **1,839**, `collectA` 63.78% inclusive → **1.96%**,
`monoRebuild` 71.4% → **21.37%**, the many arm 3.57 s → **1.18 s (0.33×)**, and the axis bar
6.0 → **2.5** on eleven rounds reading 0.95 – 1.34 across box load 4 to 101. What is left is
`buildFnMap` at **18.71%** of the compile — the same per-instance whole-program pass one row
over, whose `retAnnKindChain` / `retVoidAnnFlag` / `refArrElemNameIf` children are 38.3% /
16.5% / 12.5% of it, and whose per-function return-kind table has no prefix shape to resume on.

## Measured 2026-09-05 — the first `vl check` profile, and what `build` could not see

`vl check compiler/typecheck.vl` (32,451 lines, 0.77 s CPU unprofiled), 619 samples on a
`--names` seed. Ranked by INCLUSIVE, the run divides into `lintGraph` **59.94%** and
`checkProgram` **20.68%**, with `kindLadderLint` alone at 32.31% and `klSplitWalks` under it at
31.18%. `profile-phases` had no row for the lint, because the phase list was derived from
`build` profiles and a `build` never runs one; it has one now, and the unclaimed remainder fell
from 64.6% to 7.3%.

**The lint is the majority of a `vl check` on a large file, and no `build` profile could say
so.** That is the shape of the gap this instrument closed, not an incidental reading.

## Measured 2026-09-24 — plumb's generated units (D2309–D2311)

Three units of plumb's x86 transliteration, `vl build --names -O --import-memory`: `chunk_550`
(0.43 MB, null collector), `chunk_662` (2.0 MB, the median unit, copying) and `chunk_466`
(4.8 MB, 84 functions, one of them a 256 KB body with 7,313 locals). Before the fixes, CPU
split roughly half and half between the seed (check + emit) and binaryen, and binaryen's half
was inflated by its default of one thread per core.

Guest profile, `--names` seed, share of the compile, inclusive unless marked:

| frame | 662 before | 662 after | 466 before | 466 after |
| --- | ---: | ---: | ---: | ---: |
| `dupScanRun` (the detection sweep) | 15.3% | 15.1% | **41.7%** | 17.6% |
| `markArmPrelude` self | 5.1% | — | 4.2% | — |
| `externLinkOf` | 4.7% | — | 2.2% | — |
| `emitSrcSection` (`vl-src`, stripped by `-O`) | 5.2% | — | 4.8% | — |
| `checkProgram` | 13.1% | 16.5% | 8.6% | 11.5% |
| `modScan` (lex + token cache) | 4.3% | 5.2% | 3.9% | 5.4% |
| `__str_eq__` self | 13.3% | 10.6% | 12.3% | 11.9% |

What is left is flat: no frame but `__str_eq__` (a third of it under `__map_probe__`) holds
more than 2% self. The detection sweep is now one pass per frame plus one per extra rep class
of a name, and at 15% it is the largest single cost; making the detectors resolve names with
the scope stack live would remove the D1595 guess and the repeat outright.

**Memory.** The copying collector's 384 MiB first heap is the per-unit floor (RSS 417–432 MB
at 2–5 MB). The live set at peak is under 144 MiB on `chunk_662`: a 288 MiB first heap still
fits without growing (RSS 331 MB) but costs +80% CPU in collections, and 320 MiB costs +20%.
Below 256 MiB the heap doubles and RSS rises. Shrinking the floor therefore needs a smaller
live set, not a smaller heap.

## Measured 2026-09-24, second pass — a heap census, and the floor moved (D2317–D2319)

**The instrument.** `$VL_GC_STATS=1 vl build …` now prints the collection count and the largest
live size any collection left (`peak live after a collection`), and `$VL_COMPILE_GC_HEAP` sets
the copying compile's first heap. A small first heap (`32M`) makes the compile collect often,
so the peak reading approaches the true peak. On these units the live set grows through the
whole compile and peaks at the end of emit, so the heap as it stands after `compileSrc` is the
peak's composition.

The census itself is not in the tree: a script appended to each compiler module a
`dbgDrop_<module>(k)` that resets its k-th top-level table, and a host loop called each in
turn after the compile, forcing a collection and reading the live bytes each drop freed.
Dropping in order attributes a shared object to the LAST holder dropped. `chunk_662`, 143 MiB
retained before this pass:

| holder | MiB |
| --- | ---: |
| `P.nodes` (320K nodes, ~97 B each with child lists) | 29 |
| `P.toks` (520K `Tok` structs, 48 B each, and the array) | 26 |
| token texts (one slice header per token; last held by the token cache) | 18 |
| the token cache's four `i32` columns | 8 |
| 21 node-indexed `i32[]` columns at 2 MiB (301K rows, capacity 512K) | 42 |
| everything else named | ~12 |
| not reset by the census (`const` tables and the like) | 10 |

Eleven of the 21 columns held under 1% non-default rows, six of them none. What moved:

| change | `chunk_662` live | `chunk_466` live |
| --- | ---: | ---: |
| master | 143 MiB | 165 MiB |
| one-shot drops the token cache after the parse (D2317) + short lexemes interned (D2318) | 118 | 127 |
| rarely written columns grow only to their last write (D2319) | 100 | 113 |
| scattered columns as `{[i32]: …}` maps (D2319) | 87 | 104 |
| anon-leaf index released after its passes (D2319) | 79 | 98 |

Output is byte-identical at every step. The first heap then drops 384 → 256 MiB (the curve is
in [`perf/gc-heap-policy-2026-09.md`](perf/gc-heap-policy-2026-09.md#3--the-policy)). `--names -O --import-memory`, process-tree peak RSS sampled
every 10 ms, median of 3 interleaved runs: `chunk_662` 415 → 291 MB, `chunk_466` 417 →
294 MB, `chunk_550` (null collector) 170 → 156 MB.

**What is left, and what it would cost.** `P.nodes` and `P.toks` are two thirds of the
remaining live set. A `Tok` is 48 bytes because the copying collector's header is 16 and
objects align to 16; `pos` has no reader, so dropping it and moving `start` (86 readers) to
a side column would make it 32 bytes, about −6 MiB on `chunk_662`. The AST as `i32[]`
columns would save more (a node averages ~97 B; columns ~30), roughly −20 MiB, but touches
2,599 `P.nodes[` sites and every `is <Node>` narrowing. That is not a bounded change and was
not started.

## Measured 2026-09-24, third pass — plumb's tail units are binaryen's (D2335, D2336)

After #3108 and #3112 plumb's rebuild (625 units, `-P12`, one binaryen thread) was set by its
tail: 23 units over 10 s. On the five slowest, frozen copies, `VL_PROFILE=1` put the time in
`opt.rung`, not the compile: `chunk_335` 1.3 s compile against 16.1 s of `wasm-opt`,
`chunk_568` 2.9 against 11.4. The guest side was checked with `$VL_FUEL` and is linear in the
source (920–7,255 fuel per byte across twelve units, no outlier among the slow ones), so there
was nothing superlinear in the compiler to find.

**Binaryen per pass.** `BINARYEN_PASS_DEBUG=1 wasm-opt … --no-validation` prints each pass's
time; `--no-validation` matters, because without it the nested runner of `inlining-optimizing`
validates after every pass and the reading is mostly that. Capture the rung's exact input and
argv by pointing `$VL_WASM_OPT` at a wrapper that copies `$1` and runs the real one. The five
units split three ways:

| unit | largest function | the pass that dominated |
| --- | --- | --- |
| `chunk_335` | 19,902 sets, 3,026 locals | `coalesce-locals` 2.4 s, then `inlining-optimizing` 6.9 s |
| `chunk_334` | 21,661 sets | `coalesce-locals` 4.6 s |
| `chunk_568` | 16,966 sets, 22,271 bare blocks | `code-pushing` 7.4 s |
| `chunk_101` | 17,781 sets | `code-pushing` 2.3 s |
| `chunk_393` | 22,917 sets | `ssa-nomerge` 2.6 s, `inlining-optimizing` 3.0 s |

**Two mechanisms.** Every bare `{ … }` was emitted as `if (i32.const 1)`, and `code-pushing`'s
`optimizeIntoIf` walks the rest of the block for each `if` it can push into (D2335). And
`ssa-nomerge` gives every merge-free `local.set` its own local, so a function with 20,000 sets
reaches `coalesce-locals` with ~9,000 locals, past the 8,192 at which binaryen's interference
matrix becomes a hash map; `pickIndicesFromOrder` then does its pairwise loop in the map
(D2336). The count of locals at `coalesce-locals`, read by running the passes before it one by
one, is what exposed the cliff: 9,271 on `chunk_335`, with `coalesce-locals` alone 2.5 s.

**Fixes and the result** (`--names -O --import-memory`, one binaryen thread, CPU min of 2
interleaved, master host + seed against this branch): `chunk_335` 12.8 → 3.7 s, `chunk_334`
13.2 → 6.5 s, `chunk_568` 15.0 → 6.2 s, `chunk_393` 11.9 → 8.3 s, `chunk_101` 10.1 → 7.2 s,
`chunk_0` (median) 3.66 → 3.64 s. What is left on 334, 393 and 101 is the compile itself,
~4 s each and linear, and `inlining-optimizing`'s one re-run of the pipeline after the PL-027
leaves are inlined. The pass-list rule and its runtime price:
[`optimizer-in-vl.md`](optimizer-in-vl.md#how--o-is-wired-today).

## Measured 2026-09-25 — the plumb-shape fuel drift, merge by merge

The baseline was written at `b79b09c95`, #3119's branch head on top of #3116, so #3117 and #3118
landed underneath it and #3119's own saving was already in it. By `039fd6832`
the fuel read +3.69% on the main unit and +4.60% on the tail unit, against a +5% bar. A fixpoint
seed was built for every first-parent merge that touched `compiler/` (docs-only merges cost
nothing) and fuelled with no `wasm-opt`. The steps of at least 0.1% on either unit:

| merge | main | tail | what it added |
| --- | ---: | ---: | --- |
| #3117 | +0.24% | +0.25% | a `Spread` arm in ~20 tree walkers, each asked at every node |
| #3118 | +0.18% | +0.12% | closures capture by reference |
| #3119 | −0.15% | −0.19% | D2335/D2336, the saving the baseline already held |
| #3121 | +0.14% | +0.16% | the atomics intrinsic table |
| #3123 | +0.23% | +0.23% | `foldMemShared`, an arena pass with nothing to fold (recovered) |
| #3126 | +0.10% | +0.10% | memarg offsets |
| #3134 | −0.84% | −0.83% | i32-keyed maps probe a pair index: the compiler's own maps got cheaper |
| #3135 | +0.33% | +0.23% | a call is not classified by a same-named function off its scope chain |
| #3136 | +1.35% | +1.10% | the union member-set ladder resolves sibling blocks by position |
| #3141 | +0.50% | +0.50% | `minMaxKind` asked first by `exprIsI64`/`F32`/`F64`, two string compares per call (recovered) |
| #3146 | −0.73% | +0.19% | indexed `fnStmtsPosOf` |
| #3145 | +1.18% | +1.16% | a call ends a narrowing: a bank lookup per statement per walk (recovered) |
| #3148 | +0.02% | +0.37% | name shadowing at closed and expression blocks |
| #3147 | +0.11% | +0.11% | named arguments |
| #3155 | +0.27% | +0.27% | written type arguments: an arena pass and a list per call (recovered) |
| #3167 | +0.10% | +0.10% | map-valued maps and friends |

The seed cached in `~/.claude/vl-tools/bisect-seeds/` under `30461f099` fuelled 0.8% above a
fresh fixpoint of that commit; the other six cached seeds matched theirs. Rebuild a seed before
attributing a step to it.

**Recovered, byte-identical** (self-compile and all 3,721 `tests/cases` programs, wasm and
diagnostics, against the master seed): an empty retirement bank answers without a map probe;
`callIsIntrMinMax` tests the name's length before comparing; `annotateTyArgLambdas` and the
checker's per-call questions skip when no call wrote a type argument; `foldMemShared` returns
with no `__memory_shared__()` call. Those four took back 1.0 point. The fifth was older than
the drift: `capNarrowBuild` walked every top-level frame with the narrowing stack live, running
the condition, post-guard and retirement classifiers at every statement, to bank the narrowing
at nested functions — and a frame with no nested function banks nothing. `cnWalkFrame` now asks
`subtreeHasFuncDecl` first, in the two walks that bank nothing for the frame itself: a
parentless frame that is not a top-level function, and a top-level function recorded under no
live module narrowing. A top-level function under a live module narrowing is still walked,
since that walk is its own record (D2555). That took 3.8 points, and 3–5% of the guest fuel on
plumb's own `chunk_334`, `chunk_525` and `chunk_179` with identical output. Net against the old
baseline, on #3169's master: main −1.22%, tail −0.45%.

What remains of the drift is capability: #3136 (+1.1–1.35%) is the positional resolution D2326
needed for correctness, and its ladder (`unionNameOfIdentAt` into `letUnionNameOf`) is ~8% of
the tail unit's profile, the largest piece left.

## Measured 2026-09-26 — what a "redundant" annotation was paying for (D2685–D2688)

The third code-quality survey deleted the checker's `redundant-type` spans outside the hot
files (432 on this tree) and got a byte-identical seed whose self-compile cost **88.18G** fuel
against **51.68G** for master's source. Byte identity cannot see work. `VL_FUEL=1` on one
file at a time put almost all of it in `ast.vl`'s 23 `const out: i32[] = [...]`, and the
`--names` profile put 23% of the build in `fnParamKindListSlot`: an un-annotated list
literal's destination scan knew a function body as its scope only for the FIRST binding of
its name, so every later sibling-block `const out` walked the whole arena (D2685). Rooting
that walk at the block holding the binding, plus stopping the hint recorder's `=` scan at
the `=` (D2686, which had made the ANNOTATED spelling quadratic too), gives:

| source, seed | fuel |
| --- | ---: |
| master's, master | 51.68G |
| annotations stripped, master | 88.18G |
| master's, after | 50.25G |
| annotations stripped, after | 51.15G |

Both after-builds reproduce master's seed byte for byte. The remaining +0.9G is inferred
returns and shared names, filed with their own ladders as D2687 (a single-entry let-plan
cache evicted by each call to an inferred-return callee) and D2688 (an occurrence chain
per name, not per name and frame). Ladders are fuel, one build each, from generated
programs whose one knob is the entity count; a quadratic reads ~4x per doubling.

**That attribution was a prediction, and closing both rows refuted it.** D2687 now parks up to
three built let plans beside the current one, and D2688 chains the occurrence index per (name,
frame); both ladders are linear (the rows carry them). On the self-compile, re-measured on
`fdd0050af` with the #3196 recipe (441 spans stripped on that tree):

| source, seed | fuel |
| --- | ---: |
| master's, master | 50.67G |
| annotations stripped, master | 51.65G |
| master's, after D2687 + D2688 | 50.54G |
| annotations stripped, after D2687 + D2688 | 51.51G |

All four reproduce master's seed byte for byte. The stripped source still costs +0.97G, so the
residual is neither row. Stripping one file at a time (master's source otherwise, the after
seed) spreads it: `emit_rep` +397M, `ast` +347M, `emit_rewrite` +239M, `tyname` +197M,
`lexer` +155M, the other 17 files under 120M each. And inside `emit_rep` it is not per
annotation: any ONE of twelve stripped returns costs 86–99M alone, all twelve together 115M,
so the first inferred return in a file pays a fixed cost of about one pass over something
large. A sampled profile of that difference is diffuse (`__str_eq__`, `__map_probe__`, no
function above noise), and a chain of inferred returns declared callee-last is linear
(40.6M / 80.8M / 167.6M at 100 / 200 / 400), so it is not `computeRetInference`'s fixpoint
rounds either. The mechanism is open.

## Measured 2026-10-14 — `generic pins` at its bar, and a fuel unit that moved under it (D4607)

wasmtime 47.0.2 → 49.0.2 (#3721) changed what a unit of fuel is: 49 charges `array.new_default`
and `array.copy` 1 per element where 47's inline loops cost ~3–4, and it counts `call_ref`
callees, which 47 dropped. Same seed (master `56e06d91c`'s proven seed), same programs, each
reading identical on every run (three runs at 400 pins on each host):

| pins | many, 47 | many, 49 | Δ | one, 47 | one, 49 | Δ | ratio 47 | ratio 49 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 0.883G | 0.869G | −1.65% | 0.605G | 0.595G | −1.72% | 1.460 | 1.461 |
| 200 | 2.215G | 2.186G | −1.32% | 1.216G | 1.195G | −1.70% | 1.821 | 1.828 |
| 400 | 6.329G | 6.269G | −0.94% | 2.538G | 2.497G | −1.62% | **2.494** | **2.511** |
| 800 | 19.938G | 19.815G | −0.61% | 5.156G | 5.074G | −1.59% | 3.867 | 3.906 |

The one arm is linear and saves a flat ~1.6% at every size. The many arm saves less as it
grows, because its growing part is a scalar loop of `__str_eq__` with no bulk array op and no
`call_ref` in it, whose fuel 49 does not change. So the shift is accounting, and the pair
moved from 0.25% under its 2.5 bar to 0.4% over without the compiler changing. The bar
becomes 2.52: 2.5 in 47's units is 2.5 × 2.511 / 2.494 = 2.517 in 49's.

**The pair was already at the bar on 47, and that is D4607, not the engine.** It read ≤ 2.0
when the axes moved to fuel (#3226, whose rule left it at the default). A guest profile of the
many arm at 800 pins on 47 (`--names` seed, 6,504 samples) has `monoMakeInstanceGo` at 72.7%
inclusive, of which `monoDeclIsAssigned` (a whole-arena scan for `x = …` by name) is 55.2% and
`monoTopFrameOf` 11.4%, with `__str_eq__` 45.8% self under them; at 400 pins the scan is 40.5%.
Both are reached from one line: `const written = monoNameWrittenAt(cal3.identName, calleeIx)`,
which #3449 (D3857) hoisted out of the `cal3.identName != fn.fnName &&` short-circuit, so it
now runs for every first instance, including the direct call by the generic's own name where
its answer is unused; #3622 made each scan heavier (a declaration identity per hit, a frame
walk per read). `monoRebuild`, which the axis's failure note used to name, is 2.6% inclusive
(`collectA` 1.8%, `buildFnMap` 0.3%): the 2026-09-05 passes above still hold.

Every other axis moved under 1% between the engines except `generic chain depth` (16.41 →
16.76 against 22.2) and the three controls. None is within 5% of its bar; the nearest are
`covariant record deliveries to a recursive callee` at 82.6% and `arithmetic operator chain
length` at 82.0%.

## Measured 2026-10-14 (cont.) — the seed JIT's Cranelift settings, and one sidecar fewer

Two wasmtime 49 knobs, A/B'd on the seed engine with everything else held: `compiler_inlining`
(`Inlining::Yes`) and the SinglePass register allocator (`RegallocAlgorithm::SinglePass`, against
the default backtracking one). Same seed, a private copy per setting, interleaved base / inline /
single for three reps; CPU is user+sys of the `vl` process, and the box was shared with other
agents throughout, so each row names the 1-minute load it ran under. Fuel is no use here: it
counts guest instructions, and a code-quality change does not alter which ones run.

| row | load | base | inline | single |
| --- | ---: | ---: | ---: | ---: |
| cold seed JIT (`vl build` of a 1-line file, no sidecar), CPU s | 39–242 | 40.7 · 40.7 · 42.6 | 47.0 · 62.7 · 56.9 | 25.8 · 29.5 · 31.0 |
| … its peak RSS | | 1.97 GB | **7.25 GB** | 1.29 GB |
| … the `.cwasm` it writes | | 44.5 MB | 61.9 MB | 73.7 MB |
| self-compile of `compiler/entry.vl`, CPU s | 47–242 | 27.3 · 41.0 · 37.7 | 25.2 · 41.6 · 42.3 | 44.6 · 58.5 · 53.4 |
| distilled corpus (`regress.vl`), CPU s | 39–101 | 118.9 · 104.9 · 69.7 | (126.0) · 110.5 · 82.5 | 161.6 · 118.3 · 129.7 |
| distilled corpus, wall s | | 23.5 · 27.9 · 14.4 | 36.1 · 22.5 · 17.3 | 45.8 · 21.2 · 23.9 |

All three settings produce a byte-identical compiler from the self-compile, and every distilled
run reads 0 `runs → not-runs`. Neither knob is adopted:

* **Inlining** pays 40% more CPU and 3.7x the memory to JIT the seed, and a 39% larger sidecar,
  for no gain where the seed runs: against base in the same rep the self-compile reads −8%,
  +1.5% and +12%, the corpus +5% and +18% (its first rep re-JITed a sidecar the warm-up
  missed, 7.25 GB peak, so that reading is not comparable and is left out). A 7 GB cold compile is also a hazard of its
  own on a box running six agents.
* **SinglePass** JITs the seed 28% faster on 35% less memory, and the code it writes is slower
  in every pairing: the self-compile +63%, +43% and +41%, the corpus +36%, +13% and +86%. A
  cold JIT happens once per seed per engine; the code runs on every invocation after it.

**The pump now shares `vl build`'s engine.** `vl check`/`fmt`/`test` used `Collector::Auto` with
no first heap size while the copying compile asked for 256 MiB. On wasmtime 49 Auto resolves to
the copying collector, so the two compiled identical code, but the heap size is one of the
tunables a serialized module must match, so each held its own 44.5 MB sidecar. They now build
one engine (`copying_seed_engine`), `scripts/warm-seed.sh` warms two tags instead of three
(plus the two fuel tags under `--fuel`), and the pump starts at the copying compile's heap.
Old pump (first heap 0) against new (256 MiB), interleaved, three reps, CPU s / peak RSS:

| workload | load | old | new |
| --- | ---: | --- | --- |
| `vl check compiler/entry.vl` | 9–44 | 9.8 · 15.1 · 10.0 / 1,065 MB | 10.3 · 9.8 · 10.6 / 1,077 MB |
| `vl check compiler` (directory) | 10–37 | 95.1 · 92.2 · 66.2 / 1,065 MB | 97.9 · 63.1 · 121.1 / 1,077 MB |
| `vl fmt --check compiler` | 9–78 | 4.3 · 4.3 · 5.0 / 288 MB | **2.0 · 1.4 · 2.6** / 305 MB |
| `vl test tests/fixtures --jobs 4` | 8–79 | 4.0 · 4.1 · 4.2 / 115 MB | 2.9 · 2.2 · 3.2 / 116 MB |
| `vl test tests/fixtures --jobs 1` | 8–79 | 3.7 · 2.1 · 2.1 / 123 MB | 2.5 · 1.9 · 3.2 / 193 MB |
| `vl check std` | | 0.2 / 55 MB | 0.2 / 141 MB |

`fmt` halves because its many small files no longer collect a growing-from-zero heap over and
over; `check` is within load noise; the price is up to ~86 MB more peak RSS on a small run.

## Measured 2026-10-16 — the L2 self-compile fuel, 68.3G to 101.9G (D5065–D5067)

The baseline was 69.33G at `749ac2020`, and master `7ce930c32` read 101.87G (+46.9%, the 1.5x
trip line at 103.99G). Each sample is the current seed building that commit's `compiler/`, then
that compiler building the same source under `$VL_FUEL=1`. That is codegen at the current seed, and
it reads the same as the commit's own fixpoint at both ends (`46ab2689e`, `c510d3523`).

| first-parent | date | lines | L2 fuel | fuel per line |
| --- | --- | ---: | ---: | ---: |
| `46ab2689e` (#3577) | 10-12 | 255,114 | 68.30G | 267,721 |
| `d7ac77e90` | 10-13 | 260,999 | 73.04G | 279,844 |
| `f58c1b27a` | 10-14 | 266,948 | 74.70G | 279,830 |
| `49c433040` | 10-15 | 275,439 | 80.77G | 293,244 |
| `3affca3dd` | 10-15 | 277,696 | 92.12G | 331,714 |
| `d73718aeb` | 10-16 | 288,107 | 94.14G | 326,737 |
| `7ce930c32` (#3912) | 10-16 | 297,847 | 101.87G | 342,026 |

Source grew 16.8% and 37 modules became 199. Fuel grew 49.2%, so fuel per line grew 27.8%.

- **(c) measurement, −1.5%.** `46ab2689e` reads 68.30G against the baseline's 69.33G. That is
  the wasmtime 49 fuel unit (2026-10-14 above). **Fuel also depends on the source PATH**: an
  absolute 110-character path read +0.46% at 37 modules and +3.1% at 199, because module keys
  are hashed and compared everywhere. `self-compile-time.sh` builds `compiler/entry.vl` from the
  checkout root, so take every reading that way.
- **(b) D5065, +11.8%.** #3830 (18 lines): `valueUnionBoxList` asks every list-rep question for
  the instance type and its type-variable walk. It is 6.1% of master's profile.
- **(b) D5066, +3.9%.** #3579 (887 lines, Q4 (c)): `sharedUnionFieldPlan` is rebuilt at each
  classifier question about a member read. It is 4.8% of master's profile.
- **(b) D5067, +3.3%.** #3885 +1.72% and #3904 +1.62%: a union key is re-rendered from its
  spelling before its memo is probed. `canonUnionKeyOfAnnName` is 2.7% of master's profile.
- **(a) source, +7.2G.** The checker and classifier carves (#3862 +0.61%, #3867
  +1.13%, #3886 +0.46%, #3896 +2.09%, #3905 +1.48%) moved code without adding any. Per module,
  `modCommitStr` re-scans every import of every committed module (`modRecomputePending`, 0.8%:
  quadratic in modules, no row yet). #3737 (+2.05%, 2,861 lines) is the multi-value step's new
  compiler code, and its PR priced it at +2.75%.
- The other 11.0G spread across ~300 commits. No measured interval outside the steps above
  reads over 2.5%; the largest single commits bisected were #3607 (the function-value flow
  table in shadow mode, +1.5%) and #3752 (+1.0%).

The baseline is rewritten with this section, from its own head: the three rows are filed, and
the rest is source and the fuel unit.

## Measured 2026-10-17 — the L2 self-compile fuel, 90.6G to 128.5G (D6130–D6131)

The baseline was 90.566G at `502f8daa8` (#3917), and master `090237334` read 128.48G (+41.9%;
the 1.5x trip line is 135.85G). Each sample is the current seed building that commit's
`compiler/`, then that compiler building the same source under `$VL_FUEL=1`, from the
checkout root. Both ends are the commit's own fixpoint. One in ten first-parent commits was
sampled, and every interval that moved more than 1% was bisected to a single commit.

| first-parent | PR | L2 fuel | step |
| --- | --- | ---: | ---: |
| `751efe183` | #3917 | 90.566G | |
| `2132e4c87` | #3927 | 89.970G | |
| `2d7b95f80` | #3936 | 89.575G | |
| `455a5ff8f` | #3948 | 89.464G | |
| `4e7ea1890` | #3957 | 90.142G | |
| `c955c2299` | #3965 | 90.716G | |
| `288197b82` | #3966 | 91.641G | +1.02% |
| `0b84e8c2c` | #3968 | 91.241G | |
| `eb4f5333a` | #3981 | 91.547G | |
| `716003854` | #3996 | 92.478G | |
| `3d78a8854` | #3994 | 92.252G | |
| `bb4448de7` | #4001 | 115.165G | +24.84% |
| `265b822b3` | #3999 | 115.438G | |
| `99d9b571f` | #4011 | 115.360G | |
| `f05cc1f67` | #4012 | 126.189G | +9.39% |
| `9718d2888` | #4010 | 126.598G | |
| `519a09fef` | #4017 | 127.870G | +1.00% |
| `ba80b13d6` | #4030 | 127.672G | |
| `70e8ea4d6` | #4039 | 128.557G | |
| `090237334` | #4047 | 128.481G | |

Source grew from 298,771 to 310,731 lines (+4.0%), and fuel grew 41.9%.

- **(b) D6130, +24.8%.** #4001 (L5, D5593/D5650): the callee-first write-summary probe walks
  the compiler's largest call cycle again at every probe, because an unsettled cycle caches
  nothing and each body check drops the unsettled summaries. Without the probe and the
  reorder, master reads 101.18G; checking every later callee first without the probe reads
  96.48G. Three local cuts left the fuel where it was (127.76G, 128.60G, 128.66G), so the row
  is filed and not fixed.
- **(a) D6131, +9.4%.** #4012 (S5): a module's merge suffix became a stable 31-bit id, so
  every `$m` name is longer. Most of the added samples are in `weScanShapes`, inside D6130's
  probe, so the two rows interact.
- **(a) #4017, +1.0%.** S5's parse image per module, about 750 compiler lines. No profile row
  moves more than about 0.2 points.
- **(a) #3966, +1.0%.** Eardstap EV-003 to EV-006, about 440 compiler lines. The cost is spread
  over `objFieldType`, `tyHasTyVarAt` and `cwDeclSlotOf`, each under 0.4 points.
- **Unattributed, +5.1%.** The merges after `090237334`, among them #4043 and #4053 (the S5
  interface hash, computed on every check) and #4044 (L1), are not bisected. Master reads 134.99G at `1cadabfaa`, 0.6% under the 1.5x trip.
- No other interval moved more than 1%. The baseline is rewritten at `1cadabfaa` (134.99G):
  the rise is attributed row by row, and D6130 stays open to carry the avoidable part.

## Measured 2026-11-29 — full check passes per build, across the corpus

The compiler review's item 3 (`compiler-review-2026-11-29.md` §5.1): whether the checker's cost is
the re-check loop or the single pass. `VL_CHECK_COST=1` already counts the passes (above), so this
is a reading, not a new counter. Taken with the fixpoint seed of master `f51da585e` plus #10898 (D17905):

    find tests/cases -name '*.vl' ! -path '*/modules/*' | while read f; do
      VL_CHECK_COST=1 vl build "$f" -o /tmp/c.wasm 2>&1 | grep -E '^\[check-cost\] .*: pass(es)? '
    done

The self-compile (`compiler/entry.vl`) runs **one** pass, cause `first`, in 39.6 s wall; its arena
holds 110,638 rows, 27,298 distinct and 10,857 solved. Over the 9,563 programs:

| full check passes | programs |
| --: | --: |
| 0 (a parse error stops before the check) | 84 |
| 1 | 8,798 (92.0%) |
| 2 | 624 |
| 3 | 55 |
| 7 | 2 (`objects/error-width-record-slot-two-layouts`, `objects/width-record-through-forwarding-chain-runs`) |

The re-check passes by cause: `pin:literal` 248, `etaAgain` 207, `pin:lamRet` 176,
`settle:literal` 40, `pin:width` 31, `deepIs` 19, `pin:slot` 8, `settle:slot` 2, `pin:expParam` 2.

So the checker's cost is the one pass's own structures, not the loop around it: the review's item 13
(a worklist) was declined on this reading and item 12 (checker structures) adopted, coordinator
ruling 2026-11-29 (ROADMAP, "Compiler review 2026-11-29: adopted items"). Report-only: no gate reads
the pass count.

## Measured 2026-11-29 — the single check pass's structures (review item 12)

Self-compile on master `e1c939f15`: `[fuel] guest` 109.7G, `[alloc] guest` 4.03 GB; `checkProgram`
45.8G of it (`profile-phases.vl --weighted`). Inside the check, by inclusive fuel: narrowing 31.2%,
`assignable` 19.9%, `inferReturnsPrePass` 12.8%, the write scan 10.6%, map/hash helpers 9.6%, holes 7.3%.

* **`assignable` repeats.** 5,837,887 outermost calls over 121,973 distinct (src, dst) pairs, and the
  per-query `asgMemo` is cleared after each one. A cross-query memo over closed pairs (`asgTopMemo`,
  check_relate_core.vl), dropped with `svMemo` on `tyMutEpoch` or `cUserTypesVer` and on a hole link or a
  type-variable rename, answers 3,316,886 of 5,137,007 outermost calls; the misses are its 20,435 clears
  over 30,013 epoch bumps. Total fuel 109.89G → 107.70G. Without the epoch the cases suite, which checks
  many programs on one instance, fails 933 of 2,445 in one shard.
* **Hash-consing is not a cache here.** The arena's 4× duplication is function types: 84,948 rows,
  4,101 distinct (records 2,617 → 676; unions, lists, maps and nullables already intern). 84,444 of
  them come from four mint sites, each a declaration's own type (check_fn_decl.vl's `symDeclInOuter`
  site, its expression type and its `declareDecl`, and check_top_level.vl's hoist), one row per
  declaration per site. A function row carries its declaration's identity: the inferred return is
  patched into it in place, and `elabFnSetTy` keys the function-set tag by row. Equal signatures
  sharing a row would retype or merge them, so hash-consing needs those two facts moved off the row first.

## An end-of-emit probe returns its failure

A debug probe that compares a state at the end of emit runs after `emitProgramRun`. There an
`emitFail` it ignores only empties the module: the oracle reports "the emitted module failed to
validate" with no message, so the control looks quiet. Return it from `emitProgram`, as the
`sealEpoch` check does (`if rc >= 0 && probe() < 0 { return -1 }`). Key a per-function record by
the function's node, not its `fnStmts` position, which a phase re-points; and reset it at the top of
`emitProgram`, which an aborted run leaves stale (measured on D17906).

## Measured 2026-11-29 — the collector's share of the self-compile, and what memory is gated

The compiler review's item 2 (`compiler-review-2026-11-29.md` §5.1). `VL_FUEL=1` cannot see the
collector: fuel counts guest instructions, and a collection is host work. Taken on the
self-compile of master `f51da585e` plus #10898, warm sidecars, the same seed each run:

| first heap (`VL_COMPILE_GC_HEAP`) | collections | wall |
| --- | --: | --: |
| 2G, the pinned self-compile heap | 20 | 37.6 s, 38.7 s |
| 4G | 9 | 35.2 s |

Fuel was 109,965,391,782 on every run, and peak live after a collection 1,292,261 KiB (2G) and
1,291,159 KiB (4G). The 11 collections the larger heap saves cost about 3 s, so about 0.27 s per
collection, and the collector's share of the 2G self-compile is about 5 s of 38, roughly 14%.
That is an estimate from two heap sizes, not a timer around the collector.

What is gated, in `scripts/self-compile-time.sh` beside fuel and on the same base master
(coordinator ruling 2026-11-29):

- **collections at the pinned 2 GiB heap**, past the base's + 2. One collection is about 5% of the
  allocation, so a percentage tier would red on any honest growth.
- **the peak live set after a collection**, printed and not graded (rules-ratchets.md, 2026-12-18).

Both read the same on every run of a seed. Neither is the bytes allocated. `[alloc] guest` is
resident-set growth, which is the heap's footprint under copying: 4,011,888,640 and
4,034,621,440 on two identical runs, flat as allocation grows. The review's "4.03 GB allocated"
is that footprint. The null collector, which would make it an allocation count, can no longer
hold the self-compile (`allocation size too large`). True allocation volume needs a counter in
the emitted allocation path: [D17919](inventory/archive.md).

## Measured 2026-12-18 — work the compiler does that it need not (master eb5efa674c)

Guest compile, `VL_PROFILE_GUEST`, std-importing programs. Everything below is a measurement, not a plan.

* **Where a small std-importing program goes.** `import "std:fmt"` + hello: 65 ms against 4 ms without
  the import; check 37.6%, emit 25.6%, `elabPrepare` 13.5%, parse 6.1%, `lazyStartSet` 2.5%.
* **Lazy-check leaves std work on the table.** Kept-but-never-built std nodes: hello 48 of 486,
  changelog-fold 5.4k of 10.9k, ready-check 2.2k of 7.9k, fn.vl 1.5k of 3.9k. The causes are
  demand from a kept site (changelog-fold 18 bodies, ready-check 31, fn.vl 22), a union hold (1–2), and
  the syntactic reach, whose roots include every user statement (63, 22, 16). Shrinking the roots alone
  gains nothing: an unreached user function is still checked (an author sees every error in code they
  edit), and its references unprune the same bodies. Skipping that demand is unsound where the callee
  has an unannotated return or the caller reads its write/effect summary. An unsound hack that did skip
  it left the emitted module byte-identical and moved whole-process build wall by 0 to 8% on the min,
  inside the noise on the median (ready-check, changelog-fold, fn.vl). The sound version needs the
  per-module function summaries of [`mod-check.md`](../architecture/proposals/mod-check.md).
* **Self-compile (25.4k declarations, 2.04M nodes, 4.35 GB).** checkProgram 49.2%, emitModule 32.9%
  (`prebuildClone` 22.3%), `runEmitPasses` 7.3%, `elabPrepare` 6.7%. `prebuildClone` repeats a key 263
  times in 25.6k (0.2%). The hottest repeated queries cost at most 3.7% inclusive each: `unwrapParen`
  108M calls over 2.0M distinct nodes, `tyHasTyVar` 68.5M over 83k types, `nodeTyAt` 15.7M over 1.56M.
  A no-Paren arena is on hold: it interacts with the parser keeping the source faithfully.
* **A per-module content-hash cache on the compiler's own edits** (443 modules, 570k lines). The 20
  most-edited files since 12-04 have a mean 24% of modules and 40% of lines downstream (check_* edits
  63% of lines, emit/ir edits 24%). With check and `elabPrepare` (55.9% of the self-compile) skipped
  for unchanged modules and emit still whole-program, the saving is at most about 33% of a refresh
  (21% for a check_* edit, 42% for an emit/ir edit), before cache decode. Blockers: 38% of exported
  compiler functions (4,276 of 11,347) have no return annotation, so the interface hash needs bodies;
  6,101 top-level mutable lets; the whole-program passes (write scan, function summaries, place-solve,
  init-order, `elabPrepare`) need a per-module half and a join. The design is `mod-check.md`.

## Measured 2026-12-18 — a 72k-line unit's guest compile, by phase (D19904)

`vl build` of a generated 72,083-line unit, no `-O`, plain seed, 4,053 samples; the guest compile
is 2.9 s of a 7.0 s `vl build -O`, binaryen the rest.

| phase | % of samples |
| --- | ---: |
| `checkProgram` | 37.3 |
| `emitModule` (80% of it `prebuildClone`, the per-function IR build) | 40.5 |
| `elabPrepare` | 8.1 |
| `emitProgram`, other | 7.6 |
| host source fetch / parse / rename+rewrite | 2.0 / 2.4 / 1.2 |

The profile is flat: no function is at 5% (largest self: `unwrapParen` 3.0, `irInlineCalls` 1.3,
`nodeTyIxOf` 1.2), and the plain seed overstates `ast.vl` because `nodeAt` is not inlined there.
Runtime helpers are 21.6% with no caller above 1.1%; growth from empty (`__grow_0__` 4.7,
`__map_resize_i32__` 2.7) is the one cluster over 5%. A first list backing of 16 slots and a ×4
growth factor, each in a two-stage self-built seed, moved neither time (±10% noise, build 3.15–3.75 s
against 2.69–3.24 s for ×4) nor RSS (+1%): the cost is the copy of the node-sized columns, which
only an exact-size hint per column would remove. `binaryen`'s inline flag (`--always-inline-max-function-size 16`)
is 1.25 s of the 3.7 s pass 1 and buys the leaf-helper inlining the generated-code bench measures.

## Guards

Four, and they fire at different moments. Profiling is what you do AFTER one of them does.

**The performance policy** (coordinator ruling 2026-11-29):
- **Every per-PR gate is deterministic.** Guest fuel, plus the count and field bytes of every allocation, from `scripts/alloc-census.ts`'s counters. The census rewrites them into the module, so no engine, heap or box load moves them. Two runs of one seed are byte-identical.
  - The self-compile rows are in `scripts/self-compile-time.sh`, at +1% each on the base master's own reading.
  - The generated-code rows are in `scripts/bench-fuel.vl`, at +5% per benchmark, the same as its fuel.
- **Fuel does not count allocation.** It is blind to allocation, zero-fill, collection and cache, so the allocation rows stand beside it rather than inside it.
- **Paired wall runs decide whether an allocation optimisation is kept.** Use interleaved base and candidate runs, reporting each pair's sign. The same applies to any other change whose case is time.
- **There is no blended fuel-plus-allocation number.** One calibration did not predict held-out wall deltas ([`refactor-notes/2026-11-29-alloc-charged-fuel.md`](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/refactor-notes/2026-11-29-alloc-charged-fuel.md)), so the inputs stay as separate rows.
- **Wall time is never a per-PR gate.** Its spread is about ±10% on the self-compile.
- **On the bench rows, a fall past a bar reds until the PR that earns it writes the baseline** (`--write-baseline`, from a fixpoint seed; coordinator ruling 2026-11-29). A fall left unrecorded leaves room under the bar for a later rise of the same size to pass green: struct-field's −44% did. The self-compile rows keep their ledger rule.

A wall-time claim under 10% must be paired and interleaved (base then candidate each round, on one seed pair), reporting each pair's sign and the median paired delta (coordinator ruling 2026-11-29). The self-compile's wall spread at one setting is 4.2–5.4 s on about 50 s, so a single run or a comparison of medians cannot read a smaller effect ([`refactor-notes/2026-11-29-allocation-wall-ceiling.md`](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/refactor-notes/2026-11-29-allocation-wall-ceiling.md)).

A map `.delete` anywhere in compiler/*.vl reserves the map delete family for every map program-wide (emit_sections.vl's reservation), about +0.5% fuel; prefer a stack or a tombstone.

* **`tests/vl-scaling/scaling_shape.test.vl`** — nine pairs, the same work reshaped along one axis
  (functions, types, unions, call sites, closures, callback slots, modules, generic pins,
  covariant bindings; later pairs include calls to inferred-return callees and a list name
  shared across functions),
  graded on the ratio of the two arms' guest FUEL (`$VL_FUEL=1`), a count of guest
  instructions that box load cannot move. **It was CPU, and CPU was not enough**: a ratio of
  CPU cancels a uniform slowdown, and `gate.sh`'s fan-out delivers bursts that land on one
  arm. `functions` once read 2.95–4.51 on WALL against a bar of 2.5, and on 2026-09-27 `reads
  after many closed sibling shadows` read 1.13–2.75 on CPU against the same bar while its
  fuel ratio was 2.708 on every run, loaded or idle. A compile bar is now the default 2.5, or
  1.25× the axis's fuel ratio where that is higher. The three RUNTIME pairs (string appends)
  stay on CPU, since fuel meters only the compiler. Two CONTROLS must red, one per grader: the
  fuel one compiles 20× the statements against 1× (reads 19.9), and the CPU one is a pair
  whose many arm runs its inner
  loop n times per outer step against the one arm's once, so the quadratic is the PROGRAM's
  own algorithm and no compiler improvement can retire it. **That is deliberate** — the
  control was first built on a compiler gap (a struct-field string accumulator, which the
  loop-local lowering declines, now filed as D1650) and a control built on a gap reds the
  gate the day someone closes the gap, which teaches people to distrust the row.
  Fires when a pass starts multiplying over an axis, and NAMES the axis. ~20–30 s; two of its axes red on the
  pre-#2419 compiler, `callback slots` on the pre-D1514 one and `covariant bindings` on the
  pre-D1657 one (12.95 against a bar of 2.5). Three axes are super-linear
  today and carry a bar above their measurement, each naming the function responsible — read
  those comments before widening a bar; `generic pins` left that list when `collectA` learned
  to resume, and its bar fell 6.0 to 2.5 with it. **An axis is only a guard for an entity it HAS**:
  D1514 was cubic in the callback-parameter count for a year of this file's life and every
  pair here was green, because none of them varied that count.
* **`arena-scan-outside-pass`** (compiler/lint.vl) with `vl check --budget scripts/scan-budget-baseline.json` —
  a loop bounded by a whole-program table inside a function that is neither a pass nor
  allow-listed. Fires at REVIEW time, before the cost exists: 107 stand today, and the
  per-file count may only fall. A scan resuming from a memo is exempt, since that is the fix.
  It is a REVIEW aid and not a proof: every one of D1514's twenty-five scans was reported here
  and carried in the baseline, so the count falling is what a fix looks like, not what a
  regression is caught by.
* **`scripts/self-compile-time.sh`** — the candidate compiling the compiler, in guest FUEL
  against `scripts/self-compile-baseline.json`, tripping past 1.5×. Fires when the other two
  missed it. Since 2026-11-15 it also reds on a rise past the baseline's per-PR **tier** (+1%).
  A PR accepts such a rise by rewriting the baseline from a fixpoint seed and adding one line to
  `scripts/self-compile-ledger.txt` (fuel, commit, PR, mechanism). A baseline that the ledger's
  last line does not name also reds. The 1.5× line let +3.4% through in one afternoon (#8072,
  #8080), and a 1% tier would have stopped it at the first of those PRs. It was CPU seconds against a 6.3 s idle baseline at 4×, half of the factor paying
  for contention, and it still flaked: docs-only PRs whose seed WAS master's fixpoint read
  26.8 s and 27.6 s at load 40–50 against a 25.2 s line. Fuel is identical run to run, so the
  factor now pays only for the compiler growing between re-baselines. The line is coarse: one
  injected whole-arena scan per emitted function (a quarter of them) read +57% and red, while
  a weaker injection read +34% and passed — as it also would have on the CPU row. It catches
  the D1090 class, a many-fold blowup; the shape family is what sees a smaller multiplier, and
  says where. In `gate.sh` it grades the stage 4 of `scripts/self-compile-pair.vl` (`--pair`),
  the build that also carries the native fixpoint and the survey's profile: the `--names`
  compiler running it and the profiler's epoch ticks add no fuel (89,463,711,270 under plain,
  `VL_GC_STATS=1` and the profiler alike, 2026-10-17), while the build that EMITS `--names`
  costs +5.5% (it writes the name and source sections), so the fuel is never read off the
  `names` half of the pair. An arm query asked of every identifier read in the builder costs
  ~0.15% L2; pre-test the IR var's rep first (#9396).
* **`scripts/plumb-shape-cost.vl`** — what one `vl build --names -O --import-memory` of a 2 MB
  plumb-shaped unit costs, against `scripts/plumb-shape-baseline.json`. The unit is written by
  `scripts/perf/gen-plumb-shape.vl` (fixed seed; its hash is in the baseline, so a seed that
  compiles the generator differently reds too): ~250 functions with a heavy tail, one 8,000-line
  body, `m`/`x`/`y`/`r`/`t`/`v`/`w`/`c` rebound as `i32` and `i64` in sibling blocks, labelled
  blocks nested up to ~40 deep, a 100-arm `while true { match pc { … } }`, and `i64` memory
  traffic through `__load_*__`/`__store_*__`. Against `chunk_662` on master (`VL_PROFILE`, one
  run each): compile 1.39 s vs 1.25 s and `-O` 0.54 s vs 0.55 s wall, CPU 3.50 s vs 3.46 s,
  peak RSS 296.5 vs 296.7 MB, and a guest profile of 22% check / 78% `emitProgram` against
  662's 26% / 74%. Its one 8,000-line body is what makes it see D2309, which 662 barely
  does (+2% compile on 662, +34% on `chunk_466`, +31% here). It grades fuel, live at compile end
  and CPU, and prints peak live and peak RSS beside them as readings
  (coordinator ruling, 2026-12-16; why: under "Live at compile end"):
  * **Guest fuel, +5%.** `$VL_FUEL=1` makes the host meter the compiler with wasmtime fuel and
    print `[fuel] guest: <n>` — a count of guest instructions, identical run to run (checked
    across repeated runs, unit paths, `VL_STD` locations and box loads). It is what makes a tight
    bar possible on a shared box. The fuel engine has its own `.cwasm` sidecar: ~12 s wall and
    ~24 s CPU the first time a new seed is metered.
  * **Peak RSS, a reading.** The build's largest process, read off the same metered build as the
    fuel and the rung facts (real `wasm-opt` included), printed against the baseline's `rss_mb`
    and never graded: it steps with the heap the compile's collections grow. The fuel engine maps 4–7 MB more than
    a plain build of the same seed (301 vs 297 MB, 316 vs 309 MB on two seeds). The
    control's own builds run first under both engines, so a cold sidecar's in-process JIT
    (~1 GB) is never a measured build's. The metered build runs with
    `VL_COMPILE_GC_GROW=off`: the seed's own grow policy (`SeedGcHeadroom`) decides on a 10 ms
    wall-clock sample, and the main unit's live set (~100.6 MiB after a collection) sits on its
    96 MiB line, so under the policy peak RSS was bimodal (~307–324 or ~426–443 MB) run to run
    and box to box. With it off the heap grows only when wasmtime's own predicate says so, and
    RSS depends on the program alone: six `--check` runs on one box read main 319.5–320.1 MB
    and tail 317.3–317.8 MB, the same collection count each time, the same fuel as with it on.
    RSS under the shipped policy is not read here
    ([`docs/internals/refactor-notes/2026-11-11-ci-cost-rss-gc-growth.md`](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/refactor-notes/2026-11-11-ci-cost-rss-gc-growth.md)).
  * **Live at compile end, +5%.** Under `VL_GC_STATS=1`, `vl build` forces one collection of
    the compiler's store once the compile returns and prints the live set it left (`live at
    compile end`). That is the compile's retained memory at a fixed point, so it does not move
    with when the compile's own collections fire: the main unit read 143,195 KiB at every first
    heap from 32M to 2G, where `peak live after a collection` read 135,439–142,830 KiB (52, 6
    and 1 collections). On these units the live set peaks at the end of emit, so this is also
    the peak; the script prints peak live as a reading beside it, and says so when peak live
    exceeds end live by over 3%, which would mean the peak came earlier. This is the memory
    grade, not peak live or RSS: across 724b1548c7..d1768ab17e peak live rose +12.1% main and
    +9.3% tail purely through GC timing (6→8 collections) while end live moved +0.5% / +0.35%
    and RSS was flat.
  * **CPU, +15% compile / +25% `wasm-opt`.** The least of three runs, graded only on the
    baseline's machine and only from runs whose control read within 15% of its
    baseline. Under `--check` a timed build runs only after a quiet control, and none runs
    off the baseline's host; the compile cache is pinned off, since a hit skips `wasm-opt`. **CPU seconds are not load-proof on this box**: measured 2026-09-24 over 40
    runs of the same build, compile CPU read 1.37–1.42 s at load 3 and 1.8–3.3 s (1.3–2.3x)
    at system busy 51–99%, and the control inflated 1.6–3.5x without tracking it closely
    enough to divide out (±10% residual). Inside the gate's fan-out the CPU half is therefore
    usually "not graded"; fuel carries the compile side and end live the memory side there.

  Measured red on 2026-09-24 against seeds built in scratch (same host):

  | seed | fuel | peak RSS | compile CPU (quiet) |
  | --- | ---: | ---: | ---: |
  | master at 1c1e796f8 | 9,029,714,678 | 289 MB | 1.43 s |
  | the same, D2309 reverted | **+37.6%** | +0.1% | **+26.8%** |
  | before #3112 (7e80d135c) | **+5.2%** | **+65.2%** (478 MB) | **+87.9%** |
  | before #3108 (403fcd5e8) | **+88.5%** | **+59.9%** (463 MB) | **+313%** |

  The old seeds ran under today's host, whose 256 MiB first heap does not fit their larger
  live sets, so their CPU and RSS here are not #3108's or #3112's own before-numbers. ~11 s
  a run in the gate (~10 s CPU busy, ~30 s quiet), and it gates in ci-native with `--require-fuel`, where CPU is
  not graded (another machine) and `-O`'s `wasm-opt` step is stubbed out (no binaryen there).

  **A second, TAIL unit** (`--shape tail`, D2335/D2336) puts the whole 2 MB in one function,
  as plumb's slowest units do: ~38,000 `local.set`s, ~10,000 bare blocks. Its cost is
  binaryen's, which fuel cannot see, so the wrapper that times `wasm-opt` also records two
  facts about the rung's input that no load can move, and both units grade them exactly:
  whether the host passed `--skip-pass=ssa-nomerge` (tail yes, main no), and how many
  `i32.const 1; if` byte runs the module holds (zero since D2335; a revert puts it in the
  thousands). They grade in ci-native too, where the wrapper still sees the input and argv.
  The tail unit's `-O` CPU on a quiet box: 4.5 s with neither fix, 2.0 s with D2335 alone,
  1.4 s with both. A host built before D2336 is graded on neither `skip_ssa` nor the tail
  unit's `-O` CPU (it has no size rule to apply) until rebuilt, except under `--require-fuel`.

**Multi-file fuel is a count only at `VL_JOBS=1`.** Diderven's `vl check src` read
52,398,402,517 three times at one job, and 54–56 billion, varying run to run, at the default.
`parallel_map_stack`'s shared cursor hands files to per-worker instances, and each worker pays
its own setup and accumulated state: about 4–7% more guest work at the default parallelism. The
compile cache is not the cause; the variance is the same with caches off or cold. Grade a
multi-file fuel reading at `VL_JOBS=1` with caches off.
