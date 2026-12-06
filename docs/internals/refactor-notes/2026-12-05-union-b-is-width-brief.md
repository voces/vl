# Brief: UNION B, the tag-keyed `is-width` set

A lane brief for the coordinator's fresh lane (coordinator ruling, 2026-12-05). The lane follows
`docs/internals/lane-brief.md`. This page says what B is, what it may touch, and how to prove it.

## What B builds

[`is-width`](../../architecture/proposals/is-width.md): `x is A` over records answers from one
set per pattern `A`, keyed by runtime tag, holding every module variant assignable to `A`, plus
each variant whose fields only meet `A`'s literal sets, admitted by a field test. The static answer
is that set read at a statically known tag. Every reader asks the set: the test, narrowing, `as`,
`match` coverage, the arm hint, and [`arm-lead`](../../architecture/proposals/arm-lead.md)'s
own-tag boxes.

- **Spec:** [T3.4](../../spec/types.md#t3-4) and [N2.2](../../spec/narrowing.md#n2-2) already
  state the rule, marked **[planned]**. Moving them to built is a Status change. S7.4 and S7.7
  (`statements.md`, a pattern narrows to its set and the `dead-test` warning) change meaning
  with it; their text edits take `spec-reviewer`.
- **The one-set ruling** (coordinator, 2026-12-05): there is one width set, keyed by the box's
  runtime tag. A second enumeration of which shapes are `A`'s width is refused. `is-width.md`'s
  Interface names its producer `isArmSet(A)`, cached per pattern, and a per-operand cache is the
  regression to watch for (its third architecture review).
- **Family:** D18523, `is A` answers by the arm a record entered at.

## The producer and its readers

Producer: `isArmSet(A)`, which is `compiler/check_relate_core.vl:tyTestMemberFit`'s record rung
rebuilt on assignability. It deletes the two exact-field gates every reader reaches the rule
through: `compiler/check_relate_core.vl:recContainedIn` and
`compiler/check_relate_core.vl:recArmFitKind`.

Checker readers:
- `compiler/check_narrow_flow.vl:isTestMemberAnswer` (the answer and its constant fold);
- `compiler/check_fit_rules.vl:tyTestMeet`, `compiler/check_type_shape.vl:recNeverFits`,
  `compiler/check_fit_rules.vl:recIsFitsAcrossTags` (narrowing);
- `compiler/check_operators.vl:castRecordFitAt` (`as`);
- `compiler/check_annot_resolve.vl:recFieldFitBuild` (the field test);
- `compiler/check_relate_core.vl:tyTestApart` (the never-true refusal and vacuity notes);
- `compiler/check_match.vl:matchPatCover` (`match` coverage);
- `compiler/check_fit_rules.vl:recArmContains` (the contained-arm hint).

Emitter readers:
- `compiler/emit_plan_union.vl:isArmOf`;
- `compiler/wasmEmit.vl:variantRowArmOf`;
- `compiler/emit_variant_sig.vl:crossTagFitRows`;
- `compiler/wasmEmit.vl:recNeverFitsArm`.

## The PR split

1. **Producer plus the checker readers.** `isArmSet(A)` replaces the record rung, both gates are
   deleted, and each checker reader asks the set. Run `architecture-reviewer`, since this adds
   a producer.
2. **The emitter readers.** The runtime `is` reads the box's tag against the set, folding where
   the stored arm is static. A multi-arm set is one comparison per tag the box can hold.

T3.4, N2.2, S7.4 and S7.7 move to built with the PR that makes their examples run.

## Acceptance cells

- D18523's witness: `g(a1)` must print `1`.
- The `is-width` page's downward-test case: a lone record operand tested against a wider record is
  statically never.
- [`arm-lead`](../../architecture/proposals/arm-lead.md) step 4's own-tag cells. They need C's
  steps 1 to 3 first, so B pins them only where they already run.

## File ownership against lane C

Lane C (this lane, arm-lead steps 1 to 3) owns these files, and B stays out of them:
- `compiler/emit_arm_lead.vl`, `compiler/emit_arm_set.vl`, `compiler/ir_union.vl`;
- `compiler/emit_sections.vl` (`buildStructSupers`, `structSuperPick`);
- `compiler/emit_collect.vl`'s variant-row sites (`collectShapeVariantFields` and the declared
  variant rows);
- in `compiler/ir_build.vl`, `unionRetagged`, `boxTempRetag` and `irConvert`'s retag entry;
- in `compiler/emit_variant_sig.vl`, `variantSig` and `variantSigGo` (C makes the key order-free);
- in `compiler/emit_plan_union.vl`, `wideRetagPairsOfTy`, `ruledArmOfRow` and `ruledRetagArmOf`.

B owns its readers above, including `crossTagFitRows` and `isArmOf` in the two files C shares. A
change either lane needs in the other's function goes through the coordinator first.
