# TESTDUP-1: which tests can fail alone (2026-12-04/05)

The question came from the owner: how many tests can never be broken without breaking some other test as well? The coordinator ruled the scope, the budget and the deletion bar. This file is on the measurement branch `claude/testdup-scan`, which is not for merge. Base: master b343c1a0.

## Method

1. **Coverage pre-filter.** Coverage was taken on a `--names` seed instrumented with binaryen `--log-execution`, so each compile records the function entries, loops and returns it hits.
   - The 28,372 corpus programs (cases, probes, distilled cells/ and named/) ran through `scripts/fn-coverage.ts --per-program` (#11803), in 893 CPU-s.
   - The 347 gate test files ran one at a time through a host hook (`$VL_COVER_DIR`) and a JS preload.
2. **Mutants.** Each mutant flips one byte of the seed at a comparison or add/sub opcode, inside a compiler function the target reaches. No rebuild is needed, and nothing is written to `build/`; the host loads the mutant through `$VL_SEED_SWAP`.
   - The rarest-reached functions go first.
   - The operator was a boundary flip (lt↔le) at first, then a full negation (lt↔ge, eq↔ne, add↔sub). Each record carries `mut`.
3. **Kill.** A kill is a test that passed on the un-mutated seed and fails under the mutant.
4. **Co-catcher search.** For every kill, the scanner looks for another failing unit, in this order:
   - every other file that reaches the function;
   - the corpus oracle, restricted to the cases that reach it;
   - the distilled corpus;
   - the capability probes;
   - the filed witnesses.

   **A** counts the kills that no other unit caught. A run killed by a signal or a harness error is TAINTED and never counts as a catch.
5. **Stopping rules** (coordinator ruling):
   - A target stops at its first alone kill.
   - Files at ≥40 CPU-s get 5 attempts; the rest get 10.
   - The C4 cluster got N=10 kills.
6. **Deletion bar.** A=0 over ≥10 kills, with every co-catch record re-run under the taint check.

## Answer

| | count |
|---|---|
| test files in the gate | 347 |
| reach no compiler function (tooling, LSP, host, meta) | 51 |
| reach a compiler function nothing else reaches (presumptively non-redundant) | 60 |
| scanned with mutants | 56: DUP-1's 6 named files, the 30 costliest by CPU, a random 20 |
| shown NON-REDUNDANT (a mutant fails it alone) | 13 |
| never alone, at K≥10 (meet the bar) | 3 (the C4 cluster) |
| never alone, at K<10 (unjudged) | 32 |
| no kill in their attempts (unjudged) | 8 |

**Random 20** (fixed seed 20261205, drawn from the 73 unscanned compiler-reaching files at ≥2 CPU-s):

| | count | 95% Wilson interval |
|---|---|---|
| shown non-redundant | 4 of 20 | 8–42% |
| never alone at K 2–5 | 15 of 20 | 53–89% |
| no kill | 1 of 20 | |
| kills that were alone | 4 of 70 | 2–14% |

**The costly files:** the -O and release suites reach optimizer functions that only they reach, and they fail alone there. release_inline, release_bce, memarg_offset and invalid_module_types each have A≥1. No expensive file met the bar.

**The CPU answer.** Deleting the whole C4 cluster saves 1.7 CPU-s a gate. The CPU is in files that are either non-redundant or that this budget could not judge. Redundancy among the program units (cases and cells) is real in coverage terms, but those units cost milliseconds each.

## Deletion candidates meeting the bar: the C4 cluster

| file | lines | tests | CPU-s | K | A | tests ever killed | survivors |
|---|---|---|---|---|---|---|---|
| selfhost_native_diag_pos_test.ts | 666 | 17 | 0.9 | 10 | 0 | 16 of 17 | check_module_lint ×4, lsp_crossfile ×2, check_hygiene, lint_parse_bank, check_module_diag, emit_diag_position |
| vl/emit_diag_position.test.vl | 270 | 4 | 0.5 | 10 | 0 | 4 of 4 | vl_cli_exit ×3, vl_check_json ×2, diag_pos ×2, shared_type_param_join, touch_set, check_module_diag |
| vl/check_module_diag.test.vl | 77 | 1 | 0.3 | 10 | 0 | 1 of 1 | check_module_lint ×4, vl_cli_exit ×4, check_field_call_read ×2 |

- **Rechecks:** all 30 co-catch records were re-run under the taint check, and 30 of 30 reproduce (`recheck.jsonl`).
- **Joint deletion:** five kills were caught only inside the cluster. Each was re-searched with the cluster's files excluded, and each found an outside catcher: check_field_call_read, playground_lsp_wasm ×3 and check_module_lint (`joint.jsonl`). Deleting all three files therefore leaves every kill caught.
- **Not yet done** (testing-strategy §2):
  - a mutant aimed at each file's stated intent, not only at its rarest functions;
  - the intent folded into the survivor;
  - diag_pos's one never-killed test ("an accepted fn-set list copy names no synthesized node") moved into a survivor or justified.

## Limits

- **Mutant scope.** The mutants are byte flips of `compiler/` code only. std, the host, lsp/src and the scripts are untouched, so the 51 non-compiler files are outside any verdict.
- **Excluded tests.** Ten files hold tests that fail under the scan's harness: a broken-seed test meets the swap, or a cache test meets the disabled caches. Those tests are excluded from kill counts.
- **Gate rows not searched.** The search covers files plus the four program graders. Other gate rows (self-compile pair, ratchets, rep-fuzz, generators) were not searched, so A is an upper bound; a broader search could only lower it.
- **Weak evidence.** "Never alone" at K<10 is a candidate, not evidence. The rarest-function ordering is adversarial on purpose: it hunts for an alone kill.

## Per-file verdicts

| file | CPU-s | attempts | K | A | verdict | alone at / co-catchers |
|---|---|---|---|---|---|---|
| selfhost_native_release_inline_test.ts | 172.8 | 6 | 2 | 2 | NON-REDUNDANT | $readExports@opt_inline_scan.vl:492<br>$flatMvChecked@opt_pipe.vl:424 |
| vl-opt/union_inst.test.vl | 165.2 | 10 | 1 | 0 | unjudged: never alone at K<10 | selfhost_native_release_multivalue_test.ts ×1 |
| vl_scaling_shape_test.ts | 128.8 | 5 | 0 | 0 | unjudged: no kill |  |
| selfhost_native_release_bce_test.ts | 98.4 | 1 | 1 | 1 | NON-REDUNDANT | $stepsDown@ir_bce.vl:605 |
| selfhost_native_release_multivalue_test.ts | 74.1 | 5 | 1 | 0 | unjudged: never alone at K<10 | vl_opt_after_link_test.ts ×1 |
| vl_day_one_sampler_test.ts | 73.1 | 5 | 0 | 0 | unjudged: no kill |  |
| vl-seed/seed_cache.test.vl | 69.3 | 5 | 1 | 0 | unjudged: never alone at K<10 | vl/scan_passes.test.vl ×1 |
| vl-seed/seed_recovery.test.vl | 69.3 | 5 | 0 | 0 | unjudged: no kill |  |
| vl_memarg_offset_test.ts | 57.0 | 2 | 1 | 1 | NON-REDUNDANT | $accessOf@ir_inline.vl:725 |
| vl_buffer_view_bounds_shape_test.ts | 54.7 | 5 | 1 | 0 | unjudged: never alone at K<10 | vl-opt/view_descriptor_melt.test.vl ×1 |
| vl_compile_cache_test.ts | 51.2 | 5 | 1 | 0 | unjudged: never alone at K<10 | vl_compiler_trap_banner_test.ts ×1 |
| vl-instruments/emitter_state_audit.test.vl | 48.4 | 5 | 1 | 0 | unjudged: never alone at K<10 | corpus oracle ×1 |
| selfhost_native_release_shape_test.ts | 46.7 | 5 | 0 | 0 | unjudged: no kill |  |
| vl_capability_probes_port_test.ts | 41.4 | 5 | 1 | 0 | unjudged: never alone at K<10 | vl/scan_passes.test.vl ×1 |
| selfhost_native_release_escape_test.ts | 39.0 | 3 | 2 | 1 | NON-REDUNDANT | $stays@opt_escape.vl:549 |
| vl-instruments/check_filed_witnesses.test.vl | 37.2 | 10 | 1 | 0 | unjudged: never alone at K<10 | vl/diag_span.test.vl ×1 |
| vl_invalid_module_types_test.ts | 33.2 | 10 | 3 | 2 | NON-REDUNDANT | $isMapTy@emit_state.vl:2522<br>$isMkArrTy@emit_state.vl:2505 |
| node/parse_replay.ts | 32.2 | 1 | 1 | 1 | NON-REDUNDANT | $parseReplayStat@parse_bank.vl:100 |
| vl_distilled_tools_test.ts | 31.9 | 10 | 1 | 0 | unjudged: never alone at K<10 | vl_regress_seed_arg_test.ts ×1 |
| vl_compile_gc_test.ts | 29.9 | 10 | 2 | 0 | unjudged: never alone at K<10 | selfhost_native_align_test.ts ×1, vl-opt/union_inst.test.vl ×1 |
| selfhost_native_release_melt_test.ts | 29.2 | 10 | 2 | 0 | unjudged: never alone at K<10 | vl_addr2line_test.ts ×1, vl_initial_memory_test.ts ×1 |
| node/iface_hash.ts | 28.3 | 1 | 1 | 1 | NON-REDUNDANT | $ifaceHashKeyLen@iface_hash.vl:2812 |
| node/shared_instance_diff.ts | 25.2 | 10 | 0 | 0 | unjudged: no kill |  |
| vl-opt/opt_folds.test.vl | 24.8 | 8 | 5 | 0 | unjudged: never alone at K<10 | selfhost_native_release_leaf_test.ts ×1, selfhost_native_align_test.ts ×3, vl_addr2line_test.ts ×1 |
| selfhost_native_opt_test.ts | 20.8 | 1 | 1 | 1 | NON-REDUNDANT | $writeVals@wasm_write.vl:323 |
| vl_sweep_test.ts | 20.5 | 10 | 2 | 0 | unjudged: never alone at K<10 | vl_regress_seed_arg_test.ts ×2 |
| selfhost_native_align_test.ts | 17.3 | 17 | 5 | 1 | NON-REDUNDANT | $checkCastToNull@check_operators.vl:2834 |
| selfhost_native_release_bounds_test.ts | 16.0 | 10 | 2 | 0 | unjudged: never alone at K<10 | selfhost_native_release_inline_test.ts ×1, selfhost_native_release_multivalue_test.ts ×1 |
| vl_seed_gc_headroom_test.ts | 15.7 | 3 | 1 | 0 | unjudged: never alone at K<10 | vl_ratchet_hold_test.ts ×1 |
| vl_capability_matrix_test.ts | 15.3 | 6 | 1 | 0 | unjudged: never alone at K<10 | corpus oracle ×1 |
| vl-opt/value_box_agreement.test.vl | 11.3 | 10 | 0 | 0 | unjudged: no kill |  |
| vl-opt/rec_sroa.test.vl | 9.3 | 10 | 4 | 0 | unjudged: never alone at K<10 | selfhost_native_release_inline_test.ts ×1, selfhost_native_release_multivalue_test.ts ×2, selfhost_native_opt_test.ts ×1 |
| vl_inventory_ls_test.ts | 8.6 | 9 | 5 | 0 | unjudged: never alone at K<10 | selfhost_native_align_test.ts ×2, vl/fmt_scale.test.vl ×1, vl/check_cost.test.vl ×1, vl/scan_passes.test.vl ×1 |
| vl-scripts/script_ports.test.vl | 8.3 | 8 | 5 | 0 | unjudged: never alone at K<10 | vl/profile_fuel_weight.test.vl ×1, vl_capability_matrix_test.ts ×3, vl_census_generators_test.ts ×1 |
| vl_std_math_grade_test.ts | 7.4 | 10 | 4 | 0 | unjudged: never alone at K<10 | vl/dfe.test.vl ×1, vl/fmt_scale.test.vl ×1, vl/check_cost.test.vl ×1, vl/as_cast_trap_message.test.vl ×1 |
| node/instance_state_leak.ts | 6.6 | 10 | 4 | 0 | unjudged: never alone at K<10 | corpus oracle ×3, vl_check_fix_test.ts ×1 |
| vl-scripts/lint_ratchets.test.vl | 5.9 | 9 | 5 | 0 | unjudged: never alone at K<10 | vl_budget_mode_test.ts ×3, vl-scripts/budget_merge.test.vl ×2 |
| vl_memo_generation_test.ts | 5.7 | 6 | 5 | 0 | unjudged: never alone at K<10 | vl_census_generators_test.ts ×5 |
| node/deep_else_chain.ts | 4.8 | 1 | 1 | 1 | NON-REDUNDANT | $armInline@format.vl:3165 |
| vl/invalid_module_position.test.vl | 4.0 | 9 | 5 | 0 | unjudged: never alone at K<10 | node/playground_claim_invalid_module.ts ×1, vl_check_codegen_test.ts ×4 |
| vl_engine_test.ts | 3.8 | 1 | 1 | 1 | NON-REDUNDANT | $srcFunctionNameOut@src_rows.vl:159 |
| vl_seed_size_test.ts | 3.3 | 10 | 3 | 0 | unjudged: never alone at K<10 | vl/fmt_scale.test.vl ×1, vl/as_cast_trap_message.test.vl ×1, vl/check_batch_frame_reset.test.vl ×1 |
| node/lsp_wasm_checker.ts | 3.1 | 9 | 2 | 1 | NON-REDUNDANT | $upeScalarLeaf@lint.vl:956 |
| node/lsp_scope_module_key.ts | 2.8 | 9 | 5 | 0 | unjudged: never alone at K<10 | node/lsp_undisplayable_type.ts ×2, node/lsp_utf16_columns.ts ×1, node/lsp_crossfile_wasm.ts ×2 |
| vl_list_walk_hoist_test.ts | 2.6 | 10 | 4 | 0 | unjudged: never alone at K<10 | corpus oracle ×1, vl/hoist_trap_iteration.test.vl ×1, vl/list_index_trap.test.vl ×1, vl/ir_require_claim.test.vl ×1 |
| vl-scripts/queue_candidate.test.vl | 2.6 | 7 | 5 | 0 | unjudged: never alone at K<10 | vl_fmt_test.ts ×2, vl/fmt_scale.test.vl ×1, node/lsp_organize_imports.ts ×1, node/bulk_readback.ts ×1 |
| vl_seed_provenance_test.ts | 2.5 | 10 | 3 | 0 | unjudged: never alone at K<10 | vl/engine_fail_offset.test.vl ×1, vl/ir_require_claim.test.vl ×1, node/minted_annot.ts ×1 |
| vl_dup_census_test.ts | 2.3 | 10 | 5 | 0 | unjudged: never alone at K<10 | vl_seed_gc_headroom_test.ts ×1, node/shared_instance_order.ts ×1, vl-scripts/profile_rank.test.vl ×1, corpus oracle ×1, vl/host_agreement.test.vl ×1 |
| node/lsp_signature_help_wasm.ts | 2.2 | 1 | 1 | 1 | NON-REDUNDANT | $sigIdentAt@check_query.vl:1573 |
| vl_help_test.ts | 2.2 | 10 | 4 | 0 | unjudged: never alone at K<10 | vl/cli_args_entry.test.vl ×3, node/cli_args_entry.ts ×1 |
| node/shared_memory.ts | 2.1 | 10 | 4 | 0 | unjudged: never alone at K<10 | node/shared_memory_bands.ts ×3, vl_import_memory_test.ts ×1 |
| selfhost_native_diag_pos_test.ts | 0.9 | 5 | 0 | 0 | unjudged: no kill |  |
| selfhost_native_diag_pos_test.ts | 0.9 | 30 | 0 | 0 | unjudged: no kill |  |
| selfhost_native_diag_pos_test.ts | 0.9 | 21 | 10 | 0 | never alone, K≥10 (meets bar) | vl/check_module_diag.test.vl ×1, vl/emit_diag_position.test.vl ×1, node/lsp_crossfile.ts ×2, vl/check_hygiene.test.vl ×1, node/lint_parse_bank.ts ×1, vl/check_module_lint.test.vl ×4 |
| vl/emit_diag_position.test.vl | 0.5 | 42 | 10 | 0 | never alone, K≥10 (meets bar) | vl_check_json_test.ts ×2, selfhost_native_diag_pos_test.ts ×2, vl/vl_cli_exit.test.vl ×3, vl/shared_type_param_join.test.vl ×1, vl/touch_set.test.vl ×1, vl/check_module_diag.test.vl ×1 |
| vl/check_module_diag.test.vl | 0.3 | 62 | 10 | 0 | never alone, K≥10 (meets bar) | vl/check_module_lint.test.vl ×4, vl/vl_cli_exit.test.vl ×4, vl/check_field_call_read.test.vl ×2 |
