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

Six corpus cases join the set: `closures/hole-fn-list-param-arm-{alias,alias-and-direct-call,constant-index,direct-call,members-return-closed,runtime-index}`. Each one's call through a list element, `v[ix](inc5)`, reads a source template of `_` while its instance copy's column holds `(i32) => i32` (INTEG-F4's probe at 406c2a0336).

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
are unowned. `closures/hole-fn-list-param-arm-one-member` is a value call through a one-member
list that reaches its member's instance. `elabDeliveredAt` instantiates the hole-function argument
at that instance's parameter (`(i32) => i32`), while the storage keeps the argument's identity,
and the result is a loud `rep unsup` (one cell; no mechanism added for it).

## F1b: reads derived from a covariant storage parameter (open; design reviewed)

**The defect.** A readonly function-list parameter of a storage-parametric function (D17816) is
instanced per argument storage (`$rep.<i>`). The branch reader binds the parameter and its plain
reads (`elabRepReadTy`), but every node the checker derived from its declared type keeps that
type: an element read, a call of an element, `for h in q`, an alias. The emitter then builds
invalid wasm or a trapping indirect call.

**The probes.** Each runs on master and fails on the branch (bbf12ddb4f). The shared prelude is
`function inc(a: i32) { return a + 1 }`, `type W = (x: i32) => i32 | f64`, `const b = [inc]`.

| probe | body | branch |
|---|---|---|
| p7 | `function take(q: readonly W[]) { const v = q[0](3); if v is i32 { print(v + 1) } else { print(v) } }` `take(b)` | trap: indirect call type mismatch |
| p13 | `function t(q: readonly W[], i: i32) { const w = q[i](3); return w }` `print(t(b, 0))` | trap |
| p10 | `take(q) { print(q[0](3)) }`; in `f()`: `const c = [inc]`, `const y: readonly W[] = c`, `take(y)`, `print(y[0](2))` | trap |
| p1 | `take(q) { for h in q { print(h(3)) } }` | refused (narrowed read) |
| p2 | `take(q) { const r = q; print(r[0](3)) }` | refused (convert list -> list) |
| p3, p6, p8 | `const g: W = q[0]`, `ap(q[0])`, `const h = q[0]` | refused (convert closure -> closure) |
| corpus | `closures/readonly-fn-list-alias-held-at-its-storage.vl`, `closures/readonly-fn-list-param-wide-call-first.vl` | invalid wasm |

**The design.** The architecture-reviewer's verdict is BY CONSTRUCTION WITH NOTED DEVIATIONS,
for an element-level variable:

1. In `check_fn_decl.vl:fnDeclDeclareParams`, a parameter for which `fnStorageParametric(fd)` and
   `roFnListTy` hold is bound in the body scope at `readonly $E[]`. `$E` is a `TyVar` (binder: the
   declaration; index: the parameter, the slot `$rep.<i>` names). The signature keeps
   `readonly W[]`.
2. A value of type `$E` used anywhere but itself, a call included, is delivered at its bound
   through the existing seam (`fvaAdapt` → `fvaAdaptCovRead`). `fvaCovRead`'s Index/Ident
   spelling test becomes the type test "`srcTy` is a storage variable", so its arms are deleted.
3. One rule in `elabSubstOpen`: `$E` takes the element of the key's `$rep.<i>` entry, else the
   declared element (the root frame too).
4. Union-annotated parameters and unwritten rows keep the meet (`elabRepReadTy`): their binding
   is a type the template names.

**Page edits owed** (`inst`):
- How it works: the sentence from item 4.
- The gap bullet "The instance key carries storage and delivered-rep entries…" says that
  covariant storage is a template variable.
- Interface: add `fnDeclDeclareParams` and `elabSubstOpen`.
- Prevents by construction: a node derived from a storage-keyed parameter typed at its declared
  type while its operand is built at the storage.

**Predicted neighbours:**
- `q.map((h) => h(3))` (already fails on master);
- `{ fs: q }`;
- `[...q]`;
- `() => q[0](3)`, which must bind `$E` from the encloser's key.

## FNREP R4's acceptance set from F3 (INST-13, 2026-12-08, head 63d7e36e54)

Coordinator ruling, 2026-12-08: these cells close with FNREP R4, not with an inst reader. Each runs
on master and refuses loudly on the branch. The cause is function storage: a function value whose
type the branch closes is held at a tag, and `fn-param-key` defers that case to R4.

- **A1 (open-arrow keys).** Closing a key's open arrow from the member instances run through the
  parameter types a literal of tag-stored parameters at a closed arrow. The literal is then built at
  closure storage, and 26 running cells build invalid wasm (architecture-reviewer: PER-ROW, the fact
  is `fn-param-key`'s).
  - `lt_r2c_026` and `lt_r2c_028`: `fwd([g, h], "u")`. The list of parameters `[g, h]` is typed
    `((_) => _)[]` at the key `?runJoined.0=(_) => _`, so its element storage is unsup.
  - `late_round_hole_list_handed_on_whole_or_through_const`: the same shape, at `fwd([g, h], 7)`.
- **F4d, delivery at a closed arrow.** F1 types an argument at its callee's closed bind-row arrow
  (census `rd`: new=`(i32) => i32`, elab=`(_) => _`). The callee key carries no `$fs` entry, because
  the call is inside an instance. The IR then wants a closure where the value is a tag. Master builds
  every one of these Direct or Tag (each parameter is `i32`).
  - `a3_f2_fn_arg`, `lt_r2a_051`, `lt_r2a_052`: `convert i32 -> closure` at `k(id)`.
  - `lt_r2a_050`: `call of a non-declaration` at `g("abc")`.
- **The holder `let` (worklist F4).** `dord024`, `lt_r2d_016`,
  `late_round_written_let_handed_only_to_open_param_at_two_types`: "the reassigned function binding
  is called at more than one argument type".

F3 keeps one open item: `a4_f4e_unkeyed_param` (`const h = g(1); h(2)`, where `g` holds a maker).
The elaboration records no value call from `h(2)` to the lambda instance `{?#L6.0=i32, ?mk.0=i32}`,
because `elabSetCallRows` skips a lone lambda member called by value. The fact it lacks is a maker's
returned lambda, keyed per call. It stays an F3 item until it shows as a family with more than this
one cell.
