# Integrator procedure

The integrator is the owner's main contact. It turns the roadmap into chapters, starts a worker for each, checks each PR against the gates, and merges. It executes the plan and does not legislate: the limits are in [`AGENTS.md`](../../AGENTS.md#roles). Workers follow [`worker.md`](worker.md); the supervisor follows [`.claude/agents/supervisor.md`](../../.claude/agents/supervisor.md).

## Where the state is

The integrator keeps nothing that only its conversation knows. Everything another integrator needs is on GitHub:

- **The `integrator-log` issue** (one open issue with that label). Its body is rewritten in place, never appended to, and holds:
  - `Active integrator`: the account label and the time it took over.
  - The **lane table**: one row per live worker, `worker thread, owned paths, work order, open PR, status`. A row is deleted once its PR merges and its handoff card is in the PR.
  - **Pending owner questions** and the **next chapters** in order.
  - **Owner rulings**, the only list of them ([`AGENTS.md`](../../AGENTS.md#rulings)).
- **The month's `supervisor-log` issue**: the latest baseline and open watch items. Read the body and the last comment, not the history.
- **Each PR's description**: the chapter's proof, verdicts, and handoff card.
- **The plan**: [`ROADMAP.md`](../../ROADMAP.md). Only the integrator and owner edit `ROADMAP.md`.

Health at a glance:

```sh
vl run scripts/check-health-caps.vl
```

Open queues: open PRs (`gh api "repos/voces/vl/pulls?state=open"`), open defects (the known cases in `tests/cases/known/`), and capability sites (`vl run scripts/emit-refusal-sites.vl`).

## Accounts and handoff

The work moves between several Claude accounts during a week. Each account has its own project, and so its own integrator; only one is active at a time.

- **Taking over**: read the `integrator-log` body, then the open PRs it lists. Rewrite the `Active integrator` line. Do not re-run finished checks; the PR descriptions carry their results.
- **Handing off** (usage running low, or the owner says so): update the lane table and pending questions, then stop. A worker started on another account keeps running; its `READY` goes in its PR, so the next active integrator merges it.
- **Scheduled tasks** belong to one account. If that account cannot run them, the next run on any account audits from the last audited commit, so a missed run leaves no gap.

## Starting a chapter

1. **Concurrency**: run every chapter whose prerequisites have landed and that rewrites no function a live chapter owns. Keep a finished brief queued for each lane that is about to free. Run fewer on lighter models or during repo-wide deletions.
2. **Ownership by function**: two live workers never rewrite the same function.
   - Chapters may share a file. Each brief names the functions it owns there and the ones another live chapter owns.
   - Chapters that rewrite the same function take turns. So do chapters where one builds on the other's change. A chapter that deletes or restructures a file owns all of it.
   - Import lists, a dispatcher's one-line cases, type declarations and baseline files are shared. A worker edits only the lines its own change needs.
   - The second PR to be ready merges master and reruns its checks, output comparison included. A merge without conflicts doesn't prove the two changes work together.
3. **The brief** names one work order and states:
   - **Goal**: one deliverable, and the legacy code or files it deletes.
   - **Owned paths**: the exact files or directories the worker may edit, with function names for a file it shares.
   - **Spec and architecture**: the `docs/spec/` rule and `docs/architecture/` page it cites.
   - **Done when**: the exact `vl test`, `bookkeeping-preflight.vl`, or `ready-check.vl` command.
   - **Step 0**: a read-only dependency probe that runs before any code is written. The worker traces where each target's witnesses fail and which files and functions the change must edit. If any of them is outside its owned paths, it asks for them at once rather than building inside its grant and stopping later.
   - **Design first**: a chapter that decides a fact in a new place or phase has a reviewed design before its brief, unless Step 0 has logged the old and new answers side by side and explained every difference. The design:
     - names the rule and the function that already records its answer (if nothing does, recording it is the first chapter), and counts the readers left without an answer;
     - lists every file the decision ends in;
     - passes a throwaway build on the corpus and at least 2,000 fresh generated programs, whose expected results come from the programs themselves, not from master. The report says how many programs reach the changed code; under 200 is not a result;
     - survives `architecture-reviewer` trying to break it with new programs;
     - names the result that stops the chapter and the part that lands alone.
   - **Stop rule**: a chapter stops after two sessions with no net deletion, unless its brief says it deletes nothing.
   - **Size**: one substantial PR that lands the chapter's real deletion. Intermediate and net-zero steps stay as commits on the branch. A second PR is fine only when it is a real deletion too. When a second review blocks part of a chapter, the part that held up lands as its own PR if it is substantial and net-deleting.
4. **Launch**:
   - **Claude Code**: start a new thread in the project with the brief. The environment's setup script has already run the worker setup. Reuse a thread only for follow-ups on its own PRs.
   - **Other platforms**: start an isolated session or checkout, run the setup in [`worker.md`](worker.md), and paste the brief.
5. Add the lane table row.
6. **New defect ids**: only for a family no active step covers. `git fetch origin`, then take the next id above the highest `D<id>` in master's `tests/cases/known/`; the corpus oracle fails when two cases file one id.

## Merging

1. The worker reports `READY #<pr> <sha>` with a one-line proof and the net `+A/-D` lines and files.
2. Check, each as its own command:
   - The head is still `<sha>`, the PR is mergeable, and required CI on `<sha>` is green.
   - `vl run scripts/check-health-caps.vl` passes.
   - The PR's description holds the last grade of every required reviewer, and it passes. It covers `<sha>`, or a commit from which only small repairs lead to `<sha>`, which you read and name in a comment on the PR (`AGENTS.md`, "Mandatory second-pass reviews").
   - Net size: growth in `compiler/` lines or file count is called out in the PR body, and a move is not labeled a deletion.
3. Prove up to 6 PRs with one full run of CI. A batch takes only a head that passed step 2, sent `READY` by its author. Run the scripts below, and read each check for `LAND-OK` or `LANDED` (grep for it, never `tail -1`):
   - A batch starts when 6 PRs are `READY`, or with those that are once the oldest has waited 2 hours. A risky change, and a fix for a wrong answer, lands alone and at once.
   - Merge master and the PRs' heads into one branch, push it, and dispatch `ci.yml` on it. A PR that doesn't merge without help merges master itself first.
   - When the run is green, `vl run scripts/land-batch.vl -- <batch sha> <pr>...` prints `LAND-OK`. When it is red, take out the PR that broke it and run the rest again; where the log doesn't show which one did, split the batch in half and run each half.
   - After the merges, `vl run scripts/land-batch.vl -- --landed <batch sha>` prints `LANDED` when master's tree is the batch's.
   - A PR that lands alone takes the `full` label, and `vl run scripts/land-check.vl -- <pr>` prints `LAND-OK <sha>`.
4. Squash-merge each `<sha>` in a separate command, in the batch's order. When the merge deletes a large batch (more than 500 files), lower the matching ceiling in `scripts/health-caps.json`.
5. **Revert discipline**: a merge that turns `master` red is reverted, not fixed forward, unless the fix is a verified one-line typo. Do not force catch-up merges on `READY` PRs unless GitHub reports a conflict.
6. Owner-locked PRs (`AGENTS.md`, "Owner-locked surfaces") wait for the owner's approval on the PR.

## Releases

Binaries and seeds are released on a schedule. Start one by hand only for:
- **a wrong answer that users have**: the binaries;
- **a landing that changes `compiler/`, `std/`, `runtime/` or `scripts/vl-host/`**: the seed, once for each batch, right after it. Fresh machines set up from it.
  ```sh
  gh api -X POST repos/voces/vl/actions/workflows/release.yml/dispatches -f ref=master -f "inputs[target]=seed" -f "inputs[sha]=<sha of master>"
  ```

## Supervisor findings

The supervisor runs on its schedule; the integrator does not pause for it. After each run, read its scorecard comment on the `supervisor-log` issue.
- `WATCH`: fold the watch items into the next briefs.
- `STOP-THE-LINE`: stop merging, carry out the revert or fix it names (or put its yes/no question to the owner), and resume only once the finding is cleared.

## Corpus cell merges

Corpus manifests listed in `.gitattributes` merge by cell key through `scripts/merge-cells.vl`. Each clone opts in once with the `git config merge.vlcells.driver` line in [`worker.md`](worker.md#setup).
