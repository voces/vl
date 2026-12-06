# Strict ANF in the IR builder (`strict-anf`)

[Architecture](../README.md) › [Proposals](README.md) › `strict-anf`

**Status:** planned. It is step S3 of [`stackify`](stackify.md). Today the builder emits an
operand as a variable, an immediate or a temp, but stages earlier operands per construct
(`compiler/ir_build.vl:irBStageLeads`, `compiler/ir_build.vl:ifBelowLead`), and stackify and the
lowering keep rules that restate the orders this staging produces.

**Invariant.** Every operand a reader reads is an immediate, a temp defined once by its own `let`
or a valued statement's out (`compiler/ir.vl:irOutVarOf`), or a variable that no statement of a
later operand of the same reader writes; the temps' definitions are in operand order.

## Prevents by construction

An operand evaluated out of source order, or a reader that cannot place an operand: a statement
(an assignment, a valued `if`, a `??`) inside a later operand can no longer change an earlier
operand's value, because that operand is a temp whose value is the one its `let` computes.
Evaluation order is then the order of the `let`s; [`stackify`](stackify.md) still decides where a
temp's value waits, and keeps a temp at its `let` when a later statement writes what the temp reads.

## Interface

- **Producer:** the builder's operand normaliser, one new function in `compiler/ir_build.vl` that
  every reader's builder calls on each operand in source order: an immediate stays, a variable stays
  when no later operand of the same reader writes it, and any other operand is bound to a fresh temp
  by a `let` at the current position. Whether a later operand writes a variable is the one write
  scan `compiler/ir_build.vl:pushValueAssignsRecv` and `compiler/ir_build.vl:leadDefinedAt` compute
  today; the normaliser takes it over and they are deleted. The scan is complete over a function's
  own nodes because a captured variable is a cell, read through a cell read, so a call writes no
  plain local. A temp that recovers a local (`RRecover`) is re-read at its use, so it counts as that
  variable, not as a bound temp.
- **The flag:** `$VL_STRICT_ANF=1` turns the normaliser on. As with `$VL_IR_GRAPH`, the host reads
  the environment when it runs and calls a guest export (a new `setStrictAnf`, beside `setIrGraph`
  in `scripts/vl-host/src/main.rs`), and the variable is a cache bypass in
  `scripts/vl-host/src/compile_cache.rs:is_bypass`, so a flag-off compile is never served for a
  flag-on one. The Deno, LSP and playground hosts do not see it. Off, the builder stages as today;
  the flag is deleted with the staging below once the measures hold with it on.
- **Readers:** [`stackify`](stackify.md)'s producer (`compiler/ir_stackify.vl:stackifyMarks`) and
  the lowering (`compiler/ir_lower.vl`), whose readers write their operands in operand order.
- **Verifier:** `compiler/ir_verify.vl:irVerify` checks the invariant (one write scan per reader)
  in place of `compiler/ir_verify.vl:stagePairsWhy`.

## How it would be built

The normaliser replaces the producers of operand order:

- the builder's per-construct staging and its helpers: `compiler/ir_build.vl:irBStageLeads`,
  `compiler/ir_build.vl:stageLeadBelow`, `compiler/ir_build.vl:leadDefinedAt`,
  `compiler/ir_build.vl:ifBelowLead`, `compiler/ir_build.vl:ifBelowLeadIn`,
  `compiler/ir_build.vl:stmtClassOf`, `compiler/ir_build.vl:stmtStagesBelow`,
  `compiler/ir_build.vl:stmtLeadsBelow`, `compiler/ir_build.vl:opndsAreTemps`, and the spills
  `compiler/ir_build.vl:irBSpillLeads` with its callers `compiler/ir_build.vl:stageOperands` and
  `compiler/ir_build.vl:holdOperands`;
- the push receiver's order: its stage (`compiler/ir_build.vl:pushStage`, `compiler/ir.vl:PStaged`,
  `compiler/ir.vl:RListStage` and its tail `compiler/wasmEmit.vl:stageListRecvTail`, the `PStaged`
  reader `compiler/ir_fnrep.vl:stagedRep`), its read at its use
  (`compiler/ir_build.vl:pushRecvReadAtUse`, `RListPush`'s `lpRecvLast`,
  `compiler/ir_build.vl:pushRecvHeldAtRest`) and the holds that read it first
  (`compiler/ir_build.vl:pushLateRhs`, `compiler/ir_build.vl:heldAtRepBefore`);
- a record literal's order stash (`compiler/ir.vl:RStashSet`, `compiler/ir.vl:RTagStash`,
  `compiler/ir_build.vl:stashSetOf`, `RMakeRec`'s `mrSrc`): with every field a variable or an
  immediate, a record literal writes its fields in its layout's order (`compiler/ir.vl:irRecWriteOrder`'s
  `mrLayout`), which is no evaluation order;
- the lowering's reordering: `compiler/ir_lower.vl:takeThenSpill`;
- stackify's restated orders: `compiler/ir_stackify.vl:skTakeOrder`,
  `compiler/ir_stackify.vl:skFloorReads`, `compiler/ir_stackify.vl:skPushReads` and the helper
  `br_if` copy in `compiler/ir_stackify.vl:skNode`.

Some of the builder's holds exist because a legacy tail reads an operand twice, not for order
(`compiler/ir_build.vl:heldInLocal`, a list read's receiver re-read by its head). Those stay until
those tails are IR-owned, and a push receiver's holds stay until `lowerPush` reads its operand in
every branch (a [`stackify`](stackify.md) gap); the rest go in step 3.

A short-circuit operand (`&&`, `||`, `??`) in a later operand is not hoisted to an unconditional
`let`: its own body binds its operands inside the branch that runs.

The steps:

1. The normaliser behind the flag, with the verifier rule; the corpus graded with the flag on and
   off, every program's output equal.
2. The measures below taken with the flag on, on master's corpus and the self-compile.
3. The flag made the default, and the producers above deleted in the same change, except those that
   wait on a legacy tail or on `lowerPush`.

## Measures

The cost is extra locals where an operand stackify keeps on the stack today is bound to a `let`. A
local the lowering does not need is a fuel and seed-size cost, never a capability.

- **Fuel:** the self-compile's L2 guest fuel (`scripts/self-compile-time.sh`, the per-PR fuel tier),
  of a compiler built with the flag on against one built with it off, the same source (the
  generated-code cost); and the same compile run with the flag on and off (the normaliser's own
  cost); and the bench programs' fuel (`scripts/bench-fuel.vl`).
- **Size:** the seed (`scripts/seed-size.vl`) and the corpus's generated code, flag on against off.
- **Deletion:** the `staging-helper-refs` and `compiler-lines` ratchets (`scripts/arch-ratchets.vl`),
  which fall by what step 3 deletes. Stackify's restated orders (`skTakeOrder`, `skPushReads`,
  `skFloorReads`) were about 0.22 points of the plumb-shape main unit's compile fuel on a
  fuel-weighted guest profile when this page was written; step 3 takes them with it.
- **Behaviour:** every corpus cell's output equal with the flag on and off (`regress.vl`, the
  witnesses, the typed generator).

The flag becomes the default only when fuel and size stay within the per-PR tiers, unless a ruling
accepts a measured rise for the deletion.

## Open questions

- Whether a variable that no later operand writes stays unbound (cheaper; the invariant above
  allows it) or every operand is bound (simpler, more locals).
- Whether the normaliser binds across a nested block's boundary (an `if` arm's value), or each body
  is its own sequence, as stackify's runs are today.
