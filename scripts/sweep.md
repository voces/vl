# The proof sweep — `scripts/sweep.vl`

A refactor proves itself by showing what it moved. The sweep records what one seed does with
every program of a fixed population, then compares two recordings program by program.

## The population

About 23,600 programs, all read from the working tree:

* **`cases`**: every `tests/cases/**/*.vl` that claims a tier. The tiers are the ones
  `tests/vl-align/native_align.test.vl` reads from a file's directives. `@run`, `@log` or `@trap`
  means the program is checked and then run. `@error`, `@emit-error`, `@no-instantiate`, `@check`,
  `@warning`, `@hint` or `@info` means it is only checked, with `--codegen`. A file with no
  directive is a module part and is skipped.
* **`distilled`**: every cell of `scripts/silent-sweep/distilled/cells/` and `named/`. Each one is run.
* **`inventory`**: the witness of every row in `docs/internals/inventory/` and
  `docs/internals/inventory-2/`, when it is one file that names no relative import and no
  `@@repeat`. Each one is run, as `check-filed-witnesses.vl` runs it. The row grammar is the
  shared one in `scripts/lib/inventory.vl`. A witness's key is `<row file>#<id>`.

## A recording

A recording is one JSON object per line, sorted by `cell` (the program's path or key). It has
these fields:

| field | meaning |
| --- | --- |
| `outcome` | one of `runs`, `check_clean` (a check-only program that compiled), `check_reject`, `emit_reject`, `invalid_wasm`, `trap`, `run_error`, `compiler_trap`, `timeout` |
| `exit` | the exit code of the last stage that ran. A failed case in a batch run reads 1. |
| `stdout` | the first 16 hex digits of the sha256 of what the program printed, or `""` when it did not run |
| `msg` | the first error, normalised as `regress.vl` normalises one (offsets, function indices and source positions erased). For a failed run it is the line under `Caused by:`, so a backtrace's mangled names do not count. |
| `module` | the first 16 hex digits of the sha256 of the module `vl check --codegen` kept, or `""` |
| `said` | on a `trap` line only: the last line the program printed, where a `__trap__` puts its sentence. Only the owed check reads it. |

Programs are graded in chunks of 100. For each chunk the tool runs one
`vl check --batch --json --codegen` and one `vl run --batch` of the modules the check kept,
`$JOBS` chunks at a time (default 4). A program that either batch leaves unanswered is graded
alone, for example one that calls `exit`.

## Commands

Run every command from the checkout root:

```sh
# one seed, the whole population (or --population cases|distilled|inventory)
vl run scripts/sweep.vl -- record --compiler <seed.wasm> --out base.jsonl [--std <dir>] [--vl <bin>]

# a deterministic shard: n shards cover the population exactly once
vl run scripts/sweep.vl -- record --compiler <seed.wasm> --shard 3/8 --out base-3.jsonl
vl run scripts/sweep.vl -- merge --out base.jsonl base-*.jsonl   # refuses a gap or an overlap

vl run scripts/sweep.vl -- diff base.jsonl cand.jsonl

# the population itself, `<key>\t<file>\t<run>` per program, witnesses written (for another grader)
vl run scripts/sweep.vl -- list [--population P] [--shard K/N]
```

`--std` is the `std/` the programs compile against (default `./std`). `--vl` is the host binary
that compiles them (default `$VL`, else the checkout's). Give each side its own std, so that a
candidate which changes std is measured with it. The sweep tool itself is always built with
`build/vl-compiler.wasm` (override with `$SWEEP_TOOL_COMPILER`).

`diff` prints these counts: same, bytes-only movers (module hash changed, nothing else changed),
output movers (outcome, exit, stdout or message changed), `runs → not-runs`, new compiler traps,
and programs recorded on one side only. It lists every output mover and every `runs → not-runs`
by key, then the first 20 bytes-only movers. It **exits 1** on any `runs → not-runs` or new
compiler trap, and exits 0 otherwise. Every other movement is printed for a person to read.

## Owed refusals

A clause-1 fix can turn a program that ran WRONG into an outcome the design owes: its witness
was check-clean and printed a wrong answer, and the fix refuses it at check, or makes it stop at
the run-time error the design gives it (a read before the first write traps and names the
binding, spec S3.2). That is a `runs → not-runs`, and the one the veto allows. The PR that earns
it lists the cell in `scripts/sweep-owed.txt`, one line each, naming the outcome:

```text
docs/internals/inventory/D16044.md#D16044 D16044
docs/internals/inventory/D16023.md#D16023 D16023 trap: read before it is assigned
tests/cases/traps/twin-record-cast-bang-miss.vl D18086 as!-trap: 8
docs/internals/inventory/D18103.md#D18103 D18103 refused-wrong: emitProgram: a value delivered at
```

`diff` then accepts that cell's `runs → not-runs` only when **all** of these hold:

* the new outcome is the listed one. A line with no `trap:` allows only `check_reject`. A line
  with `trap: <sentence>` allows only a `trap` that is a `__trap__` (its message is the wasm
  `unreachable` it lowers to) and whose last printed line (`said`) contains the sentence. A trap
  with another sentence or none, any other wasm trap, an emit refusal or any other outcome still
  blocks, since a trap is also what a compiler defect looks like;
* an `as!-trap: <line>` entry is for an `as!` miss, which traps with a bare `unreachable` and no
  sentence by design. It allows only a `trap` whose message is the wasm `unreachable`, where line
  `<line>` of the program (the cell key is its path) holds an `as!`, **and** the oracle traps on
  the same program: CI writes the cells it traps on to `out/oracle-traps.txt` before the diff, and
  `diff --oracle-traps <file>` reads them. A bare trap the oracle does not trap still blocks
  (coordinator ruled 2026-11-30);
* a `refused-wrong: <message prefix>` entry is for a clause-1 close made loud: the base ran and
  printed a wrong answer, and the fix refuses the program. It allows only an emit or check refusal
  whose message starts with the prefix, **and** only where the oracle ran the program and printed
  other than the base: CI writes the oracle's stdout per listed key before the diff (an inventory
  witness's `Repro:` block, for a `#` key), and `diff --oracle-out <file>` reads `key<TAB>file`
  lines, hashed as a recording hashes stdout. A refusal of a program whose base printed the
  oracle's answer still blocks, and so does a row whose status names no loud refusal
  (coordinator ruled 2026-11-30);
* the cited row exists in `docs/internals/inventory/` or `inventory-2/`, and its status line says
  `clause 1`;
* the entry is used. A listed key that did not move from `runs` to its listed outcome fails as
  stale, so the list cannot rot. A key the base already has at that outcome is inert: the fix has
  merged, and the entry waits for the fold without failing other PRs' diffs.

An entry lives only in the PR that earns it, and the orchestrator clears the file at each fold.
`diff` prints the accepted cells under "owed refusals accepted", and `--owed <file>` reads
another list (the test's). Keep the `sweep` label on such a PR: removing it would turn the gate
green the same way an admin merge does.

A local proof against master looks like this:

```sh
b=.claude/worktrees/base
git worktree add "$b" origin/master
ln -s "$PWD/scripts/vl-host/target" "$b/scripts/vl-host/target"
mkdir -p "$b/build" && cp build/vl-compiler.wasm "$b/build/"
(cd "$b" && scripts/refresh-compiler.sh --prove-fixpoint)
vl run scripts/sweep.vl -- record --compiler "$b/build/vl-compiler.wasm" --std "$b/std" --out "$TMPDIR/base.jsonl"
vl run scripts/sweep.vl -- record --compiler build/vl-compiler.wasm --out "$TMPDIR/cand.jsonl"
vl run scripts/sweep.vl -- diff "$TMPDIR/base.jsonl" "$TMPDIR/cand.jsonl"
git worktree remove --force "$b"
```

Use fixpoint seeds on both sides (CLAUDE.md, "A cost regression shows up one bootstrap step
late"). On a 4-core box, the whole population takes about 60 s per side when the module cache is
warm, and about 100 s when it is cold. Each base seed costs about 70 s more. Witnesses are
written to `build/sweep/witnesses/`, a fixed path inside the checkout. A module records the path
of a source file that lies outside any project root, so a temporary directory would give the
same program different bytes on every run.

## In CI

`.github/workflows/sweep.yml` runs the same sweep without using your CPU:

* **On a pull request with the `sweep` label.** It re-runs on every push while the label is
  on. The base is the merge-base with the PR's base branch.
* **By hand:** `gh workflow run sweep.yml -f base_ref=master -f head_ref=<branch or sha>`.

The workflow builds each side's fixpoint seed, reusing ci.yml's caches. It records 2 shards per
side on 4 runners, merges and diffs them, and writes the diff to the job summary. A base
recording is kept for 7 days as artifact `sweep-base-<key>`; a later run whose key matches (same
base commit, head population, head-built sweep tool and workflow file, listed in the `base-cache`
job) restores it and records only the head side; `diff` reads it unchanged. Artifact
`sweep-result` holds both merged recordings, so you can re-diff them locally. The run fails
when `diff` does. The population and the tool come from the head commit.

Every pull_request run ends in `sweep-gate`, the status branch protection requires. Without the
label it passes at once; with it, it passes only if `diff` succeeded. A run a newer one supersedes
reports its gates cancelled, not failed (coordinator ruling, 2026-12-03); a failed or timed-out job
still reds them.
Adding the label re-runs the workflow (`labeled`), and removing it re-runs it green.

The registration census (`scripts/registration-census.vl --check`, red when a program registers a
union, struct or variant row once `registerReachRows` has made the rows final) runs in
master-gates.yml after merge, not here (coordinator ruling, 2026-12-05: master-gates grades hourly
and a squash that reds master is reverted at once). Every compile still refuses a late union row
(`unTyKeyPushRow`).

A `shared-instance` job runs `scripts/shared-instance-diff.vl` on the head seed: every import-free
case, compiled right after each of three predecessors on one instance (two that declare the most
of its type and field names, one seeded random), must match its compile on a fresh instance in rc,
every diagnostic and module bytes. The LSP, the playground and the case suite reuse one instance,
so a checker global no per-compile reset reaches is a defect there ([D18108](../docs/internals/inventory/archive.md)).
The gate runs every 80th case (`tests/vl-instruments/shared_instance_diff.test.vl`).

A `row-fit-controls` job runs `scripts/row-fit-controls.vl` on the head: three throwaway compilers,
each patched so one of the IR lowering's `row invalid` relations sees a row one heap type off, must
each print that relation's row on their witness, and the witness must still run. A silent control
means scripts/row-fit-check.vl checks nothing. About 300 CPU-s, so it runs here, not in the gate.

`sweep-gate` requires all of these, and the other jobs it lists.

### Matrix selection

A pull request's sweep also grades capability-matrix templates (`matrix` jobs,
`scripts/capability-matrix-shard.vl`). `scripts/matrix-select.sh` picks them in `plan`:

* **Every shard** nightly, on a dispatch, when the PR changes the grader, or when the PR carries
  the **`matrix-full`** label. The label is not routine: a lane asks for it in its READY with a
  reason, and the coordinator applies it. Adding the label sweeps the head again in full and
  cancels that head's partial run. The label grades only the head it was added on: a later push
  grades the selection below, and the coordinator removes and re-adds the label when a new
  READY asks for the whole matrix again.
* **Otherwise one rotating eighth** (by UTC day), plus every shard that failed in the PR's newest
  earlier sweep to grade the matrix, even one a push cancelled (so a fix is graded on the shard
  that caught it), plus the templates the PR touches, plus
  every template `scripts/capability-probes/matrix-areas.txt` maps its change to. A rule there names
  a changed-path regex, a regex over the added and removed lines of its `compiler/*.vl` changes, and
  a template stem glob; either trigger adds the templates. The first rule maps the function-storage
  modules, and any compiler change naming `fnrep`, `FNREP` or `fnTag`, to `fn-value-*`.
  `tests/vl-scripts/ci_sweep_matrix_select.test.vl` holds that rule: a diff flipping `FNREP_FLIP` must
  select the two templates #11583 broke.

Why (coordinator ruling, 2026-12-03): #11583 flipped `FNREP_FLIP` and edited no template, so its
sweep graded shard 2 of 8 and merged ten compiler faults in shard 6 (`fn-value-lambda-result-null`,
`fn-value-null-result-into-generic-nullable`), which master-gates found after the merge and #11628
fixed. A shard costs about 5 runner-minutes and all eight 40 to 70, so the map adds only the
templates a change can reach, and the label pays for the whole matrix only where a switch can move
any cell. Rotating the shard by head commit instead of day was ruled out: it still grades one
eighth and catches nothing deterministically. The day rotation stays as baseline coverage.

Why the label grades one head (CI lane, 2026-12-05; the coordinator rules on it at merge): in the
8.9 h from 11:30Z, 16 pull request sweeps graded all eight shards, 10 of them later heads of four
PRs that kept the label through repeated red heads, about 900 runner job-minutes a day. The failed
shards are still re-graded before merge; a shard that passed on an earlier head is graded after
merge by master-gates, as the ruling below already accepts for every PR.

Why the label is not routine (coordinator ruling, 2026-12-05, on PERF-6's 24-hour measurement): 78
of 138 pull request sweeps carried `matrix-full`, and the 70 eight-shard sweeps of compiler PRs
cost 2,648 runner job-minutes a day under a saturated 20-job cap. Master-gates grades all eight
shards on master every hour, and a squash that reds it is reverted at once (coordinator.md,
"Master CI and the revert discipline"), so the whole matrix is graded after merge.

Another job, `drain-order`, reports and gates nothing, so it runs nightly and on a dispatch, not on a
pull request. It builds the head compiler with
`ELAB_SETTLE_REVERSED` (the elaboration walks each settle's keys last first) and diffs that
compiler's recording of `cases` and `distilled` against the head's own. Any behaviour difference is
a decision that depends on which of two unrelated keys was walked first
([drain-order-design.md](../docs/internals/drain-order-design.md)). The known movers are rows D17946
and D17948.

### Trains

Being built in steps (coordinator ruling, 2026-12-05, S3). The aim is to run Sweep once per train
of READY pull requests instead of once per PR. `scripts/sweep-train.sh` is the decider, tested by
`tests/vl-scripts/sweep_train.test.vl`. **In shadow:** `.github/workflows/sweep-train.yml` runs
`scripts/sweep-train-run.vl`, which builds each train as branch `vl-train/<run id>` (a half adds
`-a` or `-b`), dispatches the Sweep on it graded as a pull request (`train` input), and posts the
`sweep-train (shadow)` status on each member head. Nothing requires that status yet. The shadow
forms at most one train every 30 minutes, for about 24 hours of comparison data (coordinator
ruling, 2026-12-05: it had settled about six trains at a two-hour gap; about 350 job-minutes a
day while in shadow). It deletes a `vl-train/*` branch only when the name has
the train shape and the tip is the bot's commit titled with that name, whichever run of the
workflow made it (coordinator ruling, 2026-12-05).

* **Admission.** A train takes up to 6 open PRs carrying `sweep`, in PR-number order. Each must
  have its own CI green on its head and reach the Sweep (`ci-needs.sh sweep`). A PR that reaches
  nothing passes at once. Only one train is in flight at a time. A solo PR rides alone, in its
  turn: one that edits the Sweep, or one an interaction red re-queued.
* **Result.** A green train proves every member at its head.
  * **Base probe first.** A red train first runs one probe: the Sweep on its base alone, built as
    branch `vl-train/<id>-p`, the bot's empty commit, with the `probe` input. If the base fails
    every job the train failed, the train is graded `base-red: not attributable`: each member gets
    an `error` status, which does not block admission, and re-queues (coordinator ruling,
    2026-12-05). The ruling followed a red train whose base predated a baseline refresh.
  * **Otherwise, as before.** A red train of one fails that PR. A red train of more is split into
    halves, each run on the same base. A red whole whose halves both pass is an interaction: every
    member fails and re-queues alone.
* **Flipping trains to required** (coordinator ruling, 2026-12-05), replacing the per-PR Sweep,
  needs the shadow's comparison over about 24 hours: (1) every per-PR Sweep red in the window that
  was the PR's fault is caught by its train, with any miss listed with its cause; (2) a red
  train's time to name the guilty PR, p50 and p90, and the merge latency that adds; (3) the net
  job-minutes a day. The numbers are recorded here with the flip.
* **Base drift is a chosen price.** A train proves against its base B. Members may land after
  master has moved past B through other merges. Master's push CI and the hourly master-gates are
  the backstop, under the revert discipline (`docs/internals/coordinator.md`).
