## `std:hash` (2026-12-03, #11297)

* **Admission**: owner issue #11297, under `std-design.md` D2's "what the language story needs to
  be complete without third parties" clause. No tree consumer switches to it in the first PR: the
  scripts' `fnvFeed` folds must equal the Rust host's `vl std --hash` FNV-1a, which `xxh64` is not.
* **`digest` does not consume the state** (Go's `hash.Hash.Sum` shape) rather than a `finish`, so
  there is no use-after-finish trap and no order dependence for the rubric to flag.
* **`xxh64` is XXH64, seed 0**, and its name says so (coordinator ruling, 2026-12-03: a
  generic `hash64` would promise an algorithm that could be swapped): specified, published
  vectors, one 64-bit multiply per 8 input bytes in the main loop. Not FNV-1a (byte at a time) and not wyhash (needs a 128-bit product).
  It returns `i64`, not the ruled-but-unbuilt `u64`, like `std:bytes`'s `i32le`; with no
  deprecation path that type is permanent, hence the `remU` line in its doc.
* **`hmacSha256` is key-first**: a method call `k.hmacSha256(m)` is refused because the first
  parameter is not `self`, so the swapped reading cannot be spelled as UFCS.
* **`constantTimeEquals`**: no data-dependent branch in the loop (checked in the disassembly);
  a length mismatch answers early, as Go's `subtle.ConstantTimeCompare` does.
