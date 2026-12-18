# Draft, not sent: the copying collector never returns idle semispace pages

Target: bytecodealliance/wasmtime, `crates/wasmtime/src/runtime/vm/gc/enabled/copying.rs`
(52.0.0-rc.1). The owner decides whether it is filed.

**Observation.** A compile under `Collector::Copying` (first heap 256 MiB) allocates about 530 MB
with a live set of about 95 MB. Peak RSS is 543 MB, of which 483 MB is the one GC-heap mapping
(`/proc/PID/smaps`); the rest is compiled code and the binary. After each collection the old
semispace holds only garbage, but its pages stay resident until the next flip reuses them.

**Proposal.** After `flip()` finishes a collection, `madvise(MADV_DONTNEED)` (or the platform's
decommit) the idle space's pages, so RSS tracks the live set plus the active space. A knob would
let an embedder choose, since a flip then pays page faults on the next fill.

**Cost to measure.** Page-fault time on the next flip against the RSS saved.

**Why not host-side.** The host sees only the "End copying collection" trace line, with no
addresses, and cannot tell which half is idle.

**Evidence: the growth factor is not the lever.** A fixed first heap (growth never fires) emulates a
growth factor k on one 72k-line compile (`vl check`):

| First heap | RSS | Collections | Time |
|---|---|---|---|
| 384 MiB (k=2) | 457 MB | 3 | 1.66–1.74 s |
| 576 MiB (k=3) | 653 MB | 2 | 1.59–1.64 s |
| 768 MiB (k=4) | 665 MB | 1 | 1.66–1.77 s |
| 256 MiB, doubling (today) | 554 MB | 3 | 1.55–1.67 s |

A larger k only raises RSS at the same time; the floor is about 100 MB below today, so only
returning idle pages lowers RSS further.

**Second ask: `check_tunables` and the first heap size.** `check_tunables`
(`engine/serialization.rs:451`) refuses to load a serialized module whose `gc_heap_initial_size`
differs from the engine's, though `gc_heap_reservation_for_growth` is already skipped (line 343) and
`store/gc.rs` reads the initial size only when a store is created. The size changes no compiled
code. Cost to an embedder that sizes the first heap per workload: one full recompile of its module
per size (13.6 s and 1.2 GB for a 41 MB seed, against 1.5 s once cached). Treating the field like
`gc_heap_reservation_for_growth` removes it.

**Third observation: one loop, two placements, 1.45 s against 1.0 s.** `wasmtime-loop-inline.wat`
and `wasmtime-loop-callee.wat` (WasmGC, imports `imports.__print_i64__(i64)`, runs its work in a
start function, prints 511440083968) differ only in where the loop lives: in the function that
builds the arrays (with two explicit length checks, inline) or in a callee `$k(n r xs zs s i)`
taking the arrays as `(ref $arr)` params (without the checks). Median of 3 on wasmtime
52.0.0-rc.1 (default `-O`, copying collector): inline 1.00-1.04 s, callee 1.45-1.49 s. Nullable
params, copies into locals, and `struct.get` inside the callee leave the callee at about 1.5 s;
padding functions to move layout changes nothing. A smaller module that keeps only the loop and
runs it inline or as a callee 1000 times ran both placements at 3.2 s, so the extra ingredient
is not yet isolated. Native code not examined.
