## `std:atomic` (2026-11-23, #9677)

- **A module of its own, not more of `std:buffer`.** `std:buffer`'s header is at its 10-line
  budget with the allocator's contract, and an atomic op is a different promise from a plain
  load (ordering, blocking). A separate import also makes every file that coordinates workers
  say so at its top. `std:atomic` imports `Buf` and does not re-export it: every caller already
  imports `std:buffer` for `Buffer`.
- **Every export range-checks, unlike `loadI32`.** A stray atomic is a write into another
  worker's protocol word that nothing traps; the check is one compare beside an atomic op.
  Alignment is left to the engine, which traps a misaligned atomic address itself
  (`tests/cases/atomics/unaligned-traps.vl`).
- **No timeout, no fence, no i64 or narrow widths**: aillu's barrier and job counter (#9677) and
  plumb's queued ask need none. `atomicWaitI32` passes `-1` (no timeout), so the engine's
  third answer, 2 "timed out", cannot occur and the result is `"woken" | "not-equal"`.
- **`atomicNotify` traps on a negative count** rather than reading it as unsigned (`-1` would
  wake 2^32 − 1); its doc comment tells a caller who means every waiter to pass `2147483647`.
- **`"woken"` is a deliberate rename of JS `Atomics.wait`'s `"ok"`** (`"not-equal"` is kept):
  `"ok"` reads as a success flag beside the `T | E` model. A timeout form would be a new export
  (`atomicWaitI32For(self, off, expected, timeoutNs: i64)`) adding `"timed-out"`.
- **Admitted under D2's consumer-in-the-tree clause**: the `tests/fixtures/shared-bands/`
  fixtures and the guide, on aillu's #9677 and plumb's queued ask. xor is left out for want of one.
- The wrappers lower to the existing `__atomic_*__` intrinsics (`check_intrinsics.vl`
  `atomicTableBuild`); no compiler change. Pinned by `tests/cases/std/atomic-*.vl` and
  `tests/node/shared_memory_bands.ts`; the multi-instance facts it relies on are measured in
  `docs/guide/workers.md`.
