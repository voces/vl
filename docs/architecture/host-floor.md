# The host floor (`host-floor`)

[Architecture](README.md) › `host-floor`

**Status:** partial

**Invariant.** Every host-floor import (the `__fs_*`, `__args_*`, `__env_*`, `__proc_*`, `__io_*` and
`__wasm_*` rows beneath `std:fs`, `std:args`, `std:env`, `std:process`, `std:io` and `std:wasm`) is one row of `FS_FLOOR` in
`compiler/check_intrinsics.vl`: a name and a signature. Each host serves a subset of those names,
each with its row's signature and nothing else, and refuses at load a module that imports a row it
does not serve, naming the module the row's prefix names. A row's prefix names its module (`__fs_` is `std:fs`,
`__args_` `std:args`, `__env_` `std:env`, `__proc_` `std:process`, `__io_` `std:io`, `__wasm_`
`std:wasm`), so a host that refuses a row names the module from the row alone.

## How it works

**One producer.** `FS_FLOOR` is the table. The checker and emitter read it through the
`fsIntrinsic*` predicates; import indices are assigned over the slots a compile uses, so a row's
position in the table is not part of any emitted module. A compile uses a slot when a call in
code the reach keeps names it: `scanPrintUse` skips every node `reachFirstDeadAt` reports, so a
program declares exactly the rows its reachable code calls, never a row of an imported module's
unreached export ([STD2.7](../spec/std.md#std2-7)). `build.rs` reads the same table into
`FLOOR_SIGS` for the native host.

**The readers.** `HOST_FLOOR` in `scripts/vl-host/src/main.rs` (name, handler), the shim's
`floor` object and `NEEDS` in `scripts/vl-host/src/engine_shim.mjs`, and `deno_permissions` in
`js_engine.rs`. `floor_drift` and the engine test refuse a name only one side holds; the shim's
`withheld` set (the `__wasm_*` rows) counts as held, and the shim serves the loader every row but
those, so the loader refuses a `std:wasm` module at load. The plain JS loader (`runtime/loader.js`)
serves the two `std:io` rows: `__io_write__` on its line sinks and `__io_read__` from its `stdin`
option. It refuses a module that imports any other row before it runs, naming the module the row's
prefix names through `FLOOR_MODULE` ([STD2.7](../spec/std.md#std2-7)), the one reader of the
prefix convention; the engine test refuses an `FS_FLOOR` prefix `FLOOR_MODULE` lacks.

**One errno, one capture.** `__fs_errno__` reads the last failure. A wasm import answers one
value, so a call with several results answers one and leaves the rest in a per-instance cell read
by a second row (`__proc_out__`, `__proc_err__`, `__proc_cpu__`), cleared at the start of each
spawn.

**Encoded blocks.** A spawn's argv is NUL-separated; its environment edits are NUL-separated
entries, `NAME=VALUE` to set and a bare `NAME` to remove; an empty block is "none". std refuses a
value the block cannot carry before the host sees it, so every host reads the same grammar.

## Gaps

- `floor_drift` checks names only; a row's permission entry in `NEEDS` and `deno_permissions` is
  hand-listed, so a new row can miss one. A host test that runs every row's std export on each
  engine would close it.
- Child CPU time is unmeasured on the JS engines (`__proc_cpu__` answers -1, std's `null`).
- Three `__wasm_*` rows are planned with `std:wasm`'s later steps
  ([`wasm-embed`](proposals/wasm-embed.md)).
