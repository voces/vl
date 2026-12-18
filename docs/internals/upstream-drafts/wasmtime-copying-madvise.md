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

**Third observation: a loop in a callee runs slower than the same loop inline.** A WasmGC kernel
(two `array.get` over struct-held arrays, xor, i64 add) takes 0.93 s when its loop sits in the
function that builds the arrays and 1.5 s when the identical loop sits in a callee, whatever the
parameter types (`(ref $arr)`, `(ref null $arr)`, locals copies, `struct.get` inside the callee).
The instruction sequence is the same in both; padding functions to move layout changes nothing.
Not yet reduced to native code.
