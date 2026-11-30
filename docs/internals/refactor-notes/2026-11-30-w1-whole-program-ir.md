# W1: build every unit's IR, then lower all (review item 6)

**Status: design, for the coordinator's ruling. No code until it rules.** Lane 1 of
`soundness-architecture-review-2026-11-30.md` §5.1; item 6 of `compiler-review-2026-11-29.md` §5.2.
It is the precondition for FNREP (lane 2) and for item 7 (DFE, SCC inlining, effect summaries,
LVN, LICM). Measurements are on master `b38069286` (with D17944 and D17988), on the self-compile
(`vl build compiler/entry.vl`) and the 1,477 derived cells of `scripts/silent-sweep/distilled/cells/`.

## 1. Today

The claim is interleaved with legacy's emission, one unit at a time, in emission order:

| unit | seam | where it is written | when |
|---|---|---|---|
| function | `irClaimFn` (ir_build.vl) | code section | `emitFuncCode`, in `fnStmts` order |
| start / init body | `irClaimStart` | code section | after the functions it calls |
| closure thunk | `irClaimThunk` | code section | `emitCloThunkCode`, after the bodies: the set is collected from what the bodies referenced (`collectCloThunks`) |
| structural `==` helper | `irClaimEqHelp` | code section | `eqHelpFnCode`, after the bodies: a row of `gTailFnRows`, which lowering demands |
| constant global cell | `irClaimConstCell` | global section | before any code |

For a function, `emitFuncCode` first sets up per-function state, then calls the claim. That state is:
- the instance type frame (`nodeTyInstEnter`) and the env cache (`envCacheOpen`);
- the declared locals (`buildLocals`);
- the scratch flags (`fnDetectScratch`) and the union-sink predictions;
- the frame cursor (`fbBeginFunc`).

`claimFn` then does all of the following in one call:
1. Build the IR.
2. Decline if the build minted a synthetic global (`claimBuildMinted`).
3. Run the per-function passes: inline, memory fold, record SROA, DCE, BCE.
4. Verify.
5. Lower, writing the code entry, or fall back to legacy.

Every function and type index is fixed before the code section is written.

An optimised build does have a whole-program view: compile 1 gathers facts and compile 2 is held
to them (`irFacts*`, driver.vl `compileTwice`, opt-in under `$VL_IR_FACTS_TWICE`). It exists only
because one compile cannot see a later unit's IR.

## 2. Phases after W1

1. **Prepare** (unchanged): check, elaboration, mono, the index pre-pass.
2. **Build all.** For every function, start/init body and const cell, in today's order:
   - enter its build context (instance frame, env cache);
   - build it;
   - keep the `IrFn`.
   Lowering-only state (scratch flags, frame cursor, union-sink predictions) is not touched. A synthetic global the build mints is minted here, before any section is written.
   Thunks and tail helpers (`==`, map set, tail helpers) are demanded while bodies lower, so until their demand is moved into phase 2 they are built at phase 6, after the bodies, as today. Moving that demand is a step of its own, and DFE (item 7) needs it, since DFE must know every unit.
3. **Optimize.** First today's per-function passes, unchanged. Then, as item 7 lands, the whole-program passes over all kept units: DFE from exports and start, the SCC-order inliner, and effect summaries bottom-up. FNREP's `ir_fnrep` runs here (lane 2).
4. **Verify.** Run on every unit after phase 3, so the verifier sees the IR that is lowered, including what whole-program passes did. It can also check cross-unit facts for the first time, for example that a call's `irSigParams`/`irSigRet` agree with the callee's kept `irParams`/`irRetRep`.
5. **Assign indices** (W1c). Final function order and the index map are assigned after phase 3. The type section is written after this point.
6. **Lower all**, in index order. Per unit: set the lowering-only state, then `irLowerClaim`. A unit that falls back is lowered by legacy at its slot, as today.

## 3. Staging: three PRs, each identical output

| step | what | proof |
|---|---|---|
| **W1a, shadow** | Phase 2 runs before emission and keeps every unit's IR. The in-loop build still runs, and at each claim its IR is compared with the kept one: node count plus a structural hash, the way `factsAgree` compares the two compiles today. Lowering still reads the in-loop IR. | 0 disagreements on the self-compile, the corpus and the distilled cells; byte-identical output; peak heap and fuel reported. Each disagreement is a build that reads state an earlier unit's emission set (a claim-order dependence), and is fixed at the shared fact, not at the reader. |
| **W1b, flip** | Lowering consumes the kept IR and the in-loop build is deleted. The `claimBuildMinted` decline is deleted, since minting now happens before any section. After phase 3, a unit drops the tables only the builder and the passes read (§4). Per-function AST-side scratch is freed as each unit's build completes. | byte-identical output; `regress.vl` 0 runs→not-runs; self-compile peak live within §4's budget; fuel within the +1% per-PR tier |
| **W1c, indices after optimization** | The lowering writes calls through a unit→index map filled at phase 5, not through the pre-pass's indices. With no unit removed, the map is today's order. | byte-identical output; then item 7's DFE is the first step allowed to remove a unit |

`compileTwice` and the `irFacts*` state are deleted after W1b. Their one reader, the order-free
inliner's facts, reads the kept IR instead.

## 4. Memory, measured before any change

All runs are warm: the compiler's compiled form was cached. A cold run adds about 25 s of wasmtime
compilation, which is not the compile. Runs use the default GC grow policy, `VL_GC_STATS=1`, and
`VL_COMPILE_CACHE=0`.

| self-compile, compiler | peak live after a collection | live at end | user CPU | peak RSS | guest fuel |
|---|--:|--:|--:|--:|--:|
| master (today) | 1,254.8 MiB | 1,250.6 MiB | 35.9–37.1 s | 4,163 MiB | 110,522,580,866 |
| every unit's whole `IrFn` kept | 1,701.9 MiB (**+447**, +36%) | 1,738.1 MiB | 39.9–40.7 s (+11%) | 4,164 MiB | +0.0005% |
| only `irNodes`, `irVars`, `irBody` kept | 1,397.5 MiB (**+143**, +11%) | 1,412.7 MiB | 38.5 s (+4%) | 4,164 MiB | +0.0016% |

(Instrument: a scratch build that pushes each claim's `ib`, or its three arrays, onto a global
array. It was never a seed.)

What the measurements mean:
- **Peak RSS does not move.** It is the heap's reservation, so peak live is the number to grade.
- **About two thirds of the cost is the side tables**, not the IR proper: the per-node
  `irNodeTy`/`irNodeRep`/`irNodeAt` arrays and the map-typed fields.
- **The lowering reads few of them.** A field-by-field read count (`.field` in `ir_lower*.vl`
  against the builder and the passes) finds about 20 tables the lowering never reads. Among them
  are `irFactTy`, `irFactInt`, `irFactKidTy`, `irRepValtype`, `irVarHeldIds`, `irVarPlaceHeld`,
  `irNoTail`, `irRecSub`, `irCallsLeaf`, `irSpanFirst` and `irNodeTy`.
- **W1b's budget:** peak live at most +200 MiB over today (+16%), by dropping those tables after
  phase 3.
- **AST-side scratch:** the elaboration's per-function memo maps and the env cache are the
  candidates for freeing after each unit's build. W1a measures each one, and W1b frees those
  that no lowering reads.

## 5. What the verifier runs on

- **Today:** each unit's IR after the per-function passes, immediately before its lowering
  (`verifierRefused`, after `irBce`), one unit at a time.
- **After W1:** every unit after all of phase 3, before any lowering. The same rules apply, plus
  cross-unit rules (§2 phase 4). A verifier failure is still an internal compile error, raised
  before anything is written.

## 6. Claim-order dependence it removes

| dependence | today | after W1 |
|---|---|---|
| The inliner copies only a callee claimed before its caller | `ir_inline.vl`'s header: "a callee claimed after its caller is called, not copied" | any leaf callee is copyable, and item 7's SCC order replaces "claimed earlier" |
| A build that mints a synthetic global declines | `claimBuildMinted` | deleted: minting precedes every section |
| An optimised build needs two compiles for whole-program facts | `compileTwice`, `irFacts*` | deleted: one compile has every unit's IR |
| The builder reads state an earlier unit's emission set | unknown; this is C5's surface, 790 legacy classifiers | W1a's disagreement count measures it, and each one is fixed at the shared fact |

**Open rows that are claim-order and would close: none found.** I measured three ways:
- the 182 open rows (`inventory/ls.vl -- --status open`), searched for claim-order wording: 0;
- the review's §1.3: "no row in the window has it as its mechanism";
- claim fallbacks under `$VL_IR_SHADOW` over the self-compile and the 1,477 distilled cells: 0
  `claim fell back` rows of any kind, 0 `build minted a synthetic global`, and every unit
  claimed (self-compile: 21,268 functions, 6,129 const cells, 135 starts, 89 thunks).

So W1 closes no row by construction. Its value is what it unblocks (lane 2, item 7) and the two
deletions above. If W1a's shadow finds disagreements, each one is a claim-order dependence the
census missed, and it is filed then.

## 7. Risks

| risk | where it shows | answer |
|---|---|---|
| The builder reads lowering-only state set by `emitFuncCode`'s setup (locals, scratch flags) | W1a disagreements | move the fact the builder needs into phase 2's build context, which is the shared-fact fix; never a reader-local guard |
| Thunks and tail helpers are demanded while other units lower (`collectCloThunks`, `gTailFnRows`) | they are missing from phase 2 | W1a and W1b leave them lazy, built after the bodies as today. A later step moves their demand into phase 2, before DFE, and W1a counts them so that step knows its population |
| Memory | §4 | W1b's table drop and AST scratch free, graded on peak live |
| The hottest files (`emit_sections.vl`, `ir_build.vl`) shared with lanes 2, 4 and 5 | merge conflicts | W1a adds a pass and a comparison and touches no claim logic; W1b's deletion is mechanical |

## 8. What W1b cost, and what W1c recovered

Measured after W1b landed: the master fixpoint and W1b's fixpoint, each compiling W1b's own
source, with fuel-weighted guest profiles and byte-identical output. Fuel went from 114.03G to
115.07G (+1.05G, +0.92%). Peak live went up 207 MiB (§4's budget was +200 to +250); W1b's PR
gives the step-by-step table.

| where the fuel went | cost | after W1c |
|---|--:|---|
| per-node memos under `readRepGo` → `readRepKinds`, colder because every other unit's build now runs between a unit's build and its lowering | about 0.6G | **accepted as W1's price** (coordinator ruling, 2026-11-30) |
| the plan cache (`plBuildLetMap`, 3 parked plans) rebuilt at a unit's lowering | +0.24G (0.30 → 0.54G) | accepted: each plan's tables are sized to the program's identifier count, so one plan per unit does not fit the heap headroom |
| the frame layout's predictions computed a second time | the second `fnFrameLayout` | carried in `LocalFrame`: −0.056G |
| packing the kept unit's lowering tables (`pkPack`) | 0.29G | one pass over keys and values, kept as-is when already ascending: −0.050G, peak live −1.7 MiB |
| map and grow traffic for the kept units | the rest | — |

How the ~0.6G of memo locality splits, by function, master to W1b:
- `memberUnionFieldNameRead`: +0.17G
- `nicheReadKindAt`: +0.09G
- `armFieldUnionName`: +0.07G
- `identReadAtomKindAt`: +0.05G
- a tail under `readStoreAt` and `structIndexOfRep`

**The `readRep` memo is not invalidated between a unit's build and its lowering,** measured on
the same input. W1b's ledger line first named that as the mechanism, which was wrong:
- making the frame generation a per-entry stamp changed fuel by +0.04%;
- the fallback wipe (`readRepMemoAdvance`) never runs in the self-compile;
- `tyEmitEpoch` never moves while `readRep` runs;
- a fixed-fuel probe on each global input fired only for `P.nodes.length`, a few dozen times;
- a second slot per node cost +0.26G.

**Packing without columns,** the tables left as maps: −0.20G fuel, but peak live +44 MiB. That
is two thirds of the 67 MiB heap headroom R1 and R2 need (R1 plan §10), so it was not taken.

**W1c, as built:** the two items above, plus deleting `compileTwice` and the `irFacts*` check.
§3's "indices after optimization" step moves to item 7's DFE, the first step that removes a
unit.
