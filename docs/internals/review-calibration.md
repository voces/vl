# Review calibration

The `architecture-reviewer` agent's measurement record (the rule is in
[`docs/architecture/README.md`](../architecture/README.md) §7): the baseline the review rule is
measured against. The rows a prediction anticipated are found with
`vl run scripts/inventory/ls.vl -- --mechanism <id>`.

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

The window: the first ten compiler PRs opened after the reviewer became required and since
merged, leaving out comment-only and hotfix PRs (coordinator ruling). Each was reviewed blind
against `docs/architecture/` as it stood at its merge commit. The last column is what the PR
body carried about the reviewer.

| PR | Mechanism | Adds an arm, whitelist or producer | Verdict | PR body |
|---|---|---|---|---|
| #11895 | built-ty | yes: a syntactic literal test beside the freshness producer, and a delivery producer beside the old adoptions | PER-ROW | none |
| #11896 | op-admission | no: `admits` replaces the kind tables | WITH NOTED DEVIATIONS | verdict quoted; agreed |
| #11901 | fnrep | yes: a second "this field can hold a function" predicate beside the walk's | PER-ROW | none |
| #11905 | value-join | no: reports from the existing pin walk | WITH NOTED DEVIATIONS | none |
| #11926 | hole-infer | yes: a third index op, and key fit left to the instance re-check | PER-ROW | none |
| #11927 | std-resolve | no: generated rows removed | WITH NOTED DEVIATIONS | none |
| #11929 | place-solve | yes: a late-read signature arm keyed on one lambda spelling | PER-ROW | none |
| #11935 | rep | no: five copies merged into one predicate | WITH NOTED DEVIATIONS | none |
| #11940 | union-arms | no: two identical matches merged | WITH NOTED DEVIATIONS | not-required line; agreed |
| #11943 | ir-closed | no: a reader moved onto the rep producer | WITH NOTED DEVIATIONS | verdict quoted; agreed |

**After the rule: 4 of 10 add an arm, a whitelist or a producer, against 8 of 10 before.**

- **Compliance:** 3 of the 10 bodies carry the review. All 3 add nothing. The 4 that add
  something are among the 7 that did not run it. The window closed before the rule was
  enforced at merge, so the next window measures the enforced rule.
- **Caveat:** ten PRs a side is a small sample. The windows also differ in mix: the baseline
  was mostly fix PRs, while this window holds more merges and staged migrations.
