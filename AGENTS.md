# AGENTS.md — bootstrap for VL

VL / Vital is a scripting-feel language with types **hidden by aggressive inference**, structural,
fully type-safe, compiling to **WebAssembly (WasmGC)**. This file is the fast-start for an agent
working in this repo.

## How work happens

- **Spec, then architecture, then code.** The language is defined by [`docs/spec/`](docs/spec/);
  each compiler mechanism by a page in [`docs/architecture/`](docs/architecture/README.md). A bug
  fix or feature first finds (or adds) the spec rule, then the mechanism page it falls under
  (widening the page to cover the class), then changes code to match. Details: `CLAUDE.md`,
  "Direction".
- **One coordinator, many lanes.** A coordinator session starts lane sessions, rules on questions
  and merges ([`docs/internals/coordinator.md`](docs/internals/coordinator.md)); a lane follows
  [`docs/internals/lane-brief.md`](docs/internals/lane-brief.md).
- **All code that can be VL is VL**; TypeScript only where VL cannot run (`CLAUDE.md`).

## Pipeline & layout

`source → compiler/lexer.vl → compiler/parser.vl (hand-written AST, compiler/ast.vl) → the
checker (check_*.vl, typecheck.vl) and the elaboration → the emitter's pass table (emit_*.vl) → the
IR, built, passed, verified and lowered per function (ir_*.vl) → wasm`. The map with contracts is
[`docs/architecture/`](docs/architecture/README.md).
The self-hosted compiler (`compiler/*.vl`) is itself compiled to a wasm *seed*
(`build/vl-compiler.wasm`); a thin native Rust host (`scripts/vl-host`, over wasmtime) embeds that
seed and drives it through a source-in/bytes-out ABI (`compiler/driver.vl`, re-exported under bare
names by `compiler/entry.vl`) — every `vl run`/`build`/`check`/`fmt` invocation shells through this
host.

- `compiler/` — the self-hosted compiler (`*.vl`: lexer, parser, ast, check_*, emit_*, ir_*,
  lint, format, driver, entry, cli). Its `.ts` files are dependency-free leaves for the LSP, the
  browser playground and the JS hosts (`coreTypes.ts`, `diagnostics.ts`, `moduleGate.ts`,
  `optHost.ts`, `vlHostImports.ts`, `vlSrcSection.ts`).
- `scripts/vl-host/` — the native Rust host that embeds the wasm seed and exposes the `vl` CLI.
- `lsp/` — VS Code extension + LSP server over the seed (`lsp/src/server.ts`).
- `tests/` — the `.vl` corpus (`tests/cases/**`) and its harnesses (Deno `tests/*_test.ts`, and
  `node --test` files under `tests/node/`; the corpus oracle is `tests/cases_wasm_*_test.ts` over `tests/support/casesWasmOracle.ts`).
- `docs/`.

The parser is **hand-written** (`compiler/lexer.vl` + `compiler/parser.vl`) — no antlr, no grammar
file; the lexer/parser are the grammar.

## Commands

- **Gates and every other working rule: [`CLAUDE.md`](CLAUDE.md).** `scripts/gate.sh` runs the
  whole ladder; `--fast` runs anywhere.
- **Run / build / check / fmt a file:** the native `vl` binary (`scripts/vl-host`, built with
  `cd scripts/vl-host && cargo build --release`): `vl run <file.vl>` (also `-e "<src>"` / stdin /
  a prebuilt `.wasm`) · `vl build <file> [-o out.wasm]` · `vl check <path>` · `vl fmt <file> [-w|--check]`.
  `vl build` also takes `-O` (optimize) and `--wat` (text dump) — both shell out to binaryen
  (`wasm-opt`/`wasm-dis`; `brew install binaryen`), soft no-op when absent — and `--no-validate`.
  **`vl build` validates the module it wrote and exits 1 when the engine rejects it**, so it is a
  channel that SEES an emit bug (`vl check`, even `--codegen`, does not — only channels that
  INSTANTIATE do). `--no-validate` skips that check and restores the old write-and-bless path;
  it is an exact-string match, so a misspelled flag still validates (fail-safe). `vl check` reports errors
  + lint (warnings/hints), `--severity <level>` (gate + display floor), `--concise`, `--codegen`,
  `--fix` (the `prefer-const` lint fix), and takes a file OR a
  directory (recursive; `vl check` ≡ `vl check .`; `--exclude <glob>`). `vl` is a command-queue
  pump — all CLI policy is VL (`compiler/cli.vl`); see [`docs/internals/cli-design.md`](docs/internals/cli-design.md).
- **After ANY compiler change, rebuild the LSP bundle:** `npm run lsp:build` (the compiler core
  is bundled into the LSP; `lsp/dist` is gitignored). CI also builds it.

## Hard constraints

- **The TS compiler is gone — the compiler is `compiler/*.vl` (the wasm seed).** The TS front end was
  deleted; only dependency-free `.ts` leaves remain (the diagnostic/position vocabulary, the host
  import table and the JS `-O` adapter that the Node LSP, the browser playground and the JS hosts
  import — all drive the seed for checking). Keep those leaves **side-effect-free** with **no `Deno`/`process`
  globals**. The shipping CLI is the native Rust host (`scripts/vl-host`); language/semantics changes
  land once, in the `.vl` source.
- **WasmGC** is the allocation model. See `DECISIONS.md`.

## Adding a test

Drop a `.vl` file under `tests/cases/<area>/` with `// @directive` comments at the top:
`// @run` (compile + run), `// @log TEXT` (assert the Nth log line), `// @error TEXT` (assert an error
diagnostic contains TEXT; `// @error at L:C TEXT` for position), `// @emit-error TEXT` (assert the
full compile fails at the EMIT stage with a message containing TEXT — pins the emitter's fail-loudly
rejects, which `@error` cannot), `// @warning TEXT`. The runner is
strict-by-default (an unexpected error fails the test).

To assert a value, use `print(x)` (logs any printable type; booleans render as `true`/`false`). The
raw `__store_*__`/`__log__` API is reserved for tests that exercise the memory builtins themselves.

## Where things live (read these first)

- **`ROADMAP.md`** — the forward plan: what's next, dependencies, what's REMAINING per item.
- **`docs/spec/`**, **`docs/architecture/`** — what the language means and which mechanism owns it.
- **`DECISIONS.md`** (new entries in `decisions.d/`) — the durable *why* behind non-obvious choices (no-`this`/`self`, null-only `?.`,
  structural `==`, WasmGC, emit-direct self-hosting, …).
- **`docs/guide/unions.md`**, **`docs/guide/narrowing.md`** — mental models for the two subtle subsystems.

## Conventions

- Branch from `master` (CI runs the gate + LSP build on PRs and on push to `master`).
- **Always open a PR for work you push, and auto-watch it** — don't leave finished work
  on an un-PR'd branch. Open the PR, subscribe to its activity, and follow it through
  until it is merged or closed (investigate CI failures and review comments; fix the
  small/clear ones, ask on anything ambiguous). The *how* (one `Monitor` over all open
  PRs, the notification tools, replying to review feedback) is in
  [`docs/internals/agent-pr-watch.md`](docs/internals/agent-pr-watch.md).

### Comments

Comments follow [`docs/internals/comment-style.md`](docs/internals/comment-style.md) (`std/`:
[`docs/internals/std-api-review.md`](docs/internals/std-api-review.md) §4).
