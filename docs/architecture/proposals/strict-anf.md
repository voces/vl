# Strict ANF in the IR builder (`strict-anf`)

[Architecture](../README.md) › [Proposals](README.md) › `strict-anf`

**Status:** planned. It is step S3 of [`stackify`](stackify.md). Today the builder emits an
operand as a variable, an immediate or a temp, but stages earlier operands per construct
(`compiler/ir_build.vl:irBStageLeads`, `compiler/ir_build.vl:ifBelowLead`), and stackify and the
lowering keep rules that restate the orders this staging produces.

**Invariant.** Every operand a reader reads is a variable or an immediate, and each variable an
operand reads is bound by a `let` (or an assignment) that precedes the reader in its block, in
source order. So a reader's operands are evaluated, in full, in the order of their `let`s, and no
operand runs code when its reader writes it.

## Prevents by construction

An operand evaluated out of source order, or a reader that cannot place an operand: a statement
(an assignment, a valued `if`, a `??`) inside a later operand can no longer run between an earlier
operand's evaluation and its read, because every operand's evaluation finishes at its own `let`.

## Interface

- **Producer:** the builder's operand normaliser, one new function in `compiler/ir_build.vl` that
  every reader's builder calls on each operand in source order: it returns the operand
  unchanged when it is a variable no later operand of the same reader can write, or an immediate,
  and otherwise binds it to a fresh temp with a `let` at the current position.
- **The flag:** `$VL_STRICT_ANF=1` (a build-time switch read once per compilation, like
  `$VL_IR_GRAPH`) turns the normaliser on; off, the builder stages as today. It is deleted, with
  the staging below, once the measures below hold with it on.
- **Readers:** [`stackify`](stackify.md)'s producer (`compiler/ir_stackify.vl:stackifyMarks`),
  which then sees only variables and immediates, and the lowering
  (`compiler/ir_lower.vl`), whose readers write their operands in operand order.
- **Verifier:** `compiler/ir_verify.vl:irVerify` checks the invariant (every operand a variable or
  an immediate, each bound before its reader) in place of `compiler/ir_verify.vl:stagePairsWhy`.

## How it would be built

The normaliser replaces these producers of operand order, each deleted when the flag is the
default:

- the builder's per-construct staging: `compiler/ir_build.vl:irBStageLeads`,
  `compiler/ir_build.vl:irBSpillLeads`, `compiler/ir_build.vl:stageLeadBelow`,
  `compiler/ir_build.vl:ifBelowLead`, `compiler/ir_build.vl:leadDefinedAt`, the push receiver's
  stage (`compiler/ir_build.vl:pushStage`, `compiler/ir.vl:PStaged`) and the holds that read a
  target first (`compiler/ir_build.vl:pushLateRhs`, `compiler/ir_build.vl:heldAtRepBefore`);
- the lowering's reordering: `compiler/ir_lower.vl:takeThenSpill`;
- stackify's restated orders: `compiler/ir_stackify.vl:skTakeOrder`,
  `compiler/ir_stackify.vl:skFloorReads`, `compiler/ir_stackify.vl:skPushReads` and the helper
  `br_if` copy in `compiler/ir_stackify.vl:skNode`.

A reader that writes its operands in an order of its own (a record literal in its layout's order,
`compiler/ir.vl:irRecWriteOrder`) keeps it: with every operand a variable or an immediate, the
order it reads them in is not an evaluation order.

The steps:

1. The normaliser behind the flag, with the verifier rule; the corpus graded with the flag on and
   off, every program's output equal.
2. The measures below taken with the flag on, on master's corpus and the self-compile.
3. The flag made the default, and the producers above deleted in the same change.

## Measures

The cost is extra locals where an operand that stackify keeps on the stack today is bound to a
`let`. A local the lowering does not need is a fuel and seed-size cost, never a capability.

- **Fuel:** the self-compile's L2 guest fuel (`scripts/self-compile-time.sh`, the per-PR fuel
  tier) with the flag on, against the flag off on the same tree; the generated-code fuel of the
  bench programs (`bench fuel`).
- **Size:** the seed (`scripts/seed-size.vl`) and the corpus's generated code, flag on against off.
- **Deletion:** the `staging-helper-refs` and `compiler-lines` ratchets
  (`scripts/arch-ratchets.vl`), which fall by what step 3 deletes.
- **Behaviour:** every corpus cell's output equal with the flag on and off (`regress.vl`, the
  witnesses, the typed generator).

The flag becomes the default only when fuel and size stay within the per-PR tiers, or the
coordinator rules a measured rise is worth the deletion.

## Open questions

- Whether a variable operand that no later operand of the same reader can write stays unbound
  (cheaper, and what stackify already proves), or every operand is bound (simpler, more locals).
- Whether the normaliser binds across a nested block's boundary (an `if` arm's value), or each
  body is its own sequence, as stackify's runs are today.
