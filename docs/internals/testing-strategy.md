# Testing strategy — what earns a place in the merge gate

Rule for adding, keeping, and deleting gate rows. Each row is one line of `scripts/gate-rows.txt`, which `scripts/gate.sh`, `.github/workflows/ci.yml` (`gate.sh --row` and `--ci`) and `scripts/ready-check.vl` all run.

## 1. The rule & CI tiers

**A check earns its place by catching a breakage nothing else catches.** A redundant check (every breakage it catches also breaks at least one surviving check) is deleted; any unique intent is folded into the survivor as a case or assertion.

- **Fast tier**: runs on every PR push — lint, ratchets, health caps, bench fuel, `vl test` suites, the corpus oracle, and L2 fuel/allocation tripwires.
- **Full tier**: adds the oracle's interpreter, the typed generator, the other builds, the linked and IR suites, `-O` and scaling. It runs on batches and on PRs each time the `full` label is put on (once, on the head to submit; a later push runs the fast tier), except a PR that changes only docs and comments outside compiler and test inputs, which stays on the fast tier (`.github/actions/docs-only`). `scripts/ci-needs.sh` leaves out the checks a PR's paths can't reach. A red master is bisected and reverted.
- **Records are not just tests**: known cases (`tests/cases/known/D<id>-<slug>.vl`, each `// @known D<id> <outcome>`, graded by the corpus oracle) record defects; deleting one requires measurement and owner sign-off. Each states what is right (`@want`, `@want-error`) and what comes today (`@log`, `@trap`, `@error`). One whose answer changes fails the oracle: a fixed one becomes a regression case (its `@want` lines turn into `@log`), any other change is re-filed or fixed.

## 2. Measuring redundancy

Redundancy is measured against broken compilers. In a copy of `compiler/` and `std/`, plant one fault at a time (a changed operator or guard in the functions the check reaches, or a past fix undone), build it with `vl build`, and run the check and its survivors on each.

A deletion PR lists the faults the deleted check caught with the surviving check that catches each, includes a fault aimed at the deleted check's own intent, and reports the cost saved. A fault only the deleted check catches keeps the check.

## 3. Per-compile state on a shared instance

The LSP, playground, and case suite compile multiple programs on one instance:

- **Behavioural guard**: `tests/vl-instruments/shared_instance_diff.test.vl`.
- **Shape ratchet**: the `inner-state` rows of `scripts/arch-ratchets-check.vl` refuse new checker state, or a new table keyed by node or type index, that no per-program reset clears.

## 4. Measuring cost & test budgets

- **Measure CPU seconds, not wall time** (`gate.sh` prints CPU beside wall). Quote the minimum of multiple runs and note system load.
- **Run spawn-heavy measurements with `RUST_BACKTRACE=0`** (as `scripts/vl-test.sh` does) so erroring spawns do not capture backtraces.
- **Fix plain waste before redundancy**: eliminate duplicate runs, serial bottlenecks, and stale shard weights first.
- **`vl test` roots**: split by subject when a root exceeds ~70–80 CPU-s (~60 s standalone wall on 4 cores):
  - `tests/vl` — language, std, and compiler behaviour.
  - `tests/vl-opt` — release/optimizer and GC headroom checks.
  - `tests/vl-scripts` — `scripts/` tools, lint/phase ratchets, queue/land-check tooling.
  - `tests/vl-instruments` — instrument controls (`emitter_state_audit`, `shared_instance_diff`).
  - `tests/vl-seed` — seed cache and recovery (nightly).
  - `tests/vl-oracle`, `tests/vl-scaling` — corpus oracle and scaling-shape guards.
- **Gate-only rows**: a check that catches real breakages runs in CI. A row CI does not run is tagged `local`, with the reason in its comment.

## 5. Capability-matrix templates & holdouts

Capability-matrix templates (`scripts/capability-probes/matrix/*.matrix.vl`) grade one capability across all delivery positions:

- **CI**: `scripts/capability-matrix-shard.vl` splits templates into 8 hash shards, and nightly grades all 8. Pull requests and batches grade none.
- **Before a very large change**: a change as large as a new core or a new code generator merges only after all 8 shards pass on its head, run locally with `vl run scripts/capability-matrix-shard.vl -- --shard K/8` (about 55 minutes of machine time, 14 on 4 cores).
- **Holdouts**: every non-`RUNS`, non-`OWED` cell (`<template>/<position>.<face>`) is held. A template's `@@REFUSES@@` section holds the cells it refuses at check or emit; `scripts/capability-probes/matrix-holdouts.jsonl` holds the rest, with a `row: D<id>` for a clause-1 cell or a refusal tracked as a defect. A shard fails on:
  - an unheld red cell;
  - a held cell that is no longer red (delete the holdout so the list only shrinks);
  - a `@@REFUSES@@` cell that grades another verdict, or a cell held in both places;
  - an orphaned holdout whose template or cell is gone;
  - a clause-1 holdout (`SILENT`, `TRAP`, `WRONG`, `COMPILER FAULT`, `COMPILER TRAP`) missing a `row: D<id>`.
- Refusals owed by design use `// owed:` in the template rather than a holdout.
