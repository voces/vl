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
- `internals/`: evergreen contributor process, operational references, and open defect inventory:
  - [`internals/cleanup-master-plan.md`](internals/cleanup-master-plan.md) — active cleanup roadmap, spec refinements, and ordered work orders.
  - [`internals/coordinator.md`](internals/coordinator.md) — Integrator procedure for assigning slices, verifying gates, and merging.
  - [`internals/lane-brief.md`](internals/lane-brief.md) — Bounded-chapter worker procedure: setup, ownership, preflight, and handoff.
  - [`internals/dev-reference.md`](internals/dev-reference.md) — pipeline layout, CLI commands, host build rules, disassembly/probes, ratchets, and corpus workflows.
  - [`internals/testing-strategy.md`](internals/testing-strategy.md) — merge-gate rules, CI tiers, kill matrix, and capability-matrix holdouts.
  - [`internals/profiling-the-compiler.md`](internals/profiling-the-compiler.md) — guest profiling, allocation/GC/fuel stats, interleaved CPU comparisons, and perf guards.
  - [`internals/std-api-review.md`](internals/std-api-review.md) — `std:*` API review rubric and consumer documentation rules.
  - [`internals/comment-style.md`](internals/comment-style.md) — `compiler/*.vl` comment style and ratchet.
  - [`internals/native-backend-design.md`](internals/native-backend-design.md) — target-agnostic mid-end IR and native codegen boundary.
  - [`internals/inventory/README.md`](internals/inventory/README.md) — open defect inventory.
