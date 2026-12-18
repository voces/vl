# Rolling batches for #11060 R4

Coordinator procedure for independent, landable changes. The coordinator names
the lanes and one integrator at handoff. Deliberately broken intermediate
states belong on a [migration branch](migration-branch.md).

Why: pushing to an open PR cancels its previous CI run. A separate branch for
each cut lets the next changes accumulate while one fixed group gets a verdict.
Only the batch gets a PR, preflight evidence and READY. No per-commit suite.

## Start once

From a clean checkout after handoff, fetch origin and choose an unused name.
Record the branch and starting SHA in the lane table. This SHA is the first
`last`, the last rolling commit already accounted for on master.

```sh
git fetch origin
roll=integration/r4
last=$(git rev-parse origin/master)
git push origin "$last:refs/heads/$roll"
```

Keep the rolling branch linear and free of PRs. Use a fresh name and announce
it if the branch already exists. Never force-push or reset a shared ref.

## Lane

- Start a private local branch from the announced remote tip. Own disjoint
  files or named functions. Keep each commit coherent and independently
  revertible. Include its family, spec and architecture references, targeted
  command and result in the commit. Pass any required reviewer verdict along.
- After compiler edits run `scripts/refresh-compiler.sh --quick`. Exercise
  the affected witness and a nearby control or focused test. Check actual
  output for emitter changes. Skip ready-check, bookkeeping, fast, full and
  broad sweeps. The integrator handles batch-wide obligations including LSP,
  ratchets, required reviews and the R4 before/after readings.
- Push with `git push origin "HEAD:refs/heads/$roll"`. If another lane wins,
  fetch origin, rebase only your unpublished commits onto `origin/$roll`,
  refresh and repeat affected tests, then retry. Coordinate overlapping
  changes with their owner. Never merge master into the rolling branch.
  No PR workflow is expected here.

## Integrator

Start with two or three independent changes when available. Cut sooner to
unblock work. Isolate representation flips and large cost changes so a failure
has one likely cause. Keep one batch in flight. In a clean checkout, set `roll` and `last` from the table.
Run each step only if the previous one succeeds.

```sh
git fetch origin
cut=$(git rev-parse "origin/$roll")
git merge-base --is-ancestor "$last" "$cut"
git log --reverse --oneline "$last..$cut"
```

Stop on a missing checkpoint, empty range, merge commit or incomplete group.
For a shorter prefix set `cut` to its final SHA and check the range again.
Replay just that range because master squash-merges and loses lane ancestry.

```sh
batch=batch/r4-$cut
git switch -c "$batch" origin/master
git cherry-pick -x "$last..$cut"
git push -u origin "$batch"
```

- Record both rolling SHAs and the batch PR in the table. Open against
  master with `full` and `sweep` together. Verify the full run started.
  Fast alone fails `land-check.vl`. Use CI as proof, with no duplicate
  local suite. Refresh before local probes and cover any required checks
  CI omits once for the group. Include the lane evidence and required
  verdicts in the PR. Report [step 3 deltas](https://github.com/voces/vl/issues/11060#issuecomment-7826899527)
  once per applicable batch.
- If replay conflicts, stop and resolve with the owner. If CI fails, isolate
  the responsible change using the lane tests and commit range. Keep `last`
  fixed. Close a failed cut and recut with a corrective commit or revert on
  the rolling branch, or take a smaller green prefix. Never drop a commit
  and advance past it. Recheck changed resolutions and renew affected reviews.
- Follow [Merging](coordinator.md#merging) on the batch head. Only the
  coordinator merges. After confirmed squash, advance `last` to **cut**,
  even if the rolling tip moved. Record the squash SHA beside it. Resume
  from that pair after interruption, checking the PR before replaying.
- When master has diverged enough to complicate replay, pause writers,
  drain outstanding commits and start a fresh named branch from master.
  Preserve unpublished work by rebasing it onto that new base.
