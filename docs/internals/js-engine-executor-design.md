# `vl run --engine`: running a program on an external JS engine

**Status:** built in `vl run --engine` (`scripts/vl-host/src/js_engine.rs`, `engine_shim.mjs`),
and gated in CI on Node and Bun over the whole corpus (§3). The owner's ruling of 2026-11-29 on the compiler
review's row 16: the native collector is not to be redesigned. Game clients run in the browser and
already get its generational collector, and a server has no 60 fps budget. Instead `vl run` can
execute a program on an external JS engine when asked, with wasmtime staying the default. The frame
probe that ruling read is `bench/frame-probe/README.md`.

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
`runtime/loader.js`, which the playground and the tests already share, is its print half.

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
| `__proc_spawn__`, `__proc_out__`, `__proc_err__` | `std::process::Command` | `node:child_process` `spawnSync`, the NUL-separated block split as the host splits it | Deno needs `--allow-run`; the `u8[]` arguments and results |
| `__proc_exit__` | `std::process::exit` | `process.exit(code)` after flushing | none |
| `--extern` globals | written into the module's globals | the same, by `WebAssembly.Global` before instantiation | none for scalar globals |

The 17 rows are `FS_FLOOR` in `compiler/check_intrinsics.vl`, the one list of the floor. The shim
implements each by name; `tests/vl/engine.test.vl` fails when its set and `FS_FLOOR`'s differ.

### The one real gap: `u8[]` cannot cross into JavaScript, and how it is closed

Every floor row except the two memory rows takes or returns a `u8[]`. That is a WasmGC struct
`{backing: (ref (array i8)), len, cap}` in the module's own rec group. The wasmtime host builds and
reads it by reflecting the import's own `StructType` (`u8_list_types`, scripts/vl-host/src/main.rs).
JavaScript's WebAssembly API has no way to construct a GC struct or array, or to index one.

**It is closed by the program's own exports.** A program that crosses a `u8[]` exports helpers
that build and read one inside the module: `__vl_u8_new__`, `__vl_u8_set__`, `__vl_u8_from__`,
`__vl_u8_len__` and `__vl_u8_get__` ([`js-embed`](../architecture/js-embed.md)). Every
value the shim hands in is therefore one the module allocated, as an `-O3` build's
`--closed-world` assumes. No second module is involved, and nothing depends on the engine
canonicalising types across modules. The shim reaches the helpers through the JS loader
(`runtime/loader.js`, written beside it), whose handle offers `u8In` and `u8Out`.
`tests/vl/engine.test.vl` pins this with a program whose types include a self-recursive record, a
mutually recursive pair and several rec groups, and with a program that only writes through the
floor, on every installed engine.

A program's top level is its start function, which runs inside instantiation, before JavaScript
holds the exported `memory` that `__fs_read_into__` and `__fs_write_from__` read and write. The
loader therefore moves the start function to an export in its own copy of the module and runs it
once the instance exists. Each trap frame offset in `trap.txt` is mapped back by the loader's
`codeOffsetDelta`, so the host renders the module `vl` wrote, unchanged.

A byte-at-a-time copy is slow for a large file. If a program measures it, the next step is a bulk
copy through the module's memory, which the two memory rows already use. Not before.

### Deno's permissions

`vl run` on wasmtime grants the program the whole floor. On Deno the host passes the permissions the
floor's rows need, derived from the module's imports: `--allow-read` for any `__fs_read*`,
`__fs_list__`, `__fs_stat__` or `__fs_size__`; `--allow-write` for any `__fs_write*`;
`--allow-env` for `__env_get__`; `--allow-run` for `__proc_spawn__`. A module that imports none of them
runs with no permission at all. `$VL_DENO_FLAGS` replaces the derived set for a user who wants less.
If Deno then refuses a call, the shim does not stub it. It exits 1 naming the row and the
permission: `vl run --engine=deno: \`__proc_run__\` needs --allow-run, which $VL_DENO_FLAGS
withholds` (pinned in `tests/vl/engine.test.vl`). The shim itself reads and writes only its own
scratch directory, which it is granted by path.

### Not supported on a JS engine, refused at launch

- **`--shared-memory` modules.** Wasm threads in JavaScript need workers, and the floor has none.
  Exit 2: `vl run --engine=node: a --shared-memory module runs on wasmtime only`.
- **`vl test`.** The test runner calls the module's exports in a loop and stays on wasmtime.
  `--engine` is `vl run`'s flag only.

## 3. Behaviour parity, as a gate

**The gate** is `scripts/engine-parity.vl`, run in CI's `ci-release-shape` job for Node and Bun at
once (`--engine=node,bun`). It takes the parity set of `@run` cases under `tests/cases`: each
directory's first two, every case that pins a trap, and every case that reaches a host import
through a std module or a host intrinsic (136 of about 9,000); `--all` takes every case. Why the set and not the corpus (owner
ruling, 2026-12-15): the compiler emits one module for every engine, so a miscompile prints the
same wrong answer on wasmtime and on each JS engine, and the corpus oracle already catches it there.
A second engine can disagree only on the JS host glue (print, the `u8[]` crossing, the shim's
imports), a trap's mapping, and what a wasm feature or limit does on that engine, and the set
reaches each of those. Over the whole corpus the gate never had a divergence (8,071 of 8,071 agreed
at its start), at about 1,000 CPU-s a run. Each case compiles once
(`vl check --codegen` keeping the module, the bytes `vl run` builds), and each directory's modules go
through `vl run --batch --out-dir` on wasmtime and on each engine; a case with no kept module runs
from source on every face. Every case's stdout
must be identical, and it must fail on both faces or on neither. A difference the design owns goes
in `scripts/engine-parity-divergences.txt`. Each entry cites a filed row and a reason. The list
only shrinks: an entry whose case agrees again fails the gate. The list starts empty. `--require`
makes a missing engine a failure in CI; locally it is a printed skip.

**Which engines run in CI: Node and Bun.**
- Node is V8, the engine of Chrome, and Bun is JavaScriptCore, the engine of Safari. Together they
  are the two browser engines a game client meets, and they are the review's item 22, a second and
  third engine in CI.
- Deno is V8 too, so in CI it would repeat Node at a higher cost. It stays a supported `--engine`,
  pinned by `tests/vl/engine.test.vl`: the floor program, the trap, the permission refusal and a
  batch.

**Measured, 2026-11-29**, 4 cores, `VL_JOBS=4`, both faces of every case:

| engine | cases | agree | wall | CPU (user + sys) |
| --- | --: | --: | --: | --: |
| Bun 1.4.4 | 8,071 | 8,071 | 120 s | 356 s |
| Node 22.23.5 | 8,071 | 8,071 | 141 s | 422 s |

Neither engine enters `scripts/gate.sh`'s CPU budget. CI runs them, and a lane does not.

## 4. Traps and error reporting

A wasm trap on a JS engine is a `WebAssembly.RuntimeError` whose message varies by engine. V8 says
`array element access out of bounds`; JavaScriptCore says `Out of bounds array.get`. The shim
classifies the message into one of wasmtime's trap kinds and writes the kind, the engine's own
message and each wasm frame's module offset to its scratch directory. The host then prints what
`report` prints on wasmtime: `Error: wasm trap: <cause>` in wasmtime's words, the engine's message
under it, `vl source frames (innermost first):` mapped through the module's `vl-src` rows, and the
trap's `note:`. It exits 1, as a program trap does on wasmtime.

- **V8 (Node, Deno)** reports each wasm frame as `wasm-function[i]:0x<offset>`, with a module offset,
  so the source lines match wasmtime's: `trap.vl:2:10  in \`boom\``, pinned on Deno.
- **JavaScriptCore (Bun) reports no wasm frame at all**, only `at unknown`, so a trap on Bun prints
  the cause and the note with no source line, and says so. That is the one named gap.
- V8 words a float→integer conversion's two failures alike, so both report wasmtime's
  `BadConversionToInteger` cause, whichever happened.
- A JavaScript error inside the shim itself, a host bug, is printed with the shim's own stack.

The parity gate compares stdout and the exit code, never the stderr text.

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

## Order of work

1. `vl run --engine`, the shim on the JS loader, and the pinned refusals (host only). Built.
2. Engine parity for Node and Bun over the parity set, with the divergence list. Built.
