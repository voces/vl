# Strict ANF and one stackify pass (`stackify`)

[Architecture](README.md) › `stackify`

**Status:** partial

**Invariant.** Evaluation order is the order of `let`s in a block; lowering reads a stack-carried
mark on a `let` and proves no order of its own.

## Prevents by construction

Operands evaluated in a different order from the source, or a lowering that cannot place a value.

## Interface

- **Producer:** `compiler/ir_stackify.vl:stackifyMarks`, once per lowering of a function. It gives
  each temp and each valued statement's out one mark: written at its one use; staged on the stack
  below the statement that opens before its use; written at its `let` into a local; or staged and
  then set into a local (a spill). It also gives, per staging node, the values that node leaves
  beneath itself. A value staged below a statement and read out of stack order is spilled where it
  stages, because the temps pending before it are written later.
- **Producer inputs:** whether every staged value takes a local (`forced`), and, per variable, which
  locals the lowering cannot give (`noLocal`, from
  `compiler/ir_lower.vl:lwMarksOf`): a temp a legacy tail re-reads or a `return` writes as a tail
  call is never written at its `let`; `compiler/ir_lower.vl:tempLocalVeto` holds none at all, nor
  does a temp of a runtime helper `compiler/ir_lower.vl:irLowerHelper` lowers or of a constant
  expression.
  A bare `null` can hold no local, so where every staged value takes one it is written at its use
  instead (`compiler/ir_stackify.vl:skUnordered`). A `null` that code produces (a call, a read, an
  `if`'s or a `match`'s value) takes a local with no slot: the code runs there, its value is
  dropped, and the reader gets the `null` written afresh (`compiler/ir_lower.vl:ranNullOf`).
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
  callee, an assignment's place) before the operands that follow it (spec E10.1). A list
  operation reads its receiver more than once, so that is a variable: the one it names, or a local
  of its own (`compiler/ir_build.vl:listRecv`), which a later operand assigning the name also
  takes (`compiler/ir_build.vl:listRecvPast`).

## Status and gaps

The lowering reads the marks for every temp and valued out. The builder does not emit strict ANF,
so the lowering proves order at the gaps below; each is a second producer of a reader's
operand write order, or a check the lowering makes, and names the step that deletes it. Extra
locals that strict ANF adds are a fuel and seed-size cost, never a capability.

- **A miss lowers the function again.** The marks do not model every write a reader makes above the
  stack: a variable's read before a staged value, or the recovery
  `compiler/ir_lower_ref.vl:lowerValEq` writes after each list operand. A reader that finds its
  value out of order lowers the function once more with no value left on the stack below a
  statement (`compiler/ir_lower.vl:irLRetry`); a miss after that is an internal compiler error,
  which under `-O` compiles the program again as a plain build ([`refusals`](refusals.md)).
  Deleted by strict ANF.
- **Legacy tails re-read temps.** A legacy writer that re-derives a temp from its definition
  keeps it at its use on the next try (`compiler/ir_lower.vl:tempsRetry`). Deleted when those tails
  are IR-owned.
- **The take-order rule.** `compiler/ir_stackify.vl:skTakeOrder` counts constants and local
  reads as writes above the stack, but not a variable's read, because a variable receiver is read
  where its plan wants it, nor an at-use temp's own result. Deleted by strict ANF.
- **An after-effects value's effects sit above their own floor.** `compiler/ir_stackify.vl:skFloorReads`
  restates that `compiler/ir_lower.vl:rhs` writes each effect of an `RAfterEffects` above a fresh
  floor, so a value staged below one that the effect reads takes a local. A floor rule in the
  lowering is no substitute: it would need frame knowledge of the effect, since an inlined call
  opens its body before it reads its argument. Deleted by strict ANF, where each effect is its own
  `let`.
- **The helper `br_if` shape.** `compiler/ir_stackify.vl:skNode` copies the lowering's
  `if c { br L }` peephole for helper bodies. Deleted by strict ANF.
- **A loop hoist is decided at emit time.** A live hoist row (`compiler/wasmEmit.vl:liveHoistRow`)
  decides whether a reader writes or skips its receiver, which the builder cannot see; every
  reader that skips asks `compiler/ir_lower.vl:irLHeldRow` first, so the hoist never contradicts a
  staged mark. Deleted when the hoist is a plan the builder reads.
- **Builder staging.** The builder stages leads per construct (`compiler/ir_build.vl:irBStageLeads`,
  `compiler/ir_build.vl:ifBelowLead`). `irBStageLeads` places a variable lead after the last statement
  in its own operand's span that writes it (an assignment, or `compiler/ir.vl:irOutVarOf`), and
  otherwise at the span's start: staging at the span's end would put the lead above values the span
  leaves staged. Each caller's `starts` are its operands' boundaries. Deleted by strict ANF.

## Open questions

- Whether a value used once inside a nested block (an `if` arm) may be stack-carried across the
  block boundary, or the pass stays within one block. Each body is its own run.
