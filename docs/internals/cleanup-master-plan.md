# VL Repository Cleanup, Soundness & Native-Readiness Master Plan

This document is the authoritative in-repo execution plan for reducing repository bloat (`102k -> <6k` tracked files), shrinking the compiler (`576k -> ~180k-220k` LOC), eliminating multi-producer soundness bugs, and establishing a target-agnostic Logical IR ready for direct native machine-code generation (`docs/internals/native-backend-design.md` Option `(c)`).

It is **owner-locked** under `.github/CODEOWNERS`. Workers and the Integrator execute the work orders below under [`AGENTS.md`](../../AGENTS.md), [`coordinator.md`](coordinator.md), and [`lane-brief.md`](lane-brief.md).

---

## 1. Non-Negotiable Architecture Guardrails

1. **The Deletion Gate (`scripts/check-health-caps.vl`)**: No new compiler pass, side table, shadow comparator, or ratchet lands without deleting the legacy mechanism it supersedes (or staying strictly within downward-ratcheting ceilings in `scripts/health-caps.json`). Zero new entries in `scripts/ratchet-ledger.d/`; zero new `.d/` micro-file shard directories.
2. **One Producer Per Semantic Fact**:
   - **Instance types & call specialization**: produced once by check-time `SolvedCall` records and read by template-substitution IR construction (`compiler/ir_build.vl`), retiring `compiler/emit_mono.vl`, `compiler/pin_spell.vl`, and `compiler/emit_elab.vl` re-checking.
   - **Function representation & call plans**: produced once after IR construction in `compiler/ir_fnrep.vl` (separating directional value-reachability from symmetric storage layout and attaching verified `CallPlan`s), retiring `compiler/check_fn_tag.vl` and `compiler/fnrep_early.vl`.
3. **Target-Agnostic Logical Mid-End IR**: Keep WasmGC physical choices (`rec`-group heap indices, `$uBox`, `funcref` tables, `stackify`) **below** Logical IR. All implicit VL deliveries/coercions (`Delivery(src, dst, op)`), element-read widenings, and structural `is` field checks are explicit in Logical IR; `compiler/wasmEmit.vl`, `compiler/emit_classify.vl`, and post-emit Wasm bytecode re-decoders (`compiler/opt_*.vl`) are deleted.

---

## 2. Owner-Approved Minor Language Spec Refinements

These three refinements preserve VL's core identity (**maximal type inference + structural typing**) while closing soundness holes and eliminating large check/codegen subsystems. When a work order touches `docs/spec/`, run `.claude/agents/spec-reviewer.md`.

### 2.1 Container Variance, 1-Bit `paramIsReadOnly`, & Specialize-Only `readonly` Lists
- **Mutable container invariance**: Mutable lists (`T[]`), mutable record fields (`{ x: T }`), `Map`, and `Set` are **invariant** in `compiler/check_relate_core.vl`. Passing `i32[]` where mutable `f64[]` is expected is a type error.
- **Fail-closed 1-bit local parameter summary (`paramIsReadOnly`)**: For unannotated function parameters, infer one local summary bit per parameter:
  - `ReadOnly`: parameter is only read (`xs[i]`, `.length`, `for x in xs`, field reads) or passed to a `ReadOnly` parameter.
  - `Mutable` (fail-closed default on anything else): element/field writes, `.push()`/`.pop()`, passing to a `Mutable` parameter, storing into a record/global/return value, or capturing into an escaping closure.
  - Delete the 4,554-line alias/escape sidecar `compiler/check_write_scan.vl`.
- **Strict body semantics on explicit annotations**: Inside `function average(xs: readonly f64[]): f64`, reading `xs[i]` always produces `f64` (`average([1, 2]) == 1.5`, never truncated integer division).
- **Specialize-only cross-width `readonly` lists**: Passing `i32[]` to `readonly f64[]` (or an unannotated `ReadOnly` parameter) specializes the callee (`xs[i]` widens `i32 -> f64` on read) with zero allocation. Putting mixed-width numeric arrays into a single runtime container (`const groups: (readonly f64[])[] = [ints, floats]`) is refused at check time with a clear conversion hint. Runtime view wrappers are reserved strictly for structural record width subtyping (`D18544`, [`records.md`](../spec/records.md) `§T4.9`).

### 2.2 Frozen Module Exports (`M7.1`), Literal Adoption, & Unified Empty Arrays (`[]`)
- **Enforce [`modules.md`](../spec/modules.md) `§M7.1` at module boundaries**:
  - Exported unannotated functions remain polymorphic templates across importers, and scalar `const` numeric definitions (`PI`, `INFINITY`, `NAN`) remain typeless numeric constants under [`types.md`](../spec/types.md) `§T2.4`.
  - Allocated module-level values (`export const origin = { x: 0, y: 0 }`) freeze to their home-module defaults (`{ x: i32, y: i32 }`) so an importer cannot retroactively mutate another module's memory layout — unlocking per-module check caching (`D19758`).
  - Within a single module, `const p = { x: 1 }; const w: { x: f64 } = p` continues to work via single-pass width constraint variables (retiring dual `nodeRepTyIx` / `repStamp*` stamps and AST-mutating `pinRun` rounds in `compiler/check_pins.vl`).
- **One static element type per empty array `[]`**:
  - Every `[]` has a single element type `T[]` unified from all uses (`push`, return type, calls, branches); a completely unconstrained non-escaping `[]` defaults to `never[]`.
  - Comparing disjoint array types (`i32[] == string[]`) is a compile-time type error just like `1 == "1"`.
  - Delete runtime capacity-bit open marks (`arrLitMarkOf`), the 52-line empty-array look-in special cases in [`records.md`](../spec/records.md), and `~o.<i>` open-argument monomorphization keys.

### 2.3 Transitive Same-Type `==` & Concrete-Shape Record Equality
- **Same-type numeric `==` / `!=`**: Require operands of the same concrete numeric type; untyped numeric literals (`x == 0`, `y == 1.0`) adopt the concrete operand's type, while comparing concrete `i32` directly against `f64` or `i64` requires an explicit `as` cast.
- **Concrete-shape record equality**: Comparing two records `a == b` (even when statically narrowed to `{ x: i32 }`) returns `true` **iff both have the exact same concrete runtime record shape (same field set and concrete field types) and equal field values**. This restores equality transitivity, cuts record equality codegen from quadratic to linear (1 eq + 1 hash function per concrete shape), and unblocks `Map`/`Set` record keys (`ROADMAP.md` #5).

---

## 3. Ordered Work Orders

Execute waves in order. Wave 1 work orders have disjoint file ownership and are ideal for bounded 1–2 PR worker chapters (including faster/lighter models).

### Wave 1 — Immediate Repo, Test, Script & Seed De-Bloat (Phase 1)

| ID | Deliverable & Deletions | Owned Paths | Verification |
|---|---|---|---|
| **WO-1.1** | **Delete dead test trees & replace 162k-LOC array literal files**: Delete orphaned `tests/ir-shadow-rows/` (472 files) and `tests/ir-claim-fallback/` (6 files); extend `tests/vl-scripts/tests_readme.test.vl` to flag unreferenced `tests/*/` subdirectories; replace the 5 x 40k-line formatted literal files in `tests/cases/arrays/` (e.g. `long-literal-computed-element-chunked.vl`) with compact programmatic tests in `tests/vl/`. | `tests/ir-shadow-rows/`, `tests/ir-claim-fallback/`, `tests/cases/arrays/long-literal-*`, `tests/vl/`, `tests/vl-scripts/tests_readme.test.vl`, `scripts/health-caps.json` | `vl test tests/vl-scripts/tests_readme.test.vl` + `vl run scripts/bookkeeping-preflight.vl` (ratchet `tracked_files_max` down by ~480) |
| **WO-1.2** | **Extract 4,983 LOC of repo-internal lints out of `compiler/lint.vl`**: Move VL-repo-only rules (`kind-ladder-incomplete`, `sentinel-index-*`, `comment-*`, `std-comment-audience`, `walk-limit`, `arena-scan-outside-pass`) and `compiler/cli_budget.vl` out of user-facing `vl check` into `compiler/entry_tooling.vl` / repo self-lint entrypoints so external projects with `compiler/` or `std/` folders never trigger VL-internal rules. | `compiler/lint.vl`, `compiler/cli_budget.vl`, `compiler/entry_tooling.vl`, `compiler/driver.vl`, `scripts/lint-self.sh`, `tests/vl/lint*.test.vl` | `scripts/refresh-compiler.sh` + `bash scripts/lint-self.sh` + `vl run scripts/bookkeeping-preflight.vl` |
| **WO-1.3** | **Fold dead ledgers/changelogs & clean Deno/gitignore residue**: Run `scripts/ratchet-ledger-fold.vl` and `scripts/changelog-fold.vl` to eliminate the 486 dead `scripts/ratchet-ledger.d/` files and 110 `changelog.d/` files; remove leftover Deno settings from `.vscode/settings.json`, `.devcontainer/`, `.claude/settings.json`, and `docs/internals/inventory/README.md`; remove duplicate block in `.gitignore`. | `scripts/ratchet-ledger.d/`, `scripts/compiler-lines-ledger.txt`, `changelog.d/`, `CHANGELOG.md`, `.vscode/`, `.devcontainer/`, `.claude/settings.json`, `.gitignore`, `docs/internals/inventory/README.md`, `scripts/health-caps.json` | `vl run scripts/bookkeeping-preflight.vl` (ratchet `ratchet_ledger_entries_max` to `0`) |
| **WO-1.4** | **Audit vacuous `@run` tests & triage the 23 `oracle.ts distilled` disagreements**: Repair the 20 `@run` files in `tests/cases/` that lack `@log`/`@trap` (and make `tests/vl-oracle` reject vacuous `@run` cases); strip dead copy-paste helpers from `@warning Unused` cases; triage/fix the 23 unfiled `node scripts/oracle/oracle.ts distilled` disagreements (starting with `UNSOUND` `d18968_write_join_i32`) and remove `oracle.ts` `emulating` bug-mimicry mode. | `tests/cases/`, `tests/vl-oracle/`, `scripts/oracle/` | `vl test tests/vl-oracle` + `node scripts/oracle/oracle.ts cases` + `node scripts/oracle/oracle.ts distilled` |
| **WO-1.5** | **Unify defect inventory & cold-archive 6,758 closed `D*.md` rows**: Move the 1 open row out of `docs/internals/inventory-2/` into `docs/internals/inventory/`, delete `docs/internals/inventory-2/` and `docs/internals/inventory/reserved/` (567 files), and archive closed `D*.md` rows so `scripts/check-filed-witnesses.vl` checks only open rows (eliminating the 9.6 GiB gate RSS spike) while keeping regression coverage in standard batched tests. | `docs/internals/inventory/`, `docs/internals/inventory-2/`, `scripts/check-filed-witnesses.vl`, `scripts/inventory/`, `tests/vl-scripts/inventory_*.test.vl`, `scripts/health-caps.json` | `vl run scripts/check-filed-witnesses.vl -- --strict docs/internals/inventory` + `vl run scripts/bookkeeping-preflight.vl` (ratchet `tracked_files_max` down by ~7,300) |
| **WO-1.6** | **Tighten `scripts/tool-index.vl` & prune ~103 dead scripts + 64 stale internal docs**: Fix comment-scanning and `tests/vl-scripts/` self-reach loopholes in `scripts/tool-index.vl`; delete unreached duplicate/one-off scripts (`scripts/ready-check.sh`, `scripts/alloc-census.ts`, `scripts/fn-coverage.ts`, `scripts/dfe-one-walk/`, `scripts/ir-i8-census/`, `scripts/row-fit-check.vl`, finished `scripts/codemods/`) and orphaned dated dumps in `docs/internals/` (`selfhost-gaps.md`, `python-removal.md`, `status-history.md`, etc.). | `scripts/`, `docs/internals/`, `tests/vl-scripts/`, `ROADMAP.md`, `scripts/health-caps.json` | `vl run scripts/tool-index.vl -- --check` + `vl run scripts/md-links.vl` + `vl run scripts/bookkeeping-preflight.vl` |
| **WO-1.7** | **Collapse 72,949 `.d/` 1-line shards into `.jsonl` manifests & re-distill `named/`**: Replace `scripts/silent-sweep/distilled/{baseline.d,expected.d}/`, `named/*.out`, `scripts/capability-probes/matrix-holdouts/`, and `tests/fixtures/goal-scoreboard/tree/baseline.d/` with single sorted `.jsonl` manifests per corpus (storing outcome categories, merged by `scripts/merge-cells.vl`); re-run equivalence-class distillation over `distilled/named/` (`16,377` cells -> ~250-400 equivalence classes). | `scripts/silent-sweep/`, `scripts/capability-probes/`, `scripts/merge-cells.vl`, `tests/fixtures/goal-scoreboard/`, `tests/vl-scripts/`, `.gitattributes`, `scripts/health-caps.json` | `vl run scripts/silent-sweep/distilled/regress.vl` + `vl run scripts/bookkeeping-preflight.vl` (ratchet `tracked_files_max` below `6,000` and `distilled_shard_files_max` to `0`) |
| **WO-1.8** | **(Owner-Approved CI Slice) Consolidate 13 workflows / 44 jobs -> 4 clean workflows**: Delete `.github/workflows/sweep-train.yml`, `master-grade.yml`, `ci-bisect.yml`, and `sweep.yml`'s `row-fit-controls` job; consolidate into fast PR preflight (`<= 8` jobs, `< 5` min), GitHub Merge Queue (`merge_group`), nightly fuzz/matrix/perf, and release publishing. | `.github/workflows/`, `scripts/gate.sh`, `tests/vl-scripts/ci_*.test.vl`, `scripts/health-caps.json` | `vl test tests/vl-scripts/ci_proof.test.vl tests/vl-scripts/ci_needs.test.vl` + green PR & merge-group run |

### Wave 2 — Eliminate Multi-Producer Soundness Bugs & Close Logical IR (Phase 2)

- **WO-2.1 (`FNREP` completion & `check_fn_tag` deletion)**: Replace `tyToStrUser` keys (`spellRoots` in `compiler/ir_fnrep.vl`) with interned signature IDs; split directional value-reachability (`D18301`, `D19410`) from symmetric union-find storage layout; attach verified immutable `CallPlan`s in `compiler/ir_verify.vl`; delete `compiler/check_fn_tag.vl`, `check_fn_tag_facts.vl`, `fnrep_early*.vl`, and `check_place_sig.vl` (**-10k to -15k LOC**).
- **WO-2.2 (`INST` completion & `emit_mono`/`emit_elab` deletion)**: Commit atomic `SolvedCall` records during checking; implement unified single-type empty arrays (§2.2); build generic/hole instances directly from checked template AST + `SolvedCall` substitution; remove `compileSrc()` from `checkSrc()` in `compiler/driver.vl`; delete `compiler/emit_mono.vl` (**-28.7k LOC**), `compiler/pin_spell.vl`, and `compiler/emit_elab.vl`'s 16-round re-checker (**-18k+ LOC**).
- **WO-2.3 (Close target-agnostic Logical IR & delete `wasmEmit.vl`)**: Make `Delivery(src, dst, op)` (`D18738`, `D19354`), element-read widening (§2.1), and recursive structural `is` checks explicit in Logical IR; replace all 95 AST-carrying `Rhs` variants and 309 legacy byte-writer calls; keep WasmGC indices/`$uBox`/`stackify` below Logical IR; delete `compiler/wasmEmit.vl` (**-33.1k LOC**) and `compiler/emit_classify.vl` (**-16.8k LOC**).

### Wave 3 — Single-Pass Constraints, Views, & Scoped Compiler Contexts (Phase 3)

- **WO-3.1 (Checker constraints & §2.1-2.3 rules)**: Top-down expected-type threading + single-pass width constraints (deleting `pinRun` AST mutation in `compiler/check_pins.vl`); 1-bit `paramIsReadOnly` + mutable invariance in `compiler/check_relate_core.vl` (**deleting `compiler/check_write_scan.vl`, -4.5k LOC**); same-type `==` + concrete-shape record equality + `Map`/`Set` record keys; hash-consed `Ty` IDs + scoped `SpeculativeEnv` rollback (**deleting ~40k-60k LOC of redundant `hole*` judges**).
- **WO-3.2 (Record width views & distinct union layouts)**: Implement field-accessor views for multi-layout record slots (`D18544`) and `RBox(UnionLayoutId)` behind a target-neutral query boundary.
- **WO-3.3 (Branded IDs & phase-owned contexts)**: Introduce `new i32` arena brands (`NodeId`, `TyId`, `InstanceId`, `RepId`, `FnSlot`) and encapsulate the 6,156 module-level `let` globals into `ParseUnit`, `ModuleInterface`, `CheckedModule`, `IrProgram`, and `TargetPlan` (retiring `361` manual `*Reset()` helpers and `$m<id>` AST-renaming merge).

### Wave 4 — Module Interface Caching (`D19758`) & Logical IR Optimizer (Phase 4)

- **WO-4.1 (`mod-check` & `std` cache)**: Enforce frozen module exports (§2.2) and cache checked module interfaces + pre-built `std:*` IR across `--batch` and CLI runs (150-file `std:io` batch `14.22s -> <0.4s`, unblocking `print` -> `stdout.writeLine`).
- **WO-4.2 (Whole-IR optimization & `opt_*.vl` deletion)**: Run dead-function elimination, bottom-up SCC inlining, LVN/CSE, LICM, and scalar-nullable unboxing on Logical IR *before* physical index assignment; **delete all 12,217 LOC of `compiler/opt_*.vl` Wasm bytecode re-decoders** and remove `RQ_VALIDATE` silent discards.

### Wave 5 — Thin Host in VL & Direct Logical-IR -> Native Codegen (Phase 5)

- **WO-5.1 (`Stage H` host shrink)**: Split `scripts/vl-host/src/main.rs` (12.2k LOC), verify `.cwasm` digests, and port ~7,000 LOC of target-agnostic CLI/test/cache/sourcemap driver logic into VL.
- **WO-5.2 (Direct Logical-IR -> Native backend)**: Lower closed Logical IR directly to `MachIR` SSA + register allocation + precise VL moving GC + x86-64/aarch64 machine code & ELF/Mach-O/PE writers (`docs/internals/native-backend-design.md` Option `(c)`), graded differentially against Wasmtime/V8.
