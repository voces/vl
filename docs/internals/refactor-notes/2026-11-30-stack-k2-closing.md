# STACK K2 — closed: stack first is the default, K1's ladder is gone

Review §4.4 (`soundness-architecture-review-2026-11-30.md`). K1 is
`2026-11-30-stack-k1.md`; the change of end state, with its measurements, is
`2026-11-30-stack-k2-stack-first.md`. This note closes K2.

## Before and after

| | before K2 | after K2 |
| --- | --- | --- |
| temps | stack, with K1's locals behind `IR_TEMPS_AS_LOCALS` (off) | stack first; a statement whose stack lowering misses is lowered again in locals (`localRun`); no flag |
| lead order in the builder | `irBStageOperands` / `stageLeadBelow`: stage, else spill, else a per-construct refusal | one rule: every lead below a statement is a staged temp (`stageOperands`, `stageLeadBelow`, `irBStageLeads`) |
| the lowering's order misses | capability refusals | retry triggers (`irLRetry`); a miss no retry holds is an internal compiler error |
| the builder's lead guards | capability refusals (`ifBelowLead*`, push stage, nullable map store) | one internal-compiler-error assert (`leadBelowFault`) |
| `ir-refusal-templates` | 985 | 947 |
| `staging-helper-refs` | 84 | 65 |

## The steps and the bars each met

The flip's bars came from the coordinator's (a′) ruling. Every step was measured fixpoint against fixpoint.

| PR | step | bars met |
| --- | --- | --- |
| #11195 | K2e: stack first, flag off | zero bytes: master built IDENTICAL, 32,694 programs 0 differ |
| #11202 | flip: flag on, lazy marking; D18047 closed | 0 runs→not-runs of 32,700; bench 0.00% on 48 rows; seed +551 bytes; plumb ok; L2 fuel +0.12%; probes 297→298 |
| #11209 | delete the flag; D18105 closed as moot | zero bytes: master built IDENTICAL, 32,702 programs 0 differ |
| #11216 | the ladder under one rule (spill gone; `holdOperands` keeps re-read operands in locals) | templates 985→973, staging refs 84→65; 0 modules changed; grid 0 WRONG |
| #11223 | order misses retry-only; lead guards one assert | templates 973→947; 0 modules changed; grid 0 WRONG; witnesses as filed; L2 fuel −0.04% |

The rejected alternative was locals by default: seed +18.5% unoptimized, and 46 bench-fuel rows rose, up to +92%.

Across the series, 0 statements in the corpus or the self-compile newly went to locals.

## The asserts and their proof

The asserts were proved by an instrumented compiler built in a scratch tree only. Markers rode the miss text: an `emitFail` inside a claim is rolled back, and the first control caught that. Both controls fired first. The markers then hit 0 times across:

- the corpus, 32,702 programs;
- the staging grid, 336 cells;
- the probes, 305;
- the filed witnesses, 6,170;
- 16 targeted spellings over the lead-guard sites.

Each assert has a kill-matrix mutant, run with `--first-red` against a clean pristine gate:

| assert | mutant | killed by |
| --- | --- | --- |
| `irLRetry` | `stage-retry-off` (`localRun` moves nothing) | filed witnesses: D18047 runs → emit reject |
| `leadBelowFault` | `stage-lead-off` (every lead it stages is unstageable) | `deno task test`: `arith/float-remainder-f32-staged-right.vl`, `arrays/element-store-of-a-valued-if.vl`, `lists/*-positions` |

Neither message is a capability refusal:

- `emit-refusal-sites.vl`'s CONCEDES bucket is unchanged at 5;
- neither message matches any phrase in `goal-scoreboard.vl`;
- `ir-refusal-templates` counts only the IR-decline channel.

## What is left

**26 staging-PLAN templates at 33 sites stay capability refusals.** They are not order or lead shapes. Each is a staging plan or rep the IR does not yet build, and none fires in the corpus:

- `is` over a staged operand: `is staged nested`/`node`/`plan`/`rep`/`statement`/`receiver {}`, `is optional field staged`, `is record fit staged`;
- union compares and union stages: `union staged compare box`/`kind`/`operand rep`/`plan`, `union stage as a value`, `union stage slot`;
- atom stages: `staged atom compare literal`, `staged atom value rep`;
- valued-`if` outs: `valued if rep`/`out`/`into a slot`;
- receivers and coalesce: `receiver stage value`, `push stage disagrees`, `map store staged receiver is not its global's read`, `coalesce optional box field staged receiver`, `coalesce optional record field staged receiver`, `coalesce listGetOr staged operand`;
- `object stash order`, an internal consistency check.

Closing them is plan work, family by family: a witness and a lowering each, never a relabel.

`takeThenSpill`, `stageLeadOf` and the order misses stay as the stack path's machinery. A miss is now a retry, not a refusal.

**Optional follow-up (waits): the stackify pass.** Deleting that machinery belongs to a pass that marks a `let` stack-carried up front (review §4.4's end state). Under stack first it is an optimisation, not a soundness need, so it waits behind the staging-plan reach pass (coordinator ruling, 2026-11-30).
