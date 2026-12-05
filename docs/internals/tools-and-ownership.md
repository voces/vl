# Tools and who owns which logic

Moved from the old `docs/ARCHITECTURE.md` §6 when the architecture became
[`docs/architecture/`](../architecture/README.md) (a process page, so it stays here).

The compiler is the only implementation of the language. Every tool runs the **seed** for any
question about VL source — lexing, parsing, checking, formatting, linting, symbols — and owns only
its transport. A tool that re-implements a compiler fact (a lexer, a module resolver, a
diagnostic table) is a mirror, and a mirror needs a test that compares it against the seed or it
will drift.

| tool | where | owns | delegates to the seed |
| --- | --- | --- | --- |
| CLI | `compiler/cli.vl`, `compiler/cli_util.vl`, host `main.rs` | argument parsing, file discovery, exit codes, output format | everything about VL source |
| host | `scripts/vl-host/src` | file and process ABI, std and seed resolution, compile cache, running modules, `-O` | compiling |
| LSP | `lsp/src` (`server.ts`, `wasmChecker*.ts`, `vlRoot.ts`) | the protocol, editor state, finding the VL checkout | diagnostics, symbols, inlay hints, formatting, via `wasmChecker` |
| playground | `playground/` | the browser UI | the same `wasmChecker` features |
| formatter | `compiler/format.vl` (`vl fmt`) | layout | — (it is the seed) |
| lint | `compiler/lint.vl` (`vl lint`) | language and repo rules | — (it is the seed) |
| test runner | `compiler/cli.vl` (`vl test`), host `main.rs` | executing test modules across a pool | discovery, compiling, planning, reporting |
| ratchets | `compiler/cli_budget.vl` (`vl check --budget`) | a per-file count that may only fall, with `--why` | the findings, when the rule exists in `lint.vl` |
| TS mirrors | `compiler/moduleGate.ts`, `compiler/vlSrcSection.ts` | the module-arming predicate; the `vl-src` section reader | nothing; each is a mirror |
| TS vocabulary | `compiler/coreTypes.ts`, `compiler/diagnostics.ts`, `compiler/vlHostImports.ts` | shared types for the editor layer; the JS hosts' import table | nothing; leaves with no compiler logic |

Rules:

- **Share, do not mirror.** A feature both the LSP and the playground offer is implemented once
  over `wasmChecker`. A repo lint rule is written once, in VL; its ratchet reads `vl lint --json`.
- **Exit codes are one named table** shared by the CLI and the host. 0 is success and 70
  (`EX_SOFTWARE`) is an internal compiler trap or an invalid emitted module, so a user can tell a
  compiler bug from an error in their program.
- **The host does not know VL.** Its `-O` passes are wasm transforms (see [the pipeline](../architecture/README.md#2-the-pipeline)).
- **Mirrors are tested against their original.** `compiler/moduleGate.ts` answers "does this
  source need the module fetch loop" for the TS hosts; the same predicate is written in
  `cli_util.vl` (`cliNeedsModules`) and in the native host, and
  `tests/node/meta/module_gate_agreement.ts` requires the copies to agree. `compiler/vlSrcSection.ts`
  reads the `vl-src` section for the JS hosts, and the native host reads it in `main.rs`.

**The LSP.** `lsp/src/server.ts` speaks the protocol and owns editor state; every question about
source goes to a seed instance through `wasmChecker.ts` (`wasmCheckerNode.ts` loads it in Node,
`playground/src/wasmCheckerBrowser.ts` in the browser). Symbols and references come from the
compiler's own tables: `compiler/symbols.vl` (the identifier intern table) and
`compiler/srcmap.vl` (which file a token came from). `lsp/src/vlRoot.ts` decides whether an open
file belongs to the VL checkout (`vlRootFor`, `lintPathFor`) by walking up from the document's
own path, never from the workspace folder. The std the editor sees is `std/embedded.ts`
([`std-resolve`](../architecture/std-resolve.md)).

**`vl test`.** The runner's logic is in `compiler/cli.vl`; the host only executes. The CLI
discovers `*.test.vl` files (`cliEndsTestVl`), compiles each with `compileSrc` (in a pool of
fresh compiler instances when there are several), and hands the bytes to the host through the
CLI command queue (`CMD_TEST_STASH`, `CMD_TEST_COLLECT`, `CMD_TEST_RUN`). The host instantiates
each module, which runs its registrations, reads the registry back through the module's `vlt*`
exports (`collect_test_file`), and runs the selected tests one instance per file
(`run_test_file`). A file that does not compile is a failing entry with its real diagnostics,
and the run continues. Detail: `docs/internals/vl-test-design.md` (what shipped),
`docs/internals/test-runner-design.md` (the charter).

**Lint path scoping.** Some lint rules apply only to this repository's own `compiler/` or
`std/` (`compiler-no-interpolation`, `std-comment-audience`). `lint.vl` matches them on a bare
path prefix (`scaIsCompiler`, `scaIsStd`), set per run by `lintSetPath` and consumed once at the
top of `lint()`. The caller makes the path checkout-relative against the checkout it actually
resolves, or passes `""` to decline every scoped rule: the CLI relativizes against the tree
`std:` resolves from (`lintScopeKeyOf`, `vlRootPush`/`vlRootCommit` in `driver.vl`), and the LSP
uses `lintPathFor`. An unrelated project's own `src/compiler/` is never in scope.

**Gates.** `scripts/gate.sh` is the merge gate. It refreshes the seed, fans every gate out in
parallel, and prints a per-gate table of wall time, CPU time and exit code. The rows are the
Deno suites, the native and seed-backed suites (`ci-native`, including the editor suites whose
list it reads from `ci.yml`), the native fixpoint, `lint-self.sh`, the distilled corpus
(`scripts/silent-sweep/distilled/regress.vl`, which blocks only on a `runs → not-runs` cell),
the filed-witness check, the seed-size and fuel ratchets, and the per-file lint ratchets. A tool
change is graded by the gate rows that cover it, not by a hand run, and a gate is read by its
exit code or its summary line. `CLAUDE.md` ("Gates") says what each row is for and its time
budget.

Detail: `docs/internals/cli-design.md`, `docs/internals/test-runner-design.md`,
`docs/internals/syntax-tree-api-design.md`, `docs/internals/format-notes.md`,
`docs/internals/comment-style.md`.

