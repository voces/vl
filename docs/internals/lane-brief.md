# Lane brief: what a lane session reads and does

This is the whole procedure for a lane. Read `AGENTS.md` once for the tree's rules, then this page
and your brief's step; nothing else up front. The coordinator's side is
[`coordinator.md`](coordinator.md).

If assigned to [R4 batches](r4-batches.md), run the focused tests there and
push to the long-lived `r4/integration` branch. The integrator handles the PR
to master and READY for the batch. Skip Before READY and Landing.
Claude session, model and notification
commands apply only on Claude. On Codex use the available agent messages and
GitHub checks.

## Lane life

- A lane is one cloud session that owns one #11060 step or one PR family. It keeps taking the
  next PR until its box is ticked; it has no context limit to stop at, because the session
  compacts its own context and carries on. When the box is ticked, or the coordinator ends the
  lane, it posts a handoff comment on #11060 (what landed, what is open, the next PR), sends
  `DONE` and stops. A merged PR, a parked attempt or a large context is not a reason to stop. Why:
  each restart cost a fresh clone, a rebuild, the same code re-read and the probes rebuilt, about an
  hour a time, and lanes stopped at 460k to 550k under a token limit (coordinator ruling,
  2026-12-12).
- Before a compaction can lose it, keep what the next hour needs in the scratchpad (probes, the
  branch, the open question). The record of a landed PR is its body; the lane posts one hand-off
  comment on #11060, of at most 15 lines, only when its brief ends.
- To learn an inferred type, run `vl type <file> <name>` (or `--at L:C`, `--json`) instead of
  writing a probe program; it prints what hover prints. Why: a probe costs a compile and a read
  per question, and `vl type` answers from the check (coordinator ruling, 2026-12-15).
- To read a declaration or find its callers, run `scripts/fn.vl` (`--sig`, `--calls`, `--list`)
  instead of `grep -A` and `sed -n`; AGENTS.md "Reading the tree" (coordinator ruling, 2026-12-17).
- Never end a turn while work remains. When blocked on a tool, a permission or the coordinator,
  call `send_later` to wake in about 10 minutes and proceed on the option cheapest to reverse
  (coordinator ruling, 2026-12-07).
- Work traces to the spec and the architecture (AGENTS.md, "Direction"); one PR may carry the
  rule, the page and the code. Every PR body says `Spec:` and `Architecture:`.
- Generalize: take a single-defect fix only when it is clause 1 and blocks your step. A defect your
  step closes is cited in the step's PR, not filed as a row.
- No standalone paperwork PRs: a row or page update rides in the PR whose
  change it describes. A row is filed only for a defect no open step closes.
- A PR that completes a #11060 step comments the tick on #11060 with its evidence.
- **Token budget** (coordinator ruling, 2026-12-17). Why: the lanes and coordinator of 12-16
  stopped at the account's token limit, and a measured lane spent about 94% of its tokens
  re-reading its own context (383k a turn on average), not on tool output.
  - Use `fn.vl` for a declaration and `vl type` for an inferred type. Save the
    symbol and the conclusion. Reopen the source only when the question or revision changes.
  - Keep the active handoff to the base SHA, owned symbols, next change, witness
    command and result, and any blocker. Link the diff and logs. On a change of
    family, start from that summary so unrelated investigations leave context.
  - A command that can print more than ~40 lines writes to a scratchpad file; read its exit code
    and summary line (gates, ready-check, preflight, refresh, regress, git diff and log).
  - No sleep loops on CI: `subscribe_pr_activity` delivers the results.
  - Subagents: Haiku to locate code, Sonnet to draft text; each returns a conclusion of at most
    20 lines. Edit with the Edit tool, not scripts that repeat the old and new text.
  - A PR body is at most ~25 lines (change, `Spec:`, `Architecture:`, `Family:`, +A/-D, the
    proof line, each required verdict in at most 3 lines); a READY is its line plus one proof
    line; a question to the coordinator is at most 5 lines and carries the proposed answer.

## Setup (a fresh cloud session, from the checkout root)

In a fresh main clone use Node 24, npm, Deno 2, Git, gh, jq and stable Rust
(for the host build fallback). A shallow single-branch clone needs the other
heads for inventory reservations and history for rulings.

```sh
git remote set-branches origin '*'
if [ "$(git rev-parse --is-shallow-repository)" = true ]; then
  git fetch --unshallow origin
else
  git fetch origin
fi
npm ci
scripts/fetch-host.sh
export PATH="$PWD/scripts/vl-host/target/release:$PWD/node_modules/.bin:$PATH"
scripts/refresh-compiler.sh
scripts/agent-setup.sh --host-check
git config merge.vlcells.driver 'scripts/vl-host/target/release/vl run scripts/merge-cells.vl -- %O %A %B %P'
npm run lsp:build
vl run -e 'print(6 * 7)'  # expect 42
```

In a linked worktree run `scripts/agent-setup.sh` instead, then set PATH as
above from that root and export `VL_STD="$PWD/std"` for native probes.
The coordinator provisions the main checkout first so the shared target exists.

Re-run `scripts/refresh-compiler.sh --quick` (the edit loop warms only the engine tag it uses) after every `compiler/*.vl` edit, and before grading
inventory rows or running `check-filed-witnesses.vl`: a stale seed grades hundreds of rows MOVED
falsely (271 observed). In a new worktree, symlink the main checkout's `node_modules`, or the
bookkeeping preflight's repo-meta row fails rc=127 (coordinator ruling, 2026-12-07).

## Ownership

- You own the classes, files or PRs your brief names, and nothing else. If you need to touch a
  file another lane owns (the routing table in the #11060 `Lane table` comment), message that lane
  first, naming the functions you will touch, then proceed (coordinator ruling, 2026-12-07).
- Hold at most three open PRs. Batch a whole class family per PR, with one mechanism per
  commit.
- Before starting filing work, confirm the coordinator pushed your brief's
  disjoint inventory ID block under `docs/internals/inventory/reserved/`.
  Use only that block. The first pushed reservation wins. Report overlaps and
  request a new block if yours is missing, contested or exhausted.

## What not to spend on

- Do not re-run proof that CI runs on your PR. `scripts/ci-proof.vl rows` lists the gate rows CI
  covers. In particular, no local byte A/B over the corpus: each program's pinned output, graded
  by the corpus oracle, the distilled corpus, the filed witnesses and the probes, is that proof. A local
  A/B is for a reading you dispute, run on the programs in question only. A case you add that
  prints carries `@run` with its `@log` lines; `@log` alone is never read.

## Standing rulings (do not ask; apply)

Ask the coordinator only when your change
touches another lane's files, changes a shared plan's output across many programs, or fits none
of these.

- **Shared plans are fair game.** The checker, mono, layout families, `letCellKind`, shared tails
  and reservation scans; fix them at the root.
- **A clause-1 find jumps your queue.** A program `vl check` accepts that traps, prints a wrong
  value or builds invalid wasm goes ahead of coverage work. Tell the coordinator in one line.
- **Measure the population before changing a rep or type derivation.** Count it over the census
  and self, report the count, then build. A self hit is reported at once.
- **Never fix an old path a step deletes** (owner, 2026-12-11). Find where a failure sits first. If it
  sits in a path a #11060 step deletes (the frozen files' fallback arms, the late decision, mono's
  clone, the Bundle deciders, the `hole*` judges), park the row with its `Family:` line against
  that step and move on. Why: the new path exists because fixing the old one error by error never
  converged.
- **An explicit test a deletion breaks** moves onto the new path in the same PR. Only when that is a
  lot of effort and the breakage is minor (a loud refusal, never a wrong value) may it break
  temporarily: re-grade it, name the step that restores it in the case and in the PR body, and
  tell that step's lane (owner, 2026-12-11).
- **No special-case closes.** A fold or guard that makes one spelling run while its neighbours keep
  refusing is not a fix. Park the general gap with its spellings in one row.
- **One owner per mechanism.** If your ablation shows your class shares a guard or lowering limit
  with another lane's class, say so; the coordinator gives the whole family to one lane.

## What to work on

Your brief names the step or family. Grade it on the instruments (AGENTS.md, "The goal is `runs`"):
`scripts/capability-probes.vl`, `regress.vl`, and the open rows the step closes
(`scripts/inventory/ls.vl -- --status open`).

## Before READY

CI is the single proof (coordinator ruling, 2026-12-09, proof-latency §7 items 1 and 3). On the
head you will send, run once:

```
vl run scripts/ready-check.vl [-- --sweep <program>...]
```

`scripts/ready-check.sh` remains until the switch is proven; it runs the same steps.

It refuses a dirty tree and runs the preflight, about 9 min on 4 cores, each step read by its exit
code: `refresh-compiler.sh`, the corpus oracle, `regress.vl` against the committed baseline, the
filed witnesses `--strict` over both inventories, and the bookkeeping preflight. With `--sweep` it
also checks the armed position sweep. It notes whether `changelog.d/<branch>.md` exists (optional)
and ends with a block to paste into the READY.

Do not run what CI runs: no base arms, no local `gate.sh --fast`, no local native-align or fuel
reading. A reading you dispute is the exception; re-measure it on the programs in question only.
Why: about 75 of a change's 106 min were the same proof run again (proof-latency §7).

After every fix commit, and after a mechanical master merge (lists, imports), run only the
bookkeeping preflight, `vl run scripts/bookkeeping-preflight.vl` (about 2.5 min): lint-self and
fmt, the arch ratchets (a rise prints its ledger line), dead-export, repo-meta, new cases' lints,
the probe-map-class test, the emitter-state audit, and every suite whose header says
`// Preflight: yes`. Those rows cost a CI round most often. A `tests/vl-scripts/*.test.vl` or
`tests/node/*.ts` suite takes the tag when it reads only docs, bookkeeping and source (no corpus
walk, no compiler build) and costs under about 3 CPU-s; tagging it is the whole change
(`scripts/lib/preflight-suites.vl`).

ready-check does not cover these:

1. If you add or widen a claim: commit the armed position sweep under `tests/cases/` and pass
   its programs to `--sweep`.
2. For a holdout PR: the holdout lines it deletes, each one's program now running.
3. A PR that touches `std/*.vl` exports: the `std-api-reviewer` agent's verdict (ready-check names
   the need). A PR that adds a producer, a mechanism or an arm: the `architecture-reviewer`'s,
   run before you build, because a PER-ROW verdict forces a redesign (coordinator ruling,
   2026-12-07).
4. A refactor note and a `changelog.d/` entry are optional; a refactor note goes in the PR body.
   Never edit `CHANGELOG.md` or `ROADMAP.md`. A design ruling's reason goes in the spec rule or
   architecture page it justifies (AGENTS.md, top).

## Landing

- Open the PR ready for review and call `subscribe_pr_activity` on it. Each push runs CI's fast
  tier. When you are about to send READY, after your last planned push, add the `full` label (with
  `sweep`): that run is the full tier, the one an integration branch grades its lanes by, and
  land-check needs it green (coordinator ruling, 2026-12-15).
- When CI is green and your proof is done, run `vl run scripts/land-check.vl -- <pr>`. It checks
  that every CI run on the head is green, that GitHub reports the PR mergeable, and that master
  plus the PR typechecks. On `LAND-OK <sha>` its last line is `READY #<pr> <sha>`: send that line to the
  coordinator with one proof line (and your class delta). Lanes do not merge.
- The coordinator [checks and squash-merges](coordinator.md#merging) that exact head. It watches
  master and reverts a red master push at once; the lane then re-lands.
- No push to a PR after READY unless the coordinator asks: a push moves the head and voids the
  land-check (merge 409). Prefer unstacked PRs; the coordinator retargets a stacked PR to master
  after its base squash-merges (coordinator ruling, 2026-12-07).
- Say in the READY when the PR changes a shared plan's output across many programs, a gate
  baseline, a ratchet, or what a workflow gates.
- A branch cut before land-check existed runs master's copy, `f` a scratch `.vl` path:
  `git show origin/master:scripts/land-check.vl > "$f" && vl run "$f" -- <pr>`. In a worktree
  with no host binary or seed, it takes the main checkout's.
- On `LAND-RETRY`, run it again: the host or seed it copied was rebuilt while it checked.
- On `LAND-NO: conflicts with master`, merge `origin/master` in (merge, not rebase), run the
  bookkeeping preflight, push, and run land-check again.
- After a merge, start your next item. When your brief is done, send `DONE` with what landed, what
  is open, and the census delta.
