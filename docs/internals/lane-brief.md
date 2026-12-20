# Lane brief: bounded-chapter worker procedure

Read [`AGENTS.md`](../../AGENTS.md) once for repository rules, this brief for your session workflow, and your assigned work order in [`cleanup-master-plan.md`](cleanup-master-plan.md). The Integrator's procedure is [`coordinator.md`](coordinator.md).

This workflow is platform-neutral across Gemini (including faster/lighter models like Neon), Claude Cloud, and Codex.

## Bounded-chapter lifecycle (no infinite compaction)

1. **One chapter per session**: your session owns **one cohesive chapter** (1–2 PRs on lighter/faster models, 2–3 PRs on frontier models) covering **whole files or modules** named in your brief.
2. **Hard context ceiling**: never run unbounded auto-compaction loops (which degrade reasoning and burn >90% of tokens re-reading stale history). Stop cleanly when your chapter's PRs are `READY`/landed **or** when your session approaches `~80k–100k` tokens on lighter models (`~120k–150k` tokens on frontier models).
3. **Keep noisy output out of context**:
   - Redirect commands that print `>40` lines (gates, corpus runs, large `git diff` / `git log`) to a scratch file under `$TMPDIR` and inspect exit codes plus targeted lines.
   - Use `vl run scripts/fn.vl` (`--sig`, `--list`, `--calls`) and `vl type <file> <name>` instead of `grep -A` or ad-hoc probe files.
   - If subagents are available on your platform, delegate broad read-only file searches to a fast `Explore` subagent returning at most 20 lines of `path:function` pointers.
4. **30-Line Chapter Handoff Card**: when ending your session, output a single handoff block of **at most 30 lines**:
   ```markdown
   ### Chapter Handoff — <Work Order ID>
   - **Base / Head SHA**: <base> -> <head or PR #>
   - **Owned Files**: <exact paths>
   - **Landed / Ready**: <PR(s), +A/-D LOC & file delta>
   - **Health Caps**: <output summary of `vl run scripts/check-health-caps.vl`>
   - **Key Symbols & Invariants**: <up to 5 `file:function` facts the next session needs>
   - **Next Exact Step & Verification Command**: <what to delete/change next + exact command>
   - **Blockers / Owner Questions**: <none, or 1 plain-English question>
   ```

## Fast setup (<60s fresh cloud session or checkout)

Do **not** install Deno and do **not** run `git fetch --unshallow` on routine worker sessions (fetch shallow history or specific refs only when a task explicitly audits git history).

From a fresh main clone (Node 22+, npm, Git, `curl`, `jq`; Rust only needed if `scripts/vl-host` sources changed):

```sh
git fetch origin master
[ -d node_modules ] || npm ci
scripts/fetch-host.sh
scripts/fetch-seed.sh
export PATH="$PWD/scripts/vl-host/target/release:$PWD/node_modules/.bin:$PATH"
scripts/refresh-compiler.sh --quick
git config merge.vlcells.driver 'scripts/vl-host/target/release/vl run scripts/merge-cells.vl -- %O %A %B %P'
vl run -e 'print(6 * 7)' --compiler build/vl-compiler.wasm   # expect 42
```

In a secondary `git worktree` (sharing a warm main checkout):
```sh
scripts/agent-setup.sh
export PATH="$PWD/scripts/vl-host/target/release:$PWD/node_modules/.bin:$PATH"
export VL_STD="$PWD/std"
```

After **every** edit to `compiler/*.vl`, run `scripts/refresh-compiler.sh --quick` before running any test or witness check so `build/vl-compiler.wasm` is current.

## Ownership & the Deletion Gate

- **Strict whole-file ownership**: edit only the files or directories listed in your brief. Never split a single file by function name with another active worker. If your fix requires touching an unowned file, stop and ask the Integrator to reassign the whole file or sequence the edit.
- **Respect Owner-Locked Surfaces (`.github/CODEOWNERS`)**: never edit `docs/spec/` (outside pre-approved [`cleanup-master-plan.md`](cleanup-master-plan.md) §2 items), `.github/workflows/`, `scripts/gate.sh`, `AGENTS.md`, `coordinator.md`, `lane-brief.md`, `.claude/agents/`, or raise `scripts/health-caps.json` without explicit owner approval.
- **Honor the Squeeze-Bottle Cap**: run `vl run scripts/check-health-caps.vl` early. Because `compiler/` LOC and tracked file ceilings have minimal headroom and `scripts/ratchet-ledger.d/` is retired, adding code without deleting superseded legacy code will fail preflight.
- **Never patch condemned legacy paths**: do not add fallback arms to `check_fn_tag.vl`, `check_write_scan.vl`, `emit_elab.vl`, `emit_mono.vl`, or `wasmEmit.vl`. Route through the target mechanism and delete the legacy arm.
- **No vacuous tests or silent-to-loud dodges**: every new `@run` test must assert `@log` or `@trap`. Converting a miscompile into `"not yet supported by codegen"` does not close a bug.

## Performance measurements

- **Routine PRs (~90% of work)**: rely on deterministic counters (`VL_FUEL=1`, guest allocation counts, `tests/vl-scaling/scaling_shape.test.vl`). Do not run noisy wall-clock comparisons across separate cloud VMs.
- **Perf-focused PRs**: compare `master`'s seed and your candidate seed inside **the same idle session** using 5–7 interleaved rounds (`base, candidate, base, candidate...`; see [`profiling-the-compiler.md`](profiling-the-compiler.md)).

## Verification & Before READY

1. **During your edit loop** (after each commit):
   ```sh
   vl run scripts/bookkeeping-preflight.vl
   ```
   This runs `scripts/lint-self.sh`, `scripts/check-health-caps.vl`, `scripts/arch-ratchets-check.vl`, dead-export budget, `std` freshness, new-case lint checks, and fast `// Preflight: yes` suites in ~2.5 minutes.
2. **Required second-pass reviewers** (run *before* finalizing a PR that triggers them):
   - Added a compiler producer, mechanism, or arm, or edited `docs/architecture/proposals/` -> run `.claude/agents/architecture-reviewer.md`. If it returns **`PER-ROW`**, stop and redesign (the Integrator cannot waive `PER-ROW`).
   - Changed `docs/spec/` semantics -> run `.claude/agents/spec-reviewer.md` (`UNSOUND` blocks).
   - Changed `std/*.vl` exports -> run `.claude/agents/std-api-reviewer.md`.
3. **Final pre-READY check** (once on the head commit you are submitting):
   ```sh
   vl run scripts/ready-check.vl
   ```
   (And when touching `scripts/silent-sweep/distilled/` or checker/codegen soundness, verify `node scripts/oracle/oracle.ts cases` / `distilled` on affected slices.)
4. **Submitting to the Integrator**:
   - Keep PR bodies `<= 25` lines (`Summary`, `Spec:`, `Architecture:`, `+A/-D` lines & files, required reviewer verdict, and 1 proof line).
   - Push your branch, apply `full` (and `sweep` when touching codegen/checker coverage) on your final planned push if GitHub CI is active, verify `vl run scripts/land-check.vl -- <pr>` prints `LAND-OK <sha>`, and send `READY #<pr> <sha>` to the Integrator. (For [R4 batches](r4-batches.md) while active, push tested commits to the batch branch and hand off to the Integrator.)
   - Never push to a branch after sending `READY` unless the Integrator asks.
