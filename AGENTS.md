# AGENTS.md — VL working rules

VL is a scripting-feel language with types **hidden by aggressive inference**, structural typing, and full type safety. It compiles to **WebAssembly (WasmGC)** through a target-agnostic mid-end IR meant to lower directly to native machine code. These rules apply to every agent and model. Claude Code reads this file directly; other tools read it as their repository instructions.

The cleanup roadmap, owner-approved spec refinements, and ordered work orders are in [`docs/internals/cleanup-master-plan.md`](docs/internals/cleanup-master-plan.md).

## Roles

Each role has one name and one procedure. The roles have opposing incentives on purpose: workers ship, the integrator lands, and the supervisor looks for what shipping cost.

| Role | Runs as | Procedure |
|---|---|---|
| **Worker** | One fresh session per chapter (1 to 3 PRs on whole files or modules). At most 3 at once. | [`docs/internals/worker.md`](docs/internals/worker.md) |
| **Integrator** | One long-lived session per account, the owner's main contact. Assigns chapters, verifies gates, merges. | [`docs/internals/integrator.md`](docs/internals/integrator.md) |
| **Supervisor** | A cold, scheduled session at 8 AM and 8 PM Pacific, plus a monthly review on the 1st. Read-only on the repository. | [`.claude/agents/supervisor.md`](.claude/agents/supervisor.md) |

- **Workers** never merge and never edit files outside their brief.
- **The integrator executes the plan; it does not legislate.** It does not add process rules, CI workflows, `.d/` shard directories, ratchet exemptions, or spec changes, and it cannot overrule a `PER-ROW` or `UNSOUND` reviewer verdict.
- **The supervisor** edits no repository file. It posts an Owner Scorecard to the month's `supervisor-log` issue and can call **`STOP-THE-LINE`**, which freezes merges until the integrator clears the finding.
- **State lives on GitHub, not in a conversation**: the `integrator-log` issue (lane table and handoff), the month's `supervisor-log` issue, and each PR's description. Any session on any account picks up from those.

On Claude Code, the integrator is a project's main chat, each worker is a thread that chat starts, the supervisor and monthly review are scheduled tasks, reviewers are the subagents in `.claude/agents/`, and the cloud environment's setup script runs the worker setup before every session. On other platforms, the same files are plain prompts: start a fresh session and give it the procedure file.

## Rulings

- **Owner rulings** are final until the owner changes them. They are recorded where they apply (a spec rule's `Why:` line, an architecture page, a PR body) and summarized in the `supervisor-log` issue body.
- **Integrator rulings** settle questions inside an approved work order. They are recorded in the PR body that applies them. An integrator ruling never replaces an owner ruling.

## Owner-locked surfaces (`.github/CODEOWNERS`)

No agent changes these without explicit owner approval on the PR:
1. **Language specification**: `docs/spec/`. The refinements pre-approved in the master plan §2 still need `spec-reviewer`.
2. **CI workflows and the gate ladder**: `.github/` and `scripts/gate.sh`, except under an owner-approved CI work order.
3. **Process and rubrics**: `AGENTS.md`, `docs/internals/integrator.md`, `docs/internals/worker.md`, `docs/internals/cleanup-master-plan.md`, and `.claude/agents/`.
4. **Raising a health cap**: `scripts/health-caps.json` and `scripts/check-health-caps.vl`. Lowering a cap after a deletion lands is always welcome.

## The Deletion Gate and physical ceilings

* **Downward-only ceilings**: `vl run scripts/check-health-caps.vl` caps `compiler/` `.vl` lines, `.d/` shard files, `.github/workflows/` files and lines, and `docs/architecture/` page lengths. To fit new mechanism code inside `compiler/`, delete the legacy code it supersedes.
* **No exemption ledgers or micro-file shards**: `check-health-caps.vl` refuses ratchet-ledger exemption entries and new `.d/` shard families.
* **Net size is the measure**: a chapter is judged by net `compiler/` lines and by growth in files scheduled for deletion, not by how much one file shrank. A PR that splits or moves code needs no `architecture-reviewer` pass, but it is labeled a move, never a deletion.
* **Families, not point fixes**: every compiler PR names the defect family and the one mechanism invariant (`docs/architecture/README.md` §1) it makes sound by construction, with `Spec:` and `Architecture:` lines in the PR body.
* **No fixes on paths scheduled for deletion**: never add holder-position, delivery-position, or per-reader fallback arms to `check_fn_tag.vl`, `check_write_scan.vl`, `emit_elab.vl`, `emit_mono.vl`, `wasmEmit.vl`, `emit_classify.vl`, or `recFreshConvert*`. Route through the target mechanism and delete the legacy arm. Aim each PR at net deletion in these files and in `compiler/` overall. A PR may add lines to one of them where keeping it from growing would force a contorted change, provided the added lines feed the target mechanism and a later chapter removes them.
* **Target-agnostic mid-end**: WasmGC physical choices (`rec`-group heap indices, `$uBox`, `funcref` tables, `stackify`) stay below Logical IR, so native codegen lowers directly from Logical IR (`docs/internals/native-backend-design.md`).
* **All code that can be VL is VL**: scripts, harnesses, and tools are `.vl`. TypeScript is for Wasm, LSP, and playground host glue and the independent oracle (`scripts/oracle/`).
* **Docs describe the present**: edit rules and architecture pages in place and delete superseded prose. History is git's job, so docs carry no "previously", "now", or "no longer", no dated notes, and no defense of rejected alternatives. The PR description says what changed; the doc or comment says only what holds. To rewrite a section, draft it from the current code rather than by editing the old text, and drop any sentence that would puzzle a reader who never saw the old version. Architecture pages stay at or under 350 lines and state invariants, not per-defect clauses.

## Mandatory second-pass reviews

Each reviewer is a subagent in `.claude/agents/` (on other platforms, run the file as the prompt of a fresh session with the diff). Quote the verdict in the PR body.

* **`architecture-reviewer`**: any `docs/architecture/proposals/` change, and any compiler PR that adds a producer, mechanism, or arm. **`PER-ROW` blocks**: redesign so the invariant holds by construction. Not needed for pure deletions, moves, docs, or script cleanups.
* **`spec-reviewer`**: any PR that adds or changes semantics in `docs/spec/`. **`UNSOUND` blocks**.
* **`std-api-reviewer`** (rubric in `docs/internals/std-api-review.md`): any PR that adds or changes a `std/*.vl` export. Module header at most 10 lines; every `export` gets 1 to 4 lines of consumer-facing contract above it, with no defect ids, dates, or compiler internals.

## Idiomatic VL and performance discipline

* **`std/*.vl` and `compiler/*.vl` are idiomatic VL**: templates, string interpolation (`"\{x}"`), `std:fmt`, and ordinary imports. A change that de-idiomizes VL to dodge compile time, fuel, or allocation is refused; fix the compiler bottleneck instead.
* **Noise-free measurements**:
  * Routine PRs rely on deterministic counters (`VL_FUEL=1`, guest allocation counts, `tests/vl-scaling/scaling_shape.test.vl` doubling ratios), which do not vary with cloud VM load.
  * Performance PRs measure wall-clock CPU with **interleaved A/B rounds** (`base, candidate, base, candidate...`) in **one quiet session** (`docs/internals/profiling-the-compiler.md`).

## Essential commands and tree hygiene

* **Read with VL tools, not broad `grep -A` dumps**:
  * Declarations and callers: `vl run scripts/fn.vl -- --sig <file> <name>`, `-- <file> <name>`, `-- --list <file>`, `-- --calls <name> [<dir>]`.
  * Inferred types: `vl type <file> <name>` (or `--at L:C`).
* **After editing `compiler/*.vl`**: run `scripts/refresh-compiler.sh` (`--quick` in an edit loop) before testing, so `build/vl-compiler.wasm` reflects the edit. Rebuild LSP bundles with `npm run lsp:build` when compiler exports or diagnostics move. The seed build refuses `f64` interpolation holes inside `compiler/*.vl` while `D20041` is open.
* **Worktree `std:` path**: `vl` resolves `std:` relative to the binary's checkout, so a secondary worktree exports `VL_STD="$PWD/std"`.
* **Comments (`docs/internals/comment-style.md`)**: contract and non-obvious why only (at most 4 lines per function header, 2 inline, 12 per module header; at most one `D<id>`, which must exist in `docs/internals/inventory/`; no history, dates, or census counts).
* **The goal is `runs`**: *"not yet supported by codegen"* is never a fix. Every `@run` test asserts observable output (`@log` or `@trap`), and the independent oracle checks (`node scripts/oracle/oracle.ts cases` and `distilled`) stay clean.
* **Read gates by exit code and summary line, never `tail -1`**, and **never chain a gate check with `git commit` or a merge in one shell command**.
* **References**: [`docs/internals/dev-reference.md`](docs/internals/dev-reference.md) (layout, CLI, test directives, `scripts/vl-host`, Wasm disassembly and probes, fuel and phase ratchets, corpus cells) and [`docs/internals/testing-strategy.md`](docs/internals/testing-strategy.md) (the `scripts/gate.sh` ladder).
* **Disk hygiene**: delete scratch directories and finished worktrees (`git worktree remove --force <dir>`); `scripts/disk-hygiene.sh --check` flags disk use past 25 GB.
