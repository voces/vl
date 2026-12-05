# Review calibration

Parent: [README.md](README.md). This is the `architecture-reviewer` agent's measurement record,
not a mechanism page. It is the one file here that holds counts and PR numbers, because its job
is to be the baseline the review rule is measured against. It names no inventory rows; the
rows a prediction anticipated are found with `vl run scripts/inventory/ls.vl -- --mechanism <id>`.

## The measurement

Take the most recent compiler PRs that merged before the rule. Review each blind with
`.claude/agents/architecture-reviewer.md`, and record two things:

- the verdict;
- whether the diff **adds** an arm, a whitelist entry, or a producer of a fact that already had
  one (rubric items 2 and 4).

The rule is working if that per-row share falls on the next window of PRs after it lands. Re-run
on the next ten compiler PRs merged after the reviewer became required, and compare.

## Baseline: before the rule

| PR | Mechanism | Adds an arm, whitelist or producer | Verdict under the calibrated rule |
|---|---|---|---|
| #11764 | list-elem-fact | yes: a second producer, a kind whitelist | PER-ROW |
| #11778 | list-elem-fact | yes: a third producer, a read whitelist | PER-ROW |
| #11779 | eq-plan | yes: a third decider, a position arm | PER-ROW |
| #11780 | hole-infer | yes: a reader that decides, a per-position judge | PER-ROW |
| #11784 | list-elem-fact | yes: a checker walk beside the emitter proof | PER-ROW |
| #11786 | fnrep | yes: a guard reading three sources | PER-ROW |
| #11789 | list-elem-fact | yes: a lowering that re-asks the rung | PER-ROW |
| #11795 | fnrep | yes: fallback chains, a spelling classifier | PER-ROW |
| #11804 | ir-closed (TOTAL) | no: moves readers onto one producer | WITH NOTED DEVIATIONS |
| #11832 | ir-closed (TOTAL) | no: moves readers onto one producer | WITH NOTED DEVIATIONS |

**Baseline: 8 of 10 add an arm, a whitelist or a producer.** Before calibration the verdict rule
returned PER-ROW for all ten and did not discriminate. Grading only what the diff adds (item 2)
and letting staged deletions land WITH NOTED DEVIATIONS gives the split above.

## How well the PREDICTION line anticipated later rows

The PREDICTION line was the most predictive part of each review. Here is the share of the
rows filed later against each mechanism that a prediction named:

| Mechanism | Anticipated |
|---|---|
| list-elem-fact | about 7 of 12 |
| eq-plan | 2 to 3 of 5 |
| fnrep | 3 of 6 |
| ir-closed | 1 of 1, partly |
| hole-infer | 0 to 1 of 5 |

Predictions for hole-infer missed. The rows it missed were not neighbours of the patched
spelling. They fell in three families:

- **F1c**: an uncalled, or escaping, hole-typed lambda whose function type no reader can close
  (the stub gate cannot name it; a maker lambda typed through a captured hole);
- **F2**: a trap in a template-versus-instance walk over hole literals;
- **F8**: a hole demand recorded at the wrong type, or pinned by a literal key (a hole index read as
  `i32`; a literal key pinning a `{[string]:_}` demand).

The rubric's PREDICTION instructions name these shapes for hole-infer reviews.

## After the rule

Not yet measured. Fill in the same table for the next ten compiler PRs, and add the per-row
share beside the baseline.
