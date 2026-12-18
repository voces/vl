# AGENTS.md — VL working rules

VL is a scripting-feel language with types **hidden by aggressive inference**, structural,
fully type-safe, compiling to **WebAssembly (WasmGC)**. Claude imports this file too. Edit shared rules here.

One [coordinator](docs/internals/coordinator.md) assigns work and merges.
Read the [lane brief](docs/internals/lane-brief.md) for setup and lane procedure.
For #11060 R4 work **assigned to the rolling branch**, follow
[R4 batches](docs/internals/r4-batches.md) in place of per-lane preflight, PR, CI,
READY and landing instructions below and in the brief. For other work, branch from
master, open a PR for pushed work and [watch it](docs/internals/agent-pr-watch.md) until merged or closed.

Read the [development reference](docs/internals/rules-quickstart.md) for
the layout, commands, JS host constraints and test directives as needed.
After compiler changes rebuild the LSP with `npm run lsp:build` (once per R4 batch).
Keep TypeScript leaves used by the browser free of side effects and Node APIs.

## Working rules

The measurements and incidents behind each rule are in
[`docs/internals/working-rules-evidence.md`](docs/internals/working-rules-evidence.md), under the
same headings. Subsystem detail lives in `docs/internals/`; `ROADMAP.md` owns the forward plan,
`CHANGELOG.md` the shipped work.

**A rule's reason lives with the rule** (owner): a language rule's as its `Why:` line in
`docs/spec/`, a mechanism's in its `docs/architecture/` page, a process rule's in its doc's `Why:`.
**Docs carry no tombstones** (owner): a superseded rule, section or page is deleted, not marked "history",
"superseded" or "retired"; the PR body says what replaced it, and git keeps the rest.

A refactor note and a `changelog.d/<branch>.md` entry are **optional**, because docs and comments
are the coordinator's (owner) and no PR has to write prose; a refactor note goes in the PR body.
**A PR never edits `CHANGELOG.md` or `ROADMAP.md`**: it adds `changelog.d/<branch>.md`, which the
coordinator folds (`scripts/changelog-fold.vl`); only the coordinator edits `ROADMAP.md`.

**Read on trigger.** These files are binding rules too, kept out of this one so that not every lane
loads them (coordinator process ruling, 2026-12-04):

* before grading, grouping or counting corpus cells, filing or closing a silent family, or narrowing
  a refusal: [`docs/internals/rules-census.md`](docs/internals/rules-census.md);
* when a ratchet reds, before writing any baseline, or before bisecting a cost or fuel rise:
  [`docs/internals/rules-ratchets.md`](docs/internals/rules-ratchets.md);
* before building `scripts/vl-host`: [`docs/internals/rules-host.md`](docs/internals/rules-host.md);
* before instrumenting the compiler, writing an emit probe, or reading wasm:
  [`docs/internals/rules-debugging.md`](docs/internals/rules-debugging.md).

## Direction

* (coordinator ruling, 2026-12-04, from the owner's stated goals) The goals are soundness by
  construction, a performant compiler and generated code, quality inference, and high velocity.
  (1) **Families, not rows**: a compiler PR names the family it makes correct by construction and
  the one mechanism; rows are acceptance sets; a single-row fix only for clause 1 with no step in
  reach, and that PR files the family. (2) **Generalise first**: no per-spelling arms, no parallel
  rewrite of a pass. (3) **Lines are a signal, not a gate**: report +A/-D and what is superseded.
  (4) **Perf is a goal**, general and measured. (5) **Velocity**: no new gate.
* **`architecture-reviewer` is required** (coordinator ruling, 2026-12-05) on every new or changed
  page under `docs/architecture/proposals/`, and on every compiler PR that ADDS a producer, a
  mechanism or an arm; quote its verdict in the PR body. Not required for deletion-only or
  merge-of-arms PRs, docs or scripts. A PER-ROW verdict does not block: it needs the coordinator's
  ruling, with the reviewer's "smallest change" quoted. Why: soundness by construction; the check
  costs an agent run, not CI time, and scoping it to additions keeps deletions fast.
* **Every behaviour change traces to the spec and the architecture** (owner's process): a bug fix,
  a new row, a feature, a construct, a std export. The code answers to the page and the page to
  the spec; one PR may carry all three (owner, 2026-12-06). (1) **Spec**: the `docs/spec/` rule
  that says what the behaviour is; if a plain reading of one already decides it, cite it and add
  nothing; if none does, the change adds it (spec-reviewer applies). (2)
  **Architecture**: the mechanism that owns it (`docs/architecture/README.md` §1). For a bug, the
  code broke the page's invariant, or the page has a hole. Most bugs are the first: the PR cites
  the invariant and leaves the page alone, because a page states invariants a plain reading
  already covers, not each case found (owner, 2026-12-06). Only a real hole, or a feature the
  page does not cover, widens it to the class. (3)
  **Code** follows the page. The PR body says `Spec:` and `Architecture:`. A bug or feature
  request found outside your lane goes to the coordinator with (1) and (2) answered.

* **All code that can be VL is VL** (owner). A new script, test, harness or tool is a `.vl` file;
  TypeScript or another language only where VL cannot run (the wasm host glue: `scripts/vl-host`,
  the LSP and playground hosts and their `.ts` leaves) or for the independent oracle, and the PR
  says which. Porting an existing `.ts` to VL is always in scope.

## Rulings — nothing waits on the owner

* **The coordinator rules** on every process and design question: gates, baselines, open
  questions, `open-rulings.md` entries. A doc that says something waits on the owner means it
  waits on the coordinator. Record a ruling where the rule lives (above), with the reasoning and **who ruled**.
* **Never record a ruling as the owner's** (or "under the owner's delegation") unless the owner
  made it. The owner may overrule any ruling.

## `std:*` changes get a second pass — required

* **Any change that adds or alters an export in `std/*.vl` MUST be reviewed by the
  `std-api-reviewer` agent before it merges.** Rubric: `docs/internals/std-api-review.md`. Not
  required for a change to a std function BODY that alters no signature, name or documented behaviour.
* The review is critical of ambient state, order dependence, boolean parameters, silent loss,
  over-promising names, second error channels, duplication and speculation. None is forbidden; a
  deviation must be *chosen* and *justified in the module header*.
* **A std COMMENT is API surface for a VL consumer.** Header ≤ **10 lines** (what the module is for,
  how to import it, what it deliberately does not do). Every `export` gets **1 to 4 lines** directly
  above it (what it does, its arguments, its return, the edge case a caller must know); a private
  helper 0 or 1. Compiler facts (defect id, PR number, date, mechanism, history) go to
  `docs/internals/std-notes.d/<module>.md`, and **std does not link there**. `std-comment-audience`
  (`compiler/lint.vl`) enforces the mechanical half with **no baseline** — it stays at zero; the rest
  is `std-api-review.md` §4.

Why: [evidence](docs/internals/working-rules-evidence.md#std-review).

## std and the compiler are idiomatic VL — no performance workarounds (owner, 2026-12-17)

* `std/*.vl` and `compiler/*.vl` are written as a VL user would write them: templates,
  interpolation, `std:fmt`, ordinary imports. **A change that de-idiomizes std or the compiler to
  dodge a compile-time, fuel or size cost is refused**, such as hand-rolled digits instead of
  interpolation, or avoiding an import because loading it is slow. The cost is a compiler defect:
  fix it in the compiler, where every user gains, or file it.
* Why (owner): if our own code cannot afford the idiomatic spelling, no user can, and a
  workaround hides the pain that should drive the compiler fix.

## Spec rules get a second pass — required (coordinator ruling, 2026-12-05)

* **A PR that adds or changes a spec rule** (a rule's text, a new construct, or changed
  semantics in `docs/spec/`) **MUST be reviewed by the `spec-reviewer` agent**, and its verdict is
  quoted in the PR body. Not required for Status lines, example re-grades, links, typos, or a `Why:` line that
  moves a reason without changing the rule. Rubric
  and procedure: `.claude/agents/spec-reviewer.md`; languages: `docs/spec/REFERENCE-LANGUAGES.md`.
* **UNSOUND blocks.** SOUND WITH NOTED DEVIATIONS passes when the PR lists the deviations.
* Item (a)'s search for earlier rulings on the same construct, and its check of who set each
  rule it touches (`git log` on the rule, then the PR bodies), are mandatory steps.
* Why (coordinator's reasoning): on calibration it found real errors in three rule sets already
  written, including uncited owner rulings, misattributed rulings and cross-chapter contradictions.

## Function-storage arms are frozen (coordinator ruling, 2026-11-30; plan #11060)

* **No fix on a path a planned flip deletes** (owner, 2026-12-18), clause 1 included. A row
  whose fix would touch code a step replaces is pinned as that step's acceptance row; the step
  makes the new path run it, then deletes the old one. Why (owner): fixing code we plan to delete
  is wasted work, and it slows the flip.
* **No new holder-position, delivery-position or per-reader fallback arm** in `check_fn_tag.vl`,
  `emit_elab.vl`, `emit_mono.vl` or `recFreshConvert*`. A merge of existing arms into one
  enumeration is allowed.
* A non-clause-1 F1 or F2 row is filed parked against the step that closes it, with its
  `Family:` line (`docs/internals/soundness-architecture-review-2026-11-30.md` §6).
* Why (coordinator's reasoning): each arm is code FNREP and INST delete, and about half of them
  have filed a row of their own.

## Lanes — cloud sessions run by one coordinator

* One coordinator session starts lane sessions, rules, and merges; its procedure is
  [`docs/internals/coordinator.md`](docs/internals/coordinator.md). A lane follows
  [`docs/internals/lane-brief.md`](docs/internals/lane-brief.md) and never merges.
* Lanes run as many as there is independent work touching no other lane's files. In a shared
  checkout, builds stay at `JOBS=6` and the full census runs alone.
* CPU is the binding resource. A lane does not re-run proof CI re-proves on the merged tree: the
  full identity diff, the three-run L2 fuel comparison, the whole `vl_*` shard.
* **Each proof runs once, and CI is the proof** (coordinator ruling, 2026-12-09, proof-latency §7
  items 1 to 3: about 75 of a change's 106 min were the same proof run again). Before its first
  READY a lane runs only `vl run scripts/ready-check.vl`, the 9-minute preflight
  (`scripts/ready-check.sh` remains until the switch is proven); no base arms, no local
  `gate.sh --fast`, native-align or fuel. After a fix commit, or a master merge with a mechanical
  resolution (lists, imports), it runs only `scripts/bookkeeping-preflight.vl` and says the
  resolution was mechanical. A reviewer or integration owner takes CI's reading and re-measures
  only a reading it disputes. CI proves the merged tree with the full tier on master's grade. A non-mechanical
  change after a review OK needs a re-OK.
* **No catch-up re-merge.** A READY PR re-merges master only when GitHub reports a conflict;
  master moving is no reason to re-merge or re-push. Master's hourly CI grade, `master-fast` on
  every push and `ci-bisect` check the merged tree, and a squash that reds master is reverted at once.

Why: [evidence](docs/internals/working-rules-evidence.md#agent-concurrency).

## Disk — every tree, target and temp dir is removed by whoever made it

* **A worktree is removed when its work is on origin**: finish with `git worktree remove --force
  <dir>`; a coordinator removes a merged agent's worktree the same turn. New worktrees go under
  `.claude/worktrees/`, never a sibling dir.
* Scratch builds live in the scratchpad or `$TMPDIR` under a trap that deletes them. No `.wasm`,
  seed or cargo target is left in `/tmp` or a worktree after the task ends. An isolated
  `cargo --target-dir` is deleted with the task.
* `scripts/disk-hygiene.sh` reports; `--check` runs at session start and flags a total over
  **25 GB**; run `--clean` when it fires, never while a gate or agent is running.

Why: [evidence](docs/internals/working-rules-evidence.md#disk).

## Gates

* What earns a place in the gate: `docs/internals/testing-strategy.md` — a check stays while it
  catches a breakage nothing else catches (kill matrix, `scripts/kill-matrix/`); a redundant one is
  deleted with its intent folded into a survivor.
* **Byte identity is not a gate** (coordinator ruling); behaviour is, through each
  program's pinned output (the corpus oracle, the distilled corpus, the filed witnesses, the
  probes) and ready-check's sweep. A case that prints carries `@run`: `@log` alone is unread.
* **`scripts/gate.sh` runs the whole ladder**; CI runs it as the full tier (master's grade, a PR
  labelled `full`, which a lane adds before READY) and a pull request's push gets the fast tier
  (owner direction, 2026-12-15: velocity; `testing-strategy.md` §1). A lane runs the ladder only to
  re-measure a reading it disputes. The full gate refuses inside
  `.claude/worktrees/` (override `GATE_IN_WORKTREE=1`) because CI gates every PR;
  `--fast` runs anywhere. Fan-out caps: `GATE_MAX_PAR`, `GATE_MEM_BUDGET_MB`; WALL >> CPU in its
  table means starved. Budget in CPU, not wall: about **1,100 CPU-s** on a 4-core runner;
  a row whose CPU rises sharply needs rethinking.
* READY and landing: `docs/internals/lane-brief.md`; merging: `docs/internals/coordinator.md`.
* The proof sweep is `scripts/sweep.vl`; CI runs it on the `sweep` label (`scripts/sweep.md`).

The parts:

1. The corpus oracle: `vl test tests/vl-oracle` (gate.sh's `corpus oracle` row)
2. The corpus alignment: `vl test tests/vl-align` (gate.sh's `ci-native` row; CI: the `ci-native`
   shards plus `ci-release-shape`). The seed-backed LSP and playground
   suites are `node --test` files under `tests/node/` (gate.sh's `node tests` row).
3. `scripts/self-compile-pair.vl` (the fixpoint) and `scripts/lint-self.sh`, plus gate.sh's `tsc`
   row (`tsc --noEmit` over `tsconfig.json` and `lsp/tsconfig.json`) when a `.ts` file changes. **No test under `tests/` imports an assertion library**; failures
   `throw new Error` with want/got.
4. `scripts/rep-fuzz-check.vl` — **mandatory** for anything touching the rep layer or the interner.
5. **`scripts/silent-sweep/distilled/regress.vl`**: `cells/` (derived, one per behavioural class)
   plus `named/` (curated cells a regression named). It exits non-zero when a `runs` cell stops
   running, when a floor-set cell goes silent, when the baseline records a clause-1 outcome, and
   under `--verify-fresh` (gate.sh passes it on master) when any cell moves; other movements are
   printed and read.
6. `scripts/mono-tyaram-grid.vl` for monomorphizer changes. Not a gate row: its cells are
   `regress.vl`'s `mono-tyaram` floor set, and the script is the on-demand and sabotage
   instrument for the class (its header).

* The census, the corpus files and named sets: [`rules-census.md`](docs/internals/rules-census.md).
  The generated-code, self-compile fuel, architecture and late-demand ratchets, and the seed-size report:
  [`rules-ratchets.md`](docs/internals/rules-ratchets.md).
* **The architecture and phase-state ratchets measure the change's base** (`scripts/arch-ratchets-check.vl`, base
  `git merge-base HEAD origin/master`; `git fetch origin master` first locally). There is no committed
  baseline to write: a rise is named, with its exact delta, in an entry the PR adds under
  `scripts/ratchet-ledger.d/`. The conflict source was a shared committed line, and measuring the base
  removes it by construction (coordinator ruling, 2026-12-05).

Why: [evidence](docs/internals/working-rules-evidence.md#gates).

## The goal is `runs`, and making a failure LOUD does not move it

* Standing bar: **every program the language design permits compiles and runs correctly.** (1)
  **soundness**: if `vl check` accepts it, it builds and runs correctly; (2) **no capability
  refusals**: reject only what the DESIGN forbids. *"Not yet supported by codegen" is never a valid
  answer.* **Every `loud emit reject` is a clause-2 violation by construction.**
* A silent→loud close is still open unless the refusal is one the design owed. Grade it by whether a
  NEIGHBOURING spelling runs and whether the refusal names a CONTRACT or a MECHANISM
  (`docs/internals/check-reject-audit-2026-09.md`). A large fix may first close a silent failure to a
  refusal, since a wrong run of accepted code is worse: a check refusal where the check can see the
  defect, an emit refusal only where it cannot (coordinator ruling); the row stays open because the
  capability is still owed.
* **Count progress in programs that RUN.** `vl run scripts/goal-scoreboard.vl` is the measurement —
  do not hand-count. It is a lower bound: **`vl run scripts/capability-probes.vl` is the instrument
  and `--sites` the headline; when they disagree the probe is right, and `--sites` reaching zero is
  not clause 2 being met.** Grade a capability change on the probe runner AND `--sites`. Add a probe
  when you find a gap; each ZERO row in `--sites` needs a hand-written probe.
* The corpus holds no clause-1 cell (regress.vl refuses one in its baseline); its loud emit-reject
  cells each name an open row. `regress.vl` reports losses; open
  work is `scripts/inventory/ls.vl -- --status open` and the capability probes. A lane briefed off a
  corpus family count re-runs `regress.vl` first. A rising `runs` is not the whole answer.
* **Read a gate by its exit code or its summary line, never by `tail -1`** (`lint-self.sh` passes
  only on `self-lint + fmt-check clean`). **Never put a gate and a commit in the same command.**
* **After every PR push, confirm a workflow run exists**: a PR with a merge conflict gets no CI run and
  looks silent, not red. Merge the base in (merge, not rebase), resolve, re-run
  `scripts/bookkeeping-preflight.vl`, push.
* **Quote the instrument's output, not its summary**; check the INPUT has the defect before blaming
  the instrument; a subset check says what it compared. Explain a ratchet's fall with
  `vl check --budget <baseline> --budget-why` (comment, scan, sentinel, interp, ladder, export,
  render-parse; the last two over a `--findings` report).
* `vl fmt -w`, `vl check` and `vl test` take several paths in one run.

Why: [evidence](docs/internals/working-rules-evidence.md#goal-runs).

## `vl` resolves `std:` from the EXE's checkout — a worktree probe measures the WRONG std

A hand probe from a worktree reads the main repo's `std/` (the `vl test` gates set it themselves).
**`VL_STD=<worktree>/std`** on every native CLI probe that touches std from a worktree, on BOTH arms
of any A/B. Why: [evidence](docs/internals/working-rules-evidence.md#vl-std).

## After editing `compiler/*.vl`

* **Run `scripts/refresh-compiler.sh` before testing**; a stale `build/vl-compiler.wasm` silently
  tests the previous compiler.
* An `f64` interpolation hole in `compiler/*.vl` is refused at the seed build until D20041 closes
  (coordinator ruling, 2026-12-18).
* Lint path scoping is a bare prefix on a checkout-relative path or ""; the caller relativizes it
  (`lintScopeKeyOf`, `lsp/src/vlRoot.ts`) and stages "" when a call carries no path.

Why: [evidence](docs/internals/working-rules-evidence.md#after-editing-compiler).

## Comments state the contract; measurements live in the inventory

* **The six rules are `docs/internals/comment-style.md`**: contract and non-obvious why only; ≤ 4
  lines a function header, 2 an inline block and 12 a module header; no history; at most one `D<id>`; no emphasis by
  capitalisation; no cross-block narration. No census counts, probe outputs, tables or dates in a
  comment — cite the row instead. The header is the FIRST block with no code before it (blank lines
  and the leading `import` region may precede it).
* The comment ratchet: [`rules-ratchets.md`](docs/internals/rules-ratchets.md).
* **A comment-only change must produce a BYTE-IDENTICAL seed** (`refresh-compiler.sh`, then `cmp`),
  with both seeds built from a tree under a project root.

Why: [evidence](docs/internals/working-rules-evidence.md#comments).

## Reading the tree — the tools, not grep and sed (coordinator ruling, 2026-12-17)

* A declaration: `vl run scripts/fn.vl -- --sig <file> <name>` (header and range), `-- <file> <name>`
  (its body), `-- --list <file> [<prefix>]`; its callers: `-- --calls <name> [<dir>]`. An inferred
  type: `vl type <file> <name>` (or `--at L:C`). Use `grep`/`sed -n` only for what these cannot
  answer (text in comments, a string, a pattern across declarations).
* Why: a lane's reads are its largest token cost, and `grep -A30` plus `sed -n` reads more than the
  one declaration asked for; a measured window had 0 tool calls against about 360 hand reads.

## Claims about the tree

* **Re-run a doc's own witness before scheduling, briefing, or quoting from it — verbatim**, never a
  paraphrase:
  `vl run scripts/check-filed-witnesses.vl -- --strict docs/internals/inventory docs/internals/inventory-2`.
  Pass both inventories (they number independently) and **`--strict`**, and read all four columns.
* The inventory is **one file per row** (`docs/internals/inventory/D<id>.md`).
  `vl run scripts/inventory/ls.vl -- --status open` is the queue, `--next` the next free id (skips
  every `inventory/reserved/D<lo>-D<hi>.md`, one file per range); new rows start from
  `TEMPLATE.md`. A row needs a known-outcome status line and a `Repro:` label with a block under
  it (`tests/vl-scripts/inventory_rows.test.vl`); a parse-stage outcome says `parse error`.
* **A reservation exists once it is pushed.** `--next` and `--reserve` also skip every row or
  range a fetched `origin/*` branch adds (naming the branch) and every row filed, reservation or
  not; an unpushed one is invisible. So `git fetch`, `--reserve`, then commit and push the file
  before filing any id from it.
* A defect reachable only under a REFUSED change is filed as a refutation pin, status `runs today
  and must keep running`.
* Every cited `D<id>` must have a row (`tests/vl-scripts/inventory_refs.test.vl`); an id cited before its row
  exists carries an `unfiled: D<id>` marker, deleted the day the row lands.

Why: [evidence](docs/internals/working-rules-evidence.md#claims).
