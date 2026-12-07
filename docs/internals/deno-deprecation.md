# Deno deprecation — inventory & staged removal

**North star:** remove Deno from the project entirely. No `deno test`, `deno run`, `deno compile`,
`deno check`, `deno lint`; no `deno.json` / `deno.lock`; no `denoland/setup-deno` in CI.

**Scope (owner ruling, 2026-11-29):** this is about the project's own build and tests. The product
gains optional JS-engine executors, `vl run --engine=deno|node|bun`, for a user who has one
installed (`docs/internals/js-engine-executor-design.md`). That makes Deno a runtime a user may
choose, not a dependency of the project, and it supersedes J1's "Deno never executes wasm" for the
product only.

**Priority order matters.** The *active* top goal is **killing the two compilers** (ROADMAP Next) —
Deno removal is the destination that goal is on the road to, not a parallel effort. Killing the TS
host deletes Deno's single largest role (the TS-oracle brain) for free; everything in this doc is
the residue that comes off *behind* that front. Don't spend effort fighting Deno where the TS-host
kill already removes it.

**End-state runtimes:** the `vl` brain runs under **wasmtime + WASI** (ROADMAP Track H, H-M2). The
JS/TS tooling that outlives the TS compiler (LSP bundle, playground) runs under **Node**. Behavioral
tests run under **`vl test`** (ROADMAP Next + `docs/internals/test-runner-design.md`); surviving JS-side tests
run under **`node --test`** (coordinator ruling, 2026-12-03; see J2).

This doc is the inventory behind ROADMAP **Track J**. It exists because "kill Deno" reads like one
task but is six, on different timelines — most of the surface dies as a side effect of work already
in flight, and conflating them hides what is actually blocking.

---

## Why this is not just "delete deno.json"

Deno fills **six distinct roles**. Each is removed by a different front:

| # | Role | What depends on it | Removed by |
|---|------|--------------------|------------|
| J0 | **TS-oracle brain** | ~~the `compiler/*.ts` graph, corpus adjudication~~ → DONE: TS front end DELETED; `deno check`/`deno lint` now cover only the surviving type leaves + JS tooling | — (the TWO COMPILERS are now one) |
| J1 | **V8 wasm executor** | standalone suites that instantiate emitted wasm themselves; `runWasm` is gone and the corpus oracle runs natively (below) | Folding RUN/CHECK onto the native (wasmtime) tier — F-tiers |
| J2 | **Test harness** | the `tests/*_test.ts` files (`Deno.test`) | `vl test` for behavioral `.vl`; `node --test` for TS-infra tests |
| J3 | **Build/dev scripts** | `deno run scripts/*.ts` | port load-bearing scripts to `.vl`/Node; retire/move dev-only ones |
| J4 | **Bundling** | ~~`lsp` esbuild build, `playground/build.ts`~~ → DONE: esbuild on Node via `npm run` | — |
| J5 | **Distribution** | ~~`deno compile`~~ → DONE: native `vl` host, seed embedded (`release.yml`) | — (shipped, H-M2) |

The single largest role is **J0** — and it requires *zero Deno-specific work*. When the TS compiler
is deleted, every `deno check compiler/*.ts` / V8-adjudicated corpus
path disappears with it. So the order of operations is: **don't fight Deno where the TS-host kill
already removes it; spend effort only on the genuinely Deno-specific residue (J1–J6).**

---


**Progress is derived, not logged.** `vl run scripts/deno-census.vl` prints what is still on Deno
(test files by family, `.ts` files that call `Deno.`, the `deno.json` tasks, the workflows that set
Deno up), and `vl run scripts/wasm-runner-census.vl` lists the test files that run emitted wasm.
This page keeps the plan and the rulings. A port reports its counts in its PR body; it does not add
a row here.

## Role-by-role detail

### J0 — the TS-oracle brain — DONE
The TS compiler front end and `compiler/cli.ts` are deleted; the native `vl` (`scripts/vl-host`,
wasmtime) is the only CLI. Only the dependency-free type leaves `coreTypes.ts` and `diagnostics.ts`
remain, and `deno check`/`deno lint` cover them and the JS-side tooling.

### J1 — the V8 wasm executor — DONE
No test executes emitted wasm on Deno: the corpus oracle (`cases_wasm_*_test.ts` over
`tests/support/casesWasmOracle.ts`) runs each module on native `vl run` and takes every verdict and
diagnostic from `vl check --batch --json`; `runWasm.ts` is deleted.
- One `vl run` per oracle case, not `vl run --batch` (coordinator ruling, 2026-12-03): the oracle
  compiles a case and reads its lint, hint and claim streams inside that case's own test.
- A test that pins a JS embedder's contract (a typed-array view over `exports.memory`, a host-owned
  `env.memory`, Workers, `WebAssembly.Global` externs, `WebAssembly.validate` of a module the file
  just compiled) is `tests/node/` and runs under `node --test`: wasmtime cannot express it.
- A claim that is V8's alone runs on `vl run --engine=node` (`nativeRun(…, "node")`).
- **The TypeScript checker after Deno (coordinator ruling, 2026-12-03):** `typescript` is an
  exact-pinned devDependency and `tsc --noEmit` is the check (`tests/node/dts.ts`). A `.d.ts` is for
  TypeScript consumers, so their own checker is the faithful one; keeping `deno check` would leave a
  Deno dependency with no exit before J6.
- A user's `vl run --engine=deno` is the product's, not the harness's, and stays (owner ruling,
  2026-11-29, see Scope).

### J2 — the test harness
Every `tests/*_test.ts` is `Deno.test`. A file goes where its subject is:
- **Behaviour of a program or the CLI: `vl test`** (`tests/vl`, `tests/vl-opt`, `tests/vl-scripts`,
  `tests/vl-instruments`, `tests/vl-seed`, `tests/vl-heavy`; design: `test-runner-design.md`).
- **TS that outlives the compiler (the LSP, the playground, the oracle scripts): `node --test`**
  (`tests/node/`, `tests/node/meta/` for readers of ci.yml, docs and ratchet files). Runner ruling
  (coordinator, 2026-12-03): built into Node, adds no dependency, and fits the "no assertion
  library" rule (a failure is a thrown `Error` with want/got). The owner may overrule it.
- **Where a Deno file goes: VL first** (coordinator, 2026-12-04, on the owner's direction off Deno
  and off JS where possible). A port is a `.vl` test, including a source-only check that reads
  files through `std:fs`. `tests/node` takes a file only when it tests the JS-hosted surface, or
  hits a NAMED VL gap, recorded in the PR body and under ROADMAP J2. Gaps named so far:
  - the docs-only CI path builds no `vl` binary or seed, so a doc reader stays on
    `.github/docs-checks.txt` as `tests/node/meta/doc_script_paths.ts`;
  - std has no wasm embedding and the host-only `args` entry is unreachable from VL, so the parsed
    record and `--extern` defines stay in `tests/node/cli_args_entry.ts` (its refusals and help are
    `tests/vl/cli_args_entry.test.vl`). No host flag is added to expose them.
- `tests/vl_module_gate_test.ts` stays in Deno for now (coordinator, 2026-12-04): its rows are
  `tests/support/moduleGateCases.ts`, the table `tests/node/meta/module_gate_agreement.ts` and the
  LSP's `tests/node/lsp_wasm_checker.ts` also grade, and moving that shared table to a format VL
  reads is a decision of its own. It comes back when the rest of the native Deno suite is gone.
- **Repo-meta readers: node now, `.vl` after `vl test` CI wiring** (coordinator, 2026-12-03): the
  prerequisite (a `vl test` step and a seed in the seedless jobs) is infrastructure a per-file port
  would rebuild many times.
- **The corpus oracle** (`cases_wasm_*`) is the sole behavioural corpus oracle and its
  `EXPECTED_DIVERGENCES` list is load-bearing, so its move is a re-host, not a delete. It waits on
  the directive-corpus runner.
- **Roots and charters** (coordinator, 2026-12-04): `tests/vl` takes no `-O` build; `tests/vl-opt`
  takes `-O` builds and costly per-PR files (`$VL_REP_SHADOW` sweeps included); `tests/vl-heavy`
  runs in sweep.yml's fnrep-shadow job and nightly; `tests/vl-instruments` holds
  `check_filed_witnesses` and `emitter_state_audit`; `tests/vl-seed` holds the seed-cache and
  recovery files, run by ci.yml's `vl-seed` job when `scripts/seed-surface.sh` reports a change
  on its surface, under the `sweep` label and nightly, each file giving its children a private seed
  cache. Both `tests/vl` roots run in `checks` on every PR, so where a file sits moves no coverage.
- **A port is judged by net gate CPU** (coordinator, 2026-12-04). Each port PR reports the
  `ci-native` row's fall, the receiving root's rise and the net, five-run medians with file counts
  checked; the net stays within +0.5 CPU-s per batch, and a port that costs more in VL than it
  saved in Deno is a finding to explain and trim. The fall is the batch's deleted Deno files as one
  invocation from the base tree under the row's environment; the rise is the receiving root
  standalone, base against head, cold (`VL_NO_COMPILE_CACHE=1`). A root past about 55-70 CPU-s, or
  past ~60 s standalone wall on the 4-core box, splits by subject into another root and `checks`
  step, in a PR of its own. Each heavy file gets a one-paragraph shape with its cost before it is
  ported (`testing-strategy.md` §5).

### J3 — build/dev scripts
`gen-std` and `scripts/oracle/` are done (`scripts/gen-std.vl`; the oracle runs under Node 22's type
stripping). What still runs on Deno, and where each goes (the DENO-RUNTIME lane's plan,
2026-12-05, on the coordinator's brief: VL where VL can run it, else Node, else delete). A script is VL when it only reads files and spawns processes; it is Node
when it must embed a wasm module and read its exports or globals, which std cannot (J2's named gap);
it is deleted when nothing runs it and `vl` already does its job. Node means Node 24, the one
version CI pins: on Node 22 (V8 12.4) the seed's output varied between identical runs under load,
and both of V8's single tiers and Node 24 did not (#12050).

| Script | Runs it | Destination |
|---|---|---|
| `bench/v8-run.ts` | `bench/run.sh` (V8←VL columns), `bench/frame-probe/run.sh` | delete: `vl run --engine=node`; `--no-liftoff` through a `$VL_NODE` wrapper |
| `scripts/alloc-census.ts` | `self-compile-time.sh` (CI L2 tripwire), `bench-fuel.vl` (the `bench fuel` row) | Node, whole (coordinator ruling, 2026-12-06): `alloc-census.vl`'s rewrite adds no function, so its counters keep the input's function indices, and a print import to report them from `_start` would break that by construction; `gate.sh` needs Node already |
| `scripts/shared-instance-diff.ts` | `sweep.yml` | Node (one shared seed instance) |
| `scripts/fn-coverage.ts` | by hand | Node (embeds a `--log-execution` seed) |
| `scripts/pin-guard-census.ts`, `probe-rollback-census.ts` | by hand | Node (call the seed's `*Arm` exports) |
| `bench/run.sh`'s JS column, `bench/vs-rust/bench.ts` | by hand | Node |
| `scripts/perf/per-file-time.sh` | by hand, over `deno test` files | delete with the last native Deno suite |

`scripts/kill-matrix/report.ts` already runs on Node; it reads `deno test` junit, so it learns `vl
test`'s output when the gate's Deno rows go (below). A Node port is mechanical (`Deno.*` to `node:fs`
and `node:child_process`) and keeps the script's output byte for byte; its PR says so.

### Typecheck and lint
`deno check` moves to `tsc --noEmit` (the pinned devDependency, J1's ruling) over two
`tsconfig.json`s: the root (compiler leaves, `scripts/oracle`, the Node scripts, `tests/node`,
playground, tools, bench) and `lsp/`, which differs in `lib` (`node`, `dom`, `es2022`, today in
`lsp/deno.json`); both resolve packages from the root `node_modules`. The configs set
`allowImportingTsExtensions` and `erasableSyntaxOnly` to match Node's type stripping, and
`@types/node` moves to Node 24's. Replaced: the gate's `lsp typecheck` and `lsp lint` rows and CI's
`deno check compiler/*.ts`, lsp check and lsp lint steps, by one `tsc` row and one CI step.

This adds checking: today only `compiler/*.ts` and `lsp/` are type-checked (every suite runs
`--no-check`), so the first `tsc` PR fixes or excludes, by name, what reds. Files that still call
`Deno.` (the `tests/*_test.ts`, `tests/support/`, unported scripts) are excluded, and the root `deno
lint` row stays over them until J6, so nothing stops being linted before its file leaves Deno.

What stops being checked when `deno lint` goes: `noUnusedLocals`, `noUnusedParameters` and
`noFallthroughCasesInSwitch` take over `no-unused-vars` and `no-fallthrough`; the rest of the
recommended set (`no-empty`, `no-constant-condition`, `no-self-assign`, `no-unsafe-finally`,
`ban-ts-comment`, `prefer-const`, `require-await`, `no-explicit-any`, …) is dropped; `no-import-prefix`
and `no-unversioned-import` mean something only under Deno's resolver.

### J4 — bundling — DONE
`npm run lsp:build` and `npm run playground:build` / `playground:verify` run esbuild on Node, pinned
in `package.json`; the scripts stay `.ts` under Node's type stripping (Node ≥ 22.18).

### J5 — distribution — DONE
The `deno compile` binary is retired. Distribution is the native Rust `vl` host with the compiler
seed embedded (`scripts/build-binary.sh`), one self-contained file per target (`release.yml`).

### J6 — final teardown (last)
After PORT-TESTS empties `tests/*_test.ts` (J2), each gate row that runs `deno test` (`deno task
test`, `ci-native`, `scaling shape`, `inventory refs`, `conflict markers`; CI's shards, `ci-engine`
and `publish-seed`'s corpus step) is deleted with its last file: that file's `vl test` root already
checks it. Then:
- delete `deno.json`, `deno.lock`, `lsp/deno.json`, `lsp/deno.lock` and `.dvmrc`;
- drop `denoland/setup-deno` and the `~/.cache/deno` steps from every workflow;
- delete the root `deno lint` row, `ci-proof.sh`'s `"deno lint"` and `gate.sh`'s Deno cost
  entries, and the docs-checks `deno test` step;
- point the tools that copy, match or name Deno files (`registration-census.vl`,
  `self-compile-time.sh`, `tool-index.vl`, `ci-needs.sh`, `kill-matrix/run.sh`'s `deno test` awk,
  `tests/vl-scripts/ts-allowlist.txt`) at what replaced them, and delete `scripts/deno-census.vl`;
- delete the stale `deno check` and `deno-lint-ignore` comments in `lsp/` and `playground/`;
- rewrite AGENTS.md's command list and drop its dual-runtime constraint.
`vl run --engine=deno` and the project-root rule's `deno.json` marker are the product's and stay.

---

## Track J plan: what remains, by bucket (coordinator scope, 2026-12-07)

End state: no Deno in the tree or in CI. Every script, test and tool that can be VL is VL; the TS
that must stay (the LSP, the playground, the host glue, the independent oracle) runs on Node.
`.github/` edits for a port go to the CI-performance lane, as the exact change.

Counts are of `.ts` files outside `tests/node/` (185 tracked; 145 more are already under
`tests/node/` and run on `node --test`), taken at `scripts/deno-census.vl` on master `92700a8af0`.
The census is the tracker; this table is the plan it is read against.

| Bucket | Files | What | Order |
|--------|------:|------|-------|
| Port to VL | 86 | `tests/*_test.ts` (`vl` 68, `selfhost` 13, `cases` 4, `fetch` 1), one family per PR; a named VL gap (J2) moves a file to Node instead | 1 |
| Port to VL | 6 | `scripts/*.ts` (5) and `scripts/kill-matrix/report.ts` | 2 |
| Delete with their last consumer | 21 | `tests/support/*.ts` (19), `tests/fixtures/*.ts` (2); `tree.ts` (106 importers) and `filePath.ts` (14) go last | 3 |
| Move to Node | 1 | `lsp/src/features.ts`, the one `Deno.` call outside tests | 2 |
| Stay, no Deno call | 71 | the LSP (18 `lsp/src`, 1 `lsp/scripts`), the playground (16: 11 `src`, 5 root), `scripts/oracle` (16), `tools/github` (9), the type leaves in `compiler/` (7) and `std/` (1), `bench/` (3) | gate rows only |

### The "stay" bucket by runtime (PORT-2, 2026-12-07)

The 71 files make no `Deno.` call and no gate row or workflow runs them under `deno`: each already
runs on Node (npm scripts, `node scripts/oracle/...`, esbuild bundles, `node --test`). What leaves
Deno for them is the root `deno lint` row, which `tsc` replaces (J3), and the `deno.json`
resolution. The split below is by where the file RUNS, read from the esbuild module graphs of
`playground/src/main.ts`, `runWorker.ts`, `tools/github/{src/userscript,extension/*}.ts` and
`lsp/src/{extension,server}.ts`.

| Class | Files | Runs on | Migration step |
|-------|------:|---------|----------------|
| Node-only | 33 | Node (a CLI, a build, the VS Code extension host or the LSP process) | `tsc` row covers it; nothing moves |
| Both | 19 | Node and the browser: bundled into the page or extension, imported by Node tests and the LSP | `tsc` with `lib: dom` and `node` types; no Node API in the file |
| Browser-only | 19 | the browser (playground page, worker, the GitHub userscript and extension) | `tsc` with `lib: dom`; tested through `tests/node/` or not at all |

**Node-only (33).**
- `scripts/oracle/*.ts` (16): the independent oracle; `node:fs`, `node:child_process`, `node:path`.
- `bench/` (3): drive V8 and `vl run` side by side, so the V8 half needs Node.
- `lsp/scripts/build.ts`; `lsp/src/{server,extension,wasmCheckerNode,ratchetHold,vlRoot,latestWins,testDiscovery}.ts`:
  the LSP process and the extension host are Node by the editor's contract; `wasmCheckerNode`,
  `ratchetHold` and `vlRoot` use `node:fs`/`node:path`.
- `playground/{build,serve,assets,verify,nodeRunWorker}.ts`: esbuild, the static server, the
  content-addressed names and `node:worker_threads`.
- `tools/github/build.ts`: esbuild.

**Both (19).** Dependency-free leaves and cores that one source serves in two hosts, so they stay TS
and must not import a Node API.
- `compiler/{coreTypes,diagnostics,moduleGate,optHost,renderF32,trapHost,vlHostImports}.ts` (7): the
  type vocabulary and the JS hosts' halves of `-O`, trap reports and the host-import ABI.
- `std/embedded.ts` (1, generated by `scripts/gen-std.vl`): the std map for the LSP and the browser.
- `lsp/src/{wasmChecker,claimFallback,codeActions,editorText,folding,moduleGraph,rename,signatureHelp,typeFeatures,utf16Columns,vlLex}.ts`
  (11): the language features `playground/src/lspAdapter.ts` and the extension's background page
  call in the browser, and `server.ts` calls on Node.

**Browser-only (19).**
- `playground/src/*.ts` (11): the page, its worker, Monaco glue, samples and sharing; bundled
  `platform: "browser"` (`playground/build.ts`), and exercised from Node by `playground/verify.ts`.
- `tools/github/{src/{page,tmLite,userscript,vl},extension/{background,browser,content,protocol}}.ts`
  (8): the userscript and the MV3 extension, bundled `platform: "browser"`.

The Node-migration queue is therefore the 33 Node-only files plus the 19 "both" files; the J3 `tsc`
row checks them with `@types/node` Node 24, and no file in either list is ported to VL because each
is host glue, the editor's contract or the independent oracle.

Of the 86 test files 81 call `Deno.`; the 5 that do not (`cases_wasm_0` to `_3`, the view-bounds
shape file) still run under `deno test`. The `cases_wasm_*` four wait on the directive-corpus
runner (J2), and `vl_module_gate_test.ts` comes last among the tests.

Deno leaves CI in the same PRs as its last user (J6): a gate row that runs `deno test` is deleted
with the file it ran, and `setup-deno` goes from a workflow when no step left in it calls Deno.

---

## Sequence & dependencies

```
J4 bundling, J5 distribution, J0, J1        ── DONE
J3 scripts                                  ── unblocked: deletes, then VL, then Node ports
typecheck and lint                          ── unblocked: tsc rows replace deno check/lint
J2 tests                                    ── PORT-TESTS lane
J6 teardown                                 ── after J2 and J3; deno.json goes last
```

The order is one PR per group: the deletes; `render-parse-origins` to VL; `alloc-census` to Node;
the other Node scripts; the `tsc` rows (with Deno files excluded); then J6.

**Hard dependency:** J6 waits on J2 (PORT-TESTS) and on every J3 row; everything else is unblocked.
J6 and `kill-matrix/report.ts`'s move off `deno test` junit belong to PORT-TESTS once it empties
`tests/*_test.ts` (coordinator, 2026-12-06); if `report.ts` must change then, it is ported to VL
rather than extended.
