# #14223 crash reports without today's core, at 6b9f2099d
Opus 5.6, 2026-12-27. **Not yet: ci-cost (2) fails, +2.75% fuel on the compiler building itself.** Nothing wrong in what it does.
- 732 comparisons with batch 39's build of today's core (plain and with VL_NO_HOST_IMPORTS=1): messages and bytes equal. mk3.py and mk4.py reach the refused-instance trap, alone, with `as!`, with a reasoned trap and with `print`.
- Cause, by fixed-compiler fuel (fuel.sh, G): master 181.49; PR 186.48; only the claims part 181.51; only the trap part 186.02; function moved to emit_sections.vl 185.99; trap_flush.vl's old imports back 186.47; no callback parameter 181.51.
- Repair: no-callback.diff. `trapFlushAssign` takes a boolean, and emit_sections.vl asks `… || trapReasonSeen() || refusedTraps()`.

## 0736f85c22: OK to merge
Read, not built. The function-typed parameter is gone. `instTraps()` is now also asked where a trap with a reason was noted: `trapReasonReserve` sets the flag and both demands together, and `hostDemand` keeps the first, so only a walk over the functions is added. The rest of the PR is unchanged.
