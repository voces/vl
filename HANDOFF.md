# Coordinator handoff — 2026-12-18 21:00 UTC

State: fully wound down. No lane is running, no READY PR is waiting, and no readout is scheduled.
Procedure: `docs/internals/coordinator.md`. Rules: `CLAUDE.md`.

## Owner priorities

- Architecture comes first: #11060, the R4 flip. Side issues come second.
- Performance is a goal: time, fuel and memory.
- Token-efficient velocity:
  - use Sonnet or Haiku where they fit;
  - keep lane reads and output small;
  - delegate research to background agents;
  - never sleep-wait on a check.
- Ask the owner questions, but never block on them. The coordinator rules on process and design.

## Standing owner rulings

Record a ruling as the owner's only if the owner made it.

- std and the compiler stay idiomatic VL. A perf workaround is refused; the cost is a compiler defect to fix or file.
- No fix on a path a planned flip deletes.
- A15: `==` is structural, `===` is referential.
- Benchmarks run under wasmtime and node, not Deno.
- Large MRs are fine. "Effort is not a reason." Reduce work architecturally; no cheap perf wins.
- Print migration waits until std:io compiles near print's cost.
- Flat types are backlogged.
- wasmtime: prototype fixes ourselves first, and show the owner any upstream issue or PR before posting.
- VL should be a first-class LLM experience.
- Branch cleanup doesn't matter.

## Coordinator rulings made today

- Generics keep per-type copies; Swift-style tables are rejected.
  - Measured multiplicity: self-compile 1.000×, benches 1.18× for generics, corpus 1.44× for generics (max 10).
  - Rationale: `docs/architecture/inst/README.md`. Equal-body sharing is in the ROADMAP backlog.
- The S5b contract:
  - R4-6 produces `fnrepEarlyClassSigsAt(c,k): i32[]` and `fnrepEarlyBundleStoreTyAt(c,k): i32`.
  - R4-5A composes `fnrepEarlyClassStoreTyAt` and `fnrepEarlyValueTyAt` over them in `fnrep_delivered.vl`.
  - `-1` or `[]` means undecided, with no fallback. INST3's S5b imports both.
- The R4-6 flip must net ≤ +0.5% L2 fuel against master, after the old decision (about 3.6%) is deleted.

## Mechanics that work

- **Land-check:** run in the background.
  ```
  git fetch -q origin master && git checkout -q -B <branch> origin/master && timeout 1200 scripts/vl-host/target/release/vl run scripts/land-check.vl -- N | grep '^LAND-'
  ```
  It needs the `full` label: `gh api -X POST repos/voces/vl/issues/N/labels -f 'labels[]=full'`.
- **Merge:** two separate commands.
  1. Check that `gh api repos/voces/vl/pulls/N --jq '.mergeable_state+" "+.head.sha'` reads `clean`. A draft PR refuses to merge.
  2. Then `gh api -X PUT repos/voces/vl/pulls/N/merge -f merge_method=squash -f sha=<full sha>`.
- **Row IDs:** the first push wins and the loser renumbers. The `roadmap_honest` test fails CI if ROADMAP cites a closed row.

## Open work on origin, by priority

1. **R4-6** (`claude/r4-6-tagmark` @ 89fc753f40): the early decision, behind a `notag` flag.
   - The last change moved 44 cells bad→ok and 4 ok→bad.
   - The 4 regressions are hole-fn sets the early decision holds, whose members have no closure form.
   - Flag-off self-compile is byte-identical. Notag L2 fuel is +0.73% vs flag-off.
   - I stopped it mid-test of an uncommitted fix for a 79-cell regression (`elabSetRepKeysCheck` under notag). That edit is gone.
   - Next: the w69 worklist, then the flip PR.
   - Unconfirmed: D20033, D20034 and D20042 belong to R4-6, and D20045 to R4-7.
2. **R4-5A** (`claude/r4-5a-r4-7-code` @ fdf7ba60, stacked on r4-6-tagmark): readers after the decision.
   - Waits on R4-6's producers.
   - 58 unseen-slot rows come from R4-6's slot keying.
   - The `r4-7.md` page edit is owed.
3. **INST3** (`claude/inst3-i2-s5`): S5a, commit 00c38cf9de, NOT ready. Its ready-check failed:
   - 2 oracle files newly fail `vl check`;
   - witnesses D9572, D9646 and D17723 moved;
   - `fnTagArmsMade` is unclassified.

   The architecture-reviewer's verdict is PER-ROW. Its smallest change:
   - (a) choose targets from the callee type's set, `elabFnSetOf(nodeTyIxOf(callFn))`, not `elabCalleeTargets`;
   - (b) the checker records the value-call bit once;
   - (c) drop the fn-tag keying in `elabReachNote` and park its 5 cells against R4-6;
   - (d) file or classify the 5 no-key files, and file H (`mono-lambda-forwarder-uninstantiated`).

   S5b is not started.
4. **R4-GLOBAL** (not pushed): module cells at their decided storage (ruling A).
   - Switching `cellDecided` fails 198 oracle files plus self-compile.
   - Root cause: `globalStorage` doesn't follow the binding's type, e.g. `const s = take(Map())`.
5. **NUMLIT** (`claude/numlit-join-values` @ d4ca0d3868, no PR): D20013 part A is blocked by a clause-1 regression. The repros are in the branch's last commits.
   - The reviewer's step: one `shruPin64` record per `>>>`, written by `cpMarkShru`.
   - `cpApply`, `cpStrictNeedOf` and the `ir_build` lowering read only that record.
   - Delete `cpPeer64`, `cpPathsWide`, `cpNeedWide` and `cpOwnI64`, and restore the `num-lits.md` gap.
6. **PC** (draft #13617, `claude/pc-modcheck-2a`):
   - Ready-check is red: std/error-array-needle-not-equatable names `myIndexOf`, and the arch ratchets rose with no ledger entry.
   - The architecture verdict is PER-ROW: rest-reached std bodies are checked after the closure's settle.
   - Steps 4 and 5 are not done, and the adoption-term row is not filed.
7. **SIDE** (`claude/rollback-journal` @ 6747340484, no PR): journal columns.
   - D20057's repro is wrong: it needs loop+guard plus a scope-free re-check.
   - D20064 and D20072 are not started.
8. **DX:**
   - An open ruling on `skQKey`'s interpolation. Restoring it passes L2 but costs +56 MB peak and +7.6% fuel.
   - Under the idiomatic rule, lean towards restoring it and counting the cost against D20053 and D20054.
   - Next: mod-check 2(i), then 5c-1/2/3, 7-1/7-2, step 6 and 7-3.
9. **PERF:** D20003 step 3 (the id-table -O3 regression) is split into 3a and 3b, with no code.
10. **SHAPE:** the rewrite-minted-call remainder of D20024 has no witness and no row. D20024's grading waits on `eplBuild` (R4-6 step 3).

Ignore #13332, an old IO print-migration draft.

## Hazards

- **Row-ID collision:** INST3 (`claude/inst3-i2-s5`, commit 1cfa42c868) and NUMLIT both filed D20070 and D20071. NUMLIT reserved and pushed them first (6ea3fcc015), so INST3's pair must renumber before either lands.
- Several lanes reported architecture verdicts that block on a per-row fix. The rule is to quote the reviewer's smallest change and rule on it, never to land around it.

## Process changes to make (owed)

- Run R4 on a long-lived `r4/integration` branch with batched merges to master.
  - Today's stacked branches (r4-6-tagmark → r4-5a) came closest.
- Give each lane a block of row IDs at briefing.
- Write both into `coordinator.md`, `lane-brief.md` and `testing-strategy.md`.
