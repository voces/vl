# VL — Roadmap

VL is a scripting-feel language whose types are **hidden by aggressive inference**. It is
**permissive and structural**, **fully type-safe**, and compiles to **WebAssembly (WasmGC)** with a
target-agnostic mid-end IR aimed at native machine code. It ships as a VS Code extension, the
native `vl` CLI, and an in-browser playground.

## Primary plans & architecture

- **Active cleanup & consolidation plan:** [`docs/internals/cleanup-master-plan.md`](docs/internals/cleanup-master-plan.md)
  and [#11060](https://github.com/voces/vl/issues/11060).
- **Compiler architecture & mechanism invariants:** [`docs/architecture/README.md`](docs/architecture/README.md).
- **Language specification:** [`docs/spec/README.md`](docs/spec/README.md) (open questions in
  [`docs/spec/OPEN-QUESTIONS.md`](docs/spec/OPEN-QUESTIONS.md)).
- **Open defects:** [`docs/internals/inventory/`](docs/internals/inventory/)
  (`vl run scripts/inventory/ls.vl -- --status open`).
- **Owner rulings:** [`docs/internals/open-rulings.md`](docs/internals/open-rulings.md).

## Current priorities

1. **Architecture cleanup & soundness (#11060 / cleanup master plan):**
   - Finish legacy emitter/checker deletions (`emit_elab.vl`, `emit_mono.vl`, `wasmEmit.vl`,
     `check_fn_tag.vl`, `check_write_scan.vl`) and enforce single-producer invariants in
     [`docs/architecture/README.md`](docs/architecture/README.md).
   - Complete L2 inferred module interfaces ([`l2-inferred-interfaces-design.md`](docs/internals/l2-inferred-interfaces-design.md))
     and incremental module checking (`std` check reuse across programs).
   - Complete union unboxing with hidden variant IDs ([`union-unboxing-design-2026-11.md`](docs/internals/union-unboxing-design-2026-11.md))
     and strict ANF + stackify lowering.
2. **Type system & language features:**
   - **Flow narrowing:** index after `?.`, `?.` call over map reads, proof-carrying narrowing across
     calls/aliases (`docs/spec/narrowing.md`), narrowing at computed indices, and flow-sensitive
     reads of `let` bindings for function values.
   - **Equality & collections:** struct keys for `Map`/`Set` (A15.2), `IdentityMap`/`IdentitySet` in
     `std`, width subtyping for containers (`Wide[]` into `Narrow[]`), `map`/`filter` on `Map`/`Set`,
     and `readonly` variance beyond lists.
   - **Generics & literals:** const generics (`type Buf<N: i32>`), optional/default parameters on
     lambdas, polymorphic recursion via uniform representation, and `[null]` element inference from
     first non-null use.
   - **Deep `as` over `Json`** and `std:math` clamp-to-range helper.
   - **Flat types structural by default** (`new` for nominal), plus `Buf` memory safety ruling.
3. **Codegen, optimizer & runtime:**
   - **IR optimization:** induction-range bounds-check elimination (`ir_bce.vl`), Heap2Local,
     representation inference (header-less fixed arrays, unboxed nullable scalars, value types,
     `Set` without `vals` array), equal-body sharing for generic copies, and constant list lengths.
   - **Diagnostics & debugging:** value-rich panic messages, exact trap kinds through `-O`/`-O3`,
     source-located plain-language emit messages, and `--notes` for declined IR/opt paths.
   - **Strings & memory:** linear module-global string building, UTF-8 source intake, faster
     non-ASCII printing, and narrow 8/16-bit stores (`std:buffer`).
   - **Concurrency:** stack switching, `map(f, limit)`, and effect inference
     ([`concurrency-design.md`](docs/internals/concurrency-design.md)).
4. **CLI, LSP, Playground & Distribution:**
   - **CLI & `vl test`:** incremental `--watch` ([`incremental-compilation-design.md`](docs/internals/incremental-compilation-design.md)),
     `vl check --only <name>`, `vl run` ignoring unused extern globals, optional JS-engine
     executors ([`js-engine-executor-design.md`](docs/internals/js-engine-executor-design.md)),
     `vl test` timings/timeouts/diffs/reporters, and tagged GitHub releases + Homebrew install.
   - **LSP & formatter:** lossless parser recovery stage 2, bound-granted completion/hover,
     workspace-wide UFCS completion, AST type-syntax fidelity, and syntax-tree lints/quick-fixes.
   - **Playground:** sandboxed Web Worker execution with time/step limits before public deploy.
   - **Native backend:** ahead-of-time x86-64/aarch64 compilation from Logical IR
     ([`native-backend-design.md`](docs/internals/native-backend-design.md)).
   - **Shrink TS & shell:** port remaining `scripts/*.ts` and `tests/node/` suites to VL where VL
     can drive them.

## Parked / explicit non-goals

- **Parked (build on ask):** SCC inlining / LVN / LICM, branch-hinting, list `as` conversion,
  SIMD `f64x2`/relaxed SIMD, `std:build`, lazy identity hash serials, deferred import forms
  (import maps, namespace/default imports, export-all), workspace symbols/DAP/call hierarchy.
- **Standing non-goals:** exceptions, `async`/`await`, separate compilation/wasm linking, WASI,
  and in-language GC knobs.
