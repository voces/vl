# STACK K2 — the end state is stack first, with locals as the fallback

K1 (`2026-11-30-stack-k1.md`) planned an end state of every temp in a local. That changed: under
`IR_TEMPS_AS_LOCALS` a statement now keeps its temps on the stack, and only a statement whose stack
lowering misses is lowered again with its temps in locals. Coordinator ruling (a′), 2026-11-30:
"stack-first with locals as the fallback ... Not (b): two paths keyed on a flag. Not (c): fuel is
the rule."

## Why the end state changed

Both flips were measured from fixpoint seeds, against the flag-off fixpoint of the same tree:

| bar (ruling) | locals by default (K2d) | stack first (K2e + flip) |
| --- | --- | --- |
| runs → not-runs, corpus | 0 | **0** of 32,694 |
| bench-fuel, 48 rows, bar +5% each | 46 rows rose, up to **+92%** | **0.00%** on 48 of 48 |
| seed size, unoptimized, gate +3% | **+18.5%** (optimized +0.03%) | **+0.008%** (+551 bytes); the flip's seed reads +1.4% on the gate baseline, as flag off |
| plumb-shape cost, bar +5% | — | ok |
| capability probes | — | 298 of 305 (flag off: 297) |

Locals by default writes a `local.set`/`local.get` pair for nearly every temp. `-O` folds those
pairs away, but a default user build does not, so the seed and every bench row pay for them.
Stack first emits K1's stack code wherever that code was already right, and pays for locals only in
the statements that need them. With the flag on, 1,091 corpus programs change bytes and none
changes outcome or output.

## The mechanism

- `irLMiss` calls `localRun`. On a function's first miss, `localRun` marks its statements
  (`markStackStmts`, by span runs) and keeps its tail-call temps (`keepTailCallTemps`). It then
  moves into `lwLocalRuns` the statement that missed and the statement of every value still
  waiting on the live stack (`lwLiveRun`, the node that pushed each one). `tempsRetry` re-lowers
  the function.
- A function that never misses is never marked: every statement is on the stack. With the flag on,
  self-compile reads fuel +0.15%, allocations +0.51% and allocated bytes +0.22% per PR. Marking
  every function up front read fuel +0.91%, allocations +3.36% and bytes +2.64%.
- K2d's escalation (`lwFullRuns`, a staging node whose bodies keep the stack path when a live take
  fails) applies only to a statement already on locals.
- A valued `if` closes on the stack while its whole statement is there, and into its local once
  the statement has moved.
- A top-level fragment (`irLowerFragment`) marks its own statements, and `lwSave` keeps the marks
  of the function it interrupts. Before K2e, a fragment read whatever marks the last function left.

## What the deletion step removes, and what stays

The next PR deletes K1's refusal ladder wherever the fallback makes it unreachable, and names each
arm that stays reachable. D18105's debt (a staging statement's temps read back in another order)
is re-graded there: under stack first, such a statement stays on the stack unless it misses.
