## Infrastructure (Track F)

- `scripts/fuzz-vl`, `fuzz-sweep` and `sweep-train-run` are VL (`.vl`), same exit codes and graded lines; rep-fuzz-check now refuses a fuzz run that exits 1 with no `done.` line, and the bookkeeping preflight gains a `tool index` row.
