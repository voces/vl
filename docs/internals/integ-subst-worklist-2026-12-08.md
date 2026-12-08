# integ-subst: the work list of the substitution-only reader, 2026-12-08

INTEG-1, under ruling A of #11060 (the delete-first integration branch `claude/integ-subst`). On
the branch, `elabNodeTyAt` (`compiler/emit_elab.vl`) reads a node's type at an instance as the
template's type under the instance's binding. At the root it reads the template's own type, and
only where that type is closed. The source selection is deleted:

- `inst_src.vl`'s `instSrcOf` and `instSrcNote`, the counts, and the installed read hook;
- the argument-callee pick, `monoArgInstFe` and its producer in `emit_mono`;
- the root-call pick, `elabRootCallTy`;
- the let-initializer and hole-pin fallbacks inside the reader.

One template fact is added. A parameter keyed by a storage entry `$rep.<i>` is the template's
variable for its own type, and a read of it takes the meet of the binding and the read's template
type (`elabRepReadTy`). A missing fact reads -1 at the reader, and the breakage below is what
remains.

Measured on branch head `96bb4a4a4b` (seed built from it, with the master seed `3110fb2ecd` as the A side).

## Readings

| instrument | master | branch |
|---|--:|--:|
| self-compile | fixpoint | **fixpoint** (byte-identical second stage) |
| `regress.vl` lost `runs` classes | 0 | **121** of 266,032 census cells (17 of them clause 1, below) |
| `regress.vl` floor → silent | 0 | 0 |
| `tests/cases` corpus oracle failures | 0 | **250** (shards 159 / 60 / 18 / 13) |
| I3 census mismatch pairs (`scripts/i3-groups.vl`) | 1,885 | 1,885 (the census grades the template, not the reader) |
| reader pairs: the old reader closed, and substitution open or different | — | 5,478 in 1,369 programs |

The census columns do not depend on the reader. The "reader pairs" row is read from the census
dump's `read=` column, which is the old reader's answer. 3,183 of those pairs in 639 programs sit on a `$rep.` key,
which `i3-groups.vl` excludes. The branch's `$rep` rule targets their Param and Ident reads
(3,172 of them), and they have not been re-measured.

**Clause-1 outcomes on the branch** (a caller fell back when the reader answered -1):
- regress: 10 cells build invalid wasm (`d17974_*`, `d17997_forward_direct_two`), 5 print a wrong
  value (`d18022_gnest_open_f64`, `d18037_*`), and 2 trap (`lt_r2a_002`, `lt_r2a_009`);
- corpus: 12 invalid modules, 3 traps (illegal cast ×2, indirect call signature ×1), and 1 log mismatch.

A compiler trap (`numUnionBinTail` handed `njScalarTy`'s -1 on) is fixed on the branch.

## Families, by ablation

Each lost cell was run under scratch compilers that restore one deleted source:
- `rec`: the elaboration's record where substitution is open;
- `recall`: the record over substitution;
- `root`: the root-call pick;
- `callee`: `elabCalleeTyOf`;
- `let`: the let-initializer and hole-pin fallbacks.

`callee` and `let` recover nothing. In the tables, a cell counts under the first family whose source recovers it.

| family | missing template fact | regress cells | corpus cases | census pairs | witness |
|---|---|--:|--:|--:|---|
| **F1 call-site delivery** | an argument (and the call's result) types at the callee's parameter (result) under the key the call reaches (`elabCallInstFrom`), at the root too | ~52 (d17974 ×16, d17997 ×14, d17679 ×5, d15221 ×6, d18022/d18037 ×5, `lt_r2a_045/066/067`, a4 ×2) | 117 (110 argument, 7 root call) | not graded: the census grades keyed nodes only | `named/d17974_called_unann_direct_one` |
| **F2 instance width** | a literal type variable in the template (C2); a join over the instance's members (C6); the instance's own column (C5) | ~31 (d3079 ×24, `mty_*_maparr` ×4, d15318 ×2, `chf_tparam_union_default`) | 17 | C2 455, C6 314, C5 19 | `named/d3079_add0_x7_f64` |
| **F3 function-valued holes and narrowing** | the arrow bound from call sites (A1), the same one level down (holder), the call typed `ret(?f.0)` (ret-entry), the meet of a parameter and its test (C7), a generic callee's own type parameter (F4d), and an open template (open-tpl) | ~38 (lt_r2a ret-entry ×13, lt_r2c ×7, d3469 ×7, d18424 ×4, lt_inst ×3, a3/a4b ×2, late_round ×1) | 49 | A1 184, holder 120, ret-entry 116, C7 217, F4d 57, open-tpl 286, elab-error 117 | `named/lt_r2a_003`, `named/d18424_result_pushed_f64` |
| **F4 holder slot facts** | a `let` holding function values, typed by `elabSlotTys` (`elabHolderSlotTy`), where the elaboration's own record is open | (inside the `recall` cells) | 64 | 125 reader pairs in 23 programs | `tests/cases/closures/capture-cell-hole-lambda-seed-flipped-in-generic-body-at-two-types.vl` |

The cell counts are approximate (~) where one cell's program carries two families' rows. Each count
places the cell under the first family whose ablation recovers it.

## Recommended split (ruling C)

1. **F1 comes first, on the integration branch itself (INTEG-1).** It holds every clause-1 cell (the
   10 invalid wasm, the 5 wrong values) and the largest corpus share (117). Its fact, the callee
   key per call, is also the one F3's ret-entry reads to type a call's result. It is one mechanism:
   a delivery position reads its parameter's template type under the callee's key, replacing
   `monoArgInstFe` and `elabRootCallTy`.
2. **Lane A: F2 instance width** (C2/C6/C5). Its files are the checker's literal solve and the
   template column (`check_*`, `emit_elab`'s join readers). It is disjoint from F1's call positions.
3. **Lane B: F3 function-valued holes and narrowing** (A1/holder/C7/F4d/open-tpl). It starts once
   F1 lands on the branch, because ret-entry and A1's call nodes read F1's callee key. **F4 goes to the FNREP lane** with
   R3: it is the function-storage slot fact that ruling B schedules for deletion, and R3's deletion
   starts on this branch.

## Reproducing

The branch seed is `scripts/refresh-compiler.sh`. Its provenance step needs a working compiler to
run `seed-provenance.vl`, and until F1 lands the branch seed may not run that script. If the step
fails, rerun it with `COMPILER=<master seed>`. The census follows
[`inst-i3-census-2026-12-03.md`](inst-i3-census-2026-12-03.md) §Reproducing over the same 28,460
programs. The corpus shards run one at a time (`deno test -A --no-check tests/cases_wasm_<k>_test.ts`),
because four in parallel exceeded this container's memory.

## The retyped-column read: the acceptance set for its deletion

The reader takes a template node's column where an emitter pass rewrote it after the elaboration
settled (`elabTplTyOf`). It stays whole until a later step deletes it (coordinator ruling,
2026-12-08). Deleting it at 197519af1d lost these 74 `regress.vl` classes that run with it; they
are that step's acceptance set. `d17101_*` (function-valued generic or set values) goes to F3;
the emitter rewrites (capture cells, lifted bindings) stay unowned until F3 lands. The 65
`d3079_*` / `mty_*maparr` classes run without it (#12418 writes their fact).

```
d15221_get_dbl d15221_get_half d15221_getb_dbl d15221_getb_half d15221_rebget_dbl 
d15221_rebget_half d17101_list_result_argument_unann 
d17101_list_result_called_open_alias_called_beside_ann 
d17101_list_result_called_open_alias_called_beside_unann 
d17101_list_result_called_open_argument_ann d17101_list_result_called_open_argument_unann 
d17101_list_result_called_open_array_element_ann 
d17101_list_result_called_open_array_element_assign_ann 
d17101_list_result_called_open_array_element_assign_unann 
d17101_list_result_called_open_array_element_unann d17101_list_result_called_open_array_push_ann 
d17101_list_result_called_open_array_push_unann d17101_list_result_called_open_binding_ann 
d17101_list_result_called_open_binding_unann d17101_list_result_called_open_block_bare_ann 
d17101_list_result_called_open_block_bare_capture_ann 
d17101_list_result_called_open_block_bare_capture_unann 
d17101_list_result_called_open_block_bare_unann d17101_list_result_called_open_block_if_ann 
d17101_list_result_called_open_block_if_capture_ann 
d17101_list_result_called_open_block_if_capture_unann 
d17101_list_result_called_open_block_if_unann d17101_list_result_called_open_block_while_ann 
d17101_list_result_called_open_block_while_capture_ann 
d17101_list_result_called_open_block_while_capture_unann 
d17101_list_result_called_open_block_while_unann 
d17101_list_result_called_open_called_directly_ann 
d17101_list_result_called_open_called_directly_unann 
d17101_list_result_called_open_closure_capture_ann 
d17101_list_result_called_open_closure_capture_unann d17101_list_result_called_open_fn_body_ann 
d17101_list_result_called_open_fn_body_capture_ann 
d17101_list_result_called_open_fn_body_capture_unann d17101_list_result_called_open_fn_body_unann 
d17101_list_result_called_open_global_assign_ann 
d17101_list_result_called_open_global_assign_unann d17101_list_result_called_open_global_init_ann 
d17101_list_result_called_open_global_init_unann d17101_list_result_called_open_local_assign_ann 
d17101_list_result_called_open_local_assign_unann d17101_list_result_called_open_map_set_ann 
d17101_list_result_called_open_map_set_unann d17101_list_result_called_open_map_value_ann 
d17101_list_result_called_open_map_value_unann 
d17101_list_result_called_open_struct_field_assign_ann 
d17101_list_result_called_open_struct_field_assign_unann 
d17101_list_result_called_open_struct_field_init_ann 
d17101_list_result_called_open_struct_field_init_unann 
d17101_list_result_called_open_through_ap_ann d17101_list_result_called_open_through_ap_unann 
d17101_list_result_through_ap_unann d17881_identity_called_open_alias_called_beside_ann 
d17881_identity_called_open_through_ap_ann 
d17893_choice_of_hole_fns_delivery_positions_kept_running 
d17893_choice_of_hole_fns_handed_through_generic_identity d18424_result_pushed_bool_control 
d18424_result_pushed_f64 d18424_result_pushed_string d18424_two_calls_two_types 
d18676_recursive_member_hole_param d3469_closure_field d3469_nonnull_closure d3469_set_body 
d3469_witness dord004 dord010 lt_r2c_021 lt_r2c_104 lt_r2c_105 
```

## F1 closed, 2026-12-08 (head ee26c824b6)

Every F1 regress cell runs. That covers d17974, d17997, d17679, d15221, d18022 and d18037, and
`lt_r2a_045/066/067/053/054/055`. The mechanism is in [`inst`](../architecture/inst/README.md), How
it works. `regress.vl` loses 44 classes (was 121). Two of them are clause 1: `lt_r2a_002/009`,
function identity through a type parameter, which is F3. The corpus oracle fails on 86 cases
(was 250).

Still open: `a4_f4a`/`a4_f4e` are a hole lambda returned by a call and keyed only by a later
call through its binding (F3). `d16279_witness`/`d16279_bound_index` run on F1 alone and refuse
in `monomorphize` once FNREP R3a is merged; that is an interaction, unowned. Reads derived from a
`$rep.` storage parameter (`q[0]` typed at the declared element, `closures/readonly-fn-list-*`)
are unowned.
