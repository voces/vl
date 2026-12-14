# Migration branches: when a change cannot be green at every step

Most work lands as small PRs on a green master. A migration that deletes a mechanism and
replaces it (for example #11060's late storage decision) has intermediate states that cannot all be
green, so it runs on one long-lived branch under the rules below (coordinator ruling,
2026-12-14, with the owner's leave to break things on a branch, 2026-12-12). Its worked example is
#12789.

Why: on #12789 the branch was allowed to go red without anyone measuring what was red. Pushes every
few minutes cancelled each CI run, so 107 test losses piled up unseen while the record listed about
20. A loss is cheapest to fix on the day its commit lands.

## Starting one

- The coordinator opens the branch from master and a draft PR into master, and is the only one who
  merges into the branch. The architecture-reviewer reviews the design once, before building
  starts, not per step.
- The PR body states the time-box: the date by which the branch must be in its converge phase.

## Build phase: red is allowed, and measured

- Steps need no green CI, no READY, no per-step review, and no inventory or landing-doc paperwork.
- A step that deletes something says, in its commit or PR body, what it expects to break. Anything
  else that goes red is an accident, fixed before the next step lands.
- Changes reach the branch through lane PRs into it (or batched coordinator merges), never through
  pushes every few minutes, so CI finishes a reading after each merge.
- The red set lives on one board: a single comment on the branch PR, one row per red test with an
  owning lane, edited in place. Lanes post no per-PR handoffs; a lane comments once, when it ends.

## Converge phase: the red set only shrinks

- It starts at the time-box, or earlier when the coordinator calls it. New box work and new
  mechanisms freeze.
- A lane PR merges only when its CI failure set is a strict subset of the branch's latest reading.
- A moved diagnostic may be re-graded on the coordinator's ruling, recorded in the lane PR body. A
  lost run is never re-graded.

## Landing, once

The branch lands when its PR meets master's bar: the full CI gate is green; no explicit test that
passes on master fails on the branch (an inventory row no test pins may stay lost, re-graded),
except a loud refusal whose fix is a named later step of the same migration and costs more than
about two hours, which is re-pinned to its refusal citing a row parked against that step, listed in
the PR body, and the step follows at once; there are no clause-1 witnesses; rep-fuzz is exact; and
the architecture-reviewer's verdict on the whole diff (and the spec-reviewer's, for spec changes) is
quoted in the PR body. Master merges into the branch whenever GitHub reports a conflict, and once
before landing.

Why (coordinator ruling, 2026-12-14): a refusal is not a wrong value, and holding a migration for
work its own next step closes by construction delays every gain it carries; the re-pin keeps the gap
visible, and a wrong value or a hang still blocks.
