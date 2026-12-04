# The emitter's module-scope state — where each piece is reset, and what is not

**Re-derive before quoting: `vl run scripts/emitter-state-audit.vl`.** Every number below
is the output of its Python predecessor on 2026-09-04. The NEVER count is 0 and `-- --check`
holds it there: any new never-cleared mutable fails it. A hand-written audit table goes stale in ONE
direction — a variable that gains a reset keeps reading as a hazard, and one that LOSES a
reset keeps reading as safe, which is the direction that ships bugs.

## The hazard, in one sentence

The compiler is a wasm module, and its module-scope `let`s live as long as the
`WebAssembly.Instance` does — not as long as one compile. **`vl` compiles once per process,
so the CLI can never see a leak.** Two drivers compile MANY programs through ONE instance:

* the `tests/cases_wasm_*_test.ts` shards (one `tests/cases_wasm_test.ts` before #2451 split it
  into four) — one instance per shard over its share of the ~2,500 corpus cases.
* the LSP server — `lsp/src/wasmCheckerNode.ts`, "one instance is reused across keystrokes",
  and `checker.compile()` (the playground's Run path) hands back the emitted bytes.

Three defects have now come out of this: **D1003** (stale `ufcsAlias` rows, reached the LSP),
**D986** (`ba8Used`/`fa32Used`/`fa64Used`/`ia64Used` reset nowhere — a V8-only invalid
module), and **D1006/D1007** (below, found by the harness written for D986).

The standing instrument is `tests/vl_instance_state_leak_test.ts`: compile P on a shared
instance and require byte-identity with P on a fresh one. **Nothing here is settled by
reading; it is settled by a witness**, and this document only says where to look.

## Where the 532 mutables are cleared

`let` / `export let` at column 0 in `emit_*.vl` + `wasmEmit.vl`, classified by the enclosing
function of the assignments that write the declaration's own initial value back:

| where | count | when it runs | what it protects |
|---|---|---|---|
| `emitProgram` prologue (+ the `*Reset` helpers it calls) | 162 | once per compile, ahead of every pass | clean before anything reads it — the safe home |
| a `runEmitPass` row (`collectU`/`collectS`/`collectA`/`scanPrintUse`/…) | 153 | once per compile, but AFTER earlier rows | stale for anything an EARLIER pass reads |
| a frame builder (`emitFuncCode` / `emitStartFnCode`, each with the helpers its own module splits it into) | 54 | once per FUNCTION | stale across programs unless BOTH builders write it |
| some inner helper | 68 | wherever that helper runs | case by case |
| nowhere | 95 | — | safe only if rewritten unconditionally each compile |

**The pass-table rows are not equivalent to the prologue and the difference is real.**
`collectA` clears `aUsed`, `lUsed`, `raUsed`, `rlUsed`, `mUsed`, `mI32Used`, `slUsed` and
`fa64Used`; it is pass row 3, so anything `collectTyParams`/`collectU`/`collectS` reads sees
the PREVIOUS program's value. D986's four flags could not be fixed there at all — `ba8Used`
is set by `scanPrintUse`, which runs long after `collectA` — which is why #2218 put them in
the prologue instead.

## THE TWO FRAME BUILDERS MUST AGREE — two flags where they do not

`emitFuncCode` decides a declared function's scratch frame; `emitStartFnCode` is its
analogue for the START function (top-level statements plus the global initializers that run
there). Each stands for itself plus the helpers its own module splits it into —
`buildLocals`/`dupScanRun` on one side, `startFnDetectFrames` and three others on the other.
Both sides read the same 25 `fnUses*` flags and both must write all 25, because a flag one
writes and the other does not survives — into the rest of this compile, and into the next
program on the same instance.

Twenty-three of twenty-five agree. Two do not:

| flag | `emitFuncCode` | `emitStartFnCode` | witness |
|---|---|---|---|
| `fnUsesU8Push` | yes (lines 782 **and 783**) | **NO** | **D1006**, closed 2026-11-09: `emitStateReset` clears it per compile |
| `fnUsesMapVals` | yes (lines 804 **and 805**) | **NO** | **D1007**, closed 2026-11-09: `emitStateReset` clears it per compile |

**The duplicated line is the tell.** `fnUsesU8Push = false` and `fnUsesMapVals = false` each
appear TWICE IN A ROW inside `emitFuncCode`. The second copy was written for the other
builder and landed in the same one; the flag then has two writers where it needs one in each
place. Nothing reads a duplicated assignment as wrong, and no gate could see the result
because the CLI compiles once.

`fnUsesUnionSink`/`fnUsesUnionLetSink` were the other two rows here and are no longer
asymmetric: `emitStartFnCode` clears both before `fbBeginFunc`, on the grounds that the start
function is void and its bindings take neither sink.

**The anchors are walked, not named.** A pinned name went stale once already — D1595 moved
fifteen resets into `startFnDetectFrames` and the script, still naming the function it had
left, reported 19 asymmetries where 2 were real. `FRAME_ROOTS` now names the two builders and
the callee walk finds their helpers; `tests/vl-instruments/emitter_state_audit.test.vl` reds if
fewer than two roots are named or the survivor set stops being the open rows, and the audit
exits 2 on a root declared nowhere.

## The 95 that are cleared nowhere

Most are safe by UNCONDITIONAL REWRITE, and the script cannot tell that from a guarded one —
so read this as a list of questions, not a defect list. Two shapes worth separating:

**Safe by rewrite.** `aTypeIdx`, `lTypeIdx`, `raTypeIdx`, `rlTypeIdx`, `sTypeIdx`,
`sBackIdx`, `mkArrIdx`, `mkListIdx`, `mStructIdx`, `mStructI32Idx`, `fa64TypeIdx`,
`fl64TypeIdx`, `ia64TypeIdx`, `il64TypeIdx`, `fa32TypeIdx`, `fl32TypeIdx`, `ba8TypeIdx`,
`bl8TypeIdx`, `uBoxIdx`, `vbI32Idx`, `vbI64Idx`, `vbF32Idx`, `vbF64Idx` — every one is
assigned in both arms of an `if <flag>` in `collectA`/`collectU`, so it is fresh per compile
**as long as the flag is**. That conditional is precisely D986's mechanism: the index was
per-compile, the flag was not, and the pair disagreed.

**Frame bases**, likewise: `pushScratchBase`, `refPushScratchBase`, `f64PushScratchBase`,
`i64PushScratchBase`, `f32PushScratchBase`, `u8PushScratchBase`, `strPushScratchBase`,
`strScratchBase`, `mapScratchBase`, `mapKeysBase`, `mapValsBase`,
`mfScratchBase`, `arrNewScratchBase`, `cloEqScratchBase`, `leqIScratchBase`,
`leqSScratchBase`, `unionSinkBase`, `unionAsSlot`, `variantReboxSlot`, `coalesceCallSlot`,
`coalesceCallStrSlot`, `coalesceCallBoolSlot`, `callRefSlot`, `atomStageSlot`,
`listIdxScratchBase`, `fnMvBase`, `mvValsOutBase`, `fbScratchCur`, `numCastF64Slot`,
`numCastF32Slot`, `numCastI64Slot` — all assigned unconditionally in `fbBeginFunc`, and
each guarded reservation is `if <fnUses*> { fbReserve(n) }`. Same pairing, same conclusion: **the frame bases are only as per-compile as
the `fnUses*` flags are**, which is what makes the asymmetry table above the thing to keep
right.

The remainder: `capFrame`, `cmSlot`, `eqStashL`/`eqStashR`, `gStrInfLet`,
`emitRootIx`, `cloStructIdx`, `cloSigBase`, `gMemLogIdx`, `monoProgStmts`,
`narrowStripNullOnly`, `narrowBareIdentOnly`, `pendingNulClosure`,
`pendingNulList`, `pendingRawNullRead`, `gDivRemNonzero`, `repShadowOn`, `rtWalkN`,
`fnUsesUnionAs`, `fnUsesNumCast`, `gckDepth`, `mvShapeNest`, `monoInstIsFirst`, `saFnIx`,
`unABMode`. `emitRootIx` is assigned in the prologue with a value, not cleared.
The lazy scratch rows (`scratchSlot`, `compiler/emit_union_casts.vl`) are minted on first
use in the function being emitted and reset by `fbBeginFunc`, so they hold no program fact:
the union-`as` box, the numeric `as` stashes, the `fromCodePoints` spill, the integer
`min`/`max` stash, the call-ref slot, the multi-value map frames, the i32- and i64-keyed map
frames and the `.map`/`.filter` callback slot.
A memo key made by `memoKeyNew` (`compiler/memo.vl`) is registered, and `memoCompileReset`,
the first call in `emitProgram`, clears every key and restarts the pass and registry
counters, so the rep element and slot-cache memos, the variant sig and tag keys and the
type-registry generation start each compile unread. A stamp generation made by `memoGenNew`
(`msGen`, `fnPosEpoch`, `lrGen`, `rsQueryGen`) is registered the same way, and the reset
ADVANCES it rather than restarting it: a generation sent back to its start would read an
earlier compile's stamps as current. Run
`vl run scripts/emitter-state-audit.vl -- --names` for the per-name clear sites.

## How to settle a row here

1. Write the two-program witness: `P` then `Q` on one instance, `Q` alone on a fresh one.
   `tests/vl_instance_state_leak_test.ts`'s `compile()` is 15 lines and does exactly that.
2. If they differ, the leak is real whether or not the module is still VALID. Both D1006 and
   D1007 emit valid wasm with dead locals — the bytes are wrong, not the behaviour, and that
   is still a leak by the invariant the harness pins.
3. Minimise by line removal, keeping a line removed only while the DIVERGENCE holds. D1006
   fell out of `arrays/u8-packed-list.vl` to three lines in under a minute.
4. Grade the fix on the harness, not on `vl run`: the CLI is structurally blind here.
