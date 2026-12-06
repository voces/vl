# VL docs

Two tiers by audience. `README.md` (repo root) is the entry point; `ROADMAP.md`
(forward plan) and `CHANGELOG.md` (shipped log) live at the root; a rule's reason lives with the
rule, in `spec/` or `architecture/`. Agent operating instructions are `AGENTS.md` / `CLAUDE.md` at the root.

## High-level — using VL (`guide/`)

The language and CLI as a user mental model.

- [`cli.md`](cli.md) — the `vl` command: every subcommand and flag, exit codes, where it finds std and its seed, its caches.
- [`building.md`](building.md) — building from source, release binaries, binaryen, the deno/npm developer setup, Windows.
- [`guide/soundness.md`](guide/soundness.md) — the type-safety guarantees.
- [`guide/operators.md`](guide/operators.md) — what every operator means and on what operand types (`%` is the truncated remainder; `>>>` is the unsigned / logical shift right; the `as` / `as?` / `as!` / `as%` family).
- [`guide/narrowing.md`](guide/narrowing.md) — flow narrowing (`is` / `?.` / null).
- [`guide/loops.md`](guide/loops.md) — loops and labelled blocks, `@B`, `break @B` / `continue @B`, and the value a loop or block carries.
- [`guide/doc-comments.md`](guide/doc-comments.md) — `///` vs `//`, what a doc block attaches to, and what the editor shows on hover.
- [`guide/objects.md`](guide/objects.md) — object literals and braces: when `{` is an object and when a block, what `{}` completes, and why a `{}` statement is refused.
- [`guide/methods.md`](guide/methods.md) — `v.f(…)`: which functions a method call finds, and when it needs an import (a built-in receiver always does; a named type's own module does not).
- [`guide/unions.md`](guide/unions.md) — union types and variant discrimination.
- [`guide/getters.md`](guide/getters.md) — `get x(self: T): R`: read-only properties of a nominal type, where they are found, and the body contract that keeps a read as cheap as a field.
- [`guide/collections.md`](guide/collections.md) — lists, maps and sets: building, reading and walking them, read-only views, spread and rest parameters.
- [`guide/extern.md`](guide/extern.md) — `extern function`: calling a host-provided function, the types that cross, and why the return type (`: void` included) is required.
- [`guide/bytes.md`](guide/bytes.md) — reading integers out of a `u8[]` (`std:bytes`): the eight widths and byte orders, why there is no `u32le`, floats by bitcast, and what an out-of-range offset does.
- [`guide/writing-bytes.md`](guide/writing-bytes.md) — writing binary files (PNG, glTF) from a VL tool: building a `u8[]`, `std:fs`'s `writeFile`, and handing a `Buf` to a JS host.

## Low-level — developing VL (`internals/`)

Compiler internals, self-hosting, contributor and agent process.

- [`internals/collections-design.md`](internals/collections-design.md) — the design record behind `T[]`, `Map` and `Set`.
- [`internals/strings-design.md`](internals/strings-design.md) — string representation and API design.
- [`internals/lambda-param-skip-design.md`](internals/lambda-param-skip-design.md) — lambda param-skip options (not ruled).
- [`internals/return-rule-migration.md`](internals/return-rule-migration.md) — migrating an outside repository to the hybrid return rule.
- [`internals/cli-design.md`](internals/cli-design.md) — the `vl` command-queue pump.
- [`internals/genesis-design.md`](internals/genesis-design.md) — seed bootstrap and lineage.
- [`internals/codegen-architecture.md`](internals/codegen-architecture.md) — wasm emitter architecture.
- [`internals/memory-gc-design.md`](internals/memory-gc-design.md) — WasmGC vs linear memory; collector choice.
- [`internals/buffer-design.md`](internals/buffer-design.md) — the `Buffer` tier and exported memory (P0.1/P0.2).
- [`internals/numeric-intrinsics.md`](internals/numeric-intrinsics.md) — single-opcode numeric builtins (P0.3/P0.4).
- [`internals/unsigned-types-design.md`](internals/unsigned-types-design.md) — proposed `u32`/`u64` value types (not ruled; open questions U1–U14).
- [`internals/codegen-builder-migration-plan.md`](internals/codegen-builder-migration-plan.md) — emitter builder refactor plan.
- [`internals/monomorphization-design.md`](internals/monomorphization-design.md) — generic instantiation.
- [`internals/match-design.md`](internals/match-design.md) — `match` exhaustive value/variant dispatch.
- [`internals/modules-design.md`](internals/modules-design.md) — module system (`import`/`export`).
- [`internals/native-modules-design.md`](internals/native-modules-design.md) — module resolution in the native build.
- [`internals/std-design.md`](internals/std-design.md) — embedded `.vl` std and the `std:` scheme.
- [`internals/test-runner-design.md`](internals/test-runner-design.md) — `vl test` design.
- [`internals/binaryen-transition.md`](internals/binaryen-transition.md) — binaryen's role off V8.
- [`internals/wasm-toolchain-audit.md`](internals/wasm-toolchain-audit.md) — wasm toolchain survey.
- [`internals/wasmtime-parity.md`](internals/wasmtime-parity.md) — wasmtime execution parity.
- [`internals/deno-deprecation.md`](internals/deno-deprecation.md) — removing Deno.
- [`internals/selfhost-gaps.md`](internals/selfhost-gaps.md) — self-host front-end gaps.
- [`internals/selfhost-g2-spec.md`](internals/selfhost-g2-spec.md) — wasm binary-format spec.
- [`internals/selfhost-lambdas-design.md`](internals/selfhost-lambdas-design.md) — closures / HOFs in the emitter.
- [`internals/selfhost-numeric-types-design.md`](internals/selfhost-numeric-types-design.md) — numeric-type emission.
- [`internals/selfhost-spans-design.md`](internals/selfhost-spans-design.md) — source-position threading.
- [`internals/selfhost-name-section.md`](internals/selfhost-name-section.md) — wasm name-section emission.
- [`internals/selfhost-print-emit-plan.md`](internals/selfhost-print-emit-plan.md) — `print` emission staging.
- [`internals/parser-notes.md`](internals/parser-notes.md) — long-form parser rationale, moved out of `compiler/parser.vl`.
- [`internals/format-notes.md`](internals/format-notes.md) — long-form formatter rationale, moved out of `compiler/format.vl`.
- [`internals/emit-sections-notes.md`](internals/emit-sections-notes.md) — long-form emitter-section rationale, moved out of `compiler/emit_sections.vl`.
- [`internals/rep-fuzz-findings.md`](internals/rep-fuzz-findings.md) — rep-composition fuzzer findings.
- [`internals/vl-tech-debt.md`](internals/vl-tech-debt.md) — remaining cleanups and limitations.
- [`internals/coordinator.md`](internals/coordinator.md) — how the coordinator session runs lanes, rulings and merges.
- [`internals/lane-brief.md`](internals/lane-brief.md) — a lane's whole procedure: setup, ownership, READY, landing.
- [`internals/agent-pr-watch.md`](internals/agent-pr-watch.md) — PR-watch runbook.
