# VL development reference

## Pipeline & layout

`source → compiler/lexer.vl → compiler/parser.vl (hand-written AST, compiler/ast.vl) → the
checker (check_*.vl, typecheck.vl) and the elaboration → the emitter's pass table (emit_*.vl) → the
IR, built, passed, verified and lowered per function (ir_*.vl) → wasm`. The map with contracts is
[`docs/architecture/`](../../docs/architecture/README.md).
The self-hosted compiler (`compiler/*.vl`) is itself compiled to a wasm *seed*
(`build/vl-compiler.wasm`); a thin native Rust host (`scripts/vl-host`, over wasmtime) embeds that
seed and drives it through a source-in/bytes-out ABI (`compiler/driver.vl`, re-exported under bare
names by `compiler/entry.vl`) — every `vl run`/`build`/`check`/`fmt` invocation shells through this
host.

- `compiler/` — the self-hosted compiler (`*.vl`: lexer, parser, ast, check_*, emit_*, ir_*,
  lint, format, driver, entry, cli). Its `.ts` files are dependency-free leaves for the LSP, the
  browser playground and the JS hosts (`coreTypes.ts`, `diagnostics.ts`, `optHost.ts`,
  `trapHost.ts`). `runtime/loader.js` is the one JS loader of a built module.
- `scripts/vl-host/` — the native Rust host that embeds the wasm seed and exposes the `vl` CLI.
- `lsp/` — VS Code extension + LSP server over the seed (`lsp/src/server.ts`).
- `tests/` — the `.vl` corpus (`tests/cases/**`) and its harnesses: `vl test` roots (`tests/vl*/`,
  index in `tests/README.md`; the corpus oracle is `tests/vl-oracle` on `scripts/lib/corpus-oracle.vl`)
  and `node --test` files under `tests/node/` for the JS-hosted surface.
- `docs/`.

The parser is **hand-written** (`compiler/lexer.vl` + `compiler/parser.vl`) — no antlr, no grammar
file; the lexer/parser are the grammar.

## Commands

- **Run / build / check / fmt a file:** the native `vl` binary (`scripts/vl-host`, installed with
  `scripts/fetch-host.sh` in the main checkout): `vl run <file.vl>` (also `-e "<src>"` / stdin /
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
  pump — all CLI policy is VL (`compiler/cli.vl`); see [`docs/internals/cli-design.md`](../../docs/internals/cli-design.md).
- **After ANY compiler change, rebuild the LSP bundle:** `npm run lsp:build` (the compiler core
  is bundled into the LSP; `lsp/dist` is gitignored). CI also builds it.

## Hard constraints

- **The TS compiler is gone — the compiler is `compiler/*.vl` (the wasm seed).** The TS front end was
  deleted; only dependency-free `.ts` leaves remain (the diagnostic/position vocabulary, the host
  import table and the JS `-O` adapter that the Node LSP, the browser playground and the JS hosts
  import — all drive the seed for checking). Keep those leaves **side-effect-free** with **no `process`
  global or `node:` import**. The shipping CLI is the native Rust host (`scripts/vl-host`); language/semantics changes
  land once, in the `.vl` source.
- **WasmGC** is the allocation model.

## Adding a test

Drop a `.vl` file under `tests/cases/<area>/` with `// @directive` comments at the top:
`// @run` (compile + run), `// @log TEXT` (assert the Nth log line), `// @error TEXT` (assert an error
diagnostic contains TEXT; `// @error at L:C TEXT` for position), `// @emit-error TEXT` (assert the
full compile fails at the EMIT stage with a message containing TEXT — pins the emitter's fail-loudly
rejects, which `@error` cannot), `// @warning TEXT`. The runner is
strict-by-default (an unexpected error fails the test).

To assert a value, use `print(x)` (logs any printable type; booleans render as `true`/`false`). The
raw `__store_*__`/`__log__` API is reserved for tests that exercise the memory builtins themselves.
