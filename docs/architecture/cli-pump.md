# The command pump (`cli-pump`)

[Architecture](README.md) › `cli-pump`

**Status:** partial

**Invariant.** The seed alone parses a command line and decides compile policy. The host streams the
arguments in and serves the commands `compiler/cli.vl:cliNext` answers, one at a time. It reads for
itself only what it needs before a seed is loaded, or on a cache hit, which loads none:
`--compiler`, `--root`, and a `vl run`'s `--`, after which every argument is the program's.

## Prevents by construction

A command compiled by a host path that differs from the seed's; a flag one side accepts and the
other ignores; `vl run`, a `--batch` case and `vl build` compiling one file differently.

## Interface

- **Parsing.** `compiler/cli_args.vl:argsRun` and `argsBatch`; both read a `--` as the end of the
  command's own arguments, so the host's reading of it is theirs.
- **A run's compile.** `compiler/cli_build.vl:buildRunArgv` spells the `vl build` a run is, for a
  file, `-e` and stdin alike. It arms the compile once, at the entry read or `CMD_ARM`
  (`scripts/vl-host/src/main.rs:arm_build`).
- **A run's program.** `CMD_RUN` ends the session with the module built, or with the entry as it was
  read when that is a prebuilt module. The host runs it once the compiler is dropped (`serve_run`).
- **A batch.** `compiler/cli.vl:cliRunBatch` names the cases and their flags in `CMD_RUN_BATCH`.
  The host (`serve_batch`) drives each as a `vl run` session of its own (`batch_case`), so a batch
  has no compile of its own. Cases compile a chunk at a time before that chunk's programs run,
  so a case does not see a file an earlier case's program writes.
- **Host readers of the arguments.** `cli_pump`, `root_flag`, `slash_path_args`, and
  `session_result`, which keys a run on its arguments up to the `--`.

## Gaps

- `inlay_probe` parses its own arguments and stages its compile from the host (`stage_program`);
  both go when that probe is a pump command.
- `pump_session` finds a check's `--codegen` by spelling and arms its compile; it goes when the seed
  arms that check with `CMD_ARM`.
- The host finds `--compiler` and `--root` by spelling, so a flag's value spelled as one of them is
  taken for the flag (`vl run -e --compiler a.vl`). It goes when the seed's parse refuses such a value.
