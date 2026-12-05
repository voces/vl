# Refusals and diagnostics (`refusals`)

[Architecture](README.md) › `refusals`

**Status:** partial

**Invariant.** A refusal is decided once, by the phase that owns its rule, and names the contract
it enforces; an error type carries its origin, so a diagnosed error is never reported again
downstream.

## How it works

**Who refuses what.**
- **Design rules** (what a program means) are refused by the checker, with a diagnostic that names
  the rule. The checker raises through one family of calls anchored at a node
  (`compiler/check_relate_core.vl:tErr`, with a stable code and structured payload through
  `compiler/check_relate_core.vl:tErrCodedData`). The driver returns 2 for a type error
  (`compiler/driver.vl:checkSrc`).
- **The emitter and the IR refuse only as an invariant floor.** After `vl check` accepts a
  program, any refusal is a defect: a clause-2 violation, or an internal error that reads as one.
  The IR builder declines a unit with a named miss (`compiler/ir_build.vl:irBMiss`), the lowering
  with its own (`compiler/ir_lower.vl:irLMiss`), and a unit no one claimed fails the compile with
  "the compiler cannot yet lower …"; a broken verifier rule is an internal error at the unit
  ([`ir-verify`](ir-verify.md)). The driver returns 3 (`compiler/driver.vl:compileSrc`).

**What a refusal says.** Its wording describes the rule a program broke, not the code path that
fired. A refusal is graded by whether a neighbouring spelling runs and whether its sentence names a
contract (what the program promised) or a mechanism (what the compiler could not do). A refusal
that names a mechanism after a clean check is a capability gap whatever its wording.

**The emitter does not halt.** `compiler/emit_bytes.vl:emitFail` records the first failure,
resets the current output buffer and returns `-1`; emission continues. So every reader of a table
a failed step would have filled bound-checks its index, `compiler/emit_sections.vl:emitProgram`
fails if any failure was recorded, and a probe written on `emitFail` says nothing about a program
that compiles.

**Errors do not cascade.** A failed judgement types its node as the error type (`TyErr`),
assignable to and from anything, so the check continues without reporting the same failure at
every consumer. The error type carries its origin, so a diagnosed error is never reported again.

**A type mismatch is one sentence.** Every type-mismatch diagnostic at a value position
(argument, binding, store, return or tail, parameter default, push/set/add) is the sentence
`compiler/check_mismatch.vl:explainMismatch` builds, raised carrying `mismatchData(want)`:
`<pos>: expected <WANT>[ (<members>)], got <ACT>[ — <difference or remedy>]`. A site names its
position and builds no sentence. The note naming where a declared WANT is defined rides the
diagnostic's payload and is rendered last, when the message is read (`compiler/driver.vl:vcDiagMsg`),
so every sentence a later step appends precedes it.

**Speculative checks.** A quiet probe's diagnostics are rolled back with its other tables, so a
refusal is raised only by the check that keeps its result.

## Interface

- **Producers** (decide a refusal): the checker's rule sites through
  `compiler/check_relate_core.vl:tErr` and its coded forms; the IR's decline channels
  `compiler/ir_build.vl:irBMiss` and `compiler/ir_lower.vl:irLMiss`; the emitter floor
  `compiler/emit_bytes.vl:emitFailAt`.
- **The mismatch sentence**: `compiler/check_mismatch.vl:explainMismatch` and its position
  forms, the only builder of a type-mismatch sentence at a value position; its payload is
  `mismatchData`.
- **Readers** (render or count it): the driver's diagnostic accessors
  (`compiler/driver.vl:diagAt` and siblings) for the CLI and the LSP;
  `scripts/emit-refusal-sites.vl` and `scripts/capability-probes.vl`.

## Entry points

- `compiler/check_relate_core.vl:tErr`: raise a checker diagnostic at a node.
- `compiler/check_relate_core.vl:tErrCodedData`: the same with a stable code and payload.
- `compiler/check_types.vl:TyErr`: the error type a failed judgement leaves.
- `compiler/check_mismatch.vl:explainMismatch`: the one type-mismatch sentence, at every position a value meets a typed slot.
- `compiler/emit_bytes.vl:emitFail`: the emitter's non-halting floor.
- `compiler/ir_build.vl:irBMiss`: the IR builder's decline.
- `compiler/emit_sections.vl:emitProgram`: fails the compile if any refusal was recorded.

## How it is checked

- `scripts/capability-probes.vl` (gate row "capability probes"): each probe is a program
  `vl check` accepts; a refusal is a clause-2 violation and a silent wrong answer a clause-1 one.
  `--live-sites` pins the refusal literals known to be reachable.
- `scripts/emit-refusal-sites.vl` re-derives the emit and IR refusal populations by template;
  the distinct IR decline templates are an architecture ratchet (`scripts/arch-ratchets.vl`).
- `scripts/goal-scoreboard.vl` counts programs that run; it is a lower bound on the probe runner.
- Wording, and whether a refusal names a contract, is not checked mechanically.

## Prevents by construction

A check-clean program refused later for a reason the design does not give, and one mistake
reported several times in different words. One position wording a type mismatch differently from another,
or a difference or remedy reaching one position but not its neighbour.

## Status and gaps

Partial: checker and emitter refusals are separated, but the wording, origin and reason are not
carried as data.
- Shared mismatch helpers render a sentence without the call node or the contract, so a refusal
  names the types, not the rule.
- Mismatch sentences the renderer does not build yet, removed by DIAG-1 PR2 unless noted:
  operands, conditions, index and key, intrinsics, callbacks, receivers and match patterns;
  `compiler/check_demands.vl:argFlowErr` (an argument flowing into a hole parameter);
  `compiler/check_narrow_flow.vl:judgeHoleLinks` and the null-started `let` deliveries beside it;
  the container-variance refusals in `compiler/check_fit_rules.vl` (a separate contract, which keeps
  its sentence and takes the renderer's type spelling).
- Remedies appended after the renderer (`tErrWant`'s constant and brace notes, `tErrPush`'s
  narrowing and adoption notes, the literal-default notes) are outside its two-part cap.
- Error types do not record whether they were diagnosed, so a cascade can re-report.
- Some relation judgements are boolean, so the reason a relation failed is lost before the
  sentence is written.
- The checker still has a capability channel (the `unsupported-lowering` code) that names a
  mechanism rather than a contract.
- The IR's decline channels let an unhandled case refuse instead of being unrepresentable
  ([`ir-closed`](ir-closed/README.md)).

## Detail

Planned level-2 topics (pages arrive when the matching docs/internals pages move here):
- wording: from `docs/internals/emit-refusal-wording-2026-09.md`
- check-reject-grading: from `docs/internals/check-reject-audit-2026-09.md`
- reachability: from `docs/internals/emit-refusal-reachability-2026-09.md`
