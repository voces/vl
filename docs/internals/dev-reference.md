# VL development reference

Evergreen operational reference for building, testing, debugging, and running ratchets in VL.

## Pipeline & layout

`source -> compiler/lexer.vl -> compiler/parser.vl (hand-written AST, compiler/ast.vl) -> core (core/*.vl: names, types, calls, findings, then the IR of each function) -> IR passes (ir_*.vl) -> lowering (ir_lower.vl, gen_*.vl) -> WasmGC`.
See [`docs/architecture/README.md`](../architecture/README.md) for mechanism invariants.

- `compiler/` — self-hosted compiler (`*.vl`) compiled to the wasm seed (`build/vl-compiler.wasm`), plus side-effect-free `.ts` leaves for LSP/playground/JS hosts (`coreTypes.ts`, `diagnostics.ts`, `optHost.ts`, `trapHost.ts`, no `node:`/`process`). `runtime/loader.js` loads built modules.
- `scripts/vl-host/` — thin native Rust host (over wasmtime) embedding the seed and exposing `vl` (`compiler/driver.vl`, `compiler/entry.vl`, `compiler/cli.vl`).
- `lsp/` — VS Code extension + LSP server (`lsp/src/server.ts`). Rebuild with `npm run lsp:build` after compiler export/diagnostic changes.
- `tests/` — `.vl` corpus (`tests/cases/**`), `vl test` roots (`tests/vl*/`, corpus oracle `tests/vl-oracle` on `scripts/lib/corpus-oracle.vl`), and `node --test` suites under `tests/node/`.

## CLI commands

Install host binary in main checkout with `scripts/fetch-host.sh`.

- `vl run <file.vl>` (or `-e "<src>"`, stdin, or `.wasm`)
- `vl build <file> [-o out.wasm] [-O] [--wat] [--no-validate] [--keep-invalid <path>] [--names]`
  - Validates the emitted module and exits 70 if the engine rejects it (`--no-validate` skips validation; `--keep-invalid <path>` writes refused module bytes for disassembly).
  - `-O` and `--wat` invoke binaryen (`wasm-opt`/`wasm-dis` in `./node_modules/.bin/`).
  - Runs on the command pump: `compiler/cli_build.vl` turns the emitted module into the requested files and drives the `-O` chain, and the host serves its tool runs, file reads and writes, real paths, validation and cache entries. A seed without `buildBytes*` builds through the host's plain compile instead.
- `vl check <path> [--severity <level>] [--concise] [--codegen] [--fix] [--exclude <glob>]`
- `vl fmt <file> [-w|--check]`

## Adding corpus tests

Place a `.vl` file under `tests/cases/<area>/` with top-level directives:
`// @run`, `// @log TEXT`, `// @trap`, `// @error TEXT` (or `// @error-at L:C TEXT`, both 0-based), `// @emit-error TEXT`, `// @warning TEXT`.
Assert values with `print(x)` (`@run` tests must assert `@log` or `@trap`).

## Native host (`scripts/vl-host`)

- **Never build into the shared cargo target**: `scripts/vl-host/target` is symlinked across worktrees. Build with an isolated `--target-dir`, copy the binary over the worktree's own `scripts/vl-host/target/release/vl` (so `std:` resolves to the worktree), test, and restore the symlink when done.
- Rebuild the shared binary only after merge (`rm target/release/vl && touch src/main.rs`) and verify behaviorally.
- A seed sidecar (`seed-<key>-<tag>.cwasm`) ends in a SHA-256 trailer over its artifact. The host loads it only when the digest matches, else rebuilds it; a `.ok` memo beside it records the stamp of its last verification so warm runs skip the hash, and its mtime is the sidecar's last use, which pruning reads.

## Disassembly, probes & seed hygiene

- **Binaryen tools** live in `./node_modules/.bin/` (`wasm-dis`, `wasm-opt`, `wasm-as`, `wasm-merge`, `wasm2js`).
- **Inspecting invalid modules**: run `vl build --keep-invalid /tmp/bad.wasm ...` (or `vl run --keep-invalid ...`) and disassemble with `./node_modules/.bin/wasm-dis`.
- **Named seed for backtraces**: `vl build compiler/entry.vl --names -o /tmp/names.wasm`.
- **Probes**: validate every `emitFail` probe against a failing control (`emitFail` records and continues; `tErr` does not surface in emit; never use `print` inside the seed).
- **Seed poisoning**: an instrumented emitter propagates through `scripts/refresh-compiler.sh` into later seeds. Verify with `cmp`; recover by copying a pristine `build/vl-compiler.wasm` and re-running `scripts/refresh-compiler.sh`.

## Ratchets & cost guards

- **Health caps**: `vl run scripts/check-health-caps.vl` enforces downward-only ceilings in `scripts/health-caps.json`.
- **Architecture ratchets**: `vl run scripts/arch-ratchets-check.vl` compares `scripts/arch-ratchets.vl` and `scripts/phase-state-census.vl` against the merge-base (`scripts/ci-merge-base.sh`).
- **Self-compile fuel**: `scripts/self-compile-time.sh` gates L2 fuel at `+1%` over base master's L2 (`scripts/self-compile-baseline.json`, `scripts/self-compile-ledger.txt`). `scripts/fuel-series.sh` lists what master's commits recorded.
- **Generated-code cost**: `vl run scripts/plumb-shape-cost.vl -- --check` gates the instructions (`+5%`) and allocated bytes (`+5%`), counted on Node.
- **Wall-time vs fuel**: fuel is the deterministic tripwire; wall-time decisions use `scripts/perf/wall-ab.vl` (interleaved rounds, 95% CI below zero) or `scripts/perf/cache-reading.vl`.
- **Seed size** (reported, not gated): `vl run scripts/seed-size.vl --compiler build/vl-compiler.wasm` against `scripts/seed-size-baseline.json`.
- **Other ways to build**: `vl run scripts/other-builds.vl` builds the cases that run, the benchmarks and std's test files again, with `-O` and from the cache folder, and fails where one does something else. It also fails where the compiler works something out more often than `scripts/build-repeats.txt` allows. `--only P` takes the programs whose path starts with `P`.
- **Lint & structural budgets**:
  - `scripts/budget.vl` counts lint reports against the `scripts/*-budget-baseline.json` files, per file and downward only. `scripts/lint-self.sh` runs it; `scripts/lint-self.sh --why` names the entries that moved and `--write-baseline` records a fall.
  - The kind-ladder, sentinel-index, comment and unused-state codes are at zero and gated at `info` by `scripts/lint-self.sh` ([`comment-style.md`](comment-style.md)); the rules read the closed sets, node fields and passes they know from `compiler/` on each run (`compilerFacts`, `scripts/lib/ladder-walk.vl`).
- **Cost bisects**: bisect at both L1 and L2 with fixpoint seeds under `timeout 300 <build>` (sweep surviving `vl build` processes before retrying). Grade cost by `$VL_FUEL=1` (or `scripts/lib/counted.vl`, which needs no Rust host) and `tests/vl-scaling/scaling_shape.test.vl`, not wall time.

## Corpus, census & capability matrices

- **Distilled cases**: `tests/cases/distilled/` holds one census cell per behavioural class, graded by the corpus oracle like any case.
- **Refusal criterion**: veto any `runs -> not-runs` regression, new compiler trap, or module build failure. Report `runs -> not-runs` and `-> silent` explicitly, never histogram deltas.
- **Ablate before grouping**: delta-debug failing cells to minimal witnesses and ablate one ingredient at a time; never group silent cells by validator message alone. Write un-annotated spellings of witnesses before trusting a fix.
- **Capability matrix**: build lowering, wire every delivery position, then narrow the gate. Grade templates with `vl run scripts/capability-matrix.vl -- <template>` (`--before`/`--after` for two seeds, `--keep` to inspect red cells).
- **Refusal counts**: count refusal sites with `scripts/emit-refusal-sites.vl`, never raw grep; `tests/cases/known/` holds the programs that reach one.

## Migrations between versions

Code that rewrites programs of one VL version for the next is not part of the compiler, so it doesn't pile up there from
version to version. Each version that needs a migration ships its own beside it, as small as possible. It can be a plain
VL script that runs on `vl codemod`, the planned command for syntax-aware edits
([`ROADMAP.md`](../../ROADMAP.md)); then it needs no binary of its own.

Each migration is one file that needs only an installed `vl`: it imports nothing but `std:`, runs the `vl` that runs it, and
starts no other program that a user may not have. A user downloads the file from `master` and runs it in their own project.

Nothing of this is built before VL has numbered versions. A change of the language that needs a migration before that
ships a script here, such as `scripts/migrate-division.vl`, which asks the compiler where to edit. Open: a migration has to
read the old syntax, so it may have to run on the old version's compiler.
