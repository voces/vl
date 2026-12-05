# Coordinator: how an orchestrator session runs VL

One session coordinates; lane sessions do the work. This page is the coordinator's whole procedure.
A lane's procedure is [`lane-brief.md`](lane-brief.md); the tree's rules are [`CLAUDE.md`](../../CLAUDE.md).
Read those two and this page, then the lane table (below), before acting.

## Where the state is

- **The plan**: issue #11060 (the generalization steps, each with a box) and `ROADMAP.md`, which only
  the coordinator edits.
- **The lane table**: a comment on #11060 headed `Lane table`, one row per lane (lane, session id,
  open PRs, next step). Update it at every merge, lane start and lane end, so a successor inherits a
  map instead of orphans. Find it with
  `gh api 'repos/voces/vl/issues/11060/comments?per_page=100&page=N' -q '.[] | select(.body | startswith("Lane table")) | .id'`.
- **Open work**: `gh api 'repos/voces/vl/pulls?state=open&per_page=100'`;
  `vl run scripts/inventory/ls.vl -- --status open`; `vl run scripts/capability-probes.vl -- --sites`.
- **Open questions**: `docs/spec/OPEN-QUESTIONS.md` (language) and
  `docs/internals/open-rulings.md` (process and design). The coordinator rules on both (CLAUDE.md,
  "Rulings").

## Taking over

1. Read the lane table, then list the open PRs. Every open PR either has a lane in the table or
   is the coordinator's. An orphan gets a lane, or is closed with a reason naming what supersedes it.
2. Check each lane session with `list_sessions` and `get_session`. A session that is idle with its
   work merged is archived. A lane that is still running is told who the new coordinator is.
3. Write a retro only when something measurably changed (latency, conflicts, CI minutes). Put it
   in the PR body of the change it motivates, not in a page.

## Starting a lane

- **A lane is one cloud session that owns one step or one PR family, and is short.** It ends after
  its step's box is ticked or after about eight merged PRs, with a handoff comment on #11060 (what
  landed, what is open, the next PR). No lane carries context across days.
- Create it with `create_session` on the personal `vl` environment, with
  `source_url: https://github.com/voces/vl` (without it the session has no checkout). Its setup script installs
  Deno, the npm tools, the prebuilt host (`scripts/fetch-host.sh`), the seed and the compiler. A
  lane that starts shallow runs `git fetch --unshallow origin` first. Use Sonnet for mechanical
  lanes (cleanup, test dedup, splits) and the default model for compiler and design lanes.
- **The brief** names the lane's step or family, the files it owns, its inventory id range, and
  the first PR. It says: read `CLAUDE.md` and `lane-brief.md`; follow spec, then architecture,
  then code; send `READY #<pr> <sha>` to session `<coordinator id>`. Briefs name files, not
  contents: the lane reads them itself.
- **How many**: as many as there is independent work, up to the owner's cap (eight at the time of
  writing). Two lanes never own the same file. CI and process files (`.github/`, `ci-shard.sh`,
  `gate.sh`, `CLAUDE.md`, `lane-brief.md`, this page) have one owner at a time: the coordinator or
  the one lane it names.

## Triage: every bug, row and feature goes spec, then architecture, then code

Before a finding becomes work, answer the two questions in CLAUDE.md ("Direction"):
1. **Spec**: which `docs/spec/` rule says what the right behaviour is? If none does, the first PR
   adds the rule (with `spec-reviewer`).
2. **Architecture**: which mechanism (`docs/architecture/README.md` §1) owns it? For a bug, either
   the code broke the page's invariant (the fix restores it) or the page has a hole (the page is
   widened to cover the class, then the code follows). For a feature, the page gains the case.

Then give it to the lane that owns that mechanism, or start one. A single-row fix is taken only for
clause 1 with no step in reach, and that PR files the family.

## Merging

Lanes do not merge; the coordinator does.
1. A lane sends `READY #<pr> <sha>` (the last line of `scripts/land-check.sh <pr>`) with one proof
   line.
2. Check that the head is still `<sha>`, that `mergeable_state` is `clean` or `unstable`, and that
   no check run on the head is failing or pending. If the PR is a compiler PR that adds a producer,
   a mechanism or an arm, or a spec rule or std export, check that the body quotes the reviewer's
   verdict.
3. Merge with
   `gh api -X PUT repos/voces/vl/pulls/<n>/merge -f merge_method=squash -f sha=<sha>`.
4. Update the lane table. If a waiting lane depends on the merged PR, tell that lane.

A docs-only or scripts-only PR merges on green CI with no READY. **A master push that goes red is
reverted at once**; the lane re-lands. Fix forward only when the fix is one obvious line. A READY PR
re-merges master only when GitHub reports a conflict (CLAUDE.md, "No catch-up re-merge").

## Rulings

A lane asks; the coordinator answers in one message and records the answer where the rule lives:
a language ruling as a `Ruling:` line with its reason, a mechanism ruling in its architecture page,
a process ruling in the doc that holds the rule. Each says who ruled. A rule a lane needs again belongs in that doc, not
in a reply. A new process rule lands with the script or test that enforces it; otherwise it is an
observation in `working-rules-evidence.md`. When options are close, the ruling prefers the one
cheapest to reverse later (owner).

## Keeping the prime docs evergreen

`CLAUDE.md`, `AGENTS.md`, `lane-brief.md` and this page state the current procedure only. A change of
procedure edits them in place and deletes what it replaces (no tombstones); the PR body is the record.
