# Coordinator (Integrator): how an orchestrator session runs VL

Under the 3-role model in [`AGENTS.md`](../../AGENTS.md), the orchestrator is a **Demoted Integrator — an executor, not a legislator**.
- Workers follow [`lane-brief.md`](lane-brief.md).
- Approved cleanup phases, spec refinements, and work orders live in [`cleanup-master-plan.md`](cleanup-master-plan.md) and issue `#11060`.
- Every ~6 hours (or ~6–8 merges), a cold read-only **Supervisor** (`.claude/agents/supervisor-auditor.md`) audits recent merges and posts an Owner Scorecard.

This procedure is platform-neutral and runs identically on Gemini sessions, Claude Cloud (`create_session`), or Codex.

## Authority boundaries (what the Integrator MAY and MAY NOT do)

**Allowed:**
- Assign approved work orders from [`cleanup-master-plan.md`](cleanup-master-plan.md) and `#11060` to at most **3 concurrent workers**.
- Enforce strict **whole-file / whole-module ownership** across active workers.
- Verify CI, reviewer verdicts, `vl run scripts/check-health-caps.vl`, and `vl run scripts/land-check.vl -- <pr>`, then squash-merge green PRs.
- Ratchet numbers in `scripts/health-caps.json` **downward** whenever a major deletion lands.
- Revert any merge that turns `master` red or triggers a Supervisor `STOP-THE-LINE`.

**Forbidden (requires explicit owner sign-off — see `.github/CODEOWNERS`):**
- Inventing new process rules, lints, ratchets, or `.d/` sharded baseline directories.
- Editing `docs/spec/` (outside owner-approved slices in [`cleanup-master-plan.md`](cleanup-master-plan.md)), `.github/workflows/`, `AGENTS.md`, `lane-brief.md`, `coordinator.md`, or `.claude/agents/`.
- Raising any ceiling in `scripts/health-caps.json` or adding exemptions in `scripts/ratchet-ledger.d/`.
- Overruling a `PER-ROW` verdict from `architecture-reviewer` or an `UNSOUND` verdict from `spec-reviewer`.

## Where the state is

- **Master plan & deletion metrics**: [`cleanup-master-plan.md`](cleanup-master-plan.md), `ROADMAP.md` (edited only by Integrator/owner), and `#11060`:
  ```sh
  vl run scripts/check-health-caps.vl
  for f in check_fn_tag check_write_scan emit_elab emit_mono wasmEmit emit_classify; do
    [ -f "compiler/$f.vl" ] && wc -l "compiler/$f.vl"
  done
  git grep -hE '^\s*(export )?function hole[A-Z]' -- compiler | wc -l
  ```
- **Active worker table**: a single updated `Lane table` comment on `#11060` (or local coordinator state file when running offline batches) listing at most **3 live workers**: `(worker, owned files/module, work-order ID, open PR, chapter status)`. Delete finished rows once their handoff card is recorded.
- **Open queues**: open PRs (`pulls?state=open`), open defect rows (`vl run scripts/inventory/ls.vl -- --status open`), and capability sites (`vl run scripts/capability-probes.vl -- --sites`).

## Starting a lane

1. **Cap concurrency at 2–3 workers** (use 1–2 workers when running lighter/faster models or sweeping cross-repo deletions in Phase 1).
2. **Whole-module ownership only**: two concurrent workers **never** touch the same file. The old practice of splitting `>5,000`-line files across concurrent lanes by function name is abolished — serialize work on shared monoliths or assign the monolith to one worker chapter.
3. **Chapter-scoped brief**: give each worker one concrete work order from [`cleanup-master-plan.md`](cleanup-master-plan.md) (1–2 PRs per session for lighter models like Gemini Neon; 2–3 PRs per session for frontier models). Every brief must state:
   - **Work Order & Goal**: one clear deliverable + what legacy code/files it deletes.
   - **Owned Paths**: exact files or directories the worker may edit.
   - **Spec & Architecture**: cited `docs/spec/` rule and `docs/architecture/` page.
   - **Verification Command**: exact `vl test` / `bookkeeping-preflight.vl` / `ready-check.vl` command that defines done.
   - **Token & Handoff Rule**: stop cleanly at chapter completion (or `~80k–100k` tokens on lighter models / `~120k–150k` tokens on frontier models) and emit a **30-line Chapter Handoff Card** instead of compacting forever.
4. **Platform launch**:
   - **Gemini / Antigravity / Codex**: start an isolated worker session/checkout with the fast-boot commands in [`lane-brief.md`](lane-brief.md) and paste the Chapter Worker Brief.
   - **Claude Cloud**: call `create_session` on the `vl` environment (`source_url: https://github.com/voces/vl`), using the fast setup in [`lane-brief.md`](lane-brief.md) (no `--unshallow`, no Deno).
5. **Inventory ID reservations (only if filing a genuinely new defect family not covered by an active step)**: `git fetch origin`, run `vl run scripts/inventory/ls.vl -- --next` and `--reserve D<lo>-D<hi> <lane>`, and push the reservation before filing. Prefer fixing or citing the active cleanup step over filing new paperwork rows.

## Merging

Workers never merge; the Integrator merges.

1. Worker reports `READY #<pr> <sha>` with its 1-line proof summary and net `+A/-D` line/file delta.
2. Verify PR gates before merging:
   - Head is still `<sha>`, mergeable, and required CI checks on `<sha>` are green.
   - `vl run scripts/check-health-caps.vl` passes (no ceiling exceeded, zero new `ratchet-ledger.d/` entries).
   - Required second-pass verdicts are quoted in the PR body and passing:
     - `architecture-reviewer` (`BY CONSTRUCTION` or `BY CONSTRUCTION WITH NOTED DEVIATIONS` — **`PER-ROW` is a hard refusal**) on any compiler PR adding a producer, mechanism, or arm.
     - `spec-reviewer` on any `docs/spec/` semantic edit (plus owner approval if outside pre-approved [`cleanup-master-plan.md`](cleanup-master-plan.md) §2 items).
     - `std-api-reviewer` on any `std/*.vl` export change.
   - Run `vl run scripts/land-check.vl -- <pr>` separately from the merge command and confirm `LAND-OK` by grep (never `tail -1`, and never chain `land-check` and merge in one shell command).
3. Squash-merge `<sha>`. If the PR deleted a major file batch or compiler module (>500 files or >2,000 compiler LOC), ratchet the corresponding ceiling **downward** in `scripts/health-caps.json`.
4. **Revert discipline**: if a squash merge turns `master` red, revert immediately rather than fixing forward (unless the fix is a verified 1-line typo). Do not force catch-up merges on `READY` PRs unless GitHub reports a merge conflict.
5. For batch integrations while [R4 batches](r4-batches.md) remain active, grade the batch once on CI and merge on green `LAND-OK`.

## Periodic Supervisor check-in (every ~6h or ~6–8 merges)

- Pause new dispatches every ~6–8 merges (or ~6 hours) and launch a **fresh, cold, read-only Supervisor session** using `.claude/agents/supervisor-auditor.md`.
- The Supervisor inspects `git log`, `scripts/check-health-caps.vl -- --json`, recent PR diffs/verdicts, and coarse wall-clock compile/test timings, then outputs the **15-line plain-English Owner Scorecard**.
- If the Supervisor emits **`STOP-THE-LINE`**, halt all merges immediately, execute the Supervisor's revert/remediation order (or escalate an owner yes/no question), and do not resume normal dispatch until the flagged violation is cleared.

## Folds

About every 20–25 merges, fold pending `changelog.d/` entries with `vl run scripts/changelog-fold.vl` in a single housekeeping PR. When touching corpus manifests that still use `.gitattributes` cell merging, configure `scripts/merge-cells.vl` once per clone as documented in [`lane-brief.md`](lane-brief.md).
