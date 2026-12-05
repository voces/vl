# Working rules: ratchets and cost guards

Part of the repo's working rules: binding, like `CLAUDE.md`, which points here (read it when a ratchet reds, before writing any baseline, and before bisecting a cost or fuel rise).
Moved verbatim out of `CLAUDE.md` by a coordinator process ruling, 2026-12-04; the evidence behind
each rule is in [`working-rules-evidence.md`](working-rules-evidence.md), under the same headings.

## The ratchets

* **Seed size is gated:** `vl run scripts/seed-size.vl --compiler build/vl-compiler.wasm -- --check`
  against `scripts/seed-size-baseline.json`; reds above **+3%**; `--write-baseline` in the SAME PR
  as the growth; the deciding reading is the `seed` job's `--prove-fixpoint` output. Run it from the
  checkout root (paths resolve against the cwd).
* **Generated-code cost is gated:** `vl run scripts/plumb-shape-cost.vl -- --check` — guest FUEL
  **+5%**, peak RSS **+10%**; `-- --write-baseline` on a quiet box
  (profiling-the-compiler.md §Guards).
* **Self-compile fuel is gated per PR:** `scripts/self-compile-time.sh` reds on an L2 rise past
  **+1% of the base master's own L2** (merge-base with `origin/master`, measured from its fixpoint
  and cached; coordinator ruling 2026-11-21), and past 1.5× `scripts/self-compile-baseline.json`.
  The rise on that baseline is the reported cumulative line, not a per-PR verdict. Accept a rise a
  PR owns with `--write-baseline` from a fixpoint seed plus one line in
  `scripts/self-compile-ledger.txt` (fuel, commit, PR, mechanism); a baseline the ledger's last line
  does not name reds. The coordinator rules on a drift refresh; past **+3%** cumulative it first
  attributes the rise to PRs by measurement and names that in the line (`merge-queue.md` §Fuel drift).
* **Architecture ratchets are gated against a measured base:** `scripts/arch-ratchets-check.sh`
  (the gate's `arch ratchets` row) runs HEAD's counters (`scripts/arch-ratchets.vl`) over the
  change's base and over its tree: `hole*` functions, `inferQuiet` references, IR decline templates,
  names `ir_build.vl` imports from legacy, staging-helper references, the frozen files' functions,
  the late tag rows, and **code lines in `compiler/*.vl`** (non-blank, non-`//`), in total and for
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
  entry whose row did not rise so fails too. `legacy-emit-lines` (`wasmEmit.vl` and the `emit_*.vl` the IR
  does not own) accepts no entry: new semantics go in `ir_*.vl`. There is no committed baseline and
  no `--write-baseline`: the conflict source was one shared committed line every compiler PR
  rewrote, and measuring the base removes it by construction (coordinator ruling, 2026-12-05;
  `scripts/compiler-lines-ledger.txt` is the folded archive, `scripts/ratchet-ledger-fold.sh` the
  orchestrator's fold).
* **The FNREP holds measure the base too** (`scripts/fnrep-holds-check.sh`, CI's fnrep-shadow job on
  a pull request touching the FNREP surface): a rise is named as row `fnrep-holds:<reason>` in the
  same ledger entry; each check reads only its own rows (coordinator ruling, 2026-12-05). The
  distilled baseline stays committed: `goal-scoreboard.vl` reads it as data, and a base reading
  needs a second seed per PR.
* **Late demands are gated:** `vl run scripts/late-demands.vl -- --check` against
  `scripts/late-demands-baseline.txt`. A rise fails; a fall passes and is named, and the PR that
  earned it runs `--write-baseline`, **written from a FIXPOINT seed** (refresh until a second
  `refresh-compiler.sh` is byte-identical). `$VL_LATE_DEMANDS=1` prints the keys for one build.
  The same run ratchets **late tag rows** (`scripts/late-tags-baseline.txt`): a function set the
  tag decision after the elaboration changes that the baseline does not name fails; fix it, or
  `--write-baseline` and name the set and its mechanism in the PR body. "May only fall" means no
  existing program gains a late row; a program that newly builds may add one, named, naming the
  arch ratchet's `late-tag-rows` rise in its `scripts/ratchet-ledger.d/` entry (coordinator ruling, 2026-12-01).

Why: [evidence](working-rules-evidence.md#gates).

## A COST REGRESSION SHOWS UP ONE BOOTSTRAP STEP LATE, and it looks like a broken merge

* **Bisect at BOTH LEVELS (L1 seed builds candidate, L2 candidate builds compiler), under a
  timeout.** An L1-only check is vacuous for this class.
* A behaviour bisect, or a sweep's baseline, uses **FIXPOINT seeds on both sides**.
* **`timeout` kills the shell, not the build**: time-box the BUILD (`timeout 300 <build>`) and sweep
  for survivors before relaunching: `ps -eo pid,etimes,args | grep "vl build" | grep -v grep`.
* A hanging self-build is the FINDING (unbounded recursion or non-converging fixpoint).
* Guards: `arena-scan-outside-pass` + `vl check --budget scripts/scan-budget-baseline.json` (count
  may only fall); `tests/vl_scaling_shape_test.ts` (fuel ratios, `$VL_FUEL=1`);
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
