# The proof sweep — `scripts/sweep.vl`

A refactor proves itself by showing what it moved. The sweep records what one seed does with
every program of a fixed population, then compares two recordings program by program.

## The population

About 13,900 programs, all read from the working tree:

* **`cases`**: every `tests/cases/**/*.vl` that claims a tier (`scripts/lib/directives.vl:tierOf`).
  `@run`, `@log`, `@trap` or `@known` means the program is checked and then run. `@error`, `@emit-error`, `@no-instantiate`, `@check`,
  `@warning`, `@hint` or `@info` means it is only checked, with `--codegen`. A file with no
  directive is a module part and is skipped.

## A recording

A recording is one JSON object per line, sorted by `cell` (the program's path or key). It has
these fields:

| field | meaning |
| --- | --- |
| `outcome` | one of `runs`, `check_clean` (a check-only program that compiled), `check_reject`, `emit_reject`, `invalid_wasm`, `trap`, `run_error`, `compiler_trap`, `timeout` |
| `exit` | the exit code of the last stage that ran. A failed case in a batch run reads 1. |
| `stdout` | the first 16 hex digits of the sha256 of what the program printed, or `""` when it did not run |
| `msg` | the first error, normalised as `scripts/sweep.vl:norm` normalises one (offsets, function indices and source positions erased). For a failed run it is the line under `Caused by:`, so a backtrace's mangled names do not count. |
| `module` | the first 16 hex digits of the sha256 of the module `vl check --codegen` kept, or `""` |

Programs are graded in chunks of 100. For each chunk the tool runs one
`vl check --batch --json --codegen` and one `vl run --batch` of the modules the check kept,
`$JOBS` chunks at a time (default 4). A program that either batch leaves unanswered is graded
alone, for example one that calls `exit`.

## Commands

Run every command from the checkout root:

```sh
# one seed, the whole population (or --population cases)
vl run scripts/sweep.vl -- record --compiler <seed.wasm> --out base.jsonl [--std <dir>] [--vl <bin>]

# a deterministic shard: n shards cover the population exactly once
vl run scripts/sweep.vl -- record --compiler <seed.wasm> --shard 3/8 --out base-3.jsonl
vl run scripts/sweep.vl -- merge --out base.jsonl base-*.jsonl   # refuses a gap or an overlap

vl run scripts/sweep.vl -- diff base.jsonl cand.jsonl

# the population itself, `<key>\t<file>\t<run>` per program (for another grader)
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
warm, and about 100 s when it is cold. Each base seed costs about 70 s more.

## The shared-instance differential

`scripts/shared-instance-diff.vl` compiles every import-free case right after three predecessors on
one instance (two that declare the most of its type and field names, one seeded random) and compares
rc, every diagnostic and module bytes with its compile on a fresh instance. The LSP, the playground
and the case suite reuse one instance, so a checker global no per-compile reset reaches is a defect
there. The gate runs every 80th case (`tests/vl-instruments/shared_instance_diff.test.vl`);
run the whole corpus by hand with `vl run scripts/shared-instance-diff.vl -- --jobs 4`.
