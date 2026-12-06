# Equality step 3 (unions): brief for the EQ-UNION lane

Branch `issues8-eq-unions`, stacked on #11976 (merged). Architecture: [`eq-plan`](../../architecture/proposals/eq-plan.md), "Union operands (target)". Spec: expressions.md §E3.1 (per member pair), §E10.1 (left to right).


- Clause 1: `m["a"] == (if c() { 3 } else { "x" })` (m: {[string]: i32}, m["a"] is i32|null) ICEs "union staged compare operand rep" (ir_build stagedOperand). Other order and `m["a"] == u` are loud refusals ("union compare operand").
- D18060 (from STACK): i32 or f64 map read vs a valued if, both orders, == and !=, nx() side effects in the arms; string map vs a valued if and vs a call.
- Trap: ir_lower.vl nulNicheEq writes its guard head (nulNicheEqHead) before the left operand; a left operand staged below a right valued if ICEs "stack value read out of order". RValEq must hold operands by construction (evaluate both into temps in order), not by a niche guard.
- Constraints (coordinator): ir_build.vl deletions only after UNION's #11978 merges; the eqArmOf hook agreed with UNION lane (session_01Xfym1381vr6EH1FnDkutEb, asked, no answer yet); eq-plan.md states union operands as a case of the one op before code; Spec: E3.1 ("so do unions of records"); architecture-reviewer verdict quoted.
- Delete: staged/cross/stash union compare routes (unionStagedEq, unionNumCrossEq, stash), scalarMapEqOther/nulNicheEq non-in-place refusals.
- Clause 1 (STACK): `const s = Map<string,string>(); s["a"]="x"; print((if c() { "x" } else { "z" }) == s["a"])` ICEs "stack value read out of order"; oracle prints true.
- Order, silent wrong (STACK): `m["a"] == (if c() { m["a"] = 5; 5 } else { 4 })` must read the map and key before the right's side effects; oracle prints false.
- Spec: cite the operand evaluation-order rule (left to right) in eq-plan.md as the invariant RValEq holds; if docs/spec lacks it for `==` over map reads, add that rule first (spec-reviewer). Architecture: eq-plan states operands are evaluated and held left to right before the compare.
- Spec found: expressions.md §E10.1 (operands evaluated left to right, in written order) covers map-read operands of ==; cite it as RValEq's invariant. No new spec rule needed.
- UNION's answer (2026-12-05): add `unionArmOf(boxRep, memberRep, uTy): UnionArm | null` in compiler/ir_union.vl, `UnionArm = { uaTag: i32, uaSelf: boolean, uaPayloadRep: i32 }`, composing boxTagOfTy/scalarTagOfKind (tag), injectRecArm (record variant, needs the union TYPE), armSelfBoxed (self-boxed arm: one ref.cast) else $uBoxP field 1 cast to the member heap (RBoxNarrow/RArmUnbox). No second rule. Add it to union-arms/README.md Interface as a reader; architecture-reviewer (new producer); ping UNION to review. Start after #11978 merges.
- eq-plan page (branch issues8-eq-unions, 871e439ef8): architecture-reviewer BY CONSTRUCTION WITH NOTED DEVIATIONS on the first page cut; fixed per its smallest change (per-member-pair rule per E3.1, missing cases: atom unions, literal-set membership, nullable disciplines, closures by identity, maps open; union ops listed in Gaps; order rule as a checkable Prevents line). Its predicted rows: (i32|string)==(i64|string); (i32|string)==3.0; ("a"|"b")==(string|i32); (boolean|null)==(boolean|null); (i32|null)==(i64|null); m.get(k)==f() where f writes m.
- Size: legacy union compare is 83 functions / ~1,360 lines; estimate 2-3 days.

## Build order (coordinator, 2026-12-05)

1. `unionArmOf(boxRep, memberRep, uTy)` in compiler/ir_union.vl and the `$eq` helper builder over box tags and payloads.
2. E3.1's per-member-pair widening.
3. Atoms and nullable niches (each discipline).
4. Delete the legacy union compare routes: 83 functions, about 1,360 lines (the eq-plan Gaps list names the IR ops; `unionUnionBoxesTail`, `unionEqStagedTail`/plan, `unionVariantEqTail`, `unionNumCrossTail`, `emitUnionConcrete*`, `nulNicheEq`, `scalarMapEqOther` and kin).
