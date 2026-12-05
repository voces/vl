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
stripping). `build-binary`, `smoke-binary`, `perf*` and `checker-parity-sweep` are gone, and
`native-golden-check` was retired as redundant with the native fixpoint. What is left is the
`scripts/**/*.ts` that a gate or test runs, and the dev-only ones nothing references, which are
deleted when found: `scripts/deno-census.vl` counts the `.ts` that still call `Deno.`.

### J4 — bundling — DONE
`npm run lsp:build` and `npm run playground:build` / `playground:verify` run esbuild on Node, pinned
in `package.json`; the scripts stay `.ts` under Node's type stripping (Node ≥ 22.18).

### J5 — distribution — DONE
The `deno compile` binary is retired. Distribution is the native Rust `vl` host with the compiler
seed embedded (`scripts/build-binary.sh`), one self-contained file per target (`release.yml`).

### J6 — final teardown (last)
Once J0–J5 land:
- Delete `deno.json` + `deno.lock`.
- `ci.yml` / `pages.yml` / the other workflows: drop `denoland/setup-deno` and the `~/.cache/deno`
  cache steps; the brain runs under wasmtime (`ci-native` already provisions it), JS tooling under
  Node.
- Rewrite the AGENTS.md command list off `deno task *` (→ `vl test`, `npm run …`, native `vl`).
- Drop the dual-runtime constraint in AGENTS.md ("no unguarded `Deno`/`process` globals").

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
