# VL Repository Cleanup, Soundness & Native-Readiness Master Plan

This document is the authoritative in-repo execution plan for reducing repository bloat (`102k -> <6k` tracked files), shrinking the compiler (`576k -> ~420k` LOC), eliminating multi-producer soundness bugs, and establishing a target-agnostic Logical IR ready for direct native machine-code generation (`docs/internals/native-backend-design.md`).

It is **owner-locked** under `.github/CODEOWNERS`. Workers and the Integrator execute the work orders below under [`AGENTS.md`](../../AGENTS.md), [`integrator.md`](integrator.md), and [`worker.md`](worker.md).

---

## 1. Non-Negotiable Architecture Guardrails

1. **The Deletion Gate (`scripts/check-health-caps.vl`)**: No new compiler pass, side table, shadow comparator, or ratchet lands without deleting the legacy mechanism it supersedes (or staying strictly within downward-ratcheting ceilings in `scripts/health-caps.json`). Zero new entries in `scripts/ratchet-ledger.d/`; zero new `.d/` micro-file shard directories.
2. **One Producer Per Semantic Fact**:
   - **Instance types & call specialization**: produced once by check-time `SolvedCall` records and read by template-substitution IR construction (`compiler/ir_build.vl`), retiring `compiler/emit_mono.vl` and `compiler/pin_spell.vl`. The elaboration (`compiler/emit_elab.vl`) stays as the one producer of instances: it checks each body at each instance, and many errors are reported only there.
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
- **Strict body semantics on explicit annotations**: Inside `function average(xs: readonly f64[]): f64`, reading `xs[i]` always produces `f64` (`average([1, 2]) == 1.5`, never truncated integer division).
- **Specialize-only cross-width `readonly` lists**: Passing `i32[]` to `readonly f64[]` (or an unannotated `ReadOnly` parameter) specializes the callee (`xs[i]` widens `i32 -> f64` on read) with zero allocation. Putting mixed-width numeric arrays into a single runtime container (`const groups: (readonly f64[])[] = [ints, floats]`) is refused at check time with a clear conversion hint. Runtime view wrappers are reserved strictly for structural record width subtyping (`D18544`, [`records.md`](../spec/records.md) `§T4.9`).

### 2.2 Frozen Module Exports (`M7.1`), Literal Adoption, & Unified Empty Arrays (`[]`)
- **Enforce [`modules.md`](../spec/modules.md) `§M7.1` at module boundaries**:
  - Exported unannotated functions remain polymorphic templates across importers, and scalar `const` numeric definitions (`PI`, `INFINITY`, `NAN`) remain typeless numeric constants under [`types.md`](../spec/types.md) `§T2.4`.
  - Allocated module-level values (`export const origin = { x: 0, y: 0 }`) freeze to their home-module defaults (`{ x: i32, y: i32 }`) so an importer cannot retroactively mutate another module's memory layout — unlocking per-module check caching (`D19758`).
  - Within a single module, `const p = { x: 1 }; const w: { x: f64 } = p` continues to work via single-pass width constraint variables (retiring dual `nodeRepTyIx` / `repStamp*` stamps).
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

**Size.** The files these work orders delete, with what only they reach, leave about 422,000 to 429,000 lines before replacement code. Most of what remains is the language itself: the checker is about 208,000 lines and seldom decides the same thing twice, so going much lower means dropping a feature, not removing duplication.

**Order.** WO-2.2 is the critical path. WO-2.1 and the closure calls of WO-2.3 follow its third stage, `wasmEmit.vl` goes after those, and WO-2.4 goes last. WO-3.3 and WO-5.1 run beside all of it.

### Eliminate Multi-Producer Soundness Bugs & Close Logical IR

- **WO-2.1 (`FNREP` completion & `check_fn_tag` deletion)** — prerequisites: WO-2.2's stage 3, which records every signature a stored function is called at; `check_place_sig.vl` goes after `check_fn_tag.vl`'s tag decision retires: Replace `tyToStrUser` keys (`spellRoots` in `compiler/ir_fnrep.vl`) with interned signature IDs; split directional value-reachability (`D18301`, `D19410`) from symmetric union-find storage layout; attach verified immutable `CallPlan`s in `compiler/ir_verify.vl`; delete `compiler/check_fn_tag.vl`, `check_fn_tag_facts.vl`, `fnrep_early*.vl`, and `check_place_sig.vl` as one rewrite, not clause by clause (**about -8k LOC**).
- **WO-2.2 (one producer of instances & `emit_mono` deletion)** — prerequisites: none: The elaboration writes one row for every call, stored-function read and hand-over in every instance, and nothing after it works out an instance's type. A missing row is an internal error. Stages, each landing alone:
  1. A call's closed arguments come from its instance key.
  2. One reader says how a function argument is held.
  3. Function values are built from the row, with every signature each one is called at.
  4. Bodies are built from the template at a key, not from a copy; delete `compiler/emit_mono.vl` and `compiler/pin_spell.vl` (**about -36k LOC** with what only they reach). Remove `compileSrc()` from `checkSrc()` in `compiler/driver.vl`.
  5. The elaboration's side facts about calls become columns of the row.
- **WO-2.3 (Close target-agnostic Logical IR & delete `wasmEmit.vl`)** — prerequisites: none, except that closure calls and the final deletion follow WO-2.2's stage 3: Make `Delivery(src, dst, op)` (`D18738`, `D19354`), element-read widening (§2.1), and recursive structural `is` checks explicit in Logical IR; replace the AST-carrying `Rhs` variants and the legacy byte-writer calls; keep WasmGC indices/`$uBox`/`stackify` below Logical IR; delete `compiler/wasmEmit.vl` (**about -15k LOC**).
- **WO-2.4 (`emit_classify.vl` deletion)** — prerequisites: WO-2.1, WO-2.2 and WO-2.3: Record the type each value was built at when it is created, since a record literal can be built at its destination's type. Then answer each kind and row question from one producer that carries the node's checked rep, its read and store types and its built type; rewrite each family's entry points as projections of it, and delete `compiler/emit_classify.vl` (**about -20k LOC**).

### Single-Pass Constraints, Views, & Scoped Compiler Contexts

- **WO-3.1 (Checker constraints & §2.1-2.3 rules)** — prerequisites: none for `paramIsReadOnly`, invariance and same-type `==`: 1-bit `paramIsReadOnly` + mutable invariance in `compiler/check_relate_core.vl`; same-type `==` + concrete-shape record equality + `Map`/`Set` record keys; hash-consed `Ty` IDs + scoped `SpeculativeEnv` rollback. `compiler/check_write_scan.vl` stays as the index of names and uses that about 100 modules read. Number literals keep adapting, so `pinRun` in `compiler/check_pins.vl` stays.
- **WO-3.2 (Record width views & distinct union layouts)** — prerequisites: WO-2.3 (layouts sit behind the Logical IR boundary): Implement field-accessor views for multi-layout record slots (`D18544`) and `RBox(UnionLayoutId)` behind a target-neutral query boundary.
- **WO-3.3 (Branded IDs & phase-owned contexts)** — prerequisites: none; one group of state per PR, starting with the lexer, parser and syntax tree. State of files due for deletion is left alone: Introduce `new i32` arena brands (`NodeId`, `TyId`, `InstanceId`, `RepId`, `FnSlot`) and encapsulate the 6,156 module-level `let` globals into `ParseUnit`, `ModuleInterface`, `CheckedModule`, `IrProgram`, and `TargetPlan` (retiring `361` manual `*Reset()` helpers and `$m<id>` AST-renaming merge).

### Module Interface Caching (`D19758`) & Logical IR Optimizer

- **WO-4.1 (`mod-check` & `std` cache)** — prerequisites: WO-3.3's `ModuleInterface` / `CheckedModule`: Enforce frozen module exports (§2.2) and cache checked module interfaces + pre-built `std:*` IR across `--batch` and CLI runs (150-file `std:io` batch `14.22s -> <0.4s`, unblocking `print` -> `stdout.writeLine`).
- **WO-4.2 (Whole-IR optimization & `opt_*.vl` deletion)** — prerequisites: WO-2.3: Keep only the steps that pay in a real program, then move each kept one (flat record lists, multi-value results, escape, loop chunks) to Logical IR *before* physical index assignment; delete the `compiler/opt_*.vl` Wasm bytecode re-decoders (**up to -12.7k LOC**, less what the IR versions add) and remove `RQ_VALIDATE` silent discards.

### Thin Host in VL & Direct Logical-IR -> Native Codegen

- **WO-5.1 (`Stage H` host shrink)** — prerequisites: none: Split `scripts/vl-host/src/main.rs` (12.2k LOC), verify `.cwasm` digests, and port ~7,000 LOC of target-agnostic CLI/test/cache/sourcemap driver logic into VL.
- **WO-5.2 (Direct Logical-IR -> Native backend)** — prerequisites: WO-2.3 and WO-4.2: Lower closed Logical IR directly to `MachIR` SSA + register allocation + precise VL moving GC + x86-64/aarch64 machine code & ELF/Mach-O/PE writers (`docs/internals/native-backend-design.md` Option `(c)`), graded differentially against Wasmtime/V8.
