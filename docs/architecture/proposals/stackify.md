# Strict ANF and one stackify pass (`stackify`)

[Architecture](../README.md) › [Proposals](README.md) › `stackify`

**Status:** partial

**Invariant.** Evaluation order is the order of `let`s in a block; lowering reads a stack-carried
mark on a `let` and proves no order of its own.

Today the lowering reads the marks for every temp and valued out, and proves order only at the
gaps listed below; the builder does not yet emit strict ANF.

## Prevents by construction

Operands evaluated in a different order from the source, or a lowering that cannot place a value.

## Interface

- **Producer:** `compiler/ir_stackify.vl:stackifyMarks`, once per lowering of a function. It gives
  each temp and each valued statement's out one mark: written at its one use; staged on the stack
  below the statement that opens before its use; written at its `let` into a local; or staged and
  then set into a local (a spill). It also gives, per staging node, the values that node leaves
  beneath itself. A value staged below a statement and read out of stack order is spilled where it
  stages, because the temps pending before it are written later.
- **Producer inputs:** the nodes an equality write could not read in order (`forced`), and, per
  variable, which locals the lowering cannot give (`noLocal`, from
  `compiler/ir_lower.vl:lwMarksOf`): a temp a legacy tail re-reads or a `return` writes as a tail
  call is never written at its `let`; `compiler/ir_lower.vl:tempLocalVeto` holds none at all, nor
  does a temp of a runtime helper `compiler/ir_lower.vl:irLowerHelper` lowers or of a constant
  expression.
  No mark asks for a local the lowering would refuse. The lowering's no-local cases are the
  producer's input so that the lowering never overrides a mark as a second decider.
- **Rules the producer applies:** a node that consumes the pending run reads every value in it,
  or the one it does not read takes a local (`compiler/ir_stackify.vl:skConsume`, a body's end
  included); a reader takes the values staged for it in their stack order, so one it takes after
  a constant or a local's read, or below one it took already, takes a local
  (`compiler/ir_stackify.vl:skTakeOrder`). It walks a reader's operands in the order the lowering
  writes them (`compiler/ir.vl:irRhsOpnds`, a record literal's by `compiler/ir.vl:irRecWriteOrder`).
- **Reader:** `compiler/ir_lower.vl`. It stages the per-node roots (`compiler/ir_lower.vl:stageLeadOf`),
  writes a local-marked temp at its `let`, and spills a spill-marked one where it stages. A
  mismatch between its pending run and the marks is an internal compiler error, not a refusal.
  A reader whose receiver a live loop hoist holds reads a staged receiver from the stack: the hoist
  yields to the mark (`compiler/ir_lower.vl:irLHeldRow`).
- **Builder:** emits only variable and immediate operands; a valued `if` (a boxed `??` is one) is
  always the right-hand side of its own `let`. It defines every target (a call's receiver and
  callee, an assignment's place) before the operands that follow it (spec E10.1); a target whose
  reader writes it after them is held in a local of its own, as a late push's receiver is
  (`compiler/ir_build.vl:pushLateRhs`, `compiler/ir_build.vl:pushRhs`).

## How it would be built

Strict ANF in the builder completes it: [`strict-anf`](strict-anf.md) (step S3) lists what it
deletes. Extra locals are a fuel and seed-size cost, never a capability.

## Status and gaps

Each gap is a second producer of a reader's operand write order, or a check the lowering still
makes, and names the step that deletes it.

- **Equality writes retry.** `compiler/ir_lower.vl:structEq` and
  `compiler/ir_lower_ref.vl:lowerValEq` write their operands in an order the marks do not model;
  a miss there lowers the function again with the node forced (`compiler/ir_lower.vl:irLRetry`).
  Deleted when equality is one IR op whose operands are a call's arguments.
- **Legacy tails re-read temps.** A legacy writer that re-derives a temp from its definition
  keeps it at its use on the next try (`compiler/ir_lower.vl:tempsRetry`). Deleted when those tails
  are IR-owned.
- **A push decides its receiver's local from the source.** `compiler/ir_lower_ref.vl:lowerPush`
  picks the variable's own local (`listOpRecvHeld`) or a late push (`exprPopBits`) from the
  argument rather than the plan; a receiver the builder holds in a local of its own, ahead of a
  value that assigns the variable (`lpRecvHeld`), overrides the first, and
  `compiler/ir_build.vl:pushRhs` predicts that pick (`listOpRecvHeldPlan`) to decide whether to hold
  the receiver. Both are deleted when `lowerPush` reads `lpV` in every branch.
- **A list push stages its receiver at the stack top.** `compiler/ir_stackify.vl:skPushReads`
  restates that a push sets the receiver it takes from the stack into its stage slot at once
  (`compiler/wasmEmit.vl:stageListRecvTail`), so the valued statements' outs pending above a
  staged receiver wait in their locals. Deleted by [strict ANF](strict-anf.md), where the receiver is a variable.
- **The take-order rule.** `compiler/ir_stackify.vl:skTakeOrder` counts constants and local
  reads as writes above the stack, but not a variable's read, because a variable receiver is read
  where its plan wants it, nor an at-use temp's own result. Deleted by [strict ANF](strict-anf.md).
- **An after-effects value's effects sit above their own floor.** `compiler/ir_stackify.vl:skFloorReads`
  restates that `compiler/ir_lower.vl:rhs` writes each effect of an `RAfterEffects` above a fresh
  floor, so a value staged below one that the effect reads takes a local. A floor rule in the
  lowering is no substitute: it would need frame knowledge of the effect, since an inlined call
  opens its body before it reads its argument. Deleted by [strict ANF](strict-anf.md), where each effect is its own
  `let`.
- **The helper `br_if` shape.** `compiler/ir_stackify.vl:skNode` copies the lowering's
  `if c { br L }` peephole for helper bodies. Deleted by [strict ANF](strict-anf.md).
- **A loop hoist is decided at emit time.** A live hoist row (`compiler/wasmEmit.vl:liveHoistRow`)
  decides whether a reader writes or skips its receiver, which the builder cannot see; every
  reader that skips asks `compiler/ir_lower.vl:irLHeldRow` first, so the hoist never contradicts a
  staged mark. Deleted when the hoist is a plan the builder reads.
- **Builder staging.** The builder still stages leads per construct (`compiler/ir_build.vl:irBStageLeads`,
  `compiler/ir_build.vl:ifBelowLead`). `irBStageLeads` places a variable lead after the last statement
  in its own operand's span that writes it (an assignment, or `compiler/ir.vl:irOutVarOf`), and
  otherwise at the span's start: staging at the span's end would put the lead above values the span
  leaves staged. Each caller's `starts` are its operands' boundaries. Deleted by [strict ANF](strict-anf.md).

## Open questions

- Whether a value used once inside a nested block (an `if` arm) may be stack-carried across the
  block boundary, or the pass stays within one block. Today each body is its own run.
