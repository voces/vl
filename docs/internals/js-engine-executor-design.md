# `vl run --engine`: running a program on an external JS engine

**Status:** design, nothing built. The owner's ruling of 2026-11-29 on the compiler review's row 16:
the native collector is not to be redesigned. Game clients run in the browser and already get its
generational collector, and a server has no 60 fps budget. Instead `vl run` can execute a program on
an external JS engine when asked, with wasmtime staying the default. The frame probe that ruling
read is `bench/frame-probe/README.md`.

This note answers the five questions the ruling's brief set, in order. Each claim is a measurement on
master `3d14966e1` plus #10922 on one 4-core box, Node 22.23.5, Bun 1.4.4 and Deno 2.9.6, unless it
says otherwise.

## 1. The CLI

    vl run [--engine=wasmtime|deno|node|bun|js] <file.vl | file.wasm> [-- args...]

- **`wasmtime` is the default** and the only engine `vl run` needs. Nothing changes for a user
  who never passes the flag.
- **`deno`, `node` and `bun` name one engine.** Each is found on `PATH` by that name, or at the path
  in `$VL_DENO`, `$VL_NODE` or `$VL_BUN`. Nothing is configured in a file.
- **`js` is the first of `node`, `bun`, `deno` found**, in that order: the common one first, then
  the fast one. It is the spelling for "any browser-class engine". No `auto` is offered, because
  wasmtime is always present and "auto" would only ever mean it.
- **A missing engine exits 2**, the usage code, naming the binary and the override:
  `vl run --engine=bun: no \`bun\` on PATH (install Bun, or set $VL_BUN to its path)`.
- **A too-old engine exits 2 too.** The shim compiles the module before it runs anything, and a
  `WebAssembly.CompileError` on a WasmGC opcode is reported as
  `vl run --engine=node: node v20.11.0 cannot load this module (it needs WasmGC; tested on Node 22, Bun 1.4, Deno 2.9)`.
- **The flag composes with the rest.** `vl run --engine=node file.vl` compiles with the seed as
  today, then hands the module to the engine. `--extern name=value` passes through, and so do the
  program's own arguments after `--`.

The host launches the engine as a child process, with the program's stdin, stdout and stderr
inherited. Its exit code becomes `vl run`'s.

## 2. The host-import shim

One shim serves all three engines. It is plain JavaScript written against `node:*` modules, which
Deno and Bun both provide, so there is no per-engine copy. The measurement:
- a 20-line `.mjs` loader ran the same VL module unchanged under `node`, `bun` and
  `deno run --allow-read`;
- 134 corpus programs sampled from `tests/cases` (every 60th `@run` case, `modules/` excluded) gave
  stdout and exit code identical to wasmtime's on Node and on Bun;
- Bun is JavaScriptCore, so WasmGC runs on all three engine families.

The shim ships inside the `vl` binary, as the seed does, and is written to the cache directory once.
`compiler/vlHostImports.ts`, which the playground and the tests already share, is its print half.

### What `vl run` provides today, and each engine's equivalent

| import (module `imports`) | wasmtime host | shim (`node:*`, all three engines) | gap |
| --- | --- | --- | --- |
| `__print_i32__`, `__print_i64__`, `__print_f32__`, `__print_f64__`, `__print_bool__` | `println!` | `process.stdout.write`, `String(v)` (JS `String` is the host's rendering rule already) | none |
| `__print_char__`, `__print_str_flush__` | byte buffer, line out | byte buffer, `TextDecoder`, line out | none |
| `extern.nowMillis` | `SystemTime` | `BigInt(Date.now())` | none |
| `__args_count__`, `__args_get__` | `std::env::args` after `--` | `process.argv` after the shim's own | the `u8[]` result (below) |
| `__env_get__` | `std::env::var` | `process.env` | Deno needs `--allow-env` |
| `__fs_read__`, `__fs_write__`, `__fs_list__`, `__fs_stat__`, `__fs_size__`, `__fs_read_range__`, `__fs_write_at__`, `__fs_errno__` | `std::fs` | `node:fs` sync calls; `errno` from the thrown error's `code` mapped to the host's numbers | Deno needs `--allow-read`/`--allow-write`; the `u8[]` arguments and results |
| `__fs_read_into__`, `__fs_write_from__` (the `memory` rows) | `std::fs` into the module's memory | `node:fs` `readSync`/`writeSync` into `new Uint8Array(memory.buffer, addr, len)` | none: memory is a JS-visible buffer |
| `__proc_run__`, `__proc_out__`, `__proc_err__` | `std::process::Command` | `node:child_process` `spawnSync`, the NUL-separated block split as the host splits it | Deno needs `--allow-run`; the `u8[]` arguments and results |
| `__proc_exit__` | `std::process::exit` | `process.exit(code)` after flushing | none |
| `--extern` globals | written into the module's globals | the same, by `WebAssembly.Global` before instantiation | none for scalar globals |

The 17 rows are `FS_FLOOR` in `compiler/check_intrinsics.vl`, the one list of the floor. The shim reads
the same table, as `tests/support/hostFloor.ts` already does to stub it.

### The one real gap: `u8[]` cannot cross into JavaScript

Every floor row except the two memory rows takes or returns a `u8[]`. That is a WasmGC struct in the
module's own rec group. The wasmtime host builds and reads it by reflecting the import's own
`StructType` (`u8_list_types`, scripts/vl-host/src/main.rs). JavaScript's WebAssembly API has no way
to construct a GC struct or array, or to index one. The module exports only `memory` (measured on a
program reading a file and its arguments). So **the shim needs four exports from the module**,
emitted only when the program imports any floor row:

    __vl_u8_new(len: i32) -> (ref $u8list)       // a u8[] of length len, zeroed
    __vl_u8_len(list: (ref $u8list)) -> i32
    __vl_u8_get(list, i: i32) -> i32
    __vl_u8_set(list, i: i32, b: i32)

That is the only compiler change this design needs. It is an emitter change, small and testable: the
four exports, and a `vl_*` test that a floor program exports them and a print-only one does not. A
byte-at-a-time copy is slow for a large file. If a program measures it, the next step is a bulk
copy through the module's memory, which the two memory rows already use. Not before.

### Deno's permissions

`vl run` on wasmtime grants the program the whole floor. On Deno the host passes the permissions the
floor's rows need, derived from the module's imports: `--allow-read` for any `__fs_read*`,
`__fs_list__`, `__fs_stat__` or `__fs_size__`; `--allow-write` for any `__fs_write*`;
`--allow-env` for `__env_get__`; `--allow-run` for `__proc_run__`. A module that imports none of them
runs with no permission at all. `$VL_DENO_FLAGS` replaces the derived set for a user who wants less.
If Deno then refuses a call, the shim does not stub it. It exits 1 naming the row and the
permission: `vl run --engine=deno: \`std:process\` runProgram needs --allow-run, which
$VL_DENO_FLAGS withholds`.

### Not supported on a JS engine, refused at launch

- **`--shared-memory` modules.** Wasm threads in JavaScript need workers, and the floor has none.
  Exit 2: `vl run --engine=node: a --shared-memory module runs on wasmtime only`.
- **`vl test`.** The test runner calls the module's exports in a loop and stays on wasmtime.
  `--engine` is `vl run`'s flag only.

## 3. Behaviour parity, as a gate

**The gate** is the corpus oracle on each engine, compared with wasmtime: every `@run` case built
once by the seed, run on wasmtime and on the engine, with stdout and exit code compared exactly. A
case whose difference is the design's goes in an `EXPECTED_ENGINE_DIVERGENCES` list beside the oracle's
existing one, with its reason.

**Which engines run in CI: Node and Bun.**
- Node is V8, the engine of Chrome, and Bun is JavaScriptCore, the engine of Safari. Together they
  are the two browser engines a game client meets, and they give the review's item 22 its second
  and third engine.
- Deno is V8 too, so in CI it would repeat Node at a higher cost. It stays a supported `--engine`,
  checked only by a smoke row: hello-world plus one floor program.

**Cost.** Measured per run on 134 prebuilt corpus modules: wasmtime about 3 ms, Bun 9 ms, Node 29 ms,
Deno 40 ms. The corpus holds about 9,500 `@run` programs, so serially Bun is about 1.4 min and Node
about 4.6 min. On a 4-core CI shard each is a minute or two. They are two new `ci-engine` jobs beside
`ci-native`, each building the corpus once. Neither job enters `scripts/gate.sh`'s CPU budget: CI
runs them, and they are listed in `ci_proof_test.ts`.

## 4. Traps and error reporting

A wasm trap on a JS engine is a `WebAssembly.RuntimeError` whose message varies by engine. V8 says
`unreachable`, `divide by zero` or `array element access out of bounds`; JavaScriptCore words them
differently. The shim catches it at the top level and prints what `vl run` prints on wasmtime
(`report`, scripts/vl-host/src/main.rs): an `Error:` line with one cause per trap kind, then
`vl source frames (innermost first):`, then the trap's `note:` where the host has one. It exits 1,
as a program trap does on wasmtime.

The stack gets `vl-src` line mapping through `compiler/vlSrcSection.ts`, which the playground already
uses. V8 and JavaScriptCore both report wasm frames as a function index and a byte offset in
`error.stack`, which `sourceFrames` maps to `file.vl:line`. Frames the engine does not report, such
as inlined ones, print as the engine gives them, and the cause line is always printed. A trap
inside the shim itself, a host bug, exits 70 with the shim's own stack, as a compiler trap does
today.

The parity gate compares the trap's cause word and exit code, never the stack text.

## 5. Against the Deno-deprecation plan's J1

**This supersedes J1's end state for the product, and leaves its harness half standing.**
- J1 (`docs/internals/deno-deprecation.md`) moves the last four tests that execute wasm under V8
  onto the native runner, so that "Deno never executes wasm".
- That half stands. The project's tests run on wasmtime, and Deno leaves the harness as J2 plans.
- The ruling makes Deno, Node and Bun optional *product* executors, run by a user who asks. That
  is a runtime the user installs, not a dependency of the project, so the north star (no Deno in
  the project's own build and tests) is unchanged.
- The shim is plain JavaScript on `node:*` and needs no Deno at all.
- `deno-deprecation.md` is re-scoped in this PR to say so, citing the owner's ruling.

## Order of work, if this is adopted

1. The four `__vl_u8_*` exports, with their test (emitter).
2. The shim and `vl run --engine` (host). Smoke on all three engines.
3. The `ci-engine` jobs for Node and Bun over the corpus, with the divergence list.

Each step is one PR.
