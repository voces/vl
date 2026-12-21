# Testing strategy — what earns a place in the merge gate

Rule for adding, keeping, and deleting gate rows. Each row is one line of `scripts/gate-rows.txt`, which `scripts/gate.sh`, `.github/workflows/ci.yml` (`gate.sh --row` and `--ci`) and `scripts/ready-check.vl` all run.

## 1. The rule & CI tiers

**A check earns its place by catching a breakage nothing else catches.** A redundant check (every breakage it catches also breaks at least one surviving check) is deleted; any unique intent is folded into the survivor as a case or assertion.

- **Fast tier**: runs on every PR push — lint, ratchets, health caps, bench fuel, `vl test` suites, oracle cases, rep-fuzz, probes, and L2 fuel/allocation tripwires.
- **Full tier**: runs on master's scheduled grade, nightly, and PRs labelled `full` (applied before `READY`), except a PR that changes only docs and comments outside compiler and test inputs, which stays on the fast tier (`.github/actions/docs-only`). A red master is bisected and reverted.
- **Records are not just tests**: known cases (`tests/cases/known/D<id>-<slug>.vl`, each `// @known D<id> <outcome>`, graded by the corpus oracle) and corpus cells (`scripts/silent-sweep/`) record defects; deleting them requires measurement and owner sign-off. A known case whose outcome moves fails the oracle: a fixed one becomes a regression case (its `@want` lines turn into `@log`), any other move is re-filed or fixed.

## 2. Measuring redundancy: the kill matrix

Redundancy is measured against broken compilers (`scripts/kill-matrix/mutants/`, reverted fixes in `reverts.txt` and hand diffs in `*.diff`):

```sh
scripts/kill-matrix/run.sh [--out DIR] [MUTANT...]   # requires wasm-tools, /usr/bin/time, binaryen
vl run scripts/kill-matrix/report.vl -- [DIR]
```

`run.sh` applies each mutant to `compiler/`, rebuilds the seed via `scripts/refresh-compiler.sh`, runs every `gate.sh` row, and restores the tree. A deletion PR must cite the matrix rows of everything the deleted check caught (with surviving catchers), include a mutant aimed at the deleted check's own intent caught by a survivor, and report the cost saved.

## 3. Per-compile state on a shared instance

The LSP, playground, and case suite compile multiple programs on one instance:

- **Behavioural guard**: `tests/vl-instruments/shared_instance_diff.test.vl`.
- **Shape ratchets** (`tests/vl-scripts/checker_state_ratchet.test.vl`):
  - `scripts/checker-state-baseline.txt` / `scripts/checker-state-optout.txt` (every `compiler/check_*.vl` global must be reset on the per-compile reset surface).
  - `scripts/keyed-state-baseline.txt` (every node- or type-index-keyed table in `compiler/*.vl` must be cleared by the reset surface). Both baselines only fall.

## 4. Measuring cost & test budgets

- **Measure CPU seconds, not wall time** (`gate.sh` prints CPU beside wall). Quote the minimum of multiple runs and note system load.
- **Run spawn-heavy measurements with `RUST_BACKTRACE=0`** (as `scripts/vl-test.sh` does) so erroring spawns do not capture backtraces.
- **Fix plain waste before redundancy**: eliminate duplicate runs, serial bottlenecks, and stale shard weights first.
- **`vl test` roots**: split by subject when a root exceeds ~70–80 CPU-s (~60 s standalone wall on 4 cores):
  - `tests/vl` — language, std, and compiler behaviour.
  - `tests/vl-opt` — release/optimizer and GC headroom checks.
  - `tests/vl-scripts` — `scripts/` tools, lint/phase ratchets, queue/land-check tooling.
  - `tests/vl-instruments` — instrument controls (`emitter_state_audit`, `shared_instance_diff`).
  - `tests/vl-seed` — seed cache and recovery (runs on PRs touching `scripts/seed-surface.sh`, under `sweep`, and nightly).
  - `tests/vl-oracle`, `tests/vl-align`, `tests/vl-scaling` — corpus oracle, alignment, and scaling-shape guards.
- **Gate-only rows**: a check that catches real breakages runs in CI. A row CI does not run is tagged `local`, with the reason in its comment.

## 5. Capability-matrix templates & holdouts

Capability-matrix templates (`scripts/capability-probes/matrix/*.matrix.vl`) grade one capability across all delivery positions:

- **CI**: `scripts/capability-matrix-shard.vl` splits templates into 8 hash shards, and nightly grades all 8.
- **Holdouts**: every non-`RUNS`, non-`OWED` cell (`<template>/<position>.<face>`) is held. A template's `@@REFUSES@@` section holds the cells it refuses at check or emit; `scripts/capability-probes/matrix-holdouts.jsonl` holds the rest, with a `row: D<id>` for a clause-1 cell or a refusal tracked as a defect. A shard fails on:
  - an unheld red cell;
  - a held cell that is no longer red (delete the holdout so the list only shrinks);
  - a `@@REFUSES@@` cell that grades another verdict, or a cell held in both places;
  - an orphaned holdout whose template or cell is gone;
  - a clause-1 holdout (`SILENT`, `TRAP`, `WRONG`, `COMPILER FAULT`, `COMPILER TRAP`) missing a `row: D<id>`.
- Refusals owed by design use `// owed:` in the template rather than a holdout.
