# The user program's GC heap policy, 2026-09-23

`vl run` starts the user program's GC heap at **16 MiB** (§4, wasmtime 52), `$VL_GC_HEAP` overrides
it, and `vl run --batch` and `vl test` keep their own heaps. §1 to §3 record what wasmtime 47 to 49
let a host control and why a fixed 256 MiB won there; §4 is the wasmtime 52 policy that replaced it,
once upstream's grow-or-collect fix (bytecodealliance/wasmtime#15207, #15324) landed.

Background: `decode-bench-gap-2026-09.md` §3 row A1 attributes ~45% of plumb's decoder gap to
wasmtime's copying collector re-copying a live set that stays alive for the whole run. That live set
turns out to be **5.6 MB** (measured below), about 17% of a 64 MiB heap's 32 MiB semispace.

## 1 · What wasmtime 47.0.2 exposes

Read from the pinned crate's source (`wasmtime-47.0.2`, `src/config.rs`, `src/runtime/store/gc.rs`,
`src/runtime/vm/gc.rs`, `src/runtime/vm/gc/enabled/copying.rs`).

| knob | what it does | useful here? |
| --- | --- | --- |
| `Config::collector(Collector)` | `Auto` (= `Copying` today), `Copying`, `DeferredReferenceCounting`, `Null` | measured below: DRC is 80× slower on the decoder, null commits 2 GB |
| `Config::gc_heap_initial_size(bytes)` | the store's first heap size; the heap still grows past it on demand | **yes, the only sizing lever** |
| `Config::gc_heap_reservation`, `_guard_size`, `_reservation_for_growth`, `_may_move` | virtual-memory layout: how far the heap can grow in place | no, they say nothing about when it grows |
| `Store::gc(None)` | collect now | no, it only collects |
| `Store::gc(Some(&GcHeapOutOfMemory))` | collect, then grow if the named allocation still does not fit | not usable: `GcHeapOutOfMemory::new` is `pub(crate)`, so a host can only pass one it received from a failed allocation |
| `Store::gc_heap_capacity()`, `Caller::gc_heap_capacity()` | current heap size in bytes | not on `StoreContext`/`StoreContextMut`, so not reachable from an epoch callback (a `Caller` exists only inside a host import) |
| `ResourceLimiter::memory_growing` | consulted when the GC heap's memory grows | veto only; it cannot start or enlarge a growth |
| `Config::total_gc_heaps` | pooling-allocator slot count | no |
| collection statistics | **none public**. The post-collection live size (`GcStore::last_post_gc_allocated_bytes`) is crate-private and appears only in `log::trace!` output | the stats counter (`$VL_GC_STATS`) already scrapes that log |
| a growth policy, a GC callback, or a "grow when survivors exceed X%" knob | **none** | — |

**The growth rule itself** (`retry_after_gc_async` and `should_collect_first`): when an allocation
fails, wasmtime collects first unless `last_live + bytes_needed >= capacity / 2`. That collection
never grows the heap. Growth comes only if the retried allocation still fails. `capacity` is the WHOLE
heap (`heap_slice().len()`), while the copying collector allocates in one half of it, so the
grow-first branch is reached only when the live set nearly fills a semispace. In practice the heap
grows only when a collection frees less than the pending allocation. A live set at any fraction below
that is re-copied at every collection for the rest of the run. That is the
upstream bug, and the reason no host-side sizing can be adaptive without a hook wasmtime does not have.

## 2 · Options, measured

Box: 24 cores, WSL2, load 3–17. `/usr/bin/time` user CPU, wall and max RSS; collections from
`$VL_GC_STATS=1`. Rows were interleaved within each round and the figures are medians of 3–6 rounds.
Every run printed the benchmark's expected output line.

**plumb `decode-bench` (6,964,856 instructions per pass; a copy under scratch, run as a prebuilt
`.wasm`):**

| initial heap | 1 pass: CPU / wall | 3 passes: CPU | collections (1 / 3 passes) | max RSS |
| --- | --- | --- | --- | --- |
| 0 (before #3022; one run, cold module cache) | 4.12 / 3.67 | — | 943 / — | 206 MB |
| 64 MiB (before this change) | 0.86 / 0.85 | 2.60 | 89 / 269 | 117 MB |
| 128 MiB | 0.74 / 0.75 | 2.16 | 40 / 122 | 183 MB |
| 192 MiB | 0.69 / 0.73 | 2.02 | 26 / 79 | 248 MB |
| **256 MiB (chosen)** | **0.68 / 0.73** | **1.92** | **19 / 58** | **314 MB** |
| 384 MiB | — | 1.93 | — / 38 | 444 MB |
| 512 MiB | 1.45 (one run) | 1.93 | 9 / 28 | 576 MB |
| DRC collector (`VL_GC=refcount`) | 121 / 126 | — | — | 261 MB |
| null collector (`VL_GC=none`) | 1.79 / 2.30 | — | 0 | 2,037 MB |

CPU stops falling at 256 MiB: 1 pass −21% CPU and −14% wall against 64 MiB, 3 passes −26% CPU.
The peak live set is 5.6 MB throughout.

**Other programs** (`bench/collections/live-set-churn` is the #3040 guard bench; `tiny` is the same
program with a 1,000-struct live set and 20 M allocations; `mid` allocates 2 M; `hello` prints once):

| program | 64 MiB: CPU / wall / RSS / collections | 128 MiB | 256 MiB |
| --- | --- | --- | --- |
| live-set-churn (50 k live, 75 M allocations) | 0.32 / 0.32 / 73 MB / 75 | 0.29 / 0.31 / 139 MB / 36 | 0.26 / 0.33 / 270 MB / 18 |
| tiny (1 k live, 20 M allocations) | 0.07 / 0.08 / 73 MB / 19 | 0.06 / 0.09 / 139 MB / 9 | 0.06 / 0.12–0.14 / 270 MB / 4 |
| mid (2 M allocations) | 0.00 / 0.02 / 70 MB / 1 | 0.00 / 0.02 / 70 MB / 0 | 0.00 / 0.02 / 70 MB / 0 |
| hello | 0.00 / 0.00 / 7.6 MB / 0 | same | same |
| `vl run --batch`, 40 small + 8 tiny-shaped cases | 0.75 / 0.87 / 94 MB | — | 0.75 / 1.26 / 291 MB |

The price of a larger heap is the memory a program touches, never its live set. A program that
allocates less than the heap in total pays nothing (`mid`, `hello`). One that allocates more commits
the whole heap and pays the page faults on it: about 40 ms of system time for 256 MiB, which is +50% wall
on `tiny` and +45% on the batch, where every heavy case faults a fresh store's heap.

**Under a memory cap.** A cgroup counts committed memory, so the same program is killed where it
used to run. `tiny` under `systemd-run --scope -p MemoryMax=200M -p MemorySwapMax=0`, and again at
`256M`: rc 137 (OOM-killed) at `VL_GC_HEAP=256M`, `sum 2052959872` at `64M`. The remedy is
`VL_GC_HEAP=64M`, which `vl help run` names. Follow-up, not built: cap the default at a fraction of
the cgroup limit (`/sys/fs/cgroup/memory.max`) when one is set.

**`vl test`** (12 files that each allocate 5 M structs, one worker per core): 134–135 MB before and
after, because the test engine's 8 MiB is unchanged. `VL_GC_HEAP=64M` on the same run gives 823 MB,
which is why the per-worker size stays small.

**Adaptive growth (prototype, not landed).** With no public hook, the only way a host can grow the
heap mid-run is a periodic callback that holds the store: epoch interruption with a ticker thread,
the post-collection live size scraped from wasmtime's trace log, and a host-side "balloon" allocation
sized so wasmtime's heuristic takes its grow-first branch (a request larger than the semispace makes
it grow without filling the balloon). It worked mechanically. The collection count fell to 40 on the
3-pass decode. But epoch interruption alone costs **+11% CPU at 64 MiB (2.83 vs 2.55, 3 rounds) and +16% at
256 MiB (2.35 vs 2.02, one run)**, since the decoder's hot path is small functions and every entry and loop
header gains a check. The prototype with growth at 6% survivors ran at 3.9–4.0 s, slower than a
plain 64 MiB heap (the part of that beyond the epoch tax was not chased). The prototype's diff is not
in the tree. It also rests on the text of a trace message and on the process-global logger. It
was rejected.

## 3 · The policy

| path | initial heap | why |
| --- | --- | --- |
| `vl run <file>` (source or prebuilt `.wasm`) | 256 MiB on wasmtime 49 (§4: **16 MiB** on 52) | one store per process; the knee of the decode curve, and a program that allocates less pays nothing |
| `vl run --batch` | 64 MiB (unchanged) | a fresh store per case, so each heavy case faults its own heap: +45% wall at 256 MiB |
| `vl test` | 8 MiB per worker (unchanged) | one store per worker times one worker per core |
| any of them, under `$VL_GC_HEAP` | the value given | `64M` for a memory-capped container or a memory-tight run, `1G` for a bigger live set; bytes or a `K`/`M`/`G` suffix, at most 4G, and a bad or non-UTF-8 value is a hard error |

The heap size is part of the engine's compatibility hash, so `vl run` and `vl test` keep separate
compiled-module cache entries (as they did at 64 MiB/8 MiB). A `$VL_GC_HEAP` override gets its own
entry too, compiled once.

**Guarded by** `tests/vl-opt/gc_heap_shape.test.vl` (§4 gives its bounds).

## 4 · wasmtime 52: the heap grows with its live set

wasmtime 52 (`=52.0.0-rc.1`) grows first whenever the last collection's survivors plus the pending
request reach half of what the heap can allocate (`should_collect_first`, `store/gc.rs`). A live set
no longer pins the heap at a semispace it nearly fills. That makes the large first heap unnecessary,
and also the seed's host-side headroom policy, which grew past 75% with an epoch tick and a balloon
array; both are deleted. The seed keeps the epoch clock for `--case-timeout` and the profiler.
`$VL_GC_PEAK_FUEL`, which forced a collection from the same callback, is deleted too: wasmtime 52's
epoch callback gets a read-only `StoreHookState`, so the L2 row's peak live set is now the largest
the heap's own collections leave.

Measured on a 4-core cloud box, medians of 5 runs, user+sys CPU, collections from `$VL_GC_STATS=1`.

The WAT repro (`wasmtime-copying-heap-growth-issue.md`, stock CLI 52.0.0-rc.1; 49's figures are that
page's):

| `gc-heap-initial-size` | 49: collections / CPU | 52: collections / CPU / max RSS |
| --- | --- | --- |
| 0 | 337 / 1.14 s | 71 / 0.34 s / 53 MB |
| 16 MiB | 321 / 1.09 s | 63 / 0.34 s / 52 MB |
| 64 MiB | 23 / 0.13 s | 23 / 0.24 s / 86 MB |
| 256 MiB | 5 / 0.10 s | 5 / 0.14 s / 282 MB |

`vl run` on wasmtime 52, by first heap (CPU s / max RSS; collections):

| program | 0 | 16 MiB | 32 MiB | 64 MiB | 256 MiB |
| --- | --- | --- | --- | --- | --- |
| tiny (1 k live, 20 M allocations) | 0.29 / 9 MB; 6,946 | **0.22 / 25 MB; 76** | 0.25 / 78 MB; 38 | 0.27 / 73 MB; 19 | 0.32 / 265 MB; 4 |
| gc_heap_shape's fixture (400 k live, 12 M) | 0.36 / 72 MB; 30 | **0.34 / 73 MB; 22** | 0.38 / 110 MB; 22 | 0.35 / 73 MB; 20 | 0.34 / 302 MB; 3 |
| the same at 2 M live, 60 M | 1.74 / 558 MB; 23 | **1.67 / 521 MB; 15** | 1.65 / 521 MB; 13 | 1.68 / 521 MB; 13 | 1.70 / 521 MB; 11 |

16 MiB is the knee: no larger first heap saves CPU, and below it a small live set collects thousands
of times. Against the shipped default (49 at 256 MiB): the 400 k fixture 0.32 → 0.34 s at 300 → 73 MB;
the 2 M fixture 2.80 → 1.67 s (31 → 15 collections); D7660's 2,000,000 retained strings 22 → 10
collections and 2.57 → 0.72 s, and at 4,000,000 46 → 12 and 7.4 → 1.2 s; `bench/algorithms/binarytrees`
53 → 27 collections and 8.2 → 6.5 s, but its peak RSS doubles, 0.57 → 1.10 GB, because the heap now
grows at half full; `bench/arrays/push-growth` 0.92 → 0.81 s at 310 → 115 MB.

The seed, warm cache, same seed:

| run | 49 (headroom policy on): collections / CPU | 52: collections / CPU | peak RSS |
| --- | --- | --- | --- |
| `vl check compiler/entry.vl` | 20 / 46.3 s | 12 / 36.9 s | 4.25 GB both |
| `vl build compiler/entry.vl` (256 MiB) | 31 / 69.0 s | 27 / 59.4 s | 4.27 GB both |
| L2 self-compile (`self-compile-gc.sh`, `VL_FUEL=1`) | 23 / 62.0 s | 21 / 60.3 s | 4.27 GB both |

L2 fuel is 133,542,325,630 on both, and the L2 module is byte-identical.

`tests/vl-opt/gc_heap_shape.test.vl` bounds the default at 60 collections on its fixture (22 today; a
heap that stops growing with its live set gives about 200) and requires `VL_GC_HEAP=256M` to collect
at most a third as often (3).
