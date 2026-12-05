# The native host is mechanism; the seed is the driver (`thin-host`)

[Architecture](../README.md) › [Proposals](README.md) › `thin-host`

**Status:** planned

**Invariant.** The seed imports nothing. Every decision the `vl` binary makes that depends on
argv, a file's contents or a host fact, and that does not require a loaded seed, is made in VL
inside the seed. The seed asks for an OS effect with one `CMD_*` command, and the host performs it
with no policy of its own. The Rust host keeps only the wasmtime embedding, the import surface of
user programs, the threads, the caches that exist to avoid loading the seed, and the paths that
must still work when the seed cannot load.

## Prevents by construction

A behaviour that exists twice: once in Rust for `build`/`run` and once in VL for `check`/`fmt`/`test`.
Two diagnostic renderers have to agree on a column shift (`display_col`). Two module-fetch drivers
exist: `stage_program` in the host and the pump's VL-driven fetch. Three hand-written `CMD_*` loops
exist: `pump_session`, `compile_test_file_cold` and `CheckWorker`. In each pair, one copy can be
fixed while the other is not.

It also prevents policy that dies with the host. `docs/internals/cli-design.md` already rules that
policy goes in VL so it survives the move to WASI (ROADMAP H-M2). This page says which code
follows that rule and in what order.

## What `vl` is today

The figures are measured at `origin/master` `eaf25e047e`. In total, `scripts/vl-host` is 13,215
lines.

| file | lines | class |
|---|---:|---|
| `src/main.rs` | 11,265 | 7,716 native, 3,549 could be VL (table below) |
| `src/js_engine.rs` | 745 | about 250 could be VL (wasm rewriting: `companion`, `start_as_export`); the rest is native (it launches a child that inherits stdio) |
| `src/compile_cache.rs` | 597 | native: it exists so that a cache hit never loads the seed (measured below) |
| `src/heap_names.rs` | 376 | native: it reads wasmparser's own validator operand stack |
| `build.rs` | 197 | native: a cargo build script (it already delegates std generation to `scripts/gen-std.vl`) |
| `src/std_embedded.rs` | 35 | generated `include_str!` table |

The seed already drives most of the CLI. It parses every command line (`compiler/cli_args.vl`) and
prints all help and usage errors (`cli_help.vl`). It runs `check`, `fmt`, `test` and `addr2line`
completely over the pump (`cli.vl`). The host still runs four subcommands itself: `run`, `build`,
`seed` and `std`. It reads back the parsed record (`parse_command_line`) and acts on it in Rust.

### `main.rs` by region

**N** means must be native, and the reason column says why. **V** means could be VL. A V line count
is an upper bound on what Rust deletes: the mechanism inside a V region, such as instantiating a
module or spawning a process, stays in the host as the handler of a command.

| lines | n | class | region | why native / what VL needs |
|---|---:|:-:|---|---|
| 1–68 | 68 | N | header, `mod` declarations | |
| 69–206 | 138 | N | colour gate, `Palette` | `isatty`; the print import styles a user program's output |
| 207–283 | 77 | N | `version_report` | has to work when the seed fails to load, which is when it is needed |
| 284–400 | 117 | V | `CommandLine` read-back | deleted once nothing acts on the record in Rust |
| 401–671 | 271 | V | std resolution, std hashes | host facts (dev tree, embedded std, `$VL_STD`) |
| 672–1231 | 560 | N | engine and GC configuration, GC stats log, seed GC headroom clock | wasmtime `Config`, a timer thread, the log hook |
| 1232–1264, 1412–1443 | 65 | N | guest string read-back | transport |
| 1265–1411, 1444–1486 | 190 | V | diagnostic rendering for `build`/`run` | already exists in VL (`cliFmtPretty`) |
| 1487–1932 | 446 | N | seed resolution, embedded and precompiled seed, seed `.cwasm` cache | runs before any seed exists |
| 1933–2096 | 164 | V | `vl seed`, `vl std` | host facts, bytes to stdout |
| 2097–2384 | 288 | N | loading and instantiating the compiler, compile lock | embedding |
| 2385–2643 | 259 | N | user-module `.cwasm` cache | `Module::serialize`, `unsafe deserialize` |
| 2644–2722 | 79 | V | module-key policy: `std:` mapping, project-root search | `CMD_LIST_DIR` already carries the entries |
| 2723–3015 | 293 | N | `RootIn`/`StrIn`/`BytesOut`/`StrOut`/`io_mem` | the bulk ABI transport |
| 3016–3069 | 54 | V | `has_template_hole`, a source scan in the host | the seed lexes the source anyway |
| 3070–3120 | 51 | N | staging the VL root and cwd | process facts |
| 3121–3312 | 192 | N | seed identity and stamp memo | it keys the seed cache before load |
| 3313–3469 | 157 | V | `stage_program`, the host-driven module-fetch loop | the pump's VL fetch replaces it |
| 3470–3524 | 55 | V | `LinkOpts` | the seed already parsed every flag |
| 3525–3676 | 152 | N | `compile_vl_located`, packing cache blobs | embedding, compile cache |
| 3677–3792 | 116 | V | invalid-module sentence rendering | the validator text arrives through `CMD_VALIDATE` |
| 3793–4169 | 377 | N | guest profiler, fuel, RSS, case deadline, SIGINT | wasmtime epochs and fuel, signals, `/proc` |
| 4170–4411 | 242 | N | `compile_vl_instance` | embedding; it shrinks as P4 moves its policy out |
| 4412–4849 | 438 | V | dev-instrument reports (`$VL_IR_SHADOW`, `$VL_CLS_CENSUS`, … 10 knobs) | each reads guest counters and prints them |
| 4850–4964 | 115 | N | print-import number formatting | the user program's import surface; the second `print` sink is the TS host |
| 4965–5009 | 45 | V | trap explanation text | a table of strings |
| 5010–5060 | 51 | N | `run_program` | embedding |
| 5061–6770 | 1,710 | N | the host floor (`std:fs`, `std:args`, `std:process`, `std:env`) and extern registration, with 170 lines of `#[cfg(test)]` | the user program's import surface |
| 6771–6907 | 137 | V | `--extern` value parsing | pure parsing |
| 6908–6998 | 91 | N | `instantiate_program` | embedding |
| 6999–7196 | 198 | V | the `run --batch` driver | a loop over cases; the per-case run is a command |
| 7197–7768 | 572 | V | binaryen orchestration: tool lookup, pass lists, the missing-tool notes, `--wat` | needs a process command; `wasm-opt` dominates the time |
| 7769–7996 | 228 | V | the `run` driver | needs a terminal run command (Interface) |
| 7997–9159 | 1,163 | N | test and check worker pools: threads, per-worker stores, memory headroom | threads; the seed has none |
| 9160–9293 | 134 | N | the `CMD_*` table, the fault-injection seam | |
| 9294–10187 | 894 | N | ABI check, `cli_pump`, check cache, `pump_session` | the pump itself; it shrinks in P0 |
| 10188–10384 | 197 | V | wasm name parsing, trap source frames, the `--source-map` writer | it reads `vl-src` rows the seed wrote |
| 10385–10516 | 132 | N | trap attribution statics, exit codes | |
| 10517–10576 | 60 | V | the text of the `report()` banner | the native fallback stays (open question 2) |
| 10577–10664 | 88 | N | `main`, the 576 MiB stack thread, OOM score | |
| 10665–10742 | 78 | V | the `$VL_INLAY_PROBE` test instrument | |
| 10743–10872 | 130 | N | the build compile-cache action, `wasm_opt_id` | the cache key is read before load |
| 10873–11265 | 393 | V | the `build` driver | |

The answer to the question: about **3,800 lines** of the host's 13,215 are policy that could run as VL. That is
3,549 in `main.rs` plus about 250 in `js_engine.rs`. About **9,400** are the embedding and stay
native. The largest native blocks are the user program's import surface (1,710), the worker pools
(1,163), the pump (894) and engine configuration (560). A "thin" host is therefore about 9,000
lines, not a few hundred. The 410-line `scripts/wasmtime-host.rs` spike is thin because it has no
caches, pools, profiler or floor.

### Measurements

These were taken on this container with a release host and a warm seed `.cwasm`, averaging 20 runs.

| command | cache on | `VL_COMPILE_CACHE=0` |
|---|---:|---:|
| `/bin/true` (process floor) | 2.5 ms | |
| `vl --help` (parsed in the seed) | 2 ms | 18.5 ms |
| `vl run hello.wasm` | 4 ms | 18.3 ms |
| `vl run hello.vl` | 3 ms | 24.8 ms |
| `vl check hello.vl` | 3 ms | 21.1 ms |
| `vl --version` (no seed; hashes the 7.6 MB seed) | 18.8 ms | 18.8 ms |

- **A port adds no seed load.** Every uncached command already instantiates the seed to parse its
  argv, for about 15 ms. Policy moved into the seed runs in an instance that already exists, and
  costs one pump crossing per command (bulk, through `ioMem`).
- **The cache is the fast path, and it has to survive the ports.** A cache hit skips the seed and
  runs in 2 to 4 ms. That is why `compile_cache.rs` is native, and why `run` needs a terminal
  command (Interface).
- **Walking files.** A VL walk through `std:fs` (`listDir` and then `pathKind` on each entry) took
  330 ms over this checkout's 31.7k entries in 967 directories. `find` took 118 ms. The difference is
  the extra `stat` per entry: `listDir` does not return the kind. `CMD_LIST_DIR` does (`dir_listing`
  prefixes each entry with `1` or `0`), so a walk over the pump does not pay the `stat`. This
  also argues against a driver built outside the seed on `std:fs`.

## Interface

**The bootstrap constraint.** The seed's import section stays empty: today it has no import
section and 531 exports. That empty set is the stated set. The seed loads in any embedder (wasmtime,
deno, the browser playground, the LSP) with no imports, and it carries no `std:fs` or `std:process`
dependency. All I/O is a command the seed issues and the host commits a reply to. Each port adds
commands, never imports. `HOST_ABI` (`check_seed_abi`) versions the table.

**The driver lives in the seed and not in a separate VL program.** A separate driver built on
`std:fs` and `std:process` would need a new import that compiles and instantiates the seed. That is the
pump again in another shape. It would add a second module load to every command, and its walk
would pay the `stat` measured above. Writing the driver in the seed keeps one instance per command
and one interface.

The command set a VL driver calls has three parts. **Present** means the command exists now.

| command | does | status |
|---|---|---|
| `CMD_READ_FILE`, `CMD_READ_FILE_BYTES`, `CMD_WRITE_FILE`, `CMD_LIST_DIR` (with kinds), `CMD_REALPATH`, `CMD_READ_STDIN`, `CMD_READ_STDIN_BYTES` | file and stdin I/O | present |
| `CMD_PRINT_OUT`, `CMD_PRINT_ERR` | text to a stream | present |
| `CMD_VALIDATE` | wasmtime validates bytes; the validator text comes back | present |
| `CMD_DEFINE`, `CMD_TEST_*`, `CMD_CHECK_*` | test and check pools (threads) | present |
| `CMD_DONE` | end of session, with the exit code | present |
| `CMD_HOST_FACT` *name* | one string fact: `isatty:{in,out,err}`, `env:<NAME>`, `seed:{path,size,hash,origin}`, `std:{origin,list}`, `std-embedded:<name>`, `host:build-id`, `tmp` | new (P1) |
| `CMD_WRITE_OUT_BYTES` | raw bytes to stdout (`vl seed`, `vl build -o -`) | new (P1) |
| `CMD_RUN_TOOL` *argv*, *cwd* | run a child process, capturing its output; replies with the code, stdout and stderr | new (P4b) |
| `CMD_RUN_MODULE` *bytes*, *args*, *defines*, *engine* | **terminal**: the seed's instance is dropped and the host runs the module with the floor, so the program's exit code is the session's | new (P5) |

`std:process.runProgram` and `std:env.getEnv` already offer what `CMD_RUN_TOOL` and `env:` do to
user programs. The commands give the import-free seed the same effects. They are the same host
code (`proc_run`, `floor_env_get`) reached through the command loop.

**A terminal command** is the last command of a session. The host performs it after the seed has
returned, so the compile cache stores the session as everything before that command. That is
the module bytes and the printed lines, keyed by the transcript as `check_cached` keys a check
today. A hit replays the stored result and then performs the terminal command, with no seed
loaded. This is what keeps `vl run hello.vl` at 3 ms after `run` moves into the seed.

## How it would be built

There is one later PR per port, ordered smallest risk first. Each port deletes the Rust region it
replaces in the same PR, so the policy never exists in both languages. Each port that adds a
command bumps `HOST_ABI` and lands a host rebuild and a seed refresh together (open question 1).

0. **One command loop** (a merge, with no new behaviour). `pump_session`, `compile_test_file_cold`
   and `CheckWorker` each service `CMD_*` by hand. One `serve_command(store, inst, cmd, sink)` owns
   every command. Under the coordinator's ruling it is deletion-only, and every later port then
   adds a command in one place.
1. **`vl seed` and `vl std`** (164 lines). They need `CMD_HOST_FACT` and `CMD_WRITE_OUT_BYTES`.
   They have low traffic, their output is pinned by `tests/vl/std_cmd.test.vl`, `tests/node/std_embedded.ts` and
   `scripts/seed-provenance.vl`,
   and they take no compile path.
2. **Dev-instrument reports** (438 lines). The seed prints its own `$VL_*` reports through
   `CMD_PRINT_ERR` at the end of a compile and reads each knob through `env:`. This covers only
   developer instruments, and each one has a gate reader that pins its output.
3. **One diagnostic renderer** (190 + 116 + 45 lines). `build` and `run` render through
   `cli.vl`'s renderer, with the invalid-module sentence and the trap text built from the raw
   validator and trap strings. This deletes the second producer that `display_col` exists to keep
   in step.
4. **`vl build` onto the pump.** 4a covers the driver, `stage_program`, `has_template_hole`,
   `LinkOpts` and the read-back of `CommandLine` that `build` uses: 393 + 157 + 54 + 55 lines.
   Module fetch is the pump's, emitting happens in the same instance, and validation is
   `CMD_VALIDATE`. 4b covers binaryen orchestration and the source-map writer (572 + 197 lines)
   over `CMD_RUN_TOOL`. Binaryen runs for seconds, so the crossings cost nothing that shows.
5. **`vl run` onto the pump** (228 + 198 + 137 + the rest of `CommandLine`). This adds
   `CMD_RUN_MODULE` as a terminal command, a per-case loop for `--batch`, and `--extern` values
   parsed in the seed. The cached fast path has to stay at its current time (the 3 to 4 ms in
   Measurements), and the port PR quotes that measurement.
6. **std resolution and module-key policy** (271 + 79 lines). These go last because the order of
   precedence is a security surface (D1573, D1574, and the hostile-checkout finding in
   `engineering-review-2026-11.md`). The seed decides, from `CMD_HOST_FACT`, and the host only
   reports facts. Seed resolution stays native, because it runs before any seed exists.

After port 6, the native host is the N column above plus the command handlers. `main.rs` drops
from 11,265 lines to about 7,900. The ports add about the same number of VL lines to
`compiler/cli*.vl` as they delete from Rust; a port is a move, not a rewrite.

The `js_engine.rs` wasm rewriting is a compiler question rather than a host port. The emitter
could produce the start-as-export variant itself. It is listed here but is not in the order.

## Open questions

1. **Lockstep versus negotiation.** Every new command bumps `HOST_ABI`, so each port needs a new host
   binary and a new seed together, and the shared host is rebuilt only after merge (`rules-host.md`).
   An alternative is for the host to advertise its command set, with the seed refusing a command
   the host lacks by name. That costs one export and removes the lockstep. Which one?
2. **The crash path.** Exit 70 and the `report()` banner run after the seed has trapped. A VL
   renderer would need a fresh instance of the seed that just failed. Does the native banner stay
   as the fallback, so that only the non-crash path moves (60 lines), or does it stay whole?
3. **`--version` without a seed.** It stays native so that it can diagnose a seed that will not
   load. Should its seed-hash line keep hashing 7.6 MB on every call (18.8 ms), or read the
   `<seed>.key` memo that the cache already writes?
4. **`--engine=node|bun|deno`.** The engine launch inherits stdio and stays native. Its discovery
   and Deno permission policy (about 100 lines) could move with P5. Is that worth a command that
   says "spawn with inherited stdio", or does it stay with the launch?
