# Strict ANF and one stackify pass (`stackify`)

[Architecture](../README.md) › [Proposals](README.md) › `stackify`

**Status:** planned

**Invariant.** Evaluation order is the order of `let`s in a block; lowering reads a stack-carried
mark on a `let` and proves no order of its own.

## How it works

- **The fact.** The order in which a function's values are computed, and so the order of their
  effects, is the order of the `let`s that bind them. Nothing else carries order.
- **Who decides.** The IR builder, by construction. Every operand of every right-hand side is a
  variable or an immediate. A valued `if` (a boxed `??` is one) is always the right-hand side of
  its own `let`, never an operand written in place below a lead its consumer writes first.
- **The pass.** After the optimizer and before lowering, one pass walks each block and marks a
  `let` stack-carried when all three hold:
  - the variable has exactly one use;
  - that use is the next operand consumed in order by the statement that follows;
  - no statement between the `let` and the use has an effect the value could observe, as the
    effect classifier of a right-hand side already answers.
- **Who reads.** Lowering. A marked `let` leaves its value on the wasm value stack for its single
  reader; an unmarked one is stored to a local. Lowering has no staging rule, no lead to place
  below, and no "out of order" outcome.
- **What it generalizes.** The byte-level set-then-get to `local.tee` peephole is the same idea
  applied after the fact. Stackify makes it a decision over the IR, where effects are visible.
- **Cost.** Strict ANF creates more locals before the pass runs. The pass recovers them; what
  remains is a fuel and seed-size question graded per step, never a capability.

## Interface

- **Producers** (write the fact): the IR builder, which emits only variable and immediate
  operands; the stackify pass, which writes the stack-carried mark.
- **Readers** (consume it): `compiler/ir_lower.vl`, which reads the mark and emits a local or
  leaves the value on the stack.

## Entry points

Today's code this reads or replaces:

- `compiler/ir_effect.vl:irRhsEffect`: the effect of a right-hand side; the pass's third test.
- `compiler/ir_defuse.vl:irDuOf`: def-use chains; the pass's single-use test.
- `compiler/ir_build.vl:irBStageLeads`: stages earlier arguments below a valued `if`; replaced.
- `compiler/ir_build.vl:ifBelowLead`: detects a valued `if` below a lead; replaced.
- `compiler/ir_lower.vl:takeThenSpill`: lowering's own reordering of taken operands; replaced.
- `compiler/ir_lower.vl:stageLeadOf`: lowering's stage-lead lookup; replaced.
- `compiler/ir.vl:PStaged`: the staged-operand marker the builder writes today; replaced by the mark.

## Replaces

- `compiler/ir_build.vl:irBStageLeads`, `compiler/ir_build.vl:ifBelowLead` and its siblings,
  and `compiler/ir_build.vl:stageLeadBelow`: the builder's per-construct staging proof.
- `compiler/ir_lower.vl:takeThenSpill` and `compiler/ir_lower.vl:stageLeadOf`: lowering's
  reordering.
- Lowering's "out of order" misses, and each construct's own staging arm (float remainder, a
  numeric-union binary op, a map read's default, a pushed right-hand side).

## How it is checked

Not checked mechanically yet. When built, `compiler/ir_verify.vl:irVerify` gains a rule that
every operand is a variable or an immediate and that each stack-carried `let` meets the three
conditions; `compiler/ir_verify.vl:stagePairsWhy`, which checks today's stage rule, goes with the
staging it checks.

## Prevents by construction

A construct whose operands are evaluated in a different order from the source, or whose lowering
cannot place a value it was handed.

## Open questions

- Whether the mark is a field on the `let` or a side column the pass owns.
- Whether a value used once inside a nested block (an `if` arm) may be stack-carried across the
  block boundary, or the pass stays within one block.

## Status and gaps

planned: today the IR leaves some temps on the value stack and each construct proves its own order.

- Constructs that write a valued `if` in place still need a staging rule each.
- Lowering can still miss on an order it cannot reproduce.

## Detail

Planned level-2 topics (pages arrive when the matching docs/internals pages move here):
- The IR's operand discipline: from `docs/internals/ir-design-2026-11.md`
- Legacy tails the lowering still calls: from `docs/internals/ir-legacy-tails.md`
