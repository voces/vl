# What still needs today's core (C168, step 0)

**Now (C168's fifth part, 2026-12-27): 119 names, from 351, and none of them is left to move.** Read `scripts/lib/todays_core.vl` for the files that go; `vl run scripts/arch-ratchets.vl | grep todays` counts. All 119 go with today's core:

| Where | Names | What it is |
|---|---:|---|
| `driver.vl` | 71 | today's answers to the editor (`sym*`). The new core's are in `core_ask.vl`, and with it `lsp/src/wasmChecker.ts` asks nothing of these |
| `entry.vl`, `core_build.vl`, `cli.vl` | 48 | today's test switches and probes, and `setTodaysCore` |

The driver reaches either core through one list of functions, `driver.vl:Core`. Today's core sets it in `today_build.vl:setTodaysCore`, the new one in `core_build.vl:setCoreNew`.

**The editor's part of the delete:** in `driver.vl`, the 74 functions from `symCount` to `ufcsScanDocCharAt` that only pass on to a `sym*` name, with `hoverTypeStr*`, `const*`, `doc*`, `due*` and `effects*` beside them (`modKeyAt`, `modOfTok`, `entryIsStdModule` and the `redun*`, `rcoal*` and `finding*` functions stand between them and stay); no file of the compiler uses them but the two entries, whose lists go along. In `lsp/src/wasmChecker.ts`, today's queries that `chosen` picks between, and their names in the list of exports. From reading and searching the code, not from a trial delete: the code generator's names (CORE-7b) are in the way of one.

**Step 7, the delete:** remove the files on the list, the `setTodaysCore()` calls in `entry.vl` and `core_build.vl`, the entry's test exports above, and `Core.lintHad`-style empty answers that only today's core needs. Nothing in `scripts/gate.sh` or `.github/` names `today_build.vl` or `driver.vl`.

**Settled since the first count:** kind 4 A (`vl type`, PR #14179) and C (the `--low-memory-unused` refusal and the `--import-memory` warning, PR #14180). D (where a compiler bug happened) is PR #14215. B (editor) is PR #14201; E, the hover line on effects, is left out on purpose (handoffs/C169.md).

Everything below is the first count, kept for its lists.

Measured on master 8ff614f5, 2026-12-26. **The list that counts is `scripts/lib/todays_core.vl`** (PR #14174: 353 files; 287 names, from 351 by that list): `emit_dts`, `emit_str_parts` and `memo` stay, `emit_boundary` is new. The numbers below are the first count. Tools: tools/c168/ (`r3.py` settles the files, `cls.py` the names, `md.py` this list).

**355 files go at step 7, 425,272 lines** (list at the end). Outside the code generator, 14 files that stay take **335 names** from them, and six of today's test switches and probes in `entry.vl` go too. The generator's own files (`ir_*`, `gen_*`, `emit_bytes`) take 634 more, by the count in `scripts/arch-ratchets.vl` (row `todays-core-names-generator`); those are CORE-7b's. seam.py's 1,390 counts them over another list of files.

13 files that seam.py counted as staying serve today's core alone, so they are on the list: binding_regions, block_body, env_share, global_reach, held_flow, hole_lit_defaults, json_walk, lazy_check, name_section, phase_release, phase_release_top, trap_build, write_sites.

## Kind 4: what the new core can't answer yet

Each was run with both cores (compiler/entry_tooling.vl, `VL_CORE=new`), except where it says otherwise.

| | What a user sees with the new core | Names | Holds up the switch? | Whose |
|---|---|---:|---|---|
| A | **`vl type` finds nothing**: `vl type a.vl` prints an empty list, `vl type a.vl area` says "no declaration named `area`" | 16 | yes, a whole command | the editor thread: the walk's listener has each name and type (`Listener.names`) |
| B | **The editor has no references, highlights, rename, lenses, inlay hints and colors by kind** (docs/architecture/core/editor.md, "Not answered yet"; read, not run) | 34 | yes | the editor thread. `Listener.means` and `Listener.names` for every function of a file; A comes with it |
| C | **`vl build -O --low-memory-unused=4096` accepts a program that allocates at address 1024.** Today's refuses it (exit 2), because `-O` may then fold addresses wrongly. The warning for `--import-memory` with no `--heap-base` is missing too | 1 | yes: a refusal is lost | C168, with the first part for `cli_build.vl` |
| D | Where a compiler bug happened: the function an engine refuses (`emitFnSpan*`), and the declaration the compiler was at when it stopped (`trap_site.vl`). From reading the code, not run | 11 | no | C168: the first from `CodeEntry`, which the name section already uses |
| E | The line on what a function writes, reads and costs, in hover | 1 | Robert's call if it should go: the new core has effects for start order alone | the editor thread |

Same in both cores (run on one program): `check` with warnings and hints, `--json`, `--dts`, `--import-memory` with a window, `--shared-memory`, `--initial-memory`, `--source-map`, `--names`, `run --profile`, `test`. `check --fix` too, on a fresh copy for each core.

## The names by kind

**Kind 1: names and texts** (26)

- `builtin_table`: printDomainStr
- `core/casts`: wrapFloatText
- `core/flat`: typeNotValueText
- `core/name_words`: foreignNameNote isNumIntrinsicName typeNotValueText
- `core/place_words`: rangeNeverRunsMsg
- `core/syntax`: radixLitTooWideMsg
- `core/use_advice`: isNumIntrinsicName
- `core/words`: radixLitTooWideMsg
- `driver`: checkNotIntrinsicImportLocal checkNotIntrinsicName constLetsAfterParse declNameRefusal demangleMsg homeMaskOf isAmbientTyName isBuiltinCallName isNumIntrinsicName nearNameAmong symSetEnabled
- `std_exports`: declFirstParamIsSelf declParamsAfterSelf fnDeclIx isNumIntrinsicName
- `trap_flush`: elabSlotRefusedKey

**Kind 1: to a file about the output** (35)

- `cli_build`: dtsAt dtsBuild dtsLen
- `core/abi`: ABI_BOOL ABI_F32 ABI_F64 ABI_GEN ABI_I32 ABI_I64 ABI_REF ABI_SCALAR ABI_STR ABI_U8S ABI_VOID
- `core/boundary`: Boundary DtsFn DtsValue
- `core/unit`: IO_WINDOW_BYTES MemFacts heapStart ioWindowAt memFactsOf memGiven memLimits
- `core_build`: Boundary
- `driver`: ABI_GEN ABI_SCALAR Boundary
- `entry`: setEmitNames setEmitSrcMap setHeapWindow setImportMemory setLowMemoryUnused setMemoryPages setSharedMemory

**Kind 2: editor, answered by core_ask.vl** (53)

- `driver`: SymText symMemberCol symMemberCount symMemberIsGetter symMemberIsMethod symMemberLen symMemberLine symMemberScanAt symMemberScanDocCharAt symMemberScanDocLen symMemberScanIsFn symMemberScanIsGetter symMemberScanNameCharAt symMemberScanNameLen symMemberScanTypeCharAt symMemberScanTypeLen symScopeAt symScopeDocCharAt symScopeDocLen symScopeKeep symScopeKindAt symScopeNameCharAt symScopeNameLen symScopeRows symScopeTypeCharAt symScopeTypeLen symSigAt symSigParamDefaultCharAt symSigParamDefaultLen symSigParamNameCharAt symSigParamNameLen symSigParamTypeCharAt symSigParamTypeLen symSigRetCharAt symSigRetLen symTextAt symTypeScan symTypeScanDetailCharAt symTypeScanDetailLen symTypeScanDocCharAt symTypeScanDocLen symTypeScanNameCharAt symTypeScanNameLen symUfcsScanAt symUfcsScanDetailCharAt symUfcsScanDetailLen symUfcsScanDocCharAt symUfcsScanDocLen symUfcsScanExportedAt symUfcsScanNameCharAt symUfcsScanNameLen symUfcsScanTokAt
- `entry`: symScopeAt

**Kind 2: the list of messages, and what the linter is told** (48)

- `cli`: expInfColAt expInfCount expInfEndAt expInfLineAt expInfMsgAt expInfTypeAt isvalCodeAt isvalColAt isvalCount isvalEndAt isvalLineAt isvalMsgAt rcoalCodeAt rcoalColAt rcoalCount rcoalEndAt rcoalLineAt rcoalMsgAt redunCount redunEColAt redunELineAt redunMsgAt redunSColAt redunSLineAt
- `driver`: T discLeafCollect discLeafScalarAt discLeafTokAt expInfSetEntry expInfTokAt isvalTokAt plusLinkCount plusLinkStrAt plusLinkTokAt recordTestWarning redunCount redunMsgAt redunRows strIdxCount strIdxStrAt strIdxTokAt tErr warnRows
- `entry`: rcoalColAt rcoalCount rcoalEndAt rcoalLineAt redunCount

**Kind 2: types of the built-in methods of std** (15)

- `std_exports`: TyArray TyFunc TyMap TyNullable TyPrim TyUnion TyVar bitcastArgTy declTyOf tyAt tyElemOf tyIsNewtypeBrand tyKeyOf tyToStr tyValOf

**Kind 3: goes** (96)

- `cli`: setTestEmitRefusal
- `driver`: abiKindOfDeclared abiParamKinds abiResultKind abiScalarKeys canonRestoreSpellings checkProgram checkStateReset checkedDrop ckRootsSet dfeByRef elabErrorCount elabJoinDemandsReset elabKeyInputsReset elabPrepare elabValueSlotReset emitErrAt emitErrCursorAt emitNameSection emitProgram esDumpText exportGlobalShownRows exportPublicNames exportTargetSlots fnOwnResultKind fnrepDecidedReset initChecker initMovesApply isATy isMapTy isMkArrTy isSTy lvValuesReset memImported memSharedCalls memUsed monoColsReset phaseEnterTop reExpName reExpTarget reachFirstCompute reachFirstLive reachFirstReset rfDeclName rfHeldSet rfPreCheckSet rfStem rlElemName sDeclared sIsRefRow sNames sidKeyedTablesReset topLetScalarOf typeOrderOldOf uVarRow uVariants unionArmsStoreMembers unionBankArmsSet unionHoldsBody variantHeap vrIndexReset widthsOwed widthsReset
- `entry`: asgNegCount checkStatsAt checkStatsCount checkStatsLen clsCensusAt clsCensusCount clsCensusLen elabLateAt elabLateCount elabLateLen irShadowRowAt irShadowRowCount irShadowRowLen irShadowRowN probeJoinTailRollback probeNarrowRollback probeNodeTyRollback probeRollbackArm probeRollbackRowAt probeRollbackRowCount probeRollbackRowLen probeRollbackRowN probeRollbackSkipSet rowDumpAt rowDumpBuild setClsCensus setRequireClaim setTestClaimRefusal setTestCompilerTrap setTestEmitRefusal setTestUnsupported
- `invalid_report`: irShadowRowCount irShadowRowText


## The files that go

arrow_compose arrow_sites binding_regions block_body check_access check_adopt_terms check_alias_transparent check_annot_resolve check_arrow check_arrow_facts check_arrow_shapes check_asg_rows check_assignable check_at_call check_bare_brace check_bind_adopt check_bind_rows check_builtin_methods check_call_bounds check_call_brands check_call_resolve check_call_retire check_callee check_calls check_canon_key check_canon_raw check_capture_loss check_capture_rows check_capture_walks check_capture_widen check_cast_bound check_coal check_container_lits check_core_state check_covar_pins check_covar_write check_cr_walk check_cstr_probe check_cstr_rows check_ctn_lit_bind check_cursor check_decl_scan check_definite check_demands check_diag_text check_discarded check_effect_rows check_elab_cap check_emit_queries check_empty_pin check_empty_pin_raise check_escape_parts check_exp_obs check_expected check_findings check_fit_rules check_flat_layout check_fn_decl check_fn_lit_sites check_fn_tag check_fn_tag_facts check_fn_tag_sig check_gen_alias_anns check_generic_args check_getter_effects check_getter_walk check_guard check_hand_back check_hole_identity check_hole_links check_hole_pins check_hole_rows check_identity check_if_value check_iface check_infer_groups check_infer_ret check_infer_rows check_inferred_return check_init_order check_inline_lit_union check_inst_keys check_intrinsic_values check_join_tail check_json_shape check_jt_state check_lam_chain check_lbi_notes check_leaf_steps check_list_origin check_list_union check_lit_never_msgs check_lit_union_spell check_lit_widen check_literal_width check_literals check_map_undo check_match check_match_desugar check_match_heads check_match_hoist check_member_binding check_member_call check_messages check_mismatch check_mismatch_notes check_nar_store check_nar_written check_narrow_ends check_narrow_flow check_narrow_paths check_nj_gate check_nj_join check_node_rules check_node_tys check_null_holes check_num_adopt check_num_lit_state check_num_lits check_obj_shape check_open_join check_operators check_opt_chain check_overload check_pin_hints check_pin_refusals check_pins check_place_ids check_place_sig check_places check_poly_growth check_program check_query check_range_var check_rcw check_rec_adopt check_rec_adopt_rows check_rec_cons check_rec_cons_ops check_rec_drop check_rec_fresh check_rec_rows check_record_origins check_record_writes check_redundant_annot check_redundant_ret check_ref_list_view check_relate_core check_ret_name_shapes check_ret_names check_retag_rows check_rollback check_row_param check_rtp_hold check_scopes check_self_held check_set_bind check_set_pins check_shape_decl check_shape_discharge check_shape_record check_shape_tpl check_side_rows check_state check_state_reset check_statements check_stats check_store_rep check_subst check_subst_fold check_sym_occ check_top_level check_tp_arm_writes check_tp_bound check_tp_join check_ty_relate check_ty_rep check_typaram_bare check_type_shape check_type_test check_typeof check_types check_unconsumed check_union_arm check_union_arm_msgs check_union_inst check_union_mint check_user_spelling check_value_join check_wide_lits check_width check_width_slot check_write_effects check_write_scan const_init const_lets const_walk elab_facts elab_fn_id elab_reach_state elab_reads elab_slot elab_stub elab_walk_keys elab_work emit_abi_kind emit_anon_fields emit_atom_kinds emit_base emit_bundle emit_capture_frames emit_classify emit_closure_callee emit_closure_sites emit_cls_census emit_collect emit_dts emit_elab emit_eq_rows emit_field_codes emit_fn_ret_kinds emit_fn_scans emit_if_arm_values emit_inst_key emit_join_records emit_lam_tpl emit_list_rep emit_lit_atoms emit_local_scope emit_local_slots emit_map_twins emit_map_value_slots emit_mono emit_mv_slots emit_nullable_rets emit_obj_lit_fits emit_plan_arm_lead emit_plan_coerce emit_plan_if_join emit_plan_if_tail emit_plan_list emit_plan_map emit_plan_null emit_plan_union emit_query emit_reach_first emit_rec_field_codes emit_ref_list_kinds emit_rep emit_rep_slot emit_rewrite emit_row_dump emit_sections emit_shape_intern emit_shape_rows emit_sig_tokens emit_start_block emit_state emit_str_parts emit_struct_order emit_ty_canon emit_ty_seal emit_type_order emit_union_atoms emit_union_casts emit_union_registry emit_union_tykey emit_union_tykey_text emit_value_sites emit_variant_sig env_share fn_param_key fn_ret_shadow fnrep_call_key fnrep_call_keys fnrep_clo_index fnrep_conv fnrep_decided fnrep_early_slots fnrep_list_slot fnrep_param_kind fnrep_state generic_alias global_reach held_flow hole_lit_defaults inst_adopt inst_adopt_state inst_alloc_open inst_arm_names inst_built_row inst_built_row_state inst_call_reach inst_call_reach_state inst_copy_reads inst_copy_table inst_credit_state inst_delivered inst_delivered_state inst_delivery inst_frame_keys inst_is inst_key_bind inst_lit_rows inst_lit_width inst_live inst_made inst_made_state inst_ret_credits inst_shape_keys inst_sig_demand inst_src inst_tpl_answers inst_ty inst_value_keys inst_walk_state ir_build ir_build_ref ir_deliver ir_fnrep ir_lift_scan ir_member_rung ir_rep ir_reps json_walk lazy_check lower lu_arm_row mem_layout memo mono_cols mono_orig mono_slot_loops mono_walk name_section nul_fn_test ov_pick phase_release phase_release_top pin_spell place_class reach_key record_rows ret_storage scan_widths tag_open_rows tag_set_at tpl_hole trap_build typecheck tyquery unwritten_read value_reach wasmEmit write_sites
