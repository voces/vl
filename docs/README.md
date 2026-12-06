# VL docs

The front page, [`README.md`](../README.md), installs `vl` and runs a first program. This page
maps the rest.

## Using VL

- [`guide/`](guide/README.md): the guides, in reading order. Start here.
- [`spec/`](spec/README.md): the language specification, one chapter per area.
- [`cli.md`](cli.md): the `vl` command: every subcommand and flag, exit codes, and where it finds
  std and its compiler seed.
- [`building.md`](building.md): building from source, self-contained binaries, binaryen and the
  developer setup.
- [`webcraft-requirements.md`](webcraft-requirements.md): what one consumer of VL needs from it.

## Developing VL

- [`architecture/`](architecture/README.md): one page per compiler mechanism and the invariant it
  keeps.
- [`../ROADMAP.md`](../ROADMAP.md) is the plan and [`../CHANGELOG.md`](../CHANGELOG.md) what
  shipped. Agent instructions are [`../CLAUDE.md`](../CLAUDE.md).
- `internals/`: design records, compiler notes and contributor process, listed below.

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
