# Notes for the next integrator of voces/vl

This branch has no code of vl and is never merged. It is a copy of the working notes that lived outside the repository, made on 2026-12-27 when the work moved to another account. **Start with [NEXT-INTEGRATOR.md](NEXT-INTEGRATOR.md)**; the state that counts is on [issue 13696](https://github.com/voces/vl/issues/13696).

| Folder | What it holds |
|---|---|
| `plans/core/` | The new core's plans by chapter. Newest and most useful: `switch-day.md`, `changes-at-the-switch.md` (what users will notice), `seam-left.md` (what the delete removes), `chapter-7-compiler.md` part 4 (the switch's steps) |
| `handoffs/` | One page for each worker's chapter: what is built, what is left, traps. `CORE-4`, `CORE-4b`, `CORE-4c`, `CORE-6a`, `C163`, `C167` have the open lists |
| `handoffs/late-reviews/` | The second reader's verdicts by pull request, two handoffs for a new reader, and `LESSONS.md` |
| `plans/integrator-log-before-handoff.md` | The long integrator log as it was before the handoff, for older decisions |
| `tools/integrator/` | The local check (`round237.sh`, with paths of the old machine) and helpers for merge conflicts |
| `tools/core-tests/` | Random programs with known answers, by chapter |
| `tools/late-reviews/` | The readers' programs, for the most useful reviews. `common/` has the runners |
| other `tools/` | Test programs and scripts of single chapters |

Older notes may be out of date: the code, `docs/` and `docs/internals/core-switch.md` win. Paths were rewritten to be relative to this branch. Some pages name "project memory" or a folder in `/tmp`; those are gone. Programs in `tools/` may be wrong on purpose.
