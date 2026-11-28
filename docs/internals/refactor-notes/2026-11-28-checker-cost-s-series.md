# Checker cost (#10525 step 3): S2b not built, and the check(node, expected) ceiling

Measured 2026-11-28 (lane COV-IS) on one self-compile: `vl check --codegen compiler/entry.vl`
on master `8109888ab`, checked by the S2a seed (#10824) with scratch probes. The probe seed was
built separately and left no trace: the seeds' sha1 is unchanged. Shares are of `checkProgram`
in a `VL_PROFILE_GUEST_FUEL` profile, with every sample that has a probe frame on its stack left
out.

## S2b (function rows): not built for the checker

Coordinator ruling, 2026-11-28: function × function pairs cost 0.00% of equality work, so S2b
does not pay in fuel. It stays available as row cleanup (about −55k rows) if something else
needs the row count down.

- Function rows: 84,089, of which 4,057 are distinct. Four sites mint 99.5% of them:
  `symDeclInOuter` (check_fn_decl.vl:1313), check_fn_decl.vl:727, the hoist
  (check_top_level.vl:827) and check_fn_decl.vl:1235. Interning would merge only within one
  declaration's set, to an estimated 25–30k rows.
- About 7.85M outermost equality calls, each about one step. Work by pair kind:

  | pair | share of equality steps |
  |---|---|
  | record × record | 88.6% (`tyEq` 68.2%, `sameVariantTy` 20.5%) |
  | function × function | 0.00% |

- Shares of `checkProgram`:

  | frame | share |
  |---|---|
  | `mkFuncTy` | 0.01% |
  | `declareDecl` | 0.30% |
  | `symDeclInOuter` | 0.11% |
  | pair memos | 4.0% (`pairMemoGet` 2.95%, `pairMemoClear` 1.09%) |
  | equality frames | 6.2% |

- Follow-up, not in S2b: one declaration mints its signature 3–4 times.

## Record × record, by declaration

Outermost record × record calls are classed by declared name (`structNameOfTy`, or a generic
application's head) and by a shallow key (field names plus field type indices):

| class | calls | share |
|---|---|---|
| cross-declaration, keys differ | 6,916,408 | 99.44% |
| named × anonymous | 36,433 | 0.52% |
| anonymous × anonymous | 2,329 | 0.03% |
| same declaration | 0 | 0% |

There are no same-declaration pairs, because one declaration is already one row, which the
`a == b` check answers before any frame opens. Nominal interning (S2c) would make no new pair
index-equal. Every cross-declaration pair is decided in one step. S3's ceiling is answering those
pairs by name ahead of the frame and the memo: at most the equality frames plus the pair memos,
about 9–10%.

## Re-checking a node already checked (the check(node, expected) ceiling)

The probe wraps `checkNode`. A node that has been visited before, reached outside any open
re-visit, is a root, and every nested visit is charged to that root. The expected key is
`joinWantAt`, `callDstTy`, and for a lambda its recorded expected return and parameters.

- Re-visit roots cost **12.9%** of `checkProgram` (9,369 roots, 297,766 nested visits). The
  first visits behind them cost 12.1%: the return-inference pre-pass `inferReturnsPrePass`.
- By cause (where the root's first visit happened → where the re-visit happens), counted in
  nested visits:

  | cause | share of nested visits |
  |---|---|
  | pre-pass → real pass (re-inference) | 97.9% |
  | quiet probe → real pass | 0.9% |
  | inside the pre-pass's own fixpoint | 1.0% |
  | real → real | 0.1% |

  Seed/adopt, pinned re-check and if-join install do not appear as separate roots. Together
  they are at most the last three rows, about 0.3% of `checkProgram`.
- Every root is reached again under the same expected key and returns the index-identical type.
  Nested visits: 94.8% index-identical, 4.4% `tyEq`-equal, 0.85% different, 11 under a new key.
- Whole roots whose every node repeats (index-identical or `tyEq`-equal): 8,551 of 9,369 roots,
  but only 60.3% of nested visits. The 818 roots with a differing node hold 39.7%.
- Ceiling for a check(node, expected) memo: **about 7.8%** of `checkProgram`, which is 12.9% ×
  60.3%, weighted by visits rather than fuel. The real pass also records the diagnostics,
  symbols and node types that the quiet pre-pass discards, so a memo that returns only a type
  cannot skip it. The lever is letting a clean root's pre-pass check stand, with its records
  kept.

## S3a: the shallow key ahead of the frame (#10832)

`tyEq` answers unequal on a kind mismatch (neither side a union) or a record's field names
differing in count or order. `sameVariantTy` answers false on two records whose field-name
sets differ in a direction the open `assignable` walk does not assume; it compares sets because
`assignable` matches record fields by name. Graded on one self-compile with the full comparison
behind every shortcut: `tyEq` 5,867,630 rejects with 0 equal, `sameVariantTy` 8,036,116 with 0
the same variant. `checkProgram` 47.34G → 45.55G (−3.8%), L2 −2.39%. Left of the 9–10%
ceiling: equality frames 4.83%, pair memos 1.97%, the shortcuts themselves about 1.3%; the
largest remainder is `sameVariantTy` over union arms (`armSameAsAny` 2.02%), whose set test
looks fields up by name. S2c-a makes that an integer compare.

## Nominal identity: the readers S2c proper must move

A brand is a second arena row over its base's payload (`nwBrandRow`, check_inline_lit_union.vl),
and its name is found by `nomNameOfTy`, a linear scan of `nwTyIxs` for the row index: a side
table on a row index. Writers: `nwBrandRow` only (`nwTyIxs`/`nwNames`/`nwBaseTyIxs`), with
`nwDeclNames` filled by the hoist (check_top_level.vl). Readers on master `30d2f519`: 45 call
sites in 23 files.

| file | sites | file | sites |
|---|---|---|---|
| check_relate_core.vl | 6 | check_discarded.vl | 2 |
| check_types.vl | 5 | check_overload.vl | 2 |
| check_getter_effects.vl | 3 | check_type_shape.vl | 2 |
| check_operators.vl | 3 | emit_shape_rows.vl | 2 |
| emit_rep.vl | 3 | tyquery.vl | 2 |
| emit_ty_seal.vl | 3 | one each: check_calls, check_decl_scan, check_json_shape, check_mismatch_notes, check_program, check_ty_relate, emit_collect, emit_mono, emit_shape_intern, emit_ty_canon, emit_union_tykey_text, emit_variant_sig | 12 |

`tyEqGo` and `assignableGo` each ask it for both sides on every structural comparison, so the
scan's length (one entry per brand row) is a per-comparison cost today.

S2c proper's case is the identity shape, not fuel: the scan costs 0.62% of `checkProgram` on master
`9c012e09` (125 of 20,068 profile samples; `assignableGo` 0.56%, `nomBinMixes` 0.04%, `tyEqGo`
0.01%), below the 1% bar. S2c-a (the field-name-set id at intern time) goes ahead without it.

## Keeping a clean pre-pass check: measured, not built

Coordinator ruling, 2026-11-28: step 2 does not go ahead. About 8.7% of `checkProgram` would be
bought by making quietness per function across the 180 functions below, with diagnostic order at
risk on top. This section is the record, so the idea is not re-proposed without its cost.

The probe (branch `cov-is-prepass-probe`, master `85292a3b`) took each top-level un-annotated
function that `inferReturnsPrePass` checks as a unit: 3,709 units, 288,534 pass-2 node visits.
A unit is dirty by measurement when any node of its pass-2 check ends pass 2 with a type other
than its pre-pass type (index, then `tyEq`), when pass 2 visits a node the pre-pass did not, or
when its diagnostic count differs. Comparing at visit time instead over-counts: an empty `[]` or
`Map()` is an open hole when pass 2 visits it and is solved later by its destination. Measured:
307 dirty units (16.5% of visits), 3,402 clean (83.5%).

Each rule is a flag set during the unit's own last pre-pass check, exclusive of nested units:

| rule | fires when |
|---|---|
| y | a mutual-recursion cycle break (`cycleBreakCount`) |
| x | a node of the body is typed `TY_ERR`, a pending-return read |
| s | a self-recursive call reads a provisional return other than the final pre-pass return |
| h | a node type still holds an inference hole or an open component at pre-pass end |
| w | a write summary was answered unsettled (`weUnresAt`) |
| d | the body raised a diagnostic |
| e | calleeWrite rows were written (never fired alone) |
| t | the body references a rule-dirty unit whose return moved between pre-pass end and pass-2 end |

The bar was no unit clean by rule but dirty by measurement, and it held at 0. Units clean by rule
are 2,995 of 3,709, covering 67.7% of visits: about 8.7% of `checkProgram` against a ceiling of
10.8% at measured-clean. Over-taint (dirty by rule, clean by measurement) by letter:

| rule | over-taint units | share of visits | measured-dirty units it flags |
|---|---|---|---|
| w | 380 | 14.9% | 34 |
| h | 22 | 0.8% | 10 |
| x | 8 | 0.2% | 295 |
| y, s, d, t | 0 | 0% | 259, 3, 2, 1 |

Three refinements failed before these rules:

- A rule for an annotated callee, or one not yet pre-checked, over-tainted 1,529 clean units to
  catch 14 dirty ones.
- A transitive rule over any reference to a rule-dirty unit had 0 misses, but its rule-clean
  share was 28.1% of visits.
- Hole detection by inference-hole rows alone missed 2 units with an open `-1` element.

The dirty set by cause:

| cause | units | share of dirty |
|---|---|---|
| pending or cycle (y, x, s) | 297 | 96.7% |
| holes only | 6 | 2.0% |
| check order only (w, t) | 3 | 1.0% |
| diagnostics only | 1 | 0.3% |

What a kept check must carry besides the families `RB_RETURNS` rolls back:

- **The statement wrapper in `progCheckCalleeFirst`:** the done marks, `crAskForSet`,
  `cstrProbeBefore`, `markValDiscard`, `crStmtEnter`/`crStmtLeave` and `daTopSettle`.
- **`checkFuncDeclNode`'s frame:** `lpBase`, `scopeHide*` and `wsBodyErr`.
- **`checkFuncDeclNodeReal`'s screens:** `storeFnPush`, the emitter-intrinsic and nested-operator
  screens, and pass 2's own skip of a body inferred on demand.
- **The node table `checkNodeDone` writes only when not quiet:** `nodeTySet`, the wide-literal,
  join and narrowed-read notes, the null-leaf stamps, the join adaptation and `noteNestCstr`.
- **Every quiet gate:** 228 non-import `inferQuiet` reads in 180 functions across 33 files.

The real cost is that last list. Each read either suppresses a write the kept check would have to
perform or makes a decision that differs when quiet:

```
check_assignable.vl (30): assignableExprIn×5, ctnWrittenCstrsAt×2, assignableSubWordSlot×2, assignableObjLitUnion×2, fsbNoteCall, validateTpIfJoins, arrowRule, assignableLitExpr, assignableObjLitFields, assignableArrLitElems, assignableArrLitArm, argCstrFitsAt, validateCompArgCstr, validateArgCstrs, adoptHoleLitArg, holeLitAdopt, holeLitCopyAt, fvaMapCbTyped, eqAtomListCopy, fvaListSetCopy, fvaRecFnCopy, fvaAdapt, fvaAliasNote
check_calls.vl (28): checkCallOnFuncTy×15, callFtyPinCstrs×3, callFtyCheckArg×2, checkBoundsAtCall, callDefaultArgTyParams, callFtyHoleParamDemands, callFtyArgAssign, recPendBoundArgs, judgeFnArgHoleCalls, holeFieldCallAdopt, pinUnreadGenFnArgs
check_relate_core.vl (19): holeSetCallRetOf×3, fillObjDeclFields×2, tErrWant, fnValVoidCoerce, joinFloatLitTails, annSameTypeNote, sameTypeTestNote, holeChoiceWaits, holeLetWritesDisagreeAt, holeChoiceJudge, holeSetJudge, holeLetJudge, holeSlotJudge, holeSlotDeliveryJudge, resolveCallTyArgs, fillUnionDeclMembers
check_fit_rules.vl (15): constrainEmptyExpr×2, floatLitJoinOf, cexDeliver, listFieldWidenDst, radixLitAdoptWidth, radixLitAdoptDst, recBuildArmDropRefuse, objShapeAdapterlessErr, atomHitStamp, atomReadStamp, numExitsStamp, numInnerJoinsStamp, numSlotStamp, numBoxedStamp
check_operators.vl (13): binRetTy×2, checkAssignBinNode, recEqFieldsAt, binWaitsOnOpenElem, binAsgPendingRt, checkCastNode, castRecordFitAt, castFitAt, checkUnaryNode, operandAtDeclared, isDeadByFlowWarn, checkIsExprAt
check_fn_decl.vl (12): fnDeclResolveParams×3, fnDeclRefuseFallOff×2, fnDeclLeaveBody, fnDeclSkippedTy, fnDeclAlreadyInferred, fnDeclResolveRet, fnDeclCheckBody, fnDeclNoteRedundantRet, lamRetQueue
check_elab_cap.vl (10): stampsStand, elabCbNote, elabEarlyCallNote, elabNestNote, elabPinQuiet, elabValueRowNote, elabWideRowNote, elabMakerRowNote, elabUnboundCallKeyNote, fnSlotCallNote
check_demands.vl (9): validateRcwPins×2, bareBraceDeliver×2, cnhNullNote, ufcsRecvPinSeam, rcwPinWidthNote, cnhPinBmElem, holeCastPinCheck
check_num_adopt.vl (9): tailParensSync×2, f32LitTailsAdopt, shiftLitAdopt, litTreeAdoptDst, floatTreeAdoptDst, numLitJoinSpineSync, numLitTailsAt, numLitRetype
check_cursor.vl (8): quietEnter×2, quietEnterFlat×2, <top>, quietLeave, quietLeaveFlat, cursorReset
check_member_call.vl (8): ufcsCallTy×3, ufcsCheckRecvSeam, ufcsPendRet, ufcsNoteRecv, ufcsU8RecvRefuses, checkListPushArgs
check_access.vl (7): checkIndexNode×2, luLengthAt, luIndexAt, lmReadAt, checkOptMemberNode, optReadNullOnly
check_inferred_return.vl (7): inferRetPublish×4, objRetWidenAdopt, inferRetAsAnnotation, finishInferredReturn
check_node_rules.vl (7): checkNodeDone×2, fsbMark, fsbNoteStore, checkRetTyParamBound, checkFnValueRetTyParamBound, checkParamNestedFnClash
check_match.vl (6): matchCondStamp, checkMatchIntArms, checkMatchTypeArms, matchTypePatCover, matchWildDeadWarn, checkMatchLitUnionArms
check_narrow_flow.vl (6): crCaptureWiden×2, asgReadElemPin, crPathCallRetire, isOperandAtStorage, placeRecvTysNote
check_statements.vl (6): checkForInNode×3, letDeclResolveAnnot, letDeclBoundRecord, ifCheckCondNarrows
check_bind_rows.vl (4): instVecNote, instVecNoteNever, callBindNote, nolPushParts
check_lbi_notes.vl (4): lbiNoteDelivery×2, lbiNoteUseTy, lbiNoteOperands
check_null_holes.vl (3): noteNullHoleDelivery, noteExitArm, noteExitFirst
check_call_resolve.vl (2): opSiteBank, opBinSiteTook
check_if_value.vl (2): f32JoinRevert, noteExitFirstLet
check_leaf_steps.vl (2): lbiNoteCoalDefault, noteEscJoin
check_subst.vl (2): shMemoStampSame, shMemoSync
check_annot_resolve.vl (1): resolveAnnotAt
check_capture_widen.vl (1): crRootCaptureWiden
check_container_lits.vl (1): checkArrayLitNode
check_decl_scan.vl (1): lbiNoteRead
check_getter_effects.vl (1): getLetBank
check_literals.vl (1): recordElemRepArrayLit
check_narrow_paths.vl (1): noteNullReadCstr
check_obj_shape.vl (1): recordNullHoleObjAdopt
check_rec_rows.vl (1): recInferRetPend
```

### Direction: check each function once, in callee-first SCC order

The dirty set says the quiet-then-real split exists for its pending and cyclic reads: 96.7% of
dirty units read a return that was still pending or a cycle member's provisional one. Ordering
removes that cause. Condense the top-level call graph into its strongly connected components and
check them in reverse topological order. A function outside a cycle is then checked once, after
every callee's return is final, with diagnostics, symbols and node types live from the start, so
it has no pre-pass and no rollback. Only a component with more than one member, or a
self-recursive function whose provisional return moves, iterates to a fixpoint, and only that
component's checks are quiet and rolled back, as `inferReturnsPrePass` does today for the whole
program. The unsettled write summaries behind rule w go away by construction, since every callee's
body is checked before its callers ask for its summary. Holes (h) and module `let` placeholders
still need their own order, which `globalInitPrePass` already fixes.

This is a checker redesign, not a unit. It changes source-order diagnostics into component order,
which needs a sort key, and every pass-2 consumer of "a later declaration is not checked yet"
(D7764, D5593) has to be re-read against the new order. Not scheduled.

## After S2c-a (#10869): the profile is flat

Measured 2026-11-28 on master `1b2da2bb` with S2c-a (`checkProgram` 46.12G → 44.98G, −2.5%). The
node walk is recursive, so the shares below leave out the child-node checks a frame makes.

| node handler | share | helper | share |
|---|---|---|---|
| `checkCallNode` | 19.3% | `callFtyCheckArg` | 10.8% |
| `checkIfStmtNode` | 16.7% | `assignableExpr` | 9.7% |
| `checkBinExprNode` | 14.7% | `ifCheckCondNarrows` | 6.4% |
| `checkLetDeclNodeIn` | 10.1% | `collectThenNarrows` | 4.7% |
| `checkFuncDeclNode` | 7.3% | `rcwRunPending` | 4.6% |
| `checkMatchExprNode` | 6.5% | `recRunPending` | 4.2% |
| outside any node check | 23.0% | `collectElseNarrows` | 3.2% |

Self time is led by the arena accessors, `tyAt` 5.9% and `nodeAt` 5.4%. No single caller of
them reaches 1%.

### Memo ceilings under a stable epoch

For each candidate the probe counted, per outermost call, the calls, the distinct keys under one
`tyMutEpoch`, and the work of the repeats. Work is the `tyAt` and `nodeAt` calls made inside the
call. Every repeat answered as the first call did.

| candidate | calls | distinct | repeat share of its work | ceiling in `checkProgram` |
|---|---|---|---|---|
| argument fit (`assignableExpr`) | 336,087 | 335,732 | 0.16% | ~0.02% |
| then-narrowing (`collectThenNarrows`) | 141,977 | 138,275 | 6.3% | ~0.3% |
| else-narrowing (`collectElseNarrows`) | 127,853 | 124,475 | 0.28% | ~0.01% |
| pending covariance operand (`rcwPendJoinOperand`) | 119,226 | 119,092 | 0% | 0 |
| pending record (`recBindAssigned`) | 13,496 | 10,687 | 0% | 0 |
| write-summary probe (`weSummaryUnsettled`) | 10,581 | 9,988 | 0% | 0 |

None clears 3%: the checker's remaining time is first-time work, not repeats. Coordinator ruling,
2026-11-28: the checker-cost series stops here.

### Parked: inlining the tiny leaves of the published seed

The published seed is binaryen `-O` with inlining off (DECISIONS.md), because an inlined seed
needs about twice the V8 stack the playground has. On the S2c-a compiler's guest fuel:

| build | total fuel | `checkProgram` |
|---|---|---|
| unoptimized (refresh, ratchets) | 156.31G | 44.98G |
| published: `-O`, `--no-inline=*` | 151.22G (−3.3%) | 42.69G (−5.1%) |
| `-O`, inlining functions of 12 instructions or fewer | 150.15G (−3.9%) | 42.32G (−5.9%) |
| full `-O` | 147.07G (−5.9%) | 41.85G (−7.0%) |

Inlining only the leaves buys 0.7 points of total over the published form. Leaves add no stack
depth, but V8's stack use under that build is unmeasured. Parked until the playground stack
constraint is revisited.
