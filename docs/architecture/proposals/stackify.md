# Strict ANF and one stackify pass (`stackify`)

[Architecture](../README.md) › [Proposals](README.md) › `stackify`

**Status:** planned

**Invariant.** Evaluation order is the order of `let`s in a block; lowering reads a stack-carried
mark on a `let` and proves no order of its own.

## Prevents by construction

Operands evaluated in a different order from the source, or a lowering that cannot place a value.

## Interface

- **Producer:** the IR builder, which emits only variable and immediate operands; a valued `if`
  (a boxed `??` is one) is always the right-hand side of its own `let`.
- **Producer:** the stackify pass, after the optimizer, which marks a `let` stack-carried when its
  variable has one use (`compiler/ir_defuse.vl:irDuOf`), that use is the next operand consumed, and
  nothing between has an effect it could observe (`compiler/ir_effect.vl:irRhsEffect`).
- **Reader:** `compiler/ir_lower.vl`, which leaves a marked value on the wasm stack and stores an
  unmarked one to a local; it has no staging rule and no "out of order" outcome.

## How it would be built

Two steps build it: strict ANF behind a flag, then the stackify pass, which generalizes the
byte-level set-then-get to `local.tee` peephole. It deletes the builder's per-construct staging
(`compiler/ir_build.vl:irBStageLeads`, `compiler/ir_build.vl:ifBelowLead`, `compiler/ir.vl:PStaged`)
and lowering's reordering (`compiler/ir_lower.vl:takeThenSpill`, `compiler/ir_lower.vl:stageLeadOf`).
`compiler/ir_verify.vl:irVerify` gains the operand and mark rules in place of
`compiler/ir_verify.vl:stagePairsWhy`. Extra locals are a fuel and seed-size cost, never a capability.

## Open questions

- Whether the mark is a field on the `let` or a side column the pass owns.
- Whether a value used once inside a nested block (an `if` arm) may be stack-carried across the
  block boundary, or the pass stays within one block.
