# AGENTS.md — VL working rules

VL is a scripting-feel language with types **hidden by aggressive inference**, structural typing, and full type safety, compiling today to **WebAssembly (WasmGC)** with a target-agnostic mid-end IR aimed at native machine code. Every agent platform (Gemini, Claude, Codex) reads these shared rules.

The active cleanup roadmap, agreed spec refinements, and ordered work orders live in [`docs/internals/cleanup-master-plan.md`](docs/internals/cleanup-master-plan.md) alongside issue `#11060`.

## Governance: 3 roles with opposing incentives

1. **Bounded-Chapter Workers (at most 3 concurrent sessions)** follow [`docs/internals/lane-brief.md`](docs/internals/lane-brief.md). Each worker owns **whole files or modules** (never split a single `.vl` file across concurrent workers by function name), completes a bounded 1–3 PR chapter without infinite context compaction, and writes a 30-line handoff card when rotating.
2. **The Integrator (demoted coordinator)** follows [`docs/internals/coordinator.md`](docs/internals/coordinator.md). The Integrator assigns approved slices from [`docs/internals/cleanup-master-plan.md`](docs/internals/cleanup-master-plan.md) and `#11060`, verifies CI + reviewer verdicts + `scripts/land-check.vl` + `scripts/check-health-caps.vl`, and squash-merges green PRs. **The Integrator is an executor, not a legislator**: it may not invent new process rules, CI workflows, `.d/` shards, ratchet exemptions, or language spec changes, and it **cannot overrule** a `PER-ROW` verdict from `architecture-reviewer`.
3. **The Cold Read-Only Reflection Supervisor** follows `.claude/agents/supervisor-auditor.md`. Spawned fresh with zero worker chat history every ~6 hours (or every ~6–8 merges), the Supervisor edits nothing, audits merged work for bloat, dual-producers, fallback hacks, test slop, and CI/compile slowdowns, posts a **15-line plain-English Owner Scorecard**, and holds **`STOP-THE-LINE`** authority to freeze merges and order reverts.

## Owner-locked surfaces (`.github/CODEOWNERS`)

Agents (Workers and Integrator alike) **must wait for explicit owner approval** before changing any of these four surfaces:
1. **Language specification**: `docs/spec/` (except pre-approved refinements in [`docs/internals/cleanup-master-plan.md`](docs/internals/cleanup-master-plan.md), which still require `spec-reviewer`).
2. **CI workflows & gate ladder**: `.github/workflows/` and `scripts/gate.sh` (unless executing an owner-approved CI consolidation work order).
3. **Governance & rubrics**: `AGENTS.md`, `docs/internals/coordinator.md`, `docs/internals/lane-brief.md`, `docs/internals/cleanup-master-plan.md`, and `.claude/agents/`.
4. **Raising any health cap**: `scripts/health-caps.json` and `scripts/check-health-caps.vl`. Lowering a cap after a deletion lands is always encouraged; raising any cap is forbidden without owner sign-off.

## The Deletion Gate & physical ceilings (`scripts/check-health-caps.vl`)

* **Squeeze-bottle ceilings**: `vl run scripts/check-health-caps.vl` enforces downward-only ceilings on tracked git files, `compiler/` `.vl` files and LOC, retired `scripts/ratchet-ledger.d/` entries, `.d/` JSON shards, `.github/workflows/`, and `docs/architecture/` page lengths.
* **No new self-exemptions or git-sharded micro-files**: adding new entries to the retired `scripts/ratchet-ledger.d/` or new 1-line `.d/` shard families is blocked by `scripts/check-health-caps.vl`. To fit new mechanism code inside `compiler/`, delete the legacy code it supersedes.
* **Families, not point fixes**: every compiler PR names the defect family and single mechanism invariant (`docs/architecture/README.md` §1) it makes sound by construction, plus `Spec:` and `Architecture:` in the PR body.
* **No fixes on paths scheduled for deletion**: never add new holder-position, delivery-position, or per-reader fallback arms in `check_fn_tag.vl`, `emit_elab.vl`, `emit_mono.vl`, `wasmEmit.vl`, or `recFreshConvert*`.
* **Target-agnostic mid-end boundary**: keep WasmGC physical choices (`rec`-group heap indices, `$uBox`, `funcref` tables, `stackify`) strictly below Logical IR so future native codegen lowers directly from Logical IR (`docs/internals/native-backend-design.md`).
* **All code that can be VL is VL**: scripts, harnesses, and tools are `.vl` files; TypeScript is reserved for Wasm/LSP/playground host glue and the independent definitional oracle (`scripts/oracle/`).
* **Docs carry no tombstones**: edit current rules and architecture pages in place (keep architecture pages concise, `<= 350` lines, stating invariants rather than per-defect clauses); delete superseded prose instead of marking it historical.

## Mandatory second-pass reviews

* **`architecture-reviewer` (`.claude/agents/architecture-reviewer.md`)**: required on any `docs/architecture/proposals/` change and any compiler PR that adds a producer, mechanism, or arm. Quote its verdict in the PR body. **`PER-ROW` blocks** — redesign the change so the invariant holds by construction instead of asking the Integrator for an exemption. Not required for pure deletion PRs, docs, or script cleanups.
* **`spec-reviewer` (`.claude/agents/spec-reviewer.md`)**: required on any PR that adds or alters semantics in `docs/spec/` (against `docs/spec/REFERENCE-LANGUAGES.md`). `UNSOUND` blocks.
* **`std-api-reviewer` (`docs/internals/std-api-review.md`)**: required on any PR that adds or alters an export in `std/*.vl`. Module header `<= 10` lines; every `export` gets `1` to `4` lines of consumer-facing contract comment above it (no defect IDs, dates, or compiler internals in `std/*.vl`).

## Idiomatic VL & performance discipline

* **`std/*.vl` and `compiler/*.vl` are idiomatic VL**: templates, string interpolation (`"\{x}"`), `std:fmt`, and ordinary imports. Changes that de-idiomize VL to dodge compile-time, fuel, or allocation costs are refused — fix the compiler bottleneck instead.
* **Noise-free measurements**:
  * Routine PRs (~90% of work) rely on deterministic counters (`VL_FUEL=1`, guest allocation counts, and `tests/vl-scaling/scaling_shape.test.vl` doubling ratios), which do not vary with cloud VM load.
  * Performance PRs measure wall-clock CPU via **interleaved A/B rounds** (`base, candidate, base, candidate...`) inside **one quiet session** (`docs/internals/profiling-the-compiler.md`).

## Essential commands & tree hygiene

* **Read with VL tools, not broad `grep -A` dumps**:
  * Inspect declarations/callers: `vl run scripts/fn.vl -- --sig <file> <name>`, `-- <file> <name>`, `-- --list <file>`, `-- --calls <name> [<dir>]`.
  * Query inferred types: `vl type <file> <name>` (or `--at L:C`).
* **After editing `compiler/*.vl`**: always run `scripts/refresh-compiler.sh` (or `--quick` during an edit loop) before testing so `build/vl-compiler.wasm` reflects your edits, and rebuild LSP bundles with `npm run lsp:build` when compiler exports/diagnostics move. Note: `f64` interpolation holes inside `compiler/*.vl` remain refused at seed build until `D20041` closes.
* **Worktree `std:` path**: `vl` resolves `std:` relative to the binary's checkout; from any secondary worktree always export `VL_STD="$PWD/std"`.
* **Comments (`docs/internals/comment-style.md`)**: state contract and non-obvious why only (`<= 4` lines per function header, `<= 2` inline, `<= 12` module header; at most one `D<id>`, which must exist in `docs/internals/inventory/`; no history, dates, or census counts).
* **The goal is `runs`, never silent-to-loud dodges**: *"not yet supported by codegen"* is never a fix. Every `@run` test must assert observable output (`@log` or `@trap`), and independent oracle checks (`node scripts/oracle/oracle.ts cases` and `distilled`) must stay clean.
* **Read gates by exit code and summary line, never `tail -1`**, and **never chain a gate check and `git commit` / merge in a single shell command**.
* **Trigger references**: [`docs/internals/rules-quickstart.md`](docs/internals/rules-quickstart.md) (layout & test directives), [`docs/internals/rules-census.md`](docs/internals/rules-census.md) (corpus cells), [`docs/internals/rules-ratchets.md`](docs/internals/rules-ratchets.md) (fuel & phase ratchets), [`docs/internals/rules-host.md`](docs/internals/rules-host.md) (`scripts/vl-host`), [`docs/internals/rules-debugging.md`](docs/internals/rules-debugging.md) (Wasm disassembly & probes), and [`docs/internals/testing-strategy.md`](docs/internals/testing-strategy.md) (`scripts/gate.sh` ladder: `tests/vl-oracle`, `tests/vl-align`, `tests/node/`, `scripts/self-compile-pair.vl`, `scripts/lint-self.sh`, `scripts/rep-fuzz-check.vl`, `scripts/silent-sweep/distilled/regress.vl`).
* **Disk hygiene**: delete temporary scratch dirs and finished worktrees (`git worktree remove --force <dir>`); `scripts/disk-hygiene.sh --check` flags disk usage past 25 GB.
