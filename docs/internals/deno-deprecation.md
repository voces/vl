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
| J2 | **Test harness** | all 51 `tests/*.ts` (`Deno.test`) | `vl test` for behavioral `.vl`; `node --test` for TS-infra tests |
| J3 | **Build/dev scripts** | `deno run scripts/*.ts` | port load-bearing scripts to `.vl`/Node; retire/move dev-only ones |
| J4 | **Bundling** | ~~`lsp` esbuild build, `playground/build.ts`~~ → DONE: esbuild on Node via `npm run` | — |
| J5 | **Distribution** | ~~`deno compile`~~ → DONE: native `vl` host, seed embedded (`release.yml`) | — (shipped, H-M2) |

The single largest role is **J0** — and it requires *zero Deno-specific work*. When the TS compiler
is deleted, every `deno check compiler/*.ts` / V8-adjudicated corpus
path disappears with it. So the order of operations is: **don't fight Deno where the TS-host kill
already removes it; spend effort only on the genuinely Deno-specific residue (J1–J6).**

---

## Role-by-role detail

### J0 — the TS-oracle brain — DONE (Deno's biggest role, gone)
- `compiler/cli.ts` (the old Deno entry point for `vl build/check/run/fmt`) is RETIRED — the native
  `vl` (`scripts/vl-host`, wasmtime) is the sole CLI and ships as a self-contained binary with the
  seed embedded, zero Deno.
- The **TS compiler front end is DELETED** (`compiler/*.ts` core graph + `checker-parity-sweep.ts`,
  ~18.3K LOC). The corpus oracle is `cases_wasm_test.ts` (the seed under Deno) + the native
  wasmtime tier (`ci-native`) — one brain, two engines, zero TS. Only the dependency-free type
  leaves `coreTypes.ts`/`diagnostics.ts` remain.
- `deno check compiler/*.ts` + `deno lint` now cover just those leaves + the JS-side tooling; the
  `.vl` compiler is checked by the native checker + `lint.vl` (`lint-self.sh`, `ci-native`).
- **Action:** none — done. What remains under Track J is the genuinely Deno-specific residue
  (J1–J6: the V8 executor, harness, dev scripts, bundling, the teardown).

### J1 — the V8 wasm executor (🟡 in progress as F-tiers)
- Tests execute emitted wasm with `runWasm` (Deno's V8). The native tier runs the *same bytes*
  under wasmtime (`scripts/vl-host`), already gated by `ci-native` (native fixpoint, corpus
  alignment; the golden byte-tripwire that once sat alongside them is retired — redundant with the
  fixpoint, → `CHANGELOG.md`).
- **Action, RE-SCOPED — the deletions this bullet named are already done.**
  `SELFHOST_DENO_RUN` no longer exists anywhere in the tree, and with it went the corpus RUN half,
  its 305-file whitelist, the V8-side golden fixpoint and the emit-program suite. **The surviving
  V8 executor is exactly four files**, all reaching V8 through `tests/support/runWasm.ts`:
  `cases_wasm_test.ts`, `vl_exported_memory_test.ts`, `vl_global_promotion_test.ts`,
  `vl_reexport_abi_test.ts`. Move those onto the native runner. `cases_wasm_test.ts` is the **sole
  behavioral corpus oracle** and its `EXPECTED_DIVERGENCES` list is load-bearing, so it is a
  re-host, not a delete.
- **Scope (coordinator ruling, 2026-12-03):** all fourteen `runWasm` importers, in two PRs. PR 1 is
  the oracle and the three files named above; PR 2 is the other ten, and deletes `runWasm.ts`
  with the last. A third PR folds the seed-on-V8 CHECK side onto native `vl check` if PR 1's
  measurement shows they agree; otherwise the coordinator rules on the differences first.
- **PR 1, done (2026-12-03).** The oracle (`cases_wasm_{0..3}_test.ts` over
  `tests/support/casesWasmOracle.ts`) runs each `@run`/`@trap`/`@no-instantiate` module on
  `vl run <module>.wasm` through `tests/support/nativeRun.ts`, whose closed table maps wasmtime's
  trap messages to the reasons the `@trap` texts name. Measured at the switch: 10,182 tests, 10,164
  pass and 18 skip on both sides, with an empty per-case verdict diff. The seed still COMPILES
  each case in-process under Deno.
  - One `vl run` per case, not `vl run --batch` (coordinator ruling, 2026-12-03): the oracle
    compiles a case and reads its lint, hint and claim streams inside that case's own test, so a
    batch needs either a second compile of every case or one deferred test for all of them. The
    per-case spawn cost about 21 CPU-s over 8,695 runs.
  - `vl_global_promotion_test.ts` runs natively. `vl_reexport_abi_test.ts` reads the export and
    name sections (`tests/support/wasmSections.ts`) instead of calling the export.
  - `vl_exported_memory_test.ts` pins a JS embedder's contract (a typed-array view over
    `exports.memory`, detachment on grow), which wasmtime cannot express. It moved to
    `tests/node/exported_memory.ts`, the first `node --test` file (coordinator ruling,
    2026-12-03), run by `npm run test:node` in `ci-release-shape` and in `scripts/gate.sh`.
- **PR 3, the CHECK fold, done (2026-12-03).** Every verdict and diagnostic the oracle grades comes
  from native `vl check --batch --json`, one batch per shard, run by its first test (`@emit-error`
  cases in a second batch under `--codegen`). Positions go through `lspStart`
  (`tests/support/checkBatch.ts`), the one place that turns the CLI's 1-based line and column into
  the LSP's 0-based pair that `@error-at` uses. The seed's `lintSrc` and `redun`/`rcoal`/`isval`/
  `expInf` readers are deleted. The seed still compiles a run-mode case the check accepted (for
  the module `nativeRun` executes) and still runs the inlay-hint probe, which now also holds the
  negative-`assignable` invariant for check-mode cases.
  - Measured at the switch: 10,166 pass and 18 skip on both sides, with an identical per-case list.
    The cost rose from 182 to 227 CPU-s (61 s to 75 s wall).
  - The parity read before the switch had 7 lint differences, all of them native false positives.
    They were D18337 (#11565), which this PR stacks on. On a seed without that fix the folded
    oracle reds exactly those 7 cases. The sibling-file import suggestion the native check adds to
    one message was ruled accepted, and the substring match needs no change for it.
- **PR 4, the one-pass oracle, done (2026-12-03).** The seed no longer runs under Deno in the
  oracle. Run-mode, `@emit-error` and holdout cases go through one `vl check --batch --codegen`,
  which keeps each module that validates (`$VL_CHECK_KEEP_MODULES`, keyed by path under
  `$VL_CHECK_KEEP_MODULES_KEY=path` because 228 cases are named `entry.vl`), and `nativeRunFile`
  runs it. The inlay-hint probe reads `$VL_INLAY_PROBE=1 vl check --batch` (`inlayBatch`). The
  seed-compile asserts have native homes: an invalid module is the check's `invalid-module` error,
  and `--codegen` now refuses a soft IR refusal beside a written module as `vl build` does.
  - Measured on one 4-core box, oracle alone: 248 CPU-s at PR 3 (DENO-2 read 227 on its box),
    158 after, wall 82 s to 55 s. Per-case lists identical. The native probe matches the V8 one
    on all 10,166 files (rc, negative-`assignable` count, and all 106,079 hint types).
  - Where PR 3's cost went: V8 tiering the 7 MB seed up to TurboFan was about 57 CPU-s, and the
    probe's checks another ~50; the native probe is 33 CPU-s on a cached compile. The `--codegen`
    batch costs 55 CPU-s more than a plain check of the same cases (the emit), and replaces the
    seed compile.
- **PR 5, the standalone runs that need no JS embedder (2026-12-03).** Emitted modules that only
  print now run on `nativeRun`: `vl_label_block_object`, the editor halves of `vl_deep_else_chain`
  and `vl_deep_nesting` (the seed still compiles under V8, which is their claim), and
  `vl_extern_link`'s merged modules. `vl_print_imports` and `vl_host_gc_constructors` read
  imports with `importEntries` (`tests/support/wasmSections.ts`, checked against V8's list on 18
  modules) instead of `WebAssembly.Module`.
- **PR 6, the extern suites (2026-12-03).** The JS embedder's half of `extern` moved to
  `tests/node/extern.ts`: the JS-function externs of `vl_extern` (`: void` in every position, a
  `: void` link, the `: never` trap, the loop variable), `vl_extern_global`'s host
  `WebAssembly.Global` cells, live exported globals and its link (with the mutability
  LinkErrors), and `vl_extern_link`'s three instance links, over units now shared through
  `tests/support/externUnits.ts`. The Deno halves read sections with `importEntries`/
  `exportEntries` and run `vl_extern_global`'s merged modules on `nativeRun`. The `node --test`
  files share `tests/node/support/vl.ts`. 25 tests became 26 (16 Deno, 10 Node): the export test
  split into its section read and its instance.
- **PR 7, the memory suites (2026-12-03).** Their JS-embedder halves moved to `node --test`:
  `tests/node/import_memory.ts` (a host-owned `env.memory`, the heap window at run time, two
  merged units over one memory), `tests/node/initial_memory.ts` (a view kept across an
  allocation), `tests/node/shared_memory.ts` (the Workers, the single-thread two-instance release,
  growth to the max) and `tests/node/shared_memory_bands.ts` (the whole of
  `vl_shared_memory_bands`, deleted). The Workers are `node:worker_threads` behind a web-Worker
  shim (`tests/node/support/workers.ts`), so each worker source is unchanged; a mutated
  expectation in each Worker suite fails. The Deno halves keep the module shape (read with
  `importEntries`/`exportEntries` and `memoryLimits`), the flags' refusals and warnings, and
  `vl run`; the redundant `WebAssembly.validate` is gone. 40 tests became 42 (24 Deno, 18 Node):
  two shape-and-instance tests split.
- **PR 8, trap offsets, the playground and the optimizer host (2026-12-03).**
  - `vl_addr2line`'s cases that trap a module on V8 and map the printed offset moved to
    `tests/node/addr2line.ts`. The two that need no trap stay on Deno.
  - `playground_lsp_wasm` and `playground_trap_frames` moved whole to
    `tests/node/playground_lsp_wasm.ts` and `tests/node/playground_trap_frames.ts`, and left
    ci.yml's editor list. They test browser code on the seed, and `playground_trap_frames` grades
    `runProgram`'s compile and diagnostic, which `jsHostTrapFrames` does not, so it was kept
    rather than deleted.
  - `vl_opt_inline_const` became `tests/node/opt_inline_const.ts`. Its optimizer is
    `compiler/optHost.ts` (the seed and binaryen.js on one engine), a JS embedder's `-O` chain.
    Its hand-written module now prints through `imports.__print_f64__`, so the optimized output
    runs on native `vl run`.
  - Counts: 47 tests, 47 after (2 Deno, 45 Node). A mutated expectation fails in each moved
    file.
- **The census is widened (2026-12-03).** `scripts/wasm-runner-census.vl` derives its population
  from every engine spelling (`WebAssembly.instantiate`, `new WebAssembly.Instance`,
  `new WebAssembly.Module`, `WebAssembly.compile`, `WebAssembly.validate`), from an import of a
  `tests/support/` module whose code has one (`sharedInstance.ts`, `sharedInstanceDiff.ts`), and
  from the playground's `runProgram`, over `tests/*.ts` and `tests/node/*.ts`. A new role,
  `seed host`, is a file that runs the compiler seed itself on a JS engine (the LSP and playground
  checkers, the one-instance probes). Each role's line splits Deno from Node. At the switch
  (after #11581 merged): 64 files; 4 oracle shards, 22 standalone (12 Deno, 10 Node), 37 seed
  hosts (36 Deno, 1 Node), 1 seed ABI.
  - `vl_dts_test.ts` (#11581, `vl build --dts`) instantiated the module under a host stub that
    `deno check` typed against the generated `.d.ts`. It is now `tests/node/dts.ts`: `tsc
    --noEmit` checks the stub (its control, a number where an i64 is declared, is refused) and
    Node runs it. No Deno `standalone` instantiates emitted wasm: each runs its modules on
    `nativeRun` or `vl run`, or compiles with the seed and runs natively.
  - **The TypeScript checker after Deno (coordinator ruling, 2026-12-03):** `typescript` is an
    exact-pinned devDependency and `tsc --noEmit` is the check. A `.d.ts` is for TypeScript
    consumers, so their own checker is the faithful one; keeping `deno check` would leave a Deno
    dependency with no exit before J6. Ruled by the coordinator, not the owner. Pinned at 5.9.3,
    plain JavaScript; the native 7.x is a later upgrade. `tests/node/dts.ts` passes
    `--skipLibCheck`, because the repo's `@types/node` 18 predates 5.9's typed arrays.
  - Emitted wasm also meets V8 through `WebAssembly.validate`, in seed hosts that check the
    module they just compiled in-process. No `vl` command validates arbitrary bytes, so these
    leave Deno with their whole file's move to `node --test`, where V8 validating is fine:
    `vl_instance_state_leak`, `vl_parse_replay`, `vl_shared_instance_order`, and
    `playground_claim_invalid_module`.
  - The 36 Deno seed hosts are J2's TS-infra and probe population. They leave Deno with their
    runner, not one by one as J1 sites.
- **The 13 V8-only `@skip` cases run (2026-12-03).** The fs/args floor cases carried `@skip`
  because V8 could not build a WasmGC value; the oracle runs modules natively now, so all 13 are
  graded. `intrinsics/fs-roundtrip.vl` and `std/fs-write.vl` gained the `@hint` each was never
  graded on, and the comments that described the V8 harness are gone.
- **PR 2, done (2026-12-03): `tests/support/runWasm.ts` is deleted**, with its re-export shim
  `tests/support/vlSrcSection.ts`. Its importers moved by what each grades:
  - to `nativeRun`: `vl_codegen_check_agreement_test.ts`;
  - to `nativeRun(…, "node")`, which is `vl run --engine=node`, because the claim is V8's:
    `vl_instance_state_leak_test.ts` (D986 was V8-only) and `vl_large_output_test.ts`;
  - to `tests/node/playground_runtime.ts`, on the playground's own `runWasmBytes`: the two
    "shared JS imports" tests of `vl_std_random_test.ts` and `vl_std_time_test.ts`;
  - `vl_trap_source_frames_test.ts` grades its JS arm through `tests/support/jsHostTrapFrames.ts`,
    the playground's runtime and reader on Node. That found Node 22's V8 qualifying frame names
    (`vl.f`), which `compiler/vlSrcSection.ts` now cuts to `f`, so the playground had printed
    `vl.f`;
  - deleted with the harness, because they tested only it: the V8 refusals in
    `vl_std_fs_write_test.ts` and `vl_std_process_test.ts`, the `FLOOR_NAMES` harness check in
    `vl_host_floor_test.ts`, and `FLOOR_NAMES` itself.
  - What still executes emitted wasm on Deno is the suites that instantiate it themselves: the
    shared, imported and initial memory suites and addr2line, which `vl run
    scripts/wasm-runner-census.vl` lists, and the `playground_*` suites. The census reads
    `WebAssembly.instantiate`, not `new WebAssembly.Instance`, so it is not yet the whole list.
- After J1 the project's tests never execute wasm on Deno; Deno only *orchestrates* `Deno.test`,
  which J2 removes. A user's `vl run --engine=deno` is the product's, not the harness's, and stays
  (owner ruling 2026-11-29, see Scope).

### J2 — the test harness (the hard core)
Every `tests/*_test.ts` is `Deno.test` (`cases_test.ts` is gone — it was a TS-parity suite, deleted
with the TS host). Split by subject:
- **Behavioral `.vl` corpus** — `cases_wasm_test.ts` and the `selfhost_*` suites.
  Migrate to native + `*.test.vl` under **`vl test`** (designed: `docs/internals/test-runner-design.md`;
  charted in ROADMAP Next — new behavioral tests switch to `*.test.vl` at `vl test` v1, and the
  directive-corpus conversion waits for the TS-tier teardown). This is the bulk of the harness and
  the main forcing function.
- **TS-infra tests** — LSP (`lsp_*`), playground (`playground_*`), lint-TS (`lint_*`), `format_test`,
  `symbols_test`, `stringify_type_test`, `source_map_test`, etc. These test TS that *outlives* the
  compiler (the LSP server, the bundler). They move to **`node --test`** when their subsystem is
  ported, or ride along under Deno until then.
- **Runner — coordinator ruling, 2026-12-03:** the JS-side tests that outlive Deno run under
  **`node --test`**. It is built into Node, adds no dependency, and fits the "no assertion library"
  rule (a failure is a thrown `Error` with want/got, which `node --test` reports as-is). Ruled by the
  coordinator, not the owner; the owner may overrule it.

- **The population, by family (2026-12-03, after the repo-meta move: 245 `tests/*_test.ts`).**
  A family moves as one PR, with the same test count on both sides, file by file. The target
  runner follows what the file tests, not its name: TS that outlives the compiler goes to
  `node --test`, a check over repo files to a `.vl` script, a program's behaviour to `vl test`.

  | Family | Files | Target | Notes |
  |---|---|---|---|
  | `lsp_*` | 0 (43 moved) | `node --test` | Done: `tests/node/lsp_*.ts`, below. |
  | `playground_*` | 0 | `node --test` | Done: 2 moved in J1 PR 8, 3 in J2 PR 3, `lsp_parity` and `theme` in J2 PR 5. |
  | `oracle_*` | 0 | `node --test` | Done: `tests/node/oracle_*.ts` with `scripts/oracle/` on Node (J2 PR 4). |
  | `ci_*`, `tests_readme`, `roadmap_honest`, `budget_*`, `ir_*`, `keyword_vocabulary` | 0 | node now, `.vl` after `vl test` CI wiring (coordinator ruling 2026-12-03) | Readers of ci.yml, docs and ratchet files; `tests/node/meta/` (J2 PR 7). |
  | `cases_wasm_*` | 4 | `vl test` | The oracle; needs the directive-corpus runner. |
  | `selfhost_native_*` | 17 | `vl test` / `.vl` | Mixed: CLI behaviour, seed ABI, repo checks. 3 seed hosts moved (J2 PR 2). |
  | `vl_*` | 220 | `vl test` mostly | Mixed. Its 24 census `seed host`s moved to `node --test` (J2 PR 2), and its 5 standalones that run the seed on V8 (J2 PR 6). |
  | other (`cli_host_tables`, `fetch_seed`, `kill_matrix_report`, `module_gate_agreement`) | 4 | per file | |
- **J2 PR 1, `lsp_*` (2026-12-03).** All 43 files moved to `tests/node/lsp_*.ts` by one scripted
  conversion: `Deno.test` to `node:test`, the seed from `tests/node/support/vl.ts`
  (`SEED_SKIP`: a missing seed skips, and fails under `SELFHOST_NATIVE_ALIGN=1`), `Deno` file
  calls to `node:fs`. 552 tests on Deno, 552 on Node, file for file, none skipped on either. They
  left ci.yml's editor list and run in `npm run test:node` (ci-release-shape, gate.sh's "node
  tests" row). `deno check` reports the same 41 type errors on the moved files as on the
  originals, which run `--no-check`.
- **J2 PR 2, the seed hosts (2026-12-03).** The 27 Deno files the census lists as `seed host`,
  other than the three `playground_*` ones, moved to `tests/node/` under the same scripted
  conversion: the `vl_` or `selfhost_native_` prefix and the `_test` suffix dropped
  (`vl_check_skip_test.ts` is `tests/node/check_skip.ts`). They run the seed on Node's V8 as
  they ran it on Deno's, including the `WebAssembly.validate` of `parse_replay` and
  `shared_instance_order`. The other two validate residues move with their files:
  `playground_claim_invalid_module` with the playground files, and `vl_instance_state_leak` (a
  census `standalone`, on `nativeRun`) with the standalones.
  - Support: `sharedInstance.ts` and `sharedInstanceDiff.ts` moved to `tests/node/support/`
    (`scripts/shared-instance-diff.ts` imports the latter from there), and
    `tests/node/support/tree.ts` is `tests/support/tree.ts`'s Node twin, with `command` in
    place of `Deno.Command`.
  - `parse_image_stable` is the parse-image tooling family's suite: `tooling-surface.sh --run
    <family>` now runs a family's suite on its runner, for gate.sh and sweep.yml.
  - Counts: 144 tests on Deno (139 pass, 5 skip), 144 on Node with the same names and outcomes,
    file for file. Census: seed hosts 30 Deno and 7 Node before, 3 and 34 after.
- **J2 PR 3, the last seed-backed playground files (2026-12-03).** `playground_completion`,
  `playground_import_actions` and `playground_claim_invalid_module` (with its
  `WebAssembly.validate`) moved to `tests/node/` under the same conversion: 15 tests on Deno, 15
  on Node (7, 7, 1), same names, all passing. They were the last files of ci.yml's "Editor features
  on the wasm compiler" step, so the step is gone with `checks-suites`'s one-part matrix, and so
  are gate.sh's `lsp suites (ci list)` row, its extraction from ci.yml, and
  `ci_seed_coverage_test.ts`'s test of that extraction. Census: no Deno seed host is left (37
  Node).
- **J2 PR 4, the oracle family (2026-12-03).** `oracle_cases`, `oracle_lists` and `oracle_smoke`
  moved to `tests/node/` with `scripts/oracle/` (J3, below): 12 tests on Deno, 12 on Node (1, 3,
  8), same names, all passing. `oracle_smoke` reads `docs/spec/`, so it stays on
  `.github/docs-checks.txt`; the docs-only step runs that list's `tests/node/` entries under
  `node --test`, and `ci_docs_only_test.ts` now scans `tests/node/` for doc readers too.
- **J2 PR 5, the playground family closed (2026-12-03).** `playground_lsp_parity` (reads the
  server's and the adapter's sources) and `playground_theme` moved to `tests/node/`: 10 tests on
  Deno, 10 on Node (6, 4), same names, all passing. No `playground_*_test.ts` is left.
- **J2 PR 6, the standalones that run the seed on V8 (2026-12-03).** `vl_codegen_check_agreement`,
  `vl_deep_else_chain`, `vl_deep_nesting`, `vl_instance_state_leak` (the fourth
  `WebAssembly.validate` residue) and `vl_label_block_object` moved to `tests/node/`: 67 tests on
  Deno, 67 on Node (2, 8, 8, 11, 38), same names, all passing.
  - `nativeRun`'s trap table and classifier moved to `tests/support/nativeOutcome.ts`, which
    both runners' `nativeRun` import, so the table has one copy. `holdouts.ts` reads with
    `node:fs` and serves both.
  - `deep_nesting`'s stack-margin case re-runs itself in a child `node --stack-size`, recalibrated
    for Node 22's V8: the case passes at 820 KB and fails at 810, so the margin is 860 (a control
    at 800 fails). On Deno it was 940 against 890/900.
  - Census: standalones 12 Deno and 10 Node before, 7 and 15 after. The 7 left run only native
    `vl` (and `vl_dts`, which #11616 moves); they are `vl test` candidates.
- **J2 PR 7, the repo-meta family (2026-12-03).** The 19 readers of ci.yml, docs and ratchet files
  (`ci_*`, `tests_readme`, `roadmap_honest`, `budget_*`, `ir_*`, `keyword_vocabulary`) moved to
  `tests/node/meta/` by the same mechanical conversion: 60 tests on Deno, 60 on Node, file for
  file (`ci_sweep_matrix_select`, which master added meanwhile, 4 → 4), same names, all passing. They stay seedless: `npm run test:meta` runs them in the `ci`
  job and in gate.sh's `node meta tests` row (`npm run test:node`'s glob does not descend), and
  the docs-only path runs `roadmap_honest` and `tests_readme` from `.github/docs-checks.txt`
  under `node --test`. Their `.vl` port waits on `vl test` CI wiring (coordinator ruling
  2026-12-03).
  - Ruling (coordinator, 2026-12-03): node now, `.vl` later. The `.vl` port's prerequisite (a
    `vl test` CI step, and a seed in the seedless jobs) is infrastructure that a per-file port
    would rebuild 18 times; a mechanical port to Node leaves Deno at once and costs little to
    redo.
- **J2 PR 8–13, the first `vl test` ports (2026-12-03).** `vl test` runs in CI (#11639):
  `tests/vl/*.test.vl` through `scripts/vl-test.sh`, in the `checks` job and gate.sh's `vl tests`
  row. Six standalones moved there with the same names and outcomes, and their Deno files are
  deleted: `vl_global_promotion` (3 → 3, #11641), `vl_reexport_abi` (4 → 4, #11642),
  `vl_large_output` (2 → 2, `vl run --engine=node`, #11643), `vl_trap_source_frames` (7 → 7, the
  JS half still `node tests/support/jsHostTrapFrames.ts`, a child of the `.vl` test, #11644),
  and `vl_extern_global` (8 → 8) with `vl_extern_link` (1 → 1), which brought native binaryen
  into `checks` and moved the extern units to files under `tests/fixtures/extern-units/` that
  `tests/node/extern.ts` reads too. `tests/vl/support/` holds the harness (spawning `$VL_BIN`,
  scratch directories, `@log` lines, binaryen) and a wasm-section reader.
- **The `tests/vl` CPU cap.** `tests/vl` stays under **60 CPU-s**, cold (`VL_NO_COMPILE_CACHE=1`).
  Files that cost more go to a root of their own: `tests/vl-opt` (the `-O` builds and the costly
  per-PR files, a `checks` step of its own, under **70 CPU-s** judged the same way) or `tests/vl-heavy` (sweep.yml's fnrep-shadow job, which runs only
  when the fnrep surface changes, and nightly).
  - Ruling (coordinator, 2026-12-04): the cap is judged by a standalone cold run of
    `scripts/vl-test.sh` on a quiet box, never by gate.sh's `vl tests` row, which shares the CPU
    with the rows beside it (59.6 CPU-s there against 48.7 alone, same tree). Every PR that adds
    to `tests/vl` reports that standalone figure; at 55 CPU-s the lane stops adding and asks.
  - Ruling (coordinator, 2026-12-04): `tests/vl-opt`'s charter is "costly per-PR files", not
    only `-O`/`-O3` builds; `vl_spell_ty_agreement` and `vl_value_box_agreement` (the
    `$VL_REP_SHADOW` sweeps, about 19 CPU-s) went there. Their subject, the rep layer, is reached
    from many emit files, so a path trigger in `tests/vl-heavy` would miss a PR that changes rep
    output indirectly, and a third root would be wiring for no gain; the cost is affordable
    against the gate's ~1,100 CPU-s budget.
  - Ruling (coordinator, 2026-12-04): the charters are `tests/vl`, no `-O` build, and
    `tests/vl-opt`, `-O` builds and costly per-PR files, with a stop line of its own at 70 CPU-s
    (standalone, cold, the median of quiet runs). `extern_global`, `extern_link`,
    `view_descriptor_melt` and `cli_build_stdout` moved there by that charter; both roots run in
    `checks` on every PR, so where a file sits moves no coverage, only which cap it counts against.
- **Where a Deno file goes: VL first.** Ruling (coordinator, 2026-12-04, on the owner's direction
  off Deno and off JS where possible): a port is a `.vl` test, including a source-only check that
  reads files through `std:fs`. `tests/node` (or `tests/node/meta`) takes a file only when it
  tests the JS-hosted surface (the wasm checker, the LSP, the playground), or when it hits a
  NAMED VL gap, recorded in the PR body and under ROADMAP J2. Gaps named so far:
  - the docs-only CI path builds no `vl` binary or seed, so a doc reader stays on
    `.github/docs-checks.txt` as `tests/node/meta/doc_script_paths.ts`;
  - std has no wasm embedding and the host-only `args` entry is unreachable from VL, so the parsed
    record and `--extern` defines stay in `tests/node/cli_args_entry.ts` (its refusals and help are
    `tests/vl/cli_args_entry.test.vl`). No host flag is added to expose them.
  - `tests/vl_module_gate_test.ts` stays in Deno for now (coordinator ruling, 2026-12-04): its
    rows are `tests/support/moduleGateCases.ts`, the table `tests/node/meta/module_gate_agreement.ts`
    and the LSP's `tests/node/lsp_wasm_checker.ts` also grade, and moving that shared table to a
    format VL reads is a decision of its own. It comes back when the rest of the native Deno
    suite is gone.
- **A port is judged by net gate CPU.** Ruling (coordinator, 2026-12-04), superseding the 55/70
  CPU-s lines above as caps: they are split triggers. Each port PR reports the `ci-native` row's
  fall, the receiving root's rise and the net, five-run medians with file counts checked; the net
  stays within +0.5 CPU-s per batch, and a port that costs more in VL than it saved in Deno is a
  finding to explain and trim. The two sides are measured directly: the fall is the batch's
  deleted Deno files as one invocation from the base tree under the row's environment, the rise
  is the receiving root standalone, base against head (batch 32 cross-checked this once against
  the whole row). The PR also shows the native shard weights falling and the `vl test` step's CI
  wall. A root past its line (or past ~60 s standalone wall on the 4-core box) splits by subject
  into another root and `checks` step, in a PR of its own. Each heavy file (emitter_state_audit,
  check_filed_witnesses, the seed_* group) gets a one-paragraph shape with its cost before it is
  ported (`testing-strategy.md` §5).
  - `check_filed_witnesses` and `emitter_state_audit` are `tests/vl-instruments` (coordinator
    ruling, 2026-12-04). The grader's fixture rows are stored as `.row` / `.txt`, so a change to
    one is never read as docs-only, and written into scratch as the `.md` the grader reads.
  - Ruled (coordinator, 2026-12-04): `tests/vl-seed` holds the seed-cache and recovery files, run
    by ci.yml's `vl-seed` job when `scripts/seed-surface.sh` reports a change on its surface,
    under the `sweep` label and nightly; gate.sh's `vl seed tests` row runs it on the same test.
    Each file there gives its children a private seed cache, so it never prunes the user's.
    `seed_sidecar_dir` and `seed_compile_lock` are its `seed_cache.test.vl`, merged by subject;
    the concurrency is `bash -c '… & … & wait'` with per-child output files in scratch
    (coordinator ruling, 2026-12-04).

### J3 — build/dev scripts
- **`gen-std` — DONE (2026-12-03):** `scripts/gen-std.vl` replaces `scripts/gen-std.ts` (ported
  to `.vl` on `std:fs`, per the coordinator's brief). It writes the same three files; at the switch
  their bodies were byte-identical to the TS generator's, only the header lines naming the
  generator changed, and both computed std hash `efd45d40389c8973` over the same 20 modules.
  `tests/node/std_embedded.ts` runs `vl run scripts/gen-std.vl -- --check` and the hash checks
  through `-- --hash <dir>`, so the freshness gate now needs the native `vl` and the seed and runs
  in `ci-native`, not the seedless `ci` job.
- **`scripts/oracle/` runs under Node (2026-12-03, J2 PR 4).** Its 15 modules lost what Node's
  type stripping refuses (constructor parameter properties, a type imported as a value) and their
  `Deno` calls, and `import.meta.main` became a comparison with `process.argv[1]`. Every caller
  (gate.sh, ci.yml's `checks`, sweep.yml's `diff`, fuzz-nightly, `fnval-check.sh`, `fuzz.sh`,
  `fuzz-sweep.sh`) runs `node scripts/oracle/…`, and those jobs set up Node 22.
- **Not "one file":** 27 `scripts/**/*.ts` remained outside `scripts/vl-host` before the oracle
  moved to Node. Run by a gate or a
  test: `oracle/oracle.ts` (with `gen_fnval.ts`, `gen_inst.ts`, `cases.ts`, `interp.ts`,
  `join-grid.ts`, `ruling-grid.ts`, `lists.ts`), `alloc-census.ts`, `kill-matrix/report.ts`,
  `pin-guard-census.ts`, `probe-rollback-census.ts`, `shared-instance-diff.ts`; the fuzz sweep
  runs `oracle/gen.ts`, `gen_data.ts`, `gen_hof.ts`. The rest (`render-parse-origins.ts`,
  `oracle/fnval_report.ts`, `radix-float-grid.ts`, `syntax.ts`, `t25.ts`,
  `std-math/run-v8.ts`, `fn-coverage.ts`) are referenced by no gate or test. `arm-set-census.ts`,
  `inst-attrib.ts`, `shared-instance-probe.ts` and `perf/{lsp-keystroke,oracle-abi-probe}.ts`
  were deleted in #11801 (in git history).
- RETIRED already: `build-binary.ts`→native `build-binary.sh`; `smoke-binary.ts`, `perf*.ts`,
  `checker-parity-sweep.ts` deleted with the TS compiler; `native-golden-check.ts` retired as a
  byte-tripwire redundant with the native fixpoint + the functional corpus (→ `CHANGELOG.md`).

### J4 — bundling — DONE
- `npm run lsp:build` (`lsp/scripts/build.ts`, which absorbed `bundle-seed.ts`) and
  `npm run playground:build` / `playground:verify` / `playground` (`playground/build.ts`,
  `serve.ts`, `verify.ts`) run esbuild on Node, with `esbuild` pinned in `package.json`. The scripts
  stay `.ts` and run under Node's type stripping (Node ≥ 22.18).
- Equivalence when it landed: with esbuild 0.24.2 on both sides, the LSP's five outputs and all 188
  playground outputs were byte-identical to the Deno build, and `playground:verify` passed the same
  checks. `ci.yml`'s LSP step and `pages.yml` run the npm scripts; `pages.yml` no longer installs
  Deno.
- esbuild moved to 0.25.12 for the advisory against its dev server through 0.24.2 (which no
  script here calls). The LSP bundle's only change was parentheses around function expressions;
  the playground's, chunk names and one copy instead of 86 of Monaco's licence banner.
  `playground:verify` passed the same checks on both versions.

### J5 — distribution — DONE
- The `deno compile` binary (V8 + the TS compiler + binaryen.js) is RETIRED. Distribution is now the
  native Rust `vl` host with the compiler seed embedded (`cargo build --features embed-seed` via
  `scripts/build-binary.sh`) — a single self-contained file per target, no Deno/V8/node/binaryen.
- `release.yml` builds all five targets per-OS (ubuntu for both Linux arches, macOS for both Darwin,
  Windows for win-x64); `compiler/cli.ts` + `scripts/build-binary.ts` + `scripts/smoke-binary.ts` are deleted.
  The DECISIONS "Distribute via `deno compile`" entry is marked RETIRED. (→ `CHANGELOG.md`)

### J6 — final teardown (last)
Once J0–J5 land:
- Delete `deno.json` + `deno.lock`.
- `ci.yml` / `pages.yml`: drop `denoland/setup-deno` and the `~/.cache/deno` cache steps; the
  brain runs under wasmtime (`ci-native` already provisions it), JS tooling under Node.
- Rewrite the AGENTS.md command list off `deno task *` (→ `vl test`, `npm run …`, native `vl`).
- Drop the dual-runtime constraint in AGENTS.md ("no unguarded `Deno`/`process` globals") — the
  compiler core becomes Node-LSP + wasmtime-brain only, no Deno target.

---

## Sequence & dependencies

```
J4 (bundling)            ── DONE ──────────────────────────────┐
J0 (TS-oracle brain)     ── rides the TS-host kill ────────────┤
J1 (V8 executor)         ── finishes with F-tiers ─────────────┤
J2 behavioral corpus     ── needs `vl test` (ROADMAP Next) ────┤
J3 load-bearing scripts  ── after the corpus moves ────────────┤
J2 TS-infra tests        ── onto `node --test` ────────────────┤
J5 distribution          ── folds into H-M2 (Track H) ─────────┤
J6 teardown              ── delete deno.json, strip CI ────────┘  (last)
```

**Hard dependencies:** J2-behavioral ⟶ `vl test`; J5 ⟶ H-M2 (the WASI driver). Everything else is
unblocked — J4 especially can land immediately.

**Forcing functions already in place:** the NATIVE-ONLY standing policy (new features never grow a
TS twin) keeps pushing weight onto the native/wasmtime path; `ci-native` already proves the brain
runs deno-free. Track J is mostly *removal bookkeeping behind fronts already moving* plus the two
genuinely new pieces: the `node --test` cutover (J2/J3) and the bundling swap (J4).
