# Deno deprecation — what replaced Deno, and the rules that outlive it

Deno is gone from the project's own build and tests (J6, 2026-12-16): no `deno test`, `deno lint`,
`deno check` or `deno compile`; no `deno.json`, `deno.lock` or `.dvmrc`. This page keeps the rules
for where a test, a script or a TypeScript file goes now, and which TypeScript stays and why.

**Scope (owner ruling, 2026-11-29):** this is about the project's own build and tests. The product
gains optional JS-engine executors, `vl run --engine=deno|node|bun`, for a user who has one
installed (`docs/internals/js-engine-executor-design.md`). That makes Deno a runtime a user may
choose, not a dependency of the project, and it supersedes J1's "Deno never executes wasm" for the
product only.

**End-state runtimes:** the `vl` brain runs under **wasmtime + WASI** (ROADMAP Track H, H-M2). The
JS/TS tooling that outlives the TS compiler (LSP bundle, playground) runs under **Node**. Behavioral
tests run under **`vl test`** (ROADMAP Next + `docs/internals/test-runner-design.md`); surviving JS-side tests
run under **`node --test`** (coordinator ruling, 2026-12-03; see J2).

---

## Role-by-role detail

### J1 — the V8 wasm executor — DONE
No test executes emitted wasm on Deno: the corpus oracle (`vl test` over `tests/vl-oracle`, on
`scripts/lib/corpus-oracle.vl`) runs each module on native `vl run` and takes every verdict and
diagnostic from `vl check --batch --json`; `runWasm.ts` is deleted.
- One `vl run` per oracle case, not `vl run --batch` (coordinator ruling, 2026-12-03): the oracle
  compiles a case and reads its lint, hint and claim streams inside that case's own test.
- A test that pins a JS embedder's contract (a typed-array view over `exports.memory`, a host-owned
  `env.memory`, Workers, `WebAssembly.Global` externs, `WebAssembly.validate` of a module the file
  just compiled) is `tests/node/` and runs under `node --test`: wasmtime cannot express it.
- A claim that is V8's alone runs on `vl run --engine=node` (`nativeRun(…, "node")`).
- **The TypeScript checker after Deno (coordinator ruling, 2026-12-03):** `typescript` is an
  exact-pinned devDependency and `tsc --noEmit` is the check (`tests/node/dts.ts`). A `.d.ts` is for
  TypeScript consumers, so their own checker is the faithful one.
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
  hits a NAMED VL gap, recorded in the PR body and under ROADMAP J2. A doc reader on
  `.github/docs-checks.txt` is a `.test.vl` too: the docs-only step runs it on the published host
  and seed. A suite that drives the seed's exports in-process does so through `std:wasm`
  (`wasm-embed`), on the kinds its port plan has built.
- **Repo-meta readers: node now, `.vl` after `vl test` CI wiring** (coordinator, 2026-12-03): the
  prerequisite (a `vl test` step and a seed in the seedless jobs) is infrastructure a per-file port
  would rebuild many times.
- **The corpus oracle** is the sole behavioural corpus oracle: `vl test` over `tests/vl-oracle` on
  `scripts/lib/directives.vl` and `scripts/lib/corpus-oracle.vl`, whose `EXPECTED_DIVERGENCES` list
  is load-bearing.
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
  standalone, base against head, cold (`VL_NO_CACHE=compile`). A root past about 55-70 CPU-s, or
  past ~60 s standalone wall on the 4-core box, splits by subject into another root and `checks`
  step, in a PR of its own. Each heavy file gets a one-paragraph shape with its cost before it is
  ported (`testing-strategy.md` §5).

### J3 — build/dev scripts
`gen-std` and `scripts/oracle/` are done (`scripts/gen-std.vl`; the oracle runs under Node's type
stripping). A script is VL when it only reads files and spawns processes; it stays on Node when it
must load a wasm module in-process and call its exports or read its globals, which std cannot
([D19612](inventory/archive.md)); it is deleted when nothing runs it and no doc names it as a current
tool. Node means Node 24, the one version CI pins (#12050).

The two that remain both load the seed in-process and both are live; each has its VL port
(`docs/architecture/proposals/wasm-embed.md`), and stays where the port costs more. The pin-guard
and probe-rollback censuses are VL (`std:wasm` step 1), and so are the shared-instance differential
(step 2), the allocation census (`alloc-census-run.vl`, step 3), which the L2 tripwire takes up
once it costs no more than the TypeScript's, and the coverage instrument (`fn-coverage.vl`, step
4), which `--matrix` runs.

| Script | Runs it | Needs from the module |
|---|---|---|
| `scripts/alloc-census.ts` | `self-compile-time.sh` (CI L2 tripwire), until the VL census costs no more; `bench-fuel.vl` (the `bench fuel` row), whose benchmarks print, which a "program" guest answers `link` | the `__ac_*` counter globals after a run (coordinator ruling, 2026-12-06: a print import would move the counted function indices) |
| `scripts/fn-coverage.ts` | by hand over the default population (`profiling-the-compiler.md`), where `fn-coverage.vl` costs about a quarter more CPU: the guest engine runs the largest compiles of the unoptimized `--names` seed slower than V8 (coordinator ruling: a caller switches when the port costs no more CPU or memory) | the `--log-execution` import, supplied by the host |

Shell scripts follow the same rule ("all code that can be VL is VL"). Two kinds wait:
- CI jobs without vl: `ci-needs.sh`, `ci-verdict.sh`, `early-base-status.sh`, `ci-merge-base.sh`,
  `seed-surface.sh`, `matrix-select.sh` and `ci-bisect.sh`. The published-host setup costs more
  than it saves (coordinator ruling, 2026-12-16).
- Cleanup on interrupt, a lock file, or concurrent spawn: the eleven scripts
  [D19614](inventory/D19614.md) lists, which [D19609](inventory/D19609.md) also binds.

`scripts/kill-matrix/report.vl` splits a row into files from the `vl test` report a row's log keeps.
`bench/v8-run.ts`, `bench/run.sh`'s JS column and `bench/vs-rust/bench.ts` measure V8 itself, so
they stay on Node by subject.

### Typecheck and lint
`deno check` moves to `tsc --noEmit` (the pinned devDependency, J1's ruling) over two
`tsconfig.json`s: the root (compiler leaves, `scripts/oracle`, the Node scripts, `tests/node`,
playground, tools, bench) and `lsp/`, which differs in `lib` (`node`, `dom`, `es2022`); both resolve packages from the root `node_modules`. The configs set
`allowImportingTsExtensions` and `erasableSyntaxOnly` to match Node's type stripping, and
`@types/node` moves to Node 24's. Replaced: the gate's `lsp typecheck` and `lsp lint` rows and CI's
`deno check compiler/*.ts`, lsp check and lsp lint steps, by one `tsc` row and one CI step.

`deno lint` is removed and nothing replaces it but two tsconfig flags; the rules it carried and why
each is covered, dead or dropped are the coordinator's ruling of 2026-12-16, recorded in
[`testing-strategy.md`](testing-strategy.md) ("deno lint removed").

## Which TypeScript stays, by runtime (PORT-2, 2026-12-07)

Each runs on Node (npm scripts, `node scripts/oracle/...`, esbuild bundles, `node --test`) or in the
browser, and `tsc` checks it. The split below is by where the file RUNS, read from the esbuild module graphs of
`playground/src/main.ts`, `runWorker.ts`, `tools/github/{src/userscript,extension/*}.ts` and
`lsp/src/{extension,server}.ts`.

| Class | Files | Runs on | Migration step |
|-------|------:|---------|----------------|
| Node-only | 33 | Node (a CLI, a build, the VS Code extension host or the LSP process) | `tsc` row covers it; nothing moves |
| Both | 18 | Node and the browser: bundled into the page or extension, imported by Node tests and the LSP | `tsc` with `lib: dom` and `node` types; no Node API in the file |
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

**Both (18).** Dependency-free leaves and cores that one source serves in two hosts, so they stay TS
and must not import a Node API.
- `compiler/{coreTypes,diagnostics,optHost,renderF32,trapHost,vlHostImports}.ts` (6): the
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

The Node files are therefore the 33 Node-only files plus the 19 "both" files; the `tsc` row checks
them with `@types/node` Node 24, and no file in either list is ported to VL because each is host
glue, the editor's contract or the independent oracle.

## Queued: the rendered-key census

A brief for a later lane. A VL census in the style of `scripts/render-parse-census.vl`, run over
all of `compiler/` comment-stripped, that keeps out the family of compiler keys built from
rendered type spellings: such a key grows exponentially with type nesting
([D19760](inventory/archive.md), [D9771](inventory/archive.md)). It finds three things:

1. **Key sinks.** Within one function, a listed renderer's result reaching `m[x]`,
   `.get`/`.set`/`.has(x)`, an operand of `==` or `!=`, or a local built with `+` that then reaches
   one of those. The renderers are the census's `RENDERERS` and `DISPLAY_RENDERERS`, plus
   `repRowKey`, `repRowFieldKey`, `repCanonKey`, `repElemKey`, `repMvValKey`, `recordRowClassOf`,
   `typeRowClassOf`, `elabCanonStr`, `elabBindStr`, `utkMemberText` and the `monoPinSpell*`
   family. A one-step callee summary catches a key returned through a helper (`elabKeyOf` into
   `ekIndex`).
2. **Type-recursive string builders.** A `(ty: i32) => string` function that concatenates while
   recursing through `objFieldTypes`, `fnParamTypes`, `uMembers`, `tyElemOf`, `tyValOf` or
   `nInner`.
3. **An allowlist** for sinks that are messages or emitted names, not keys.

It measures the change's base, as the architecture ratchets do: no committed baseline, and a rise
is named in an entry under `scripts/ratchet-ledger.d/`. It needs a kill-matrix note
(`scripts/kill-matrix/`), and its PR shows it flagging D19760's own site, `esRow[key]` with
`key = esShape(...)` in `compiler/fnrep_early_slots.vl`.
