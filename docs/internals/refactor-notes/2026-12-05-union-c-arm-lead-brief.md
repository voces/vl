# Brief: UNION C, arm-lead steps 1 to 3

A lane brief for the coordinator's fresh lane (coordinator ruling, 2026-12-05). The lane follows
`docs/internals/lane-brief.md`. This page says what C is, what it may touch, and how to prove it.

## What C builds

[`arm-lead`](../../architecture/proposals/arm-lead.md), steps 1 to 3. Read the page first: its
steps 1 to 3, "How it is checked", and the acceptance cells. Its step 5 (the interim refusal) is
built.

- **Spec:** T3.4 and T4.6 decide every cell. No rule changes.
- **Family:** D18580. A union box of a wider record arm, delivered where the destination holds only
  a narrower arm its row does not extend, is refused today by step 5. C makes it run.

## The PR split

1. **The stamp producer (step 1).**
   - The checker's per-instance box stamps become the one producer of a delivery's destination.
     `compiler/emit_elab.vl:elabBoxDeliveriesInto` keeps each row's instance key, and the
     destination is closed with `instTyOrSelf`, as `compiler/emit_plan_coerce.vl:boxRecordTyAt`
     does.
   - Fix the two stale stamps at their producer. A generic call's argument holds the template's
     open type (`R | T`, where the instance delivers at `R | string`). A folded `??` holds the
     pre-fold source (`U`, where the IR delivers at `i64 | string`; see
     `tests/cases/literal-unions/dead-coalesce-widens-member-at-delivery.vl`).
   - `compiler/ir_build.vl:unionRetagged` reads its destination from the bank and refuses where
     the IR's own differs. `compiler/ir_verify.vl:irVerify` asserts every IR union delivery equals
     the bank there.
   - `armLeadBuild` (`compiler/emit_arm_set.vl`) expands a union source into its record arms.
   - The behaviour must not move: the measure is `regress.vl` with no cell moving.
   - An earlier experiment that preferred the stamps at every delivery moved about ten pinned
     generic and closure cases. Those are the stale stamps. Fix them first, then switch the
     reader.
2. **The order-free key and one lead per shared heap or tag (step 2).**
   - `compiler/emit_variant_sig.vl:variantSig` becomes the sorted field names and their storage.
   - Every pair of variants that share a heap or a tag shares one lead.
   - The five positional comparators the page names move onto that rule, each an acceptance item:
     - the literal-tag fold in `buildVariantTwins`, through `variantLitPairKind`;
     - `repVariantSlotsTwin`'s literal rung;
     - `unifyMixedLitRepArms`;
     - `variantUnrolledTwin`;
     - `variantDiscrimFieldNeeded`.
   - Add the twin field-name assertion.
   - Tag values may renumber, but tags stay module-wide. EQ-UNION (#12032) reads tags through
     `uTags`/`boxTagOfTy`; tell it if that changes.
3. **The layout (step 3).**
   - Lands with or after 2.
   - The variant-row sites in `compiler/emit_collect.vl` (`collectShapeVariantFields` and the
     declared variant rows, today `fieldNameOrder`) lay out by `rowFieldOrder`, and a `flat` arm
     keeps its declaration order.
   - `armLeadSettle`'s cause 3 (a shape that is itself an arm keeps no lead) is deleted.
   - A shape's lead is the widest arm whose fields include every other arm's, from the arm set.
   - The D18580 cells then run, so flip each `tests/cases/unions/error-box-retag-wider-arm-*.vl`
     from `@emit-error` to `@run` with its output. Close D18580 and take its `sweep-owed.txt`
     entry out.
   - Step 5's refusal stays for the incomparable arms until `is-width` lands (step 4).

Each PR adds producers, so each runs `architecture-reviewer`.

## Acceptance cells

- The page's three blocks: one-level, two-level and three-level, join, list, map, nullable,
  generic and closure. The comparable arms met narrowest first. The incomparable arms (step 4,
  after `is-width`).
- `tests/cases/unions/error-box-retag-wider-arm-*.vl`: six cells. Four of them ran on master
  before step 5 (`unread-*`), and every one of the six must run after step 3.
- D18580's witness and grading list.
- `tests/cases/records/union-arm-subtype-stored-at-prefix.vl` keeps running.

## Instruments

- **Side-built probe compiler.** Add an `emitFail("PROBE…")` or `irBMiss` to a copy of the
  source, build it with
  `vl build compiler/entry.vl -o <scratch>/probe.wasm --compiler build/vl-compiler.wasm`, revert
  the source, and run programs with `--compiler <scratch>/probe.wasm`. Never `refresh-compiler.sh`
  a probe: it poisons the seed (`docs/internals/rules-debugging.md`).
- **The census for this family.** Over `tests/cases`, 9 programs reach a union delivery with no
  retag pair (stored-apart arms read by name), and 6 have a shape asked to lead two arms. All 15
  run as pinned and must keep running.

## File ownership against IS-WIDTH (lane B)

C owns these files, and B stays out of them:
- `compiler/emit_arm_lead.vl`, `compiler/emit_arm_set.vl`, `compiler/ir_union.vl`;
- `compiler/emit_sections.vl`'s `buildStructSupers` and `structSuperPick`;
- `compiler/emit_collect.vl`'s variant-row sites and `unifyMixedLitRepArms`;
- in `compiler/ir_build.vl`, `unionRetagged`, `boxTempRetag` and `irConvert`'s retag entry;
- in `compiler/emit_variant_sig.vl`, `variantSig` and `variantSigGo`;
- in `compiler/emit_plan_union.vl`, `wideRetagPairsOfTy`, `ruledArmOfRow` and `ruledRetagArmOf`;
- the box-stamp producer (`ctxTyStamp`, `recordBoxTy`, `recordJoinBoxTy`, `boxTyStamp` in
  `compiler/check_fit_rules.vl`) and `compiler/emit_elab.vl:elabBoxDeliveriesInto`;
- the five comparators above, in `emit_union_atoms.vl`, `emit_shape_rows.vl` and
  `emit_map_twins.vl`.

B owns the `is-width` producer and readers listed in
`2026-12-05-union-b-is-width-brief.md`, including `crossTagFitRows` and `isArmOf`. A change
either lane needs in the other's function goes through the coordinator first.
