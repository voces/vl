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
