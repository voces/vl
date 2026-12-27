# #14231: smaller GC objects and a faster copy loop in the host's wasmtime (head 1829dbe9, fork pin 108b0d80)

Second review, 2026-12-27 02:15Z, Fable 5.2. I read both fork commits as cargo checked them out (7012310, the header; 108b0d8, the loop), built the host from the PR and ran it against the current host. Programs: tools/late-reviews/14231/.

**Verdict: OK to merge. Nothing found.**

## The 12-byte header and the 8-byte alignment (7012310)

- The change is four constants: `VMGcHeader` at `align(4)`, `HEADER_SIZE` 12, `ALIGN` 8, and the three layout functions no longer assert `layout.align <= ALIGN`. Every other place takes them by name: the collector's allocation, bump pointer and capacity rounding (`copying.rs`), the compiled inline allocation (`func_environ/gc/copying.rs:aligned_size`), the forwarding reference (`FORWARDING_REF_OFFSET = HEADER_SIZE`, `MIN_OBJECT_SIZE` 16, so an empty struct still has room for it), the array length at offset 12 with elements from 16. I found no literal 16 or mask left.
- Elements of 8 bytes start at offset 16 of an object at a multiple of 8, so they stay aligned. A `v128` may sit at 8 mod 16. That is sound because compiled reads and writes of GC objects use `gc_memflags`, which is `MemFlagsData::new()` with a trap code and never `aligned` (only loads from the vmctx and a stack slot use `trusted()`).
- The externref object is 20 bytes by its struct and 24 as allocated; exception objects round to 8 the same way.
- An older cache: `CRANELIFT_PATCH` moves to `+vl3` and is the module version string. With one cache folder shared, the current host and the new one ran the same programs in turn, each with right answers.

## The copy loop (108b0d8, `drain_inline`)

- Every read and write of the heap goes through `read`/`write`, which check `index > len - 4`; `len >= 4` is asserted. The two raw copies are guarded: the child must lie in the idle space with its whole size, the size must be at least 16, a multiple of 8 and fit before the active space's end, so source and destination are in bounds and in different halves.
- A forwarded child: its header is read checked, then the forwarding reference at +12 is read checked and stored into the slot. It is not used as an index in the loop.
- An array's length is checked against the heap's end before the slots are walked. If `object + 16` could pass `len` the subtraction would wrap, but each slot read is checked on its own, so the worst case is the "corrupt gc heap" error, not a stray access.
- It does what the slow path does: slots at `HEADER_SIZE + 4 * index` for a struct's bitmap, from `HEADER_SIZE + 4` for an array of references, i31 and null skipped, an externref child handed to `forward` with the bump pointer synced before and after (so it joins the active list), anything with out-of-line trace info left to `scan`. The budget is lifted before a collection starts, so the active space's end it checks against is the real one.
- One thing it is stricter about: a child outside the idle space is an error here, where the slow path only has a debug assertion.

## Runs, new host against the current one

- The compiler built by the new host (`compiler/entry_tooling.vl` at master ad2b378e, with the memory budget) is byte for byte the one the current host builds: 10,059,679 bytes.
- 932 repo programs (all of simd, every third of arrays, lists, maps, strings, sets, structs, closures) with `VL_GC_HEAP=64K` and the tracing collector on today's core, and 886 on the new core: every answer the same.
- stress1.vl (lists of records with `v128`, `i64`, `f64` fields, lists of `v128`, rows of `f64`, `i64` lists of 70,000 elements, 80,000 short-lived nodes) and stress2.vl (maps of `f64` lists, a set of `i64`, strings) at heaps of 64K, 256K, 1M and the default; big.vl (lists of 3 million `i64` and `f64`, 12 million bytes, 400,000 `v128`) at 64K and 16M: the same answers on both hosts, and with `VL_GC` tracing, refcount and none.

Not run by me: wasmtime's own suites and `gc_zeal` (the author's), and hosts other than x86-64 Linux.
