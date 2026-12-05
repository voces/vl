# Orchestration reset, 2026-12-05

> **History.** The live procedure is [`lane-brief.md`](lane-brief.md) (lanes) and
> [`coordinator.md`](coordinator.md) (the coordinator); this page is kept for its reasoning.

A new coordinator took over at master `19279bfe` with 14 PRs open and no lane running. This page is
the retro on 2026-12-02 to 12-05 and the proposals that follow from it.

**Rulings (coordinator, 2026-12-05):** P1, P2, P4, P5, P6, P7 and P8 are adopted; P3 is adopted
as "one lane owns CI and process files" without the daily batching. Each lands with the lane that
builds it, and is recorded where its rule lives.

## Retro, 2026-12-02 to 2026-12-05 (measured from GitHub)

Working:
- 519 PRs merged (109 to 167 a day). Paperwork share fell from 17% to 9% (27 inventory, 22 docs or
  spec): O10 worked.
- The architecture-reviewer requirement catches real additions: 4 of the first 10 compiler PRs
  after the rule added an arm or a producer (#11968).
- No master revert was needed for a code defect; master-fast caught the cheap reds.

Not working:
1. **Latency doubled.** Open-to-merge p50 0.8 h, p90 3.6 h (was 0.4 h and 1.4 h).
2. **Orphaned PRs doubled.** 14 open at handoff (7 last time); 8 of them dirty. Every conflict was
   in a shared ledger or prose file, none in compiler code: `DECISIONS.md`, `ROADMAP.md`,
   `tests/node/spec_examples.ts`, `scripts/checker-state-optout.txt`, the retired
   `arch-ratchets-baseline.txt` and `compiler-lines-ledger.txt`. One (#11858) closes a row
   (D18471) that #11866 already closed.
3. **Conflict magnets.** Edits on master since 12-02: `DECISIONS.md` 48, `.github/workflows/ci.yml`
   42, `scripts/ci-shard.sh` 37, the phase-state baseline 30 (since retired by #11885), the distilled baseline 21,
   `ROADMAP.md` 16, the fnrep holds baseline 16. `changelog.d/` already solved this shape once.
4. **Process churn.** 32 workflow-only PRs, 15 `CLAUDE.md` edits and 17 `merge-queue.md` edits in
   four days. Each rule change is re-read by every lane and every subagent (`CLAUDE.md` is 18 KB,
   loaded into every agent), and half-adopted rules show up as stale PR bodies.
5. **CI is saturated and mostly cancelled.** In the 24 h to 12-05 14:00Z (first 1,000 runs):
   PR Sweep 177 runs, about 7,100 wall-minutes, 63 failed or cancelled; PR CI 145 runs, about
   5,900 wall-minutes, 51 failed or cancelled. On master pushes, CI was cancelled 61 of 77 times
   and Master gates 70 of 77 times, with 2 successes: the "hourly backstop" barely ran.
6. **Long-lived branches.** Open PRs carry 46, 26, 17 and 15 commits; most are catch-up merges
   from before the 12-05 no-catch-up ruling.
7. **Cloud session setup is slow and shallow.** A fresh session spends about 6 min in setup
   (4.5 min of it `cargo build` of the host) and starts as a shallow clone, so `git merge-tree`
   and `land-check.sh` fail ("refusing to merge unrelated histories") until `git fetch --unshallow`.
8. **Stale shared host.** Proof lines excuse failures from a stale shared host binary (#11966:
   "four `VL_TEST_FAULT` controls the stale shared host ignores"). Every excused red costs a reader.

## Proposals

- **P1. One file per decision.** `DECISIONS.md` becomes `decisions.d/<slug>.md`, folded like
  `changelog.d/`; `ROADMAP.md` is edited only by the coordinator. Removes the largest conflict
  source by construction.
- **P2. Baselines measure the base.** Apply the 12-05 arch-ratchet rule (measure merge-base, name
  a rise in a `ratchet-ledger.d/` entry) to the fnrep holds baseline
  and the distilled baseline.
- **P3. Process freeze for a week.** One lane owns CI and process files; no other lane edits
  `.github/`, `CLAUDE.md`, `merge-queue.md`, `lane-brief.md` or `ci-shard.sh`. Process changes
  batch into one PR a day.
- **P4. Master gates on a fixed schedule, never cancelled.** Drop its push trigger; run hourly on
  the then-current master sha with `cancel-in-progress: false`.
- **P5. Prebuilt host.** `publish-seed` also publishes the host binary with the hash of
  `scripts/vl-host/` sources; setup downloads it when the hash matches and builds otherwise. Saves
  about 4.5 min per session and removes the stale-host class (8).
- **P6. Dedicated cloud environment.** A personal `vl` environment carries the setup script
  (unshallow included) so it is off the Default environment.
- **P7. Durable coordinator state.** The coordinator keeps the lane table (lane, session, PRs,
  next step) in a comment on #11060 updated at each merge, so a successor never inherits
  orphans without a map.
- **P8. Lanes stay short (O7), in cloud sessions.** One lane per step or per orphaned PR family;
  the coordinator merges.
