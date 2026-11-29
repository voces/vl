# Type hash-cons, the function rows: design and measured case (lane CENSUS), 2026-11-29

The coordinator asked for the design of interning at mint, starting from the measured case: about
75% of type rows are duplicates (`VL_CHECK_COST`). This note is docs only and changes no compiler
code. It answers the four questions of the brief:
- the per-declaration facts stored on a row;
- the order of the steps;
- the interactions;
- the win.

It continues `2026-11-14-type-hashcons-design.md`, whose §3.2 deferred interning on the checker
side to L2. S2a (#10824) since interned list, map, nullable, negation and union rows.

Every count comes from a probe compiler built from `origin/master` at 4f7214b2e into a scratch path,
and is read from the self-compile (`vl build compiler/entry.vl`) or self-check (`vl check`). The
tree was restored after each probe. §A gives the commands.

## 0. Summary

- **The duplicates are function rows, and almost nothing else.** The arena ends at 110,366 rows,
  27,338 of them distinct. 84,570 are `TyFunc` rows, but only 4,113 of those are distinct, so
  function rows are 77% of the arena and 98% of its duplicates. Lists (14,268 rows), maps (2,570)
  and unions (4,228) are already about one row per distinct type as minted, because S2a interns
  them.
- **Four mint sites make 84,064 of the 84,570 function rows.** Each function check mints its
  signature three times: its value, its binding and its symbol. The top-level hoist mints a fourth.
- **These rows are minted and carried, but hardly ever compared.**
  - Of 5,142,079 outermost `assignable` calls in the self-check, 255 have a function row on both
    sides.
  - 185 of those miss the memo, and all 185 are shallow-equal (same child ids).
  - So interning function rows would add at most 185 memo hits.
- **The estimated win is under 0.1% of build fuel and under 0.1% of allocations.**
  - A row costs about three allocations (the record, the parameter list and its backing).
  - About 49,000 removable rows is about 150,000 of 246,946,013 allocations, about 0.06%.
  - Minting does not show in the fuel profile at all: `addTy` is below the sampler's resolution.
- **Recommendation: do not schedule this as a fuel unit.**
  - Interning function rows is worth doing for what it makes true: id equality is type equality,
    which L1 and L2 need. It is not worth doing for speed.
  - If it is scheduled, the steps in §2 are each neutral on their own. They need the two fact
    moves of §1 first, because both facts make a function row's index stand for a declaration.

## 1. The facts a function row's index carries

A row can be shared only if nothing hangs off its index that is not its content. Two things make a
function row's index stand for a declaration.

### 1.1 The return, patched in place

`TyFunc.fnRet` is written after mint at three sites:

| writer | row it writes | when |
|---|---|---|
| `finishInferredReturn` (`check_inferred_return.vl`) | `declTyOf(fnIx)`, the binding of the checked declaration | every un-annotated return, as it is inferred: a fill over the pending `-2`, or an overwrite on a re-patch |
| the fill-join re-bank (`check_relate_core.vl`, `ihPend` loop) | `declTyOf(rf)` and `nodeTyIxOf(rf)`, the binding and the declaration node's own type | rare: an `if` that is the function's one returned value, before any call reads the return |
| `resetReturnPending` (`check_side_rows.vl`) | `declTyOf(d)`, back to `-2` | the return-inference fixpoint, inside the quiet pre-pass |

The patch is in place on purpose: "existing references see the result". The readers that must move
are every holder of the patched index:
- the binding (`declTyOf`);
- `nodeTyIx` for each read of the name typed before the patch;
- any type built over the row, such as a list or record of functions minted from a read of the name.

Re-minting a row and re-pointing its holders is the forwarding that the 2026-11-15 design (§3.2,
"Forwarding is not immutability") already refused. Where the return lives instead:
- **Binding rows stay un-interned**, as S2a leaves an open row un-interned ("interned unless a writer
  can change the row in place"). A declaration's binding is per declaration by meaning, and there
  is one per declaration: the hoist (21,015 rows) and the nested-function binding at
  `check_fn_decl.vl:1247`.
- **The re-bank's second write moves to the node.** It re-mints the declaration node's type with
  `nodeTySet(rf, mkFuncTy(params, res))` instead of patching `nodeTyIxOf(rf)`; that node is the
  only holder. Then `nodeTyIxOf(rf)` is never written in place, and the value row at
  `check_fn_decl.vl:729` can be interned.
- **The full move** puts the return in a declaration-keyed column, so that `TyFunc.fnRet` of a binding
  reads `declRet[d]`. It is L2's (inferred interfaces end the patching). It would cost about +250
  lines over `fnRet`'s 400 to 835 reads, so this note does not propose it.

### 1.2 The function set, keyed by row

`elabFnSetTy: {[i32]: i32}` (`check_fn_tag_facts.vl`) maps a function row to the set of functions
a value of that type can hold. Two writers attach a set:
- **`elabFnValNote(t, d)`** (`check_elab_cap.vl`) unions `{d}` into `elabFnSetTy[t]`, where `t` is
  the type of the expression that reads function `d`. Today that is the declaration's own row, so
  the set is a per-declaration fact riding on a per-declaration row ("a function's name or a lambda
  types at its singleton `Fn#d`").
- **`elabFnSetTyMint(t, ms)`** mints a copy of `t`'s signature that carries set `ms`, once per
  `(t, set)` (`fnJoinMemo`). It is called by `elab_fn_id.vl`, `emit_elab.vl`, `check_inst_keys.vl`,
  `check_demands.vl` and `check_fit_rules.vl`, and it uses 12 direct `T.tys.push` copies in
  `check_elab_cap.vl` that bypass `addTy`.

The readers are `fnTagTyIsTagged`, `fnTagSetOfTy`, `elab_fn_id.vl` (four reads) and emit's rep:
- `repIdOf`'s `mv` mode answers `i32` for a tagged row;
- `fnTagTyIsTagged` decides the tagged rep;
- so the set changes a row's REP while it is outside the row's content.

If two functions' value rows were interned to one index, `elabFnValNote` would union both
functions into one set. That silently widens every value of that type, which is a rep change.

**Where it lives instead: the set joins the intern key.**
- A function row is interned under `(params, ret, set)`, with the set -1 for the plain signature.
- `elabFnValNote(t, d)` stops writing into `t`. It returns the row `elabFnSetTyMint(t, {d} ∪ set(t))`
  and stores that in the reading node's `nodeTyIx`, where today it notes the set on the shared row.
- `elabFnSetTyMint`'s copies then go through `tyInternRow` with the set in the key, and the 12 raw
  pushes become one interned mint.

### 1.3 Index identity as evidence

Three readers compare a type index with a binding to mean "this is that declaration's type":
- `check_call_resolve.vl:349` (`declTyOf(d) != ty`);
- `check_capture_widen.vl:193` and `check_narrow_flow.vl:3944` (`wide != declTyOf(s)`).

They read a binding, which stays un-interned under §1.1. So they keep their meaning as long as the
value row (`:729`) and the binding row (`:1247`) stay distinct indices. That is the one place where
§2's sharing must not reach: the binding is never shared with a value.

### 1.4 What is not a per-declaration fact

The binder slots of `TyVar` (`tvBinder`, `tvIdx`) are row content since stage 1, so they intern.
Per-row caches such as `tyClosedDeep`'s `tcdAns` and `tdHeight` are keyed by row and are answers,
not facts, so fewer rows means fewer misses. `fnTagEta*` (#10908) is keyed by node.

## 2. The order

Each step must be neutral on its own: identical `vl check` text over the self-check and the
corpus, and an empty `VL_INST_KEYS=1 vl run --batch` diff over `tests/cases` (this lane's `ik`
harness). Function rows by site, from the self-compile:

| site | what it is | rows | distinct |
|---|---|---|---|
| `check_fn_decl.vl:1325` | the symbol's row (`symDeclInOuter`) | 24,474 | 3,317 |
| `check_fn_decl.vl:729` | the declaration's value (the check's result) | 24,474 | 3,176 |
| `check_top_level.vl:883` | the top-level hoist (`progHoistFnSig`), the binding | 21,015 | 3,168 |
| `check_fn_decl.vl:1247` | the re-declared binding (`declareDecl`) | 14,101 | 2,415 |
| all others (34 sites) | builtins, `check_decl_scan`, relate | 506 | — |

1. **The symbol takes the binding's row.**
   - `symDeclInOuter` at `:1325` mints from the same `(paramTys, ret)` as `:1247`'s binding.
   - Where the binding exists, the symbol reuses its index. No writer patches the symbol's row, and
     the binding's patch then reaches the symbol too, so hover shows the inferred return.
   - That is a change to LSP output, not to `vl check` text. The LSP suites are its proof, and any
     hover string that moves is named.
   - Removes up to 24,474 rows.
2. **The re-bank stops patching the node's type** (§1.1). `nodeTySet` takes a fresh row, and
   `nodeTyIxOf(rf)` is never written in place afterwards. Neutral, since the node is the only
   holder; it is guarded by a write-once `tErr` on `nodeTyIx` for a `FuncDecl` node's type.
3. **The function set leaves the row** (§1.2).
   - `elabFnValNote` returns a set-carrying copy instead of writing into the read row.
   - `elabFnSetTyMint`'s copies are keyed by `(signature id, set)`.
   - This step runs first as a shadow: each `elabFnSetTy` reader compares the old row's set with
     the new copy's set at every call, over the self-compile and the corpus. The switch is made at
     zero disagreements.
4. **Intern at mint**, for value rows and set copies only.
   - `mkFuncTy` gains `mkFuncValTy`, which interns through `tyInternRow` under
     `F<set>/<ret>:<params>`. It applies S2a's guards: no open child, no pending `-2`, no hole in a
     parameter, and no child `tyTieMoves` would rewrite.
   - The binding mints (`:883`, `:1247`) keep `addTy`.
   - Removes about 21,000 of `:729`'s 24,474 rows, plus the set copies.
   - `tyInternStale` reads 0, which is the step's check that no writer reaches an interned row.

At the end, function rows are about the bindings (about 35,000) plus about 4,000 interned value
rows: about 39,000 rows where there are 84,570, and the arena at about 65,000 rows where there are
110,366. The rest (the bindings) waits for L2.

## 3. Interactions

- **COV-IS's union unboxing** (variant ids reuse `assignTags`) works on union rows, which S2a
  already interns. A function-row merge changes a union's member ids only when a member is a
  function row. Unions of function types are tagged sets, which carry their set in the key under
  §1.2. So a merge never makes two unions with different sets equal, and `assignTags` sees the same
  partition.
- **COV-UNION's storage-keyed rows** are emit-side and keyed by `repIdOf` ids. Those are
  content-addressed (`hcIntern`), and a function row's id there is its signature plus, in `mv`
  mode, its taggedness. Merging check-side rows of equal content and equal set gives the same emit
  id, so the two compose. The one thing that would break it is merging rows that differ in set,
  which §1.2's key forbids.
- **The `assignable` memo.** Measured above: 255 of 5,142,079 outermost calls compare two function
  rows, and 185 of them miss. Interning gives at most those 185. `asgTopMemo` admits only
  `tyClosedDeep` pairs, so a pending binding row (`-2`) never enters it either way.

## 4. The win

| | today | after step 4 | change |
|---|---|---|---|
| arena rows (self-compile) | 110,366 | about 65,000 | about −41% |
| function rows | 84,570 | about 39,000 | about −54% |
| allocations (census tool) | 246,946,013 | about −150,000 | about −0.06% |
| bytes allocated | 6,483,612,466 | about −5 MB | about −0.08% |
| build fuel | — | not measurable | `addTy` and `mkFuncTy` do not register in the guest fuel profile; the `assignable` memo gains at most 185 hits |

`tyAt` (4.3% self), `nodeAt` (6.1%) and map traffic (about 6%) are costs per read, not per row.
Fewer rows lowers none of them. The fuel leads in the profile are elsewhere: list growth
(`__grow_0__`, 3.7%, COV-CALL's list-header unit) and node reads.

## 5. Not claimed

- No step here has been built. The row counts per step are estimates from the site table, not
  measurements of a candidate.
- The probe counts are from the self-compile and self-check only. The corpus may mint differently,
  for example more `elabFnSetTyMint` copies in programs dense in function values.

## A. Commands

The probes were scratch-path compilers with the counters below, built by `build/vl-compiler.wasm`,
with the tree restored after each one.
- Rows by kind: `csKindRows` in `check_stats.vl`, the classes of `csDistinctRows` grouped by
  variant, read through `VL_CHECK_COST=1 vl build compiler/entry.vl --compiler <probe>`.
- Function rows by site: every `mkFuncTy(` call rewritten to `mkFuncTyAt("<file>:<line>", …)`,
  which records a site per row index; `check_stats` groups the function rows by site and class.
- `assignable` pairs: counters at the outermost `asgTopMemo` lookup, printed by a `tErr` probe at
  the end of `checkProgram`, read through `vl check compiler/entry.vl --compiler <probe>`.
- Fuel: `VL_PROFILE_GUEST` with `VL_PROFILE_GUEST_FUEL=1` under `VL_FUEL=1` on the self-compile,
  weights from `samples.threadCPUDelta`.
- Allocations: COV-IS's allocation census (its doc, `allocation-census-2026-11.md`, is in COV-IS's pending PR).
