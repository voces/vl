# The seed drives `vl`; the native host decides nothing (`thin-host`)

[Architecture](../README.md) › [Proposals](README.md) › `thin-host`

**Status:** planned

**Invariant.** Every decision of `vl` that no seed-free path also needs is made in the seed; the
host answers each `CMD_*` with an effect or a fact and decides nothing.

## Prevents by construction

A behaviour implemented twice, once in Rust and once in VL, where one copy is fixed and the other
is not. Today `build` and `run` render diagnostics in Rust while `check` renders them in
`cli.vl`, and `display_col` exists to keep the two column shifts in step. The host's
`stage_program` drives a module fetch beside the pump's VL-driven fetch. Four loops service seed
requests by hand: `pump_session`, `compile_test_file_cold`, `CheckWorker`, and `opt_pipeline`'s
`optPipeStart`/`optPipeResume` loop, whose request codes sit outside `CMD_*` and whose validation
goes through `wasmparser` while `CMD_VALIDATE` goes through wasmtime.

It also prevents policy dying with the host: [cli-design](../../internals/cli-design.md) already
rules that policy is VL so it survives the WASI transport.

## How it works

The seed parses every command line (`cli_args.vl`), prints all help and usage errors
(`cli_help.vl`), and runs `check`, `fmt`, `test` and `addr2line` entirely over the pump
(`cli.vl`). `run`, `build`, `seed` and `std` still read the parsed record back in Rust and act on
it. Under this mechanism they become pump sessions too.

What stays native is what cannot run in the seed or must run without it:

- **Before or without a seed:** seed resolution and its `.cwasm` cache; std resolution, which
  [`std-resolve`](../std-resolve.md) owns as one producer and which the compile cache's replay
  and `vl --version` read with no seed loaded; the compile cache itself, whose purpose is to skip
  loading the seed; `--version`; the crash banner for a trap inside the seed, which must work
  when the guest is what died (coordinator ruling); and choosing how the seed itself runs,
  including `--engine` discovery, because it happens before any guest exists. Any `--engine`
  policy after the seed loads is VL (coordinator ruling).
- **The wasmtime embedding:** engine and GC configuration, the seed's stack thread, the guest
  profiler, fuel, epochs and signals, module caches, and the guest string transport.
- **The user program's import surface:** the host floor (`std:fs`, `std:args`, `std:process`,
  `std:env`), externs, and the print import with its number formatting and colour.
- **Threads:** the test and check worker pools.
- **`--version` reads the seed's provenance, not its bytes** (coordinator ruling): the `<seed>.key`
  memo for the bytes' hash when its stamp matches, `<seed>.src` for the source identity, and the
  digest `build.rs` computed for an embedded seed. It hashes the bytes only when no sidecar
  matches, and says so on the line. Why: it must still run when the seed does not load, but it
  need not re-read a 7.6 MB file the cache already identified.
- **The command handlers** themselves.

Everything else in the host is policy: the `build` and `run` drivers, diagnostic and
invalid-module rendering, binaryen orchestration, `--extern` value parsing, the `--batch` loop,
the dev-instrument reports, the source-map writer and trap source frames, and the text of the
`vl seed`/`vl std` reports. The region-by-region census, with counts and timings, is
[thin-host-census-2026-12](../../internals/thin-host-census-2026-12.md).

**Why the driver is the seed, not a separate VL program.** A separate driver on `std:fs` and
`std:process` would need an import that compiles and instantiates the seed: the pump again, in
another shape. It would add a second module load to every command, and a walk over `std:fs`
pays a `stat` per entry that `CMD_LIST_DIR` does not (the census measures it). The seed is
already instantiated for every uncached command to parse argv, so policy moved into it adds pump
crossings, not loads.

## Interface

**Bootstrap constraint.** The seed loads with no imports: it has no import section, and that empty
set is the stated set. Every OS effect is a command the seed issues and the host commits a reply
to, so the seed loads unchanged in wasmtime, Deno, the playground and the LSP. When the WASI
transport of [cli-design](../../internals/cli-design.md) replaces the pump, the commands map to
WASI p1 functions one to one; the command table is the interface under either transport, and no
port adds anything else.

**The host advertises; nothing is versioned in lockstep** (coordinator ruling). The host
publishes the commands it serves and the import surface it offers user programs: it stages the
list into the seed when a session starts, and `vl --version` prints it for tools. The seed checks
each command it needs against that list before issuing it, and a tool such as land-check checks
the imports and commands it needs; either refuses by naming the missing item. This replaces the
single `HOST_ABI` number. Why: a host older than a std that calls a new floor import failed as an
unrelated compile error, a lockstep mismatch that a number could only report as "different"; a
named refusal is correct by construction, and a host and seed no longer have to land together.

**Producer:** the seed's session (`cliNext`) issues commands. **Reader:** one host function,
`serve_command`, performs each. Commands, present and new:

| command | does | status |
|---|---|---|
| `CMD_READ_FILE`, `CMD_READ_FILE_BYTES`, `CMD_LIST_DIR` (with kinds), `CMD_REALPATH`, `CMD_READ_STDIN`, `CMD_READ_STDIN_BYTES` | read | present |
| `CMD_WRITE_FILE` | write text to a file | present |
| `CMD_PRINT_OUT`, `CMD_PRINT_ERR` | text to a stream | present |
| `CMD_VALIDATE` | wasmtime validates bytes; the validator text returns | present |
| `CMD_DEFINE`, `CMD_TEST_*`, `CMD_CHECK_*` | the worker pools | present |
| `CMD_DONE` | end of session with the exit code | present |
| `CMD_HOST_FACT` *name* | one fact: `isatty:{in,out,err}`, `env:<NAME>`, `seed:{path,size,hash,origin}`, `std:{origin,dir,hash}`, `host:build-id`, `tmp` | new |
| `CMD_WRITE_BYTES` *path or `-`* | raw bytes to a file or stdout; a `.wasm` never passes through the text channel | new |
| `CMD_WRITE_SEED` *path or `-`* | the resolved seed's bytes, which only the host holds | new |
| `CMD_MKDIRS`, `CMD_REMOVE` *path* | make a directory chain; remove a file the session wrote | new |
| `CMD_RUN_TOOL` *argv*, *cwd* | run a child process, capturing; reply with code, stdout, stderr | new |
| `CMD_RUN_MODULE` *path or bytes*, *args*, *defines*, *engine*, *terminal* | run a module on the floor; non-terminal replies with the exit code and captured output (`--batch`), terminal ends the session (`run`) | new |

`std:process.runProgram` and `std:env.getEnv` give user programs what `CMD_RUN_TOOL` and `env:`
give the seed; both reach the same host code (`proc_run`, `floor_env_get`).

**Every reply is keyed.** A session's result may depend only on its manifest key and its
transcript. Every `CMD_HOST_FACT` reply is either a manifest-key part (fixed before load:
`isatty`, `seed:*`, `std:*`, `host:*`, an `env:` name the cache already keys) or a transcript
entry the replay re-asks with no seed; every `CMD_RUN_TOOL` reply is a transcript entry keyed by
the tool's identity (`wasm_opt_id`), its argv and the hashes of its input files. A session that
asked a fact the replay cannot re-ask, or issued a non-terminal `CMD_RUN_MODULE` (its reply is
program output), stores nothing.

**A terminal command** is the last of a session. The host performs it after the seed returns and
its instance is dropped. A stored session is its effect commands in order (`CMD_PRINT_*`,
`CMD_WRITE_BYTES`, `CMD_MKDIRS`, `CMD_REMOVE`) and its terminal command, keyed as `check_cached`
keys a check. A hit replays the effects in order, then performs the terminal command with no seed
loaded, which keeps the cached `vl run` path
seed-free. A trap in the program is rendered by loading the seed on that error path only and
handing it the raw frames, so trap text has one renderer and the success path pays nothing.

## Entry points

- `scripts/vl-host/src/main.rs:pump_session`: the host's session loop, which `serve_command` replaces.
- `scripts/vl-host/src/main.rs:check_seed_abi`: the `HOST_ABI` check the advertisement replaces.
- `scripts/vl-host/src/main.rs:check_cached`: the session-as-cache-action pattern a terminal command extends.
- `scripts/vl-host/src/main.rs:read_module_key`: the replay reader, owned by `std-resolve`.
- `compiler/cli.vl:cliNext`: the seed's next command.
- `compiler/opt_pipe.vl:optPipeStart`: the fourth request loop, folded into the command table.

## How it is checked

Port 0 adds the first and third checks; the others exist. Neither is a new gate: both go in as rows
of `scripts/arch-ratchets-check.sh`, with a `scripts/ratchet-ledger.d/` entry.

- The seed's import count is zero, asserted on the built seed.
- A seed that needs a command the host does not advertise refuses, naming the command; land-check
  does the same for a floor import.
- The count of `std::env::var` reads in `main.rs` outside a named allowlist of pre-load knobs does
  not rise; a knob the seed can read arrives as `env:` instead.
- The compile cache's verify mode (`VL_COMPILE_CACHE_VERIFY=1`) compares a hit with a cold run, so
  a fact a session read but did not key reds the run.

## How it would be built

One PR per port, smallest risk first. A port deletes the Rust it replaces in the same PR. The
advertisement lands with port 1, the first port that adds a command; from then a port adds its
commands to the advertised list, and a seed on an older host refuses by name.

0. **One command loop**, a merge of arms into one enumeration with no new behaviour:
   `serve_command` absorbs `pump_session`'s, `compile_test_file_cold`'s and `CheckWorker`'s
   arms and `opt_pipeline`'s request codes. `opt_pipeline` keeps its own `wasmparser` validator,
   which overlaps its steps on a thread; that second validator is a known gap of this mechanism,
   closed by its own step after port 3 once its timing is measured.
1. **Dev-instrument reports and `$VL_INLAY_PROBE`.** The seed prints its own `$VL_*` reports
   through `CMD_PRINT_ERR` at the end of a compile, reading each knob as `env:`, and the inlay
   probe becomes a pump session, so it no longer calls `stage_program`. Developer instruments
   only; each has a gate reader pinning its output.
2. **One diagnostic renderer.** `build` and `run` render through `cli.vl`, with the
   invalid-module sentence and trap text built from the raw validator and trap strings.
   `display_col` goes.
3. **`vl build` onto the pump**, with `CMD_WRITE_BYTES`, `CMD_MKDIRS`, `CMD_REMOVE` and
   `CMD_RUN_TOOL`: the build driver, binaryen orchestration (with the `-O` cache folded into the
   session's transcript), the source-map writer. The build path stops calling `stage_program`;
   the function stays for `run`. Windows path slashing covers `-o` and the entry.
4. **`vl seed` and `vl std` reports**, with `CMD_HOST_FACT` and `CMD_WRITE_SEED`: the flag
   dispatch and report text move; the precompile, cache-file and dump writes stay as handlers.
5. **`vl run` onto the pump**, with `CMD_RUN_MODULE`: the run driver, the `--batch` loop,
   `--extern` parsing. This deletes `stage_program`, `has_template_hole`, `LinkOpts` and
   `CommandLine`, whose last readers go here. The PR quotes the cached `vl run` timing before
   and after.

The `js_engine.rs` wasm rewriting (the start-as-export copy and the companion module) is a
question for the emitter, which could produce that variant itself; it is not in this order.

## Open questions

None.
