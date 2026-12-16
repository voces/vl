# The seed drives `vl`; the native host decides nothing (`thin-host`)

[Architecture](../README.md) › [Proposals](README.md) › `thin-host`

**Status:** planned; step 2's refusal and trap-report halves are built, the trap report for every
host (each engine's kind named from its trap text, the test runner's one-line cause, and the
playground through `compiler/trapHost.ts`), and the invalid-module report renders in
`compiler/invalid_report.vl` for `build` and `run` (the host keeps `heap_names.rs`, a validator
re-run fact); `vl check --codegen` renders its own beside it (`cli.vl`, sharing
`emitFnSpanWhere`), the TS hosts carry a copy (`lsp/src/claimFallback.ts`) until they call the
seed's exports, and the host owns exit 70 and `claims_taken` and chooses which claim text a call
site prints (`invalid_claims`' mode) until step 3 moves the build and run drivers; the hosts still
read wasm frame offsets off a JavaScript engine's stack (`engine_shim.mjs`, `compiler/trapHost.ts`)
until step 2 stages the raw stack, and `trapHeadOf` copies wasmtime's trap text for the engines
that have none; the JS hosts read the seed's module gate (`srcNeedsModules`) and the native host
keeps its mirror until step 5

**Invariant.** Every decision of `vl` that no seed-free path also needs is made in the seed; the
host answers each `CMD_*` with an effect or a fact and decides nothing.

## Prevents by construction

A behaviour implemented twice, once in a host (the Rust host, the engine shim or a TS host) and once
in VL, where one copy is fixed and the other is not, as a source column the host printed had to
stay in step with `cli.vl`'s. The host's `stage_program` drives a module fetch beside the pump's
VL-driven fetch. Four loops service seed
requests by hand: `pump_session`, `compile_test_file_cold`, `CheckWorker`, and `opt_pipeline`'s
`optPipeStart`/`optPipeResume` loop, whose request codes sit outside `CMD_*` and whose validation
goes through `wasmparser` while `CMD_VALIDATE` goes through wasmtime.

It also prevents policy dying with the host: [cli-design](../../internals/cli-design.md) already
rules that policy is VL so it survives the WASI transport.

## How it works

The seed parses every command line but a prebuilt module's run (`cli_args.vl`), prints all help and usage errors
(`cli_help.vl`), and runs `check`, `fmt`, `test` and `addr2line` entirely over the pump
(`cli.vl`). `run`, `build`, `seed` and `std` still read the parsed record back in Rust and act on
it. Under this mechanism they become pump sessions too.

What stays native is what cannot run in the seed or must run without it:

- **Before or without a seed:** seed resolution and its `.cwasm` cache; std resolution, which
  [`std-resolve`](../std-resolve.md) owns as one producer and which the compile cache's replay
  and `vl --version` read with no seed loaded; the compile cache itself, whose purpose is to skip
  loading the seed; the crash banner for a trap inside the seed, which must work when the guest
  is what died (coordinator ruling); choosing how the seed itself runs, which happens before
  any guest exists; and running a module `vl build` already wrote when the command line is
  `vl run <module.wasm> [args] [-- args]` with no flag, which the host reads to the record
  `cli_args.vl` parses it to, because a module needs no compiler and a cold seed costs a whole JIT
  (D19678). `tests/vl/run_prebuilt.test.vl` holds the two parses equal; any flag goes to the seed. `--version` stays native so it can report a seed that will not load, and it
  reads the seed's provenance rather than its bytes (coordinator ruling): it prints one seed
  identity, the SHA-256 that `seed_identity` produces and memoizes in `<seed>.key`, which
  `build.rs` computes the same way for an embedded seed and `CMD_HOST_FACT seed:hash` also
  answers. It hashes the bytes only when no sidecar matches, and says so on the line. Why: it
  need not re-read a seed the cache already identified.
- **`--engine`:** finding an engine binary (the `PATH` and `$VL_*` search) is a native fact the
  host answers. Which engine to use, its refusals (no engine found, `--shared-memory` off
  wasmtime) and the Deno permission flags are policy after the seed loads, so they are VL
  (coordinator ruling) and reach the host as `CMD_RUN_MODULE`'s *engine* argument; that also
  ends today's two producers of the `--shared-memory` refusal (`cli_args.vl` and `js_engine.rs`).
- **The wasmtime embedding:** engine and GC configuration, the seed's stack thread, the guest
  profiler, fuel, epochs and signals, module caches, and the guest string transport.
- **The user program's import surface:** the host floor (`std:fs`, `std:args`, `std:process`,
  `std:env`), externs, and the print import with its number formatting and colour.
- **Threads:** the test and check worker pools.
- **The command handlers** themselves.

Everything else in the host is policy: the `build` and `run` drivers, diagnostic and
invalid-module rendering, binaryen orchestration, `--extern` value parsing, the `--batch` loop,
the dev-instrument reports, the source-map writer, and the text of the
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

**The host advertises its commands and imports; nothing is versioned in lockstep** (coordinator
ruling). The host publishes the commands it serves and the import surface it offers user
programs: it stages the list into the seed when a session starts, and `vl --version` prints it
for tools. The list is derived from `serve_command`'s command enumeration and the floor linker's
definitions, never kept beside them, so the advertisement and what is served are one fact. The
seed checks each command it needs against the list before issuing it, and a tool such as
land-check checks the imports and commands it needs; either refuses by naming the missing item.
A host that stages no list predates the advertisement, and the seed refuses it as such: absent
is a mismatch, not a pass. In the other direction the host probes each seed export it calls by
name and refuses by name. Why: a std that called a floor import the host lacked failed as an
unrelated compile error, and no number covered it; a named refusal is correct by construction,
and a host and seed no longer have to land together.

**The transport keeps one generation number.** The string element unit and the staging-window
packing cannot be advertised: a disagreement there decodes the advertisement itself wrongly and
produces wrong output at exit 0. They keep a single transport generation, checked before
anything is staged and refused on mismatch, as `check_seed_abi` does today. Only the command
table and the import surface leave `HOST_ABI`.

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
| `CMD_CACHE_GET` *kind*, *key*; `CMD_CACHE_PUT` *bytes* | the guest's own compile-cache entry (`vl type`'s listing): a hit replies with the stored bytes; a miss records module reads until the put stores the bytes under them | present |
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
the tool's identity (`wasm_opt_id`), its argv and the hashes of its input files. A
`CMD_CACHE_GET` is keyed on the seed, the guest's key, the root and the cwd, and its entry's
transcript is the module reads between the get and the put, so a hit is what a fresh compute
would put. A session that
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
- `scripts/vl-host/src/main.rs:check_seed_abi`: today's `HOST_ABI` check; it narrows to the
  transport generation, and its command-table half becomes the advertisement.
- `compiler/driver.vl:hostAbi`: the seed's side of that number.
- `scripts/vl-host/src/main.rs:check_cached`: the session-as-cache-action pattern a terminal command extends.
- `scripts/vl-host/src/main.rs:read_module_key`: the replay reader, owned by `std-resolve`.
- `compiler/cli.vl:cliNext`: the seed's next command.
- `compiler/trap_report.vl:trapReportBuild`: the one renderer of a trapped program's report, with
  `trapCauseBuild` for the test runner's line; `compiler/trapHost.ts` hands it a JS engine's frames.
- `compiler/invalid_report.vl:invalidReportOut`: the renderer of an engine-refused module for
  `build` and `run`, with `invalidClaimsOut` for a declined IR claim.
- `compiler/opt_pipe.vl:optPipeStart`: the fourth request loop, folded into the command table.

## How it is checked

Port 0 adds the import-count and `std::env::var` rows to `scripts/arch-ratchets-check.sh` (with a
`scripts/ratchet-ledger.d/` entry), not a new gate. Port 1 adds the refusal test with the
advertisement. The transport check and the cache verify mode exist.

- The seed's import count is zero, asserted on the built seed.
- A host advertising one command fewer makes the seed refuse, naming the command; a host
  staging no list is refused as predating the advertisement; land-check refuses a missing floor
  import by name.
- A seed and host on different transport generations refuse before anything is staged.
- The count of `std::env::var` reads in `main.rs` outside a named allowlist of pre-load knobs does
  not rise; a knob the seed can read arrives as `env:` instead.
- The compile cache's verify mode (`VL_COMPILE_CACHE_VERIFY=1`) compares a hit with a cold run, so
  a fact a session read but did not key reds the run.

## How it would be built

One PR per port, smallest risk first. A port deletes the Rust it replaces in the same PR. The
advertisement lands with port 1, which adds `CMD_HOST_FACT` for `env:` facts; later ports add
their commands (and port 4 the `seed:` and `std:` facts) to the advertised list, and a seed on an
older host refuses by name.

0. **One command loop**, a merge of arms into one enumeration with no new behaviour:
   `serve_command` absorbs `pump_session`'s, `compile_test_file_cold`'s and `CheckWorker`'s
   arms and `opt_pipeline`'s request codes. `opt_pipeline` keeps its own `wasmparser` validator,
   which overlaps its steps on a thread; that second validator is a known gap of this mechanism,
   closed by its own step after port 3 once its timing is measured.
1. **The advertisement, dev-instrument reports and `$VL_INLAY_PROBE`.** The seed prints its own `$VL_*` reports
   through `CMD_PRINT_ERR` at the end of a compile, reading each knob as `env:`, and the inlay
   probe becomes a pump session, so it no longer calls `stage_program`. Developer instruments
   only; each has a gate reader pinning its output.
2. **One diagnostic renderer.** `build` and `run` render through `cli.vl`, with the
   invalid-module sentence and trap text built from the raw validator and trap strings.
   `display_col` goes. The test runner's one-line trap cause and the playground's frames block
   move onto the same renderer, and a JavaScript engine's trap is staged as its raw stack and the
   module-rewrite delta, the seed reading the frame offsets (`addr2line.vl:a2lLocation`).
3. **`vl build` onto the pump**, with `CMD_WRITE_BYTES`, `CMD_MKDIRS`, `CMD_REMOVE` and
   `CMD_RUN_TOOL`: the build driver, binaryen orchestration (with the `-O` cache folded into the
   session's transcript), the source-map writer. The build path stops calling `stage_program`;
   the function stays for `run`. Windows path slashing covers `-o` and the entry.
4. **`vl seed` and `vl std` reports**, with the `seed:` and `std:` facts and `CMD_WRITE_SEED`: the flag
   dispatch and report text move; the precompile, cache-file and dump writes stay as handlers.
5. **`vl run` onto the pump**, with `CMD_RUN_MODULE`: the run driver, the `--batch` loop,
   `--extern` parsing. This deletes `stage_program` with the module gate inside it,
   `has_template_hole`, `has_home_method` and `std_embedded::HOME_METHODS`, `LinkOpts` and
   `CommandLine`, whose last readers go here; `tests/vl/module_gate.test.vl` grades that mirror
   by behaviour through `vl run` until then. The PR quotes the cached `vl run` timing before
   and after.


## Open questions

None.

**Known gap.** Every copy of the module gate is a text scan, a superset of the driver's token
scan (`compiler/driver.vl:modScan`): a spelling the text scan sees and the token scan does not
(`.includes(` inside a comment) arms a fetch loop that fetches nothing. It costs a loop, never
an answer; the gap closes when the gate reads the driver's scan.
