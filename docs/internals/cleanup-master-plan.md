# VL Repository Cleanup, Soundness & Native-Readiness Master Plan

This document is the authoritative in-repo execution plan for reducing repository bloat (`102k -> <6k` tracked files), shrinking the compiler (`576k -> ~180k-220k` LOC), eliminating multi-producer soundness bugs, and establishing a target-agnostic Logical IR ready for direct native machine-code generation (`docs/internals/native-backend-design.md`).

It is **owner-locked** under `.github/CODEOWNERS`. Workers and the Integrator execute the work orders below under [`AGENTS.md`](../../AGENTS.md), [`integrator.md`](integrator.md), and [`worker.md`](worker.md).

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

## 3. Work Orders

Each work order names its prerequisites. A work order, or one of its steps, starts once those have landed. The integrator keeps one queue ordered by dependency and fills each free lane with the next chapter that rewrites no function a live one owns. The headings below group related work orders.

### Eliminate Multi-Producer Soundness Bugs & Close Logical IR

- **WO-2.1 (`FNREP` completion & `check_fn_tag` deletion)** — prerequisites: none; `check_place_sig.vl` goes after `check_fn_tag.vl`'s tag decision retires: Replace `tyToStrUser` keys (`spellRoots` in `compiler/ir_fnrep.vl`) with interned signature IDs; split directional value-reachability (`D18301`, `D19410`) from symmetric union-find storage layout; attach verified immutable `CallPlan`s in `compiler/ir_verify.vl`; delete `compiler/check_fn_tag.vl`, `check_fn_tag_facts.vl`, `fnrep_early*.vl`, and `check_place_sig.vl` (**-10k to -15k LOC**).
- **WO-2.2 (`INST` completion & `emit_mono`/`emit_elab` deletion)** — prerequisites: none; `pin_spell.vl` retires with `emit_mono.vl`: Commit atomic `SolvedCall` records during checking; implement unified single-type empty arrays (§2.2); build generic/hole instances directly from checked template AST + `SolvedCall` substitution; remove `compileSrc()` from `checkSrc()` in `compiler/driver.vl`; delete `compiler/emit_mono.vl` (**-28.7k LOC**), `compiler/pin_spell.vl`, and `compiler/emit_elab.vl`'s 16-round re-checker (**-18k+ LOC**).
- **WO-2.3 (Close target-agnostic Logical IR & delete `wasmEmit.vl`)** — prerequisites: none: Make `Delivery(src, dst, op)` (`D18738`, `D19354`), element-read widening (§2.1), and recursive structural `is` checks explicit in Logical IR; replace all 95 AST-carrying `Rhs` variants and 309 legacy byte-writer calls; keep WasmGC indices/`$uBox`/`stackify` below Logical IR; delete `compiler/wasmEmit.vl` (**-33.1k LOC**).
- **WO-2.4 (`emit_classify.vl` deletion)** — prerequisites: none for rows and kinds (2.4b); function values after WO-2.1 and WO-2.2; the final sweep after WO-2.3: answer each kind and row question from one producer (`value_rep.vl`) that carries the node's checked rep, its read and store types, and named facts for literals built at a destination row and empty literals stored into cells; rewrite each family's entry points as projections of it, then delete `compiler/emit_classify.vl` (**-10k to -15k LOC**).

### Single-Pass Constraints, Views, & Scoped Compiler Contexts

- **WO-3.1 (Checker constraints & §2.1-2.3 rules)** — prerequisites: none for `paramIsReadOnly`, invariance and same-type `==`; `pinRun` deletion after WO-2.2: Top-down expected-type threading + single-pass width constraints (deleting `pinRun` AST mutation in `compiler/check_pins.vl`); 1-bit `paramIsReadOnly` + mutable invariance in `compiler/check_relate_core.vl` (**deleting `compiler/check_write_scan.vl`, -4.5k LOC**); same-type `==` + concrete-shape record equality + `Map`/`Set` record keys; hash-consed `Ty` IDs + scoped `SpeculativeEnv` rollback (**deleting ~40k-60k LOC of redundant `hole*` judges**).
- **WO-3.2 (Record width views & distinct union layouts)** — prerequisites: WO-2.3 (layouts sit behind the Logical IR boundary): Implement field-accessor views for multi-layout record slots (`D18544`) and `RBox(UnionLayoutId)` behind a target-neutral query boundary.
- **WO-3.3 (Branded IDs & phase-owned contexts)** — prerequisites: branded IDs none; phase contexts after WO-2.1–2.3, so each phase has one producer to own: Introduce `new i32` arena brands (`NodeId`, `TyId`, `InstanceId`, `RepId`, `FnSlot`) and encapsulate the 6,156 module-level `let` globals into `ParseUnit`, `ModuleInterface`, `CheckedModule`, `IrProgram`, and `TargetPlan` (retiring `361` manual `*Reset()` helpers and `$m<id>` AST-renaming merge).

### Module Interface Caching (`D19758`) & Logical IR Optimizer

- **WO-4.1 (`mod-check` & `std` cache)**: every command keeps what checking a module gave, and its code, in the cache folder, so a new program takes `std` from there ([`core-reuse`](../architecture/core/reuse.md), "What a program pays for `std`"). Frozen module exports are [`modules.md`](../spec/modules.md) `§M7.1`. Two small gains are left, with their numbers there: a module's file that keeps the instances of more than the last program, and machine code kept per function. Measure the second again when `print` becomes `stdout.writeLine`, since every program then imports `std:io`.
- **WO-4.2 (Whole-IR optimization & `opt_*.vl` deletion)** — prerequisites: WO-2.3: Run dead-function elimination, bottom-up SCC inlining, LVN/CSE, LICM, and scalar-nullable unboxing on Logical IR *before* physical index assignment; **delete all 12,217 LOC of `compiler/opt_*.vl` Wasm bytecode re-decoders** and remove `RQ_VALIDATE` silent discards.

### Thin Host in VL & Direct Logical-IR -> Native Codegen

- **WO-5.1 (`Stage H` host shrink)** — prerequisites: none: Split `scripts/vl-host/src/main.rs` (12.2k LOC), verify `.cwasm` digests, and port ~7,000 LOC of target-agnostic CLI/test/cache/sourcemap driver logic into VL.
- **WO-5.2 (Direct Logical-IR -> Native backend)** — prerequisites: WO-2.3 and WO-4.2: Lower closed Logical IR directly to `MachIR` SSA + register allocation + precise VL moving GC + x86-64/aarch64 machine code & ELF/Mach-O/PE writers (`docs/internals/native-backend-design.md` Option `(c)`), graded differentially against Wasmtime/V8.
