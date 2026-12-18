# Working rules: ratchets and cost guards

Part of the repo's working rules: binding, like `AGENTS.md`, which points here (read it when a ratchet reds, before writing any baseline, and before bisecting a cost or fuel rise).
Moved verbatim out of `CLAUDE.md` by a coordinator process ruling, 2026-12-04; the evidence behind
each rule is in [`working-rules-evidence.md`](working-rules-evidence.md), under the same headings.

## The ratchets

* **Seed size is reported, not gated** (owner, 2026-12-08):
  `vl run scripts/seed-size.vl --compiler build/vl-compiler.wasm` prints the size against
  `scripts/seed-size-baseline.json`, and a compiler PR quotes the delta from the `seed` job's
  `--prove-fixpoint` reading. Run it from the checkout root (paths resolve against the cwd). Why: a
  small compiler is wanted, but not at the cost of progress or a sound, performant architecture, so
  size is read beside what the change bought.
* **Generated-code cost is gated:** `vl run scripts/plumb-shape-cost.vl -- --check` — guest FUEL
  **+5%**, live at compile end **+5%**; peak live after a collection and peak RSS are printed
  readings, not graded; `-- --write-baseline` on a quiet box (profiling-the-compiler.md §Guards).
  Why (coordinator ruling, 2026-12-16): across 724b1548c7..d1768ab17e peak live rose +12.1% main
  and +9.3% tail through GC timing alone (6→8 collections) while end live moved +0.5% / +0.35%.
* **Self-compile fuel is gated per PR:** `scripts/self-compile-time.sh` reds on an L2 rise past
  **+1% of the base master's own L2** (merge-base with `origin/master`, measured from its fixpoint
  and cached; coordinator ruling 2026-11-21), and past 1.5× `scripts/self-compile-baseline.json`.
  The rise on that baseline is the reported cumulative line, not a per-PR verdict. Accept a rise a
  PR owns with `--write-baseline` from a fixpoint seed plus one line in
  `scripts/self-compile-ledger.txt` (fuel, commit, PR, mechanism); a baseline the ledger's last line
  does not name reds. The coordinator rules on a drift refresh; past **+3%** cumulative it first
  attributes the rise to PRs by measurement and names that in the line ("Fuel drift", below).
  Its peak live after a collection is printed per PR, not graded; the heap-headroom cap and the
  allocation tier still fail. Why (coordinator ruling, 2026-12-18): three unrelated PRs (#13465,
  #13466, #13467) read +2.85% to +3.49% at one figure (about 1,430,000 KiB against 1,382,000), while
  #13465's live at compile end measured flat (-0.14%, 23 to 25 collections), the 2026-12-16 finding again.
* **Architecture ratchets are gated against a measured base:** `scripts/arch-ratchets-check.vl`
  (the gate's `arch ratchets` row) runs HEAD's counters (`scripts/arch-ratchets.vl`) over the
  change's base and over its tree: `hole*` functions, `inferQuiet` references, IR decline templates,
  names `ir_build.vl` imports from legacy, staging-helper references, the frozen files' functions,
  and **code lines in `compiler/*.vl`** (non-blank, non-`//`), in total and for
  the eight largest legacy files; and the phase-state census (`scripts/phase-state-census.vl`:
  hidden-argument globals, cross-phase tables and checker surface, in total and per module). The
  base is the merge-base with `origin/master` (`scripts/ci-merge-base.sh`; run `git fetch origin
  master` first locally: a stale origin/master is a valid base, only an older one); a master push
  grades its own first parent, and a stacked PR its parent branch (CI passes the PR's base branch as
  `RATCHET_BASE_REF`; locally the gate takes that variable, else `git config branch.<branch>.vl-base`,
  else the open PR's base branch through `gh`, else master, and fetches it; `--base-ref` prints it).
  A fall or an equal count passes with nothing written. A rise fails unless an entry the change
  **adds** in `scripts/ratchet-ledger.d/<branch>.txt` names that row and its exact rise (`row<TAB>+delta<TAB>plan step<TAB>+A/-D<TAB>mechanism`; an entry for a total
  covers its `<total>:<file>` rows, and a file row that rose under a flat total is named alone); an
  entry whose row did not rise so fails too. A red check prints each line it needs, the row and
  delta filled in and the last three columns as placeholders. `legacy-emit-lines` (`wasmEmit.vl` and the `emit_*.vl` the IR
  does not own) accepts only an `ir wiring` or `transitional` entry (below): new semantics go in `ir_*.vl`. There is no committed baseline and
  no `--write-baseline`: the conflict source was one shared committed line every compiler PR
  rewrote, and measuring the base removes it by construction (coordinator ruling, 2026-12-05;
  `scripts/compiler-lines-ledger.txt` is the folded archive, `scripts/ratchet-ledger-fold.vl` the
  orchestrator's fold).
* **The FNREP holds measure the base too** (`scripts/fnrep-holds-check.vl`, CI's fnrep-shadow job on
  a pull request touching the FNREP surface): a rise is named as row `fnrep-holds:<reason>` in the
  same ledger entry; each check reads only its own rows (coordinator ruling, 2026-12-05). The
  distilled baseline stays committed: `goal-scoreboard.vl` reads it as data, and a base reading
  needs a second seed per PR.
* **Late demands are gated:** `vl run scripts/late-demands.vl -- --check` against
  `scripts/late-demands-baseline.txt`. A rise fails; a fall passes and is named, and the PR that
  earned it runs `--write-baseline`, **written from a FIXPOINT seed** (refresh until a second
  `refresh-compiler.sh` is byte-identical). `$VL_LATE_DEMANDS=1` prints the keys for one build.
  The same run ratchets **FNREP's re-type rows** (`scripts/late-tags-baseline.txt`): their count
  may only fall; a rise names each set and its mechanism in the PR body and is recorded with
  `--write-baseline`.

Why: [evidence](working-rules-evidence.md#gates).

## A COST REGRESSION SHOWS UP ONE BOOTSTRAP STEP LATE, and it looks like a broken merge

* **Bisect at BOTH LEVELS (L1 seed builds candidate, L2 candidate builds compiler), under a
  timeout.** An L1-only check is vacuous for this class.
* A behaviour bisect, or a sweep's baseline, uses **FIXPOINT seeds on both sides**.
* **`timeout` kills the shell, not the build**: time-box the BUILD (`timeout 300 <build>`) and sweep
  for survivors before relaunching: `ps -eo pid,etimes,args | grep "vl build" | grep -v grep`.
* A hanging self-build is the FINDING (unbounded recursion or non-converging fixpoint).
* Guards: `arena-scan-outside-pass` + `vl check --budget scripts/scan-budget-baseline.json` (count
  may only fall); `tests/vl-scaling/scaling_shape.test.vl` (fuel ratios, `$VL_FUEL=1`);
  `scripts/self-compile-time.sh` (1.5× guest-FUEL baseline). Grade cost by fuel, not time.

Why: [evidence](working-rules-evidence.md#cost-regression).

## A LADDER OVER A CLOSED KIND SET IS EXHAUSTIVE, OR ITS DEFAULT NAMES WHAT IT EXCLUDES

A bare fall-through (`-1` / `""` / `false` / `0`) satisfies nothing, **and neither does a `match`'s
`_` arm**. Pay a ladder by naming its missing arms (`emitFail`, a sentence, or delegation) or by a
`_`-less exhaustive `match`, never by `_`. Rules `kind-ladder-incomplete`/`kind-ladder-split`;
ratchet `vl check --budget scripts/ladder-budget-baseline.json`; `vl run scripts/ladder-sets.vl`
fails on set drift; `scripts/ladder-census.vl` (`--sets`, `--split`, `--pred`) discovers.
`docs/internals/kind-ladder-lint.md`. Why: [evidence](working-rules-evidence.md#ladder).

## A TABLE READ BOUND-TESTS ITS INDEX, OR TAKES A READER WHOSE MISS CANNOT BE A REAL ROW

* `sentinel-index-unguarded` (`compiler/lint.vl`) is the rule; ratchet `vl check --budget
  scripts/sentinel-budget-baseline.json`; census `vl run scripts/sentinel-census.vl`.
  `docs/internals/sentinel-index-lint.md`.
* **Build the named seed FIRST when a trap banner shows only function indices**: `vl build
  compiler/entry.vl --names -o <seed>`.
* Derive the population from the SHAPE (a laundered sentinel is still a sentinel); the reader census
  triages a hit, it does not find one. A hit count is not a bug count. **Run a trap brief's premise on the current seed before writing the brief.**

Why: [evidence](working-rules-evidence.md#table-read).

## The comment ratchet

* Four codes ride ONE RATCHET: `vl check --budget scripts/comment-budget-baseline.json` fails when
  any file's count rises; `--write-baseline` lowers it in the same PR as the trim;
  `vl check compiler --severity info` names the blocks.

Why: [evidence](working-rules-evidence.md#comments).

## Architecture ratchets

`scripts/arch-ratchets-check.vl` (the gate's `arch ratchets` row, and CI's `checks` job) holds
counts that may only fall against the same counts measured at the change's base: HEAD's counters
over the merge-base's tree (a master push: its own first parent, so a rise two merged PRs make
together reds the commit that made it; a stacked PR: the merge-base with its base branch, so the
parent's rises and entries stay the parent's, coordinator ruling 2026-12-05 after #11870 and #11862). There is no committed baseline (coordinator ruling,
2026-12-05: the conflict source was one shared committed line every compiler PR rewrote, and
measuring the base removes it by construction). Beside the review's five retirement
counts, it makes the soundness review's freeze mechanical (coordinator ruled, 2026-11-30, after
#11077 raised the late tag rows 289 to 299 and added about 215 lines to the frozen files):

- the function count of each P1-frozen file: `check_fn_tag.vl`, `emit_elab.vl` and `emit_mono.vl`,
  and of `recFreshConvert*` functions anywhere in `compiler/`;
- I1a's three old type producers, read outside INST's one reader: `nodeTyIx*`, `elab*TyAt` and
  `monoRecheckDepth` references in `compiler/`. Exception: the INST L2 solver (ARROW-2), +2 on
  `nodeTyIx*`, coordinator ruling 2026-12-03; its reads funnel through `arrowTyAt` in
  `compiler/arrow_sites.vl`, so INST's one reader replaces a single call.

**A PR may raise one only when its body names the clause-1 row it closes**, and its own
`scripts/ratchet-ledger.d/<branch>.txt` entry names the row and the exact rise. A fall needs
nothing.

**Compiler code lines are a report, not a gate** (owner, 2026-12-08): the same run counts the
non-blank, non-`//` lines of `compiler/*.vl`, in total and for `check_fn_tag.vl`, `emit_elab.vl`,
`emit_mono.vl`, `check_calls.vl`, `check_operators.vl`, `wasmEmit.vl`, `ir_build.vl` and
`ir_lower.vl`, and prints each rise; a rise never fails and takes no ledger entry, and an entry
naming a `compiler-lines` row is ignored. Why: a small compiler is wanted, but not at the cost of
progress or a sound, performant architecture; a PR reports its +A/-D in its body instead.
`scripts/compiler-lines-ledger.txt` keeps the folded archive of earlier entries.

**`legacy-emit-lines` may only fall, except by IR wiring or a transitional step** (coordinator ruled, 2026-12-04; amended 2026-12-18): the code
lines of `wasmEmit.vl` and every `emit_*.vl` but the ones the IR path owns (the `emit_plan_*`
layer both emitters read, `emit_inst_key.vl`, `emit_dts.vl`, and `emit_rep.vl`, the type-to-rep
reader, moved by a coordinator ruling on 2026-12-04 as a reclassification, not a deletion; and
`emit_plan_arm_lead.vl`, the arm-lead pick and own-tag arms that decide the members of `emit_rep`'s
union rows, which `ir_union.vl` reads, moved there from `emit_arm_lead.vl` and `emit_arm_set.vl`
(coordinator ruled, 2026-12-06): a pre-body producer of union-row members or row layout that the IR
reads and that calls no legacy body emitter is IR-owned). New
semantics belong in `ir_*.vl`. Import lines are not counted (coordinator ruling, 2026-12-06):
wiring a legacy file to an `ir_*` predicate is the intended direction. `ir-build-legacy-imports` counts only names from `wasmEmit.vl` and
the legacy `emit_*.vl`, so an import from an `IR_OWNED` file is not a legacy import.
A rise is accepted only by a ledger entry whose mechanism column starts `ir wiring` and lists the arms: every
added line dispatches to an `ir_*.vl` function or declares the slot, constant or loud refusal that call needs, with no
new decision in the legacy file, and the PR body quotes the coordinator's OK for that PR (coordinator ruled,
2026-12-18). A **transitional** entry (mechanism column starts `transitional`) is also accepted when the new
producer must sit beside the legacy ladder it replaces for one step: the entry names the planned step that
deletes the added code and the functions it deletes, that step's acceptance includes returning this row (and any
`frozen-fns:` row the PR raised) to or below the transitional PR's base, the PR first moves every added line that
needs no legacy internals into a non-legacy module, and the PR body quotes the coordinator's OK (coordinator ruled,
2026-12-18). Why: refusing the rise forces a move of legacy readers that the named step deletes anyway. Any other
entry for this row is refused. Why: a feature the legacy emitter still serves must be wired
there until the IR owns its emit; its semantics still go in `ir_*.vl`. Both sets are explicit lists in the script
(`LEGACY_EMIT`, `IR_OWNED`): a `compiler/emit_*.vl` in neither fails the run until it is
classified, and moving a file between them needs a coordinator ruling named in the PR body.

**Phase state** (L5): the same run reads `scripts/phase-state-census.vl -- --tsv` at the base and
the head: `phase-hidden`, `phase-cross` and `phase-surface` in total and per module
(`phase-<metric>:<file>`, a module the base lacks read as 0). A rise lands with an entry naming the
total (which covers its modules) or, when a module rose and the total did not, the module's row; the
entry's mechanism column is the rise's mechanism. This replaced `scripts/phase-state-baseline.txt`
(coordinator ruling, 2026-12-05, the same reasoning).

## Fuel drift

The per-PR fuel tier grades a candidate against its base master's own L2, so master's accumulated
drift never reds a batch (coordinator ruling, 2026-11-21, after batches R and U each lost 15 to 25
minutes to drift reds and three refresh PRs landed in 13 hours). The base's L2 is measured once per
base tree and cached; `SELF_COMPILE_BASE_FUEL` passes a reading the verifier already took. The
cumulative rise on `scripts/self-compile-baseline.json` is still printed by every run, and past +3%
it is reported, not graded: it marks a drift refresh as due.

A per-PR L2 rise past +0.1% is accepted as source growth when the PR shows the same-tree pair
(its head seed compiling the base tree at the base seed's fuel, within ±0.01%) and attributes the
rest to source by phase (`self-compile-time.sh --phases`, head on head against base on base). A
rise the pair does not show is generated-code cost and is graded as before (coordinator ruling,
2026-11-22; #9441, D17046).

Fuel flags a change; wall time decides it. A fuel rise past either threshold above is accepted when
`scripts/perf/wall-ab.vl` shows the change is faster: interleaved arms, at least 9 runs a side, and
the 95% CI of the Hodges-Lehmann shift entirely below zero on the self-compile or the named
workload, or when `scripts/perf/cache-reading.vl` shows the head's `est` below the base's on the
same input. A fuel fall with no wall shift outside its CI is not counted as a speed-up. The
Cachegrind reading is not a per-PR gate (about 70 to 140 CPU-s): a lane runs it when the fuel
tripwire fires, and master's scheduled grade records it as a trend. Why
(coordinator ruling, 2026-12-07, applying the owner's direction to trade fuel for real-world
speed and never make fuel the target): fuel counts instructions, so it rewards changes such as
less inlining that make the code slower; it stays as the deterministic tripwire because wall time
is too noisy to grade every PR.

plumb-shape drift refresh, coordinator ruled 2026-12-10, +4.88% main / +4.84% tail cumulative
since 9f4fe0bfc, attribution in PR #12589.

plumb-shape drift refresh, coordinator ruled 2026-12-14 (accepted to land #12789; fusing the
decider's per-node walks is a post-landing perf item), +6.8% main / +6.8% tail on the 2026-12-10
baseline, which was already about 3% under master; attribution in PR #12795.

plumb-shape drift refresh, coordinator ruled 2026-12-15, +0.85% main / +0.82% tail since #12589's
baseline, attribution in PR #12952 (#12637's and #12657's gates cut there; #12655 accepted).

plumb-shape RSS refresh, coordinator ruled 2026-12-16: wasmtime 52 (#13032) grows the seed's heap
at each collection, so peak RSS reads 718 MB main / 587 MB tail (+22% / +29% on the 587.5 / 455.4
MB baseline) and repeats to 0.1 MB; fuel -1.0% main / -1.0% tail, not a drift.

The coordinator rules on a refresh of `scripts/self-compile-baseline.json` that names no single
mechanism. Its `scripts/self-compile-ledger.txt` line gives the PR range and the cumulative rise
since the last attributed baseline. Under +3% cumulative the refresh is routine. Past +3% it first
attributes the rise by measurement: the top contributing PRs, each with its fuel delta, each
accepted with its reason or sent back to its lane to cut. The line names that attribution. The
current reference is the 103.94G line (#9283), a coordinator ruling at +3.18% on the 100.73G
reference (#9194). A ledger line names the owner only for a ruling the owner made. Existing ledger
lines are not edited.

**Each master commit's fuel is recorded after merge** (coordinator ruling, 2026-12-05, after the
drift between #11583 and #11786 was found partly unsplittable): `master-fast`'s `fuel-record` job
(`scripts/fuel-record.vl`) measures the commit's self-compile at its plain fixpoint and posts commit
status `self-compile-fuel` with the reading and its delta on the nearest recorded first-parent
ancestor, plus a run-summary line. A coalesced range that rose past 0.3% is bisected, each midpoint
measured and posted, so a merge race or a pull request whose ci-cost had no base master can no
longer hide a share. It never reds: the per-PR tier above stays the only grade, and the statuses
are what a refresh's attribution reads first (`scripts/fuel-series.sh <from> [to]` prints them as
ledger rows).
