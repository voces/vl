# Orchestration reset, 2026-12-02

> **History.** The live procedure is [`lane-brief.md`](lane-brief.md) (lanes) and
> [`coordinator.md`](coordinator.md) (the coordinator); this page is kept for its reasoning.

A new coordinator took over at master `cb882e36`. The rulings below are the coordinator's
(2026-12-02), made with the owner's direction to shift weight onto generalization (the #11060
steps) while keeping one channel for perf and compiler issues. The owner may overrule any of them.
Where this page conflicts with `orchestration-reset-2026-11-25.md` or `lane-brief.md`, this page wins.

## Retro, 2026-11-29 to 2026-12-02 (measured from GitHub)

Working:
- 556 PRs merged (150 to 190 a day); median open-to-merge 0.4 h, p90 1.4 h; no revert.
- CI-as-queue with lane self-merge through `land-check.sh` held master green bar two short reds.
- #11060: P1-P5, W1, R1, I1, K1, K2, V1, the generator and L2 S3.4d/e are done.

Not working:
1. **Token spend.** Lanes lived for days on a 1M context. One lane of the 2026-11-25 cycle read
   1.68 B cached tokens for 2 M output tokens (about $413 at list price) and hit the weekly usage
   limit; every lane and the coordinator stopped within the same hour.
2. **Paperwork share.** 92 of 556 merged PRs (17%) were inventory or docs only; 116 rows were
   filed in three days, most of them parked pins.
3. **Point fixes dominate.** About 240 of 556 PRs are titled by one defect id.
4. **Tracking drift.** Landing PRs did not tick #11060's boxes; issues stayed open after the PR
   that addressed them merged.
5. **Orphaned PRs.** Seven PRs were open with no lane when the last coordinator went offline.

## Rulings (coordinator, 2026-12-02)

**O7. Lanes are short-lived.** A lane is one cloud session that owns one #11060 step (or the
issues channel). It ends after its step's box is ticked or after about eight merged PRs, whichever
comes first, by posting a handoff comment on #11060 (what landed, what is open, the next PR) and
stopping. The coordinator starts a fresh session from that comment. No lane carries a context
across days.

**O8. Four lanes at once.** Three generalization lanes and one issues lane (owner direction,
2026-12-02). The issues lane takes perf reports, bugs and diagnostics; new std modules (sockets,
SQLite, compression, hashing, clock, random, the JS loader) wait.

**O9. Generalization over point fixes.** A generalization lane does not take a single-defect fix
unless it is clause 1 (wrong value, trap, invalid module) and blocks its step. A defect the step
will close is cited in the step's PR, not filed as a row of its own.

**O10. No standalone paperwork PRs.** A row, DECISIONS entry or design-note update rides in the
PR whose change it describes. A row is filed only for a defect no open step closes.

**O11. The PR ticks its own box.** A PR that completes a #11060 step comments the tick on #11060
with its evidence. An issues-lane PR says `Fixes #<n>` (or `Part of #<n>` with what remains).

**O12. Token hygiene.** Read `CLAUDE.md`, `lane-brief.md`, this page and your step's design
section; nothing else up front. Run gates in the background and read the summary line, not the
log. Do not paste census tables into the conversation; write them to the scratchpad and quote
the totals.
