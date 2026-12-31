# VL — Roadmap

VL is a scripting-feel language whose types are **hidden by aggressive inference**. It is
**permissive and structural**, **fully type-safe**, and compiles to **WebAssembly (WasmGC)** with a
target-agnostic mid-end IR aimed at native machine code. It ships as a VS Code extension, the
native `vl` CLI, and an in-browser playground.

## Primary plans & architecture

- **Compiler architecture & mechanism invariants:** [`docs/architecture/README.md`](docs/architecture/README.md).
- **Language specification:** [`docs/spec/README.md`](docs/spec/README.md) (open questions in
  [`docs/spec/OPEN-QUESTIONS.md`](docs/spec/OPEN-QUESTIONS.md)).
- **Open defects:** the known cases in [`tests/cases/known/`](tests/cases/known/), one program
  per defect, each filing today's outcome with `// @known D<id> <outcome>` beside the right one.

## Current priorities

1. **Architecture cleanup & soundness:**
   - Enforce single-producer invariants in
     [`docs/architecture/README.md`](docs/architecture/README.md).
   - Complete L2 inferred module interfaces
     and incremental module checking (`std` check reuse across programs).
   - Complete union unboxing with hidden variant IDs
     and strict ANF + stackify lowering.
2. **Type system & language features:**
   - **Flow narrowing:** `?.` call over map reads, proof-carrying narrowing across
     calls/aliases (`docs/spec/narrowing.md`), narrowing at computed indices, and flow-sensitive
     reads of `let` bindings for function values.
   - **Equality & collections:** `IdentityMap`/`IdentitySet` in `std`, and `map`/`filter` on `Map`/`Set`.
   - **Generics & literals:** const generics (`type Buf<N: i32>`), polymorphic recursion via uniform
     representation, and `[null]` element inference from first non-null use.
   - **Deep `as` over `Json`.**
   - **Integer SIMD in `std:simd`:** multiply, shifts, single lanes, shuffles and conversions between lane shapes.
     The compiler has them as intrinsics (`check_intrinsics.vl`), so they need public names.
   - **Flat types structural by default** (`new` for nominal), plus `Buf` memory safety ruling.
3. **Codegen, optimizer & runtime:**
   - **IR optimization:** induction-range bounds-check elimination (`ir_bce.vl`), Heap2Local,
     representation inference (header-less fixed arrays, unboxed nullable scalars, value types,
     `Set` without `vals` array), and equal-body sharing for generic copies.
   - **Diagnostics & debugging:** value-rich panic messages, exact trap kinds through `-O`/`-O3`,
     source-located plain-language emit messages, and `--notes` for declined IR/opt paths.
   - **Strings & memory:** UTF-8 source intake and faster non-ASCII printing.
   - **Concurrency:** stack switching, `map(f, limit)`, and effect inference.
4. **CLI, LSP, Playground & Distribution:**
   - **CLI & `vl test`:** incremental `--watch`,
     `vl check --only <name>`, `vl run` ignoring unused extern globals, optional JS-engine
     executors,
     `vl test` timings/timeouts/diffs/reporters, and tagged GitHub releases + Homebrew install.
   - **`vl codemod`:** a command for syntax-aware edits over many files, by a pattern or by a VL module
     (design: `docs/internals/syntax-tree-api-design.md` in
     [#3218](https://github.com/voces/vl/pull/3218)). Migrations between versions run on it
     ([`dev-reference.md`](docs/internals/dev-reference.md#migrations-between-versions)).
   - **Hot reload** (later, not started): a watch mode that rebuilds on save and restarts the program, and can carry
     its state over through `toJson` and `fromJson`.
   - **LSP & formatter:** lossless parser recovery stage 2, bound-granted completion/hover,
     workspace-wide UFCS completion, AST type-syntax fidelity, and syntax-tree lints/quick-fixes.
   - **Native backend:** ahead-of-time x86-64/aarch64 compilation from Logical IR
     ([`native-backend-design.md`](docs/internals/native-backend-design.md)).
   - **Shrink TS & shell:** port the `tests/node/` suites to VL where VL can drive them.

## Parked / explicit non-goals

- **Parked (build on ask):** SCC inlining / LVN / LICM, branch-hinting, list `as` conversion,
  SIMD `f64x2`/relaxed SIMD, SIMD single-lane loads and stores, `f32x4` negate and rounding,
  atomics other than `i32`, memory over 4 GB, `std:build`, lazy identity hash serials, deferred import forms
  (import maps, namespace/default imports, export-all), workspace symbols/DAP/call hierarchy.
- **Standing non-goals:** exceptions, `async`/`await`, separate compilation/wasm linking, WASI,
  and in-language GC knobs.
