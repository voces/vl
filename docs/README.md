# VL docs

The front page, [`README.md`](../README.md), installs `vl` and runs a first program. This page
maps the rest.

## Using VL

- [`guide/`](guide/README.md): the guides, in reading order. Start here.
- [`spec/`](spec/README.md): the language specification, one chapter per area.
- [`cli.md`](cli.md): the `vl` command: every subcommand and flag, exit codes, and where it finds
  std and its compiler seed.
- [`building.md`](building.md): building from source, self-contained binaries, binaryen and the
  developer setup.

## Developing VL

- [`architecture/`](architecture/README.md): one page per compiler mechanism and the invariant it
  keeps.
- [`../ROADMAP.md`](../ROADMAP.md) is the roadmap. Agent instructions are
  [`../AGENTS.md`](../AGENTS.md).
- `internals/`: evergreen contributor process and operational references (open defects are the
  known cases in [`../tests/cases/known/`](../tests/cases/known/)):
  - [`internals/integrator.md`](internals/integrator.md) — integrator procedure: state, account handoff, starting chapters, and merging.
  - [`internals/worker.md`](internals/worker.md) — worker procedure: chapter lifecycle, setup, ownership, verification, and READY.
  - [`internals/dev-reference.md`](internals/dev-reference.md) — pipeline layout, CLI commands, host build rules, disassembly/probes, ratchets, and corpus workflows.
  - [`internals/testing-strategy.md`](internals/testing-strategy.md) — merge-gate rules, CI tiers, kill matrix, and capability-matrix holdouts.
  - [`internals/profiling-the-compiler.md`](internals/profiling-the-compiler.md) — guest profiling, allocation/GC/fuel stats, interleaved CPU comparisons, and perf guards.
  - [`internals/lessons/`](internals/lessons/README.md) — traps, failed designs and useful tests by area; read the page of your area before changing it.
  - [`internals/core-open-work.md`](internals/core-open-work.md) — what the core still refuses, gets wrong or makes slow.
  - [`internals/std-api-review.md`](internals/std-api-review.md) — `std:*` API review rubric and consumer documentation rules.
  - [`internals/comment-style.md`](internals/comment-style.md) — `compiler/*.vl` comment style and ratchet.
  - [`internals/native-backend-design.md`](internals/native-backend-design.md) — target-agnostic mid-end IR and native codegen boundary.
