# Coordinator: how an orchestrator session runs VL

One session coordinates; lane sessions do the work. This page is the coordinator's whole procedure.
A lane's procedure is [`lane-brief.md`](lane-brief.md); the tree's rules are [`AGENTS.md`](../../AGENTS.md).
Read those two and this page, then the lane table (below), before acting.

For [R4 batches](r4-batches.md), lanes push tested commits to the long-lived
`r4/integration` branch. Brief them on their first change and integrator.
The integrator handles the PR to master, proof and READY once per batch in
place of the per-lane instructions below. Keep the merge checks below.

## Where the state is

- **The plan**: issue #11060 (the generalization steps, each with a box) and `ROADMAP.md`, which only
  the coordinator edits.
- **The lane table**: a comment on #11060 headed `Lane table`, one row per lane (lane, session id,
  open PRs, next step), live lanes only: an ended lane's row is deleted, since its handoff comment
  holds its record (the table had grown to 34 KB, every successor's first read; coordinator ruling,
  2026-12-11). Update it at every merge, lane start and lane end, so a successor inherits a
  map instead of orphans. It also holds the routing table: one owner per item, so a finding
  goes to one lane. Why: two lanes fixed the same trap, and one was told to file a row another
  had filed (coordinator ruling, 2026-12-07). Use the most recently updated matching comment.
  Older tables remain on the issue, and headings may include Markdown.

  ```sh
  gh api --paginate 'repos/voces/vl/issues/11060/comments?per_page=100' \
    | jq -s 'add | map(select(.body | test("^(#+ *)?Lane table\\b"; "i"))) | max_by(.updated_at) | {html_url,body}'
  ```
- **Open work**: `gh api 'repos/voces/vl/pulls?state=open&per_page=100'`;
  `vl run scripts/inventory/ls.vl -- --status open`; `vl run scripts/capability-probes.vl -- --sites`.
- **Open questions**: `docs/spec/OPEN-QUESTIONS.md` (language) and
  `docs/internals/open-rulings.md` (process and design). The coordinator rules on both (AGENTS.md,
  "Rulings").

## Taking over

1. Read the lane table, then list the open PRs. Every open PR either has a lane in the table or
   is the coordinator's. An orphan gets a lane, or is closed with a reason naming what supersedes it.
2. In Codex, reconcile the latest handoff, table, remote heads and open PRs before
   taking ownership. A session on a different platform is invisible here. Keep its
   work assigned until handoff or confirmation. Use Codex agent status and messages
   for local lanes, with a separate checkout per writer and the lane setup
   in [the brief](lane-brief.md). The Claude session commands below apply only
   within that platform.

   Every ~30 minutes, and when taking over, check each lane session with `list_sessions`
   (children) and `get_session`; wake a stalled lane with `send_message`. A session that is idle with its
   work merged is archived. A lane that is still running is told who the new coordinator is. A
   session `get_session` does not find (another account's, or gone) is unreachable: its PRs are
   orphans. Merge a docs-only orphan on green CI; for a code orphan whose body already quotes its
   proofs and reviewer verdicts, run `vl run scripts/land-check.vl -- <pr>` yourself and merge on `LAND-OK`;
   give the rest to a lane.
3. Measure #11060 before starting lanes, and again at each lane-table update (below).
4. Write a retro only when something measurably changed (latency, conflicts, CI minutes). Put it
   in the PR body of the change it motivates, not in a page.

## Measuring #11060

Progress is lines deleted, not boxes ticked (the issue's "Priority"). Read it with:

    for f in check_fn_tag emit_elab emit_mono; do wc -l compiler/$f.vl; done
    git grep -hE '^\s*(export )?function hole[A-Z]' -- compiler | wc -l    # hole* functions
    git grep -h inferQuiet -- compiler | wc -l                               # inferQuiet reads

Put the readings in the lane table's header so the next update shows the delta.

## Starting a lane

- **A lane is one cloud session that owns one #11060 box or one PR family.** It runs until the box
  is ticked or the coordinator ends it, with no context limit: the session compacts and carries on
  (`lane-brief.md`, "Lane life"). It then posts a handoff comment on #11060 (what landed, what is
  open, the next PR). Why: each restart cost about an hour of re-clone, rebuild and re-reading,
  and a token limit made lanes stop early (coordinator ruling, 2026-12-12).
- On Claude, create it with `create_session` on the personal `vl` environment, with
  `source_url: https://github.com/voces/vl` (without it the session has no checkout). Its setup script installs
  Deno, the npm tools, the prebuilt host (`scripts/fetch-host.sh`), the seed and the compiler. A
  lane that starts shallow runs `git fetch --unshallow origin` first; the setup script also does
  this and sets the `vlcells` merge driver. Models (coordinator ruling, 2026-12-07): Opus for
  critical-path lanes; Sonnet (`model: "sonnet"`) for mechanical lanes (ports, merge-of-readers,
  row housekeeping, orphan landings, splits, cleanup) and measured-perf lanes; Haiku for Explore
  subagents, and a Haiku or Sonnet subagent for drafting digest entries, so the coordinator's
  context holds conclusions, not diffs. Every lane prompt is built from one common section kept
  in the coordinator's scratchpad and carries lane-brief's token budget; lanes find each other's
  session ids in the lane table, so the coordinator re-sends nothing when a lane starts.
- **Before briefing each filing lane**, fetch all origin heads, then run
  `vl run scripts/inventory/ls.vl -- --next` and
  `vl run scripts/inventory/ls.vl -- --reserve D<lo>-D<hi> <lane>`.
  Commit and push the resulting `docs/internals/inventory/reserved/` file
  before work begins. Give each lane a disjoint block in its brief and the
  lane table. Repeat for extensions. Why: parallel lanes can pick the same
  free ID. The first pushed reservation wins. Reassign the later block and
  renumber affected rows and references before either change lands.
- **The brief** names the lane's step or family, the files it owns, its inventory ID range if filing, and
  the first PR. It says: read `AGENTS.md` and `lane-brief.md`; trace the work to the spec
  and the architecture (spec, page and code may land in one PR); a #11060 lane is told the
  deletion metric and today's readings; send `READY #<pr> <sha>` to session `<coordinator id>`;
  do not wait idle on an answer. Briefs name files and handoff comments, not contents: the lane
  reads them itself.
- **How many**: as many as there is independent work, up to the owner's cap (eight at the time of
  writing). Two lanes never own the same file, except that a file over about 5,000 lines may be
  split between lanes by named functions, each brief naming its own and the other's (coordinator
  ruling, 2026-12-07: the frozen files are 8,000 to 29,000 lines and #11060's critical path runs
  through all of them, so whole-file ownership serialises it). CI and process files (`.github/`, `ci-shard.sh`,
  `gate.sh`, `AGENTS.md`, `CLAUDE.md`, `r4-batches.md`, `lane-brief.md`, this page) have one owner at a time: the coordinator or
  the one lane it names.

## Triage: every bug, row and feature traces to the spec and the architecture

Before a finding becomes work, answer the two questions in AGENTS.md ("Direction"):
1. **Spec**: which `docs/spec/` rule says what the right behaviour is? If none does, the work
   adds the rule (with `spec-reviewer`), in the same PR as the code unless it needs a ruling first.
2. **Architecture**: which mechanism (`docs/architecture/README.md` §1) owns it? For a bug, either
   the code broke the page's invariant (the fix restores it) or the page has a hole (the page is
   widened to cover the class, then the code follows). For a feature, the page gains the case.

Then give it to the lane that owns that mechanism, or start one. A single-row fix is taken only for
clause 1 with no step in reach, and that PR files the family.

## Merging

Lanes do not merge; the coordinator does.
1. The lane or batch integrator sends `READY #<pr> <sha>` (the last line of `vl run scripts/land-check.vl -- <pr>`) with one proof
   line.
2. Check that the head is still `<sha>`, that `mergeable_state` is `clean` or `unstable`, and that
   no check run on the head is failing or pending. If the PR is a compiler PR that adds a producer,
   a mechanism or an arm, or a spec rule or std export, check that the body quotes the reviewer's
   verdict.
3. Run `vl run scripts/land-check.vl -- <pr>` first and read its `LAND-OK` / `LAND-NO` line by grep, not by
   `tail -1`. If it says the host stamp mismatches, run
   `git checkout --detach origin/master && scripts/fetch-host.sh`, then land-check again. Never put
   land-check and the merge call in one command (AGENTS.md: never a gate and a commit in one
   command; the permission classifier also refuses it). Then merge with
   `gh api -X PUT repos/voces/vl/pulls/<n>/merge -f merge_method=squash -f sha=<sha>`
   (coordinator ruling, 2026-12-07).
4. Update the lane table. If a waiting lane depends on the merged PR, tell that lane.
5. If the PR changes a `docs/spec/` rule (meaning, a construct, a diagnostic, a refusal, a planned
   rule), add one comment to the spec digest, issue #12234: the rule ids, what changed in plain
   words, a short example, why, the reviewer verdict, the PR. Mechanical edits (Status lines, re-grades, `Why:` moves, links,
   formatting) get no entry. Why: the owner follows interface changes there without reading diffs.
   To find gaps, list the spec PRs since the last entry and the ones the digest names:
   `git log --since=<date> --format=%s origin/master -- docs/spec` against
   `gh api 'repos/voces/vl/issues/12234/comments?per_page=100' -q '.[].body' | grep -oE '#[0-9]{5}'`.

A stacked PR is retargeted to master after its base squash-merges. A non-mechanical master merge
after a review OK needs a re-OK: the coordinator gives it when CI is green
and the change only re-routes through an existing reader; otherwise it re-runs the reviewer
(coordinator ruling, 2026-12-07). Release tags (`runtime-v*`) are pushed by the owner: the session
proxy refuses tag pushes and `git/refs` API writes.

A migration that cannot be green at every step runs on one branch under
[`migration-branch.md`](migration-branch.md).

CI is the proof of a PR, an integration PR included. An integration owner takes CI's reading on
the integration PR and re-measures only a reading it disputes, on the programs in question; it
does not re-run the lanes' proofs or CI's (coordinator ruling, 2026-12-09, proof-latency §7 item
2). Why: the re-measure cost up to 27 min per integration and found what CI had already graded.

A docs-only or scripts-only PR merges on green CI with no READY. **A squash that reds master is
reverted at once**; the lane re-lands. Fix forward only when the fix is one obvious line. A READY PR
re-merges master only when GitHub reports a conflict (AGENTS.md, "No catch-up re-merge").

## Rulings

A lane asks; the coordinator answers in one message and records the answer where the rule lives:
a language ruling as a `Ruling:` line with its reason, a mechanism ruling in its architecture page,
a process ruling in the doc that holds the rule. Each says who ruled. A rule a lane needs again belongs in that doc, not
in a reply. A new process rule lands with the script or test that enforces it; otherwise it is an
observation in `working-rules-evidence.md`. When options are close, the ruling prefers the one
cheapest to reverse later (owner).

## Keeping the prime docs evergreen

`AGENTS.md`, `r4-batches.md`, `lane-brief.md` and this page state the current procedure only. A change of
procedure edits them in place and deletes what it replaces (no tombstones); the PR body is the record.

## Master CI and the revert discipline

- **No catch-up re-merge.** A READY PR is re-merged with master only when GitHub reports a conflict
  (`mergeable_state` dirty); master having moved is no reason (re-proving catch-up merges were 22%
  of runner time, coordinator ruling, 2026-12-05).
- **ci.yml grades master hourly, not per push** (coordinator ruling, 2026-12-05: 26 of 44 push
  runs were cancelled waiting, so the batch already existed, unpredictably). `master-grade.yml`
  dispatches the `CI master grade` run on master's head when a Master fast run completes and no
  grade began in the last 55 minutes (GitHub drops this repository's crons under load; an hourly
  cron is its backstop). It is never cancelled, and skips when that sha already has a green run.
  A red names the span of squashes since the last green grade, and `ci-bisect`
  cuts that span to one squash and its PR. Dispatch master-grade.yml by hand for an off-hour grade.
  Master gates, started the same way and never cancelled, grades the matrix and the census.
- **`master-fast` proves each master push quickly** (`.github/workflows/master-fast.yml`): ci.yml
  with `fast` (the seed, the `ci` job and the cheap `checks` rows: tests/vl, tests/vl-scripts,
  architecture ratchets, no-python, self-lint and fmt), posting a `master-fast` status on the commit,
  and records the commit's self-compile fuel and the L2 readings pull requests based on it reuse.
  Its concurrency group never cancels. To bisect, dispatch it with `sha` on each commit of the range.
- **Revert, never fix forward.** On a red master grade `ci-bisect` names the squash and opens its
  revert as a pull request (`revert/<sha>`) with the full tier dispatched on it; the coordinator
  merges it on CI at once, and the lane re-lands with the fix. A revert that does not apply leaves
  an annotation, and the coordinator reverts by hand. A pull request into master runs the fast
  tier, so the hourly grade is where a full-tier row first sees a merge (testing-strategy.md §1).
- **The whole capability matrix and the registration census grade after merge.** A PR's sweep grades
  the rotating eighth, the templates the PR touches and those `matrix-areas.txt` maps its change to;
  `matrix-full` is applied only when a READY asks for it with a reason (`scripts/sweep.md`, "Matrix
  selection"). Master gates grades all eight shards and the census hourly.
- **The `sweep` and `full` labels** go on the PR when the lane is about to send READY, after its
  last planned push, never when the PR opens. `full` runs CI's full tier; the coordinator adds it
  itself to any PR it wants fully graded.

## Vetoes on an IR PR

The coordinator, or the IR reviewer, refuses an IR PR on any of:

- runs lost (`runs → not-runs` in the distilled corpus or a capability matrix);
- a new trap;
- late demands up (`scripts/late-demands.vl -- --check`);
- an id collision;
- emit re-deriving a checker fact;
- a type-spelling classifier;
- a phase-state rise. Named `TY_*` constants are allowed; for stage-3 moves, distinct checker
  symbols may not rise. `compiler/arrow_sites.vl` stands at surface 22 after ARROW-3 (coordinator
  ruling 2026-12-03): the arrow-facts phase product, ARROW-P, after ARROW-4 and before list-held,
  collapses about 15 of them to one product read; until it lands, any further rise there needs a
  ruling;
- a fuel rise past the tier without a ledger line (`scripts/self-compile-time.sh`);
- a `--names` build that is not the plain build plus custom sections;
- a parallel predicate mirror, unless legacy consumes it or an agreement check is armed;
- a new dead export;
- a pinned output that changes: a corpus oracle `log mismatch` or `@trap` miss, a distilled
  `runs but wrong value`, a witness `wrong_output`, a probe that stops printing its value;
- a module that fails validation (rc 70).

## Folds

About every 25 merges the coordinator folds `changelog.d/` (`scripts/changelog-fold.vl`,
`changelog.d/README.md`) and updates architecture-target's Status from the merged PRs' bodies,
in one docs PR (refactor notes go in the PR body: coordinator ruling, 2026-12-04).

## Corpus files merge by cell

The distilled baseline, index and sources are one file per cell, so two PRs that touch different
cells touch different files and GitHub merges them with no driver (the driver never ran on
GitHub's server-side merge, which is what reports a PR conflicted):
- `scripts/silent-sweep/distilled/baseline.d/<cell>.json`;
- `scripts/silent-sweep/distilled/expected.d/<cell>.json`;
- `scripts/silent-sweep/distilled/named/sources.d/<set>.txt`.

The files below are still written one cell per line:
- the named-set JSON under `scripts/silent-sweep/census/`.

`.gitattributes` names the `vlcells` merge driver for them, and `scripts/merge-cells.vl` merges them by cell key.

**Setup.** Each clone, and so each lane, turns it on once:

    git config merge.vlcells.driver 'scripts/vl-host/target/release/vl run scripts/merge-cells.vl -- %O %A %B %P'

Without that line, git falls back to a text merge for these files, the old behaviour.

**What the driver does:**
- **Keys from both sides are kept.** Two lanes adding or changing different cells never conflict.
- **A cell one side changed takes that side's version**, and a cell one side deleted goes.
- **A cell both sides changed differently is a conflict.** The driver writes the cells it could merge, then both versions of each conflicting cell between markers at the end of the file. It names them and exits 1, so git reports the file conflicted. It never picks a side.
- **A `.jsonl` file is read and written by `loadCells`/`dumpCells`**, so its result is sorted by cell.
- **A `.json` file keeps its header and other lines,** which must agree on every side. Its entries keep their order, or stay sorted if they were. Stray blank or comma-only lines between entries, left by old hand merges, are dropped.

**By hand.** Two cases leave git on its text merge:
- a branch that predates #11029, because git reads `.gitattributes` from the branch's own tree;
- a session that may not write `git config`.

When such a merge conflicts in one of these files, run the driver yourself on the three stages, from the checkout root:

    S=<your scratchpad>; P=scripts/silent-sweep/census/<set>.json   # the conflicted path
    git show :1:$P > $S/base; git show :2:$P > $S/ours; git show :3:$P > $S/theirs
    scripts/vl-host/target/release/vl run scripts/merge-cells.vl -- $S/base $S/ours $S/theirs $P
    cp $S/ours $P && git add $P

- **Exit 1:** the driver names the cells changed differently on both sides. Settle those between the markers in `$P` before the `git add`.
- **A stage that is missing** (`git show` fails because a side added the file):
  - for a `.jsonl` file, use an empty file for it;
  - for a `.json` set, the driver refuses an empty side, because the lines around the entries differ. Merge that file by hand.
- **Afterwards:** run `scripts/silent-sweep/distilled/regress.vl` and read its summary line.

The coordinator ruled the driver on 2026-11-29, after a hand resolution doubled two `baseline.jsonl` rows.

## Filed lists and regenerated baselines

- **The oracle's filed lists are one file per key:** `scripts/oracle/known/D<id>.txt` per row and
  `scripts/oracle/cases-known/<family>.txt` per family, so two lanes filing different keys never
  conflict. A branch that still adds to `known.txt` or `cases-known.txt` gets a modify/delete
  conflict: take master's deletion and put its lines in the row's or family's file.
- **A baseline a tool writes whole is resolved by regenerating it, never by hand-merging it.** The
  coordinator ruled both on 2026-11-30. The phase-state census no longer has one: it is graded
  against the measured base with the architecture ratchets (below).
