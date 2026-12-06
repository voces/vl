# The host floor (`host-floor`)

[Architecture](README.md) › `host-floor`

**Status:** partial

**Invariant.** Every host-floor import (the `__fs_*`, `__args_*`, `__env_*` and `__proc_*` rows
beneath `std:fs`, `std:args`, `std:env` and `std:process`) is one row of `FS_FLOOR` in
`compiler/check_intrinsics.vl`: a name and a signature. Each host provides exactly those names
with those signatures, and nothing else. Every output import a module calls is one `scanPrintUse`
reserved, at an index after every earlier one, and every trap reason ends in `__print_err_flush__`;
a module may reserve an import it never calls.

**Prevents by construction:** a trap's reason written into the program's output stream, and an
output import called at an index the module did not reserve.

## How it works

**One producer.** `FS_FLOOR` is the table. The checker and emitter read it through the
`fsIntrinsic*` predicates; import indices are assigned over the slots a compile uses, so a row's
position in the table is not part of any emitted module. `build.rs` reads the same table into
`FLOOR_SIGS` for the native host.

**The readers.** `HOST_FLOOR` in `scripts/vl-host/src/main.rs` (name, handler), the shim's
`floor` object and `NEEDS` in `scripts/vl-host/src/engine_shim.mjs`, and `deno_permissions` in
`js_engine.rs`. `floor_drift` and the engine test refuse a name only one side holds.

**One errno, one capture.** `__fs_errno__` reads the last failure. A wasm import answers one
value, so a call with several results answers one and leaves the rest in a per-instance cell read
by a second row (`__proc_out__`, `__proc_err__`, `__proc_cpu__`), cleared at the start of each
spawn.

**Encoded blocks.** A spawn's argv is NUL-separated; its environment edits are NUL-separated
entries, `NAME=VALUE` to set and a bare `NAME` to remove; an empty block is "none". std refuses a
value the block cannot carry before the host sees it, so every host reads the same grammar.

## The output imports

**One reservation.** `scanPrintUse` (`compiler/emit_sections.vl`) is the one producer of a module's
`imports` function list ahead of the floor: the four fixed print imports (`__print_i32__`,
`__print_bool__`, `__print_char__`, `__print_str_flush__`), then `__print_i64__`, `__print_f64__`
and `__print_f32__` where a `print` needs that width, then `__print_err_flush__` where a trap
writes a reason. Each later entry trails the earlier ones, so no import's index moves when a later
one is added. `compiler/out_imports.vl` owns their names, their import and name-section entries and
the error flush's state; the legacy emitter only calls it. The seed reserves none of them.

**A reason is a stream and a flush.** A trap's reason streams its bytes through `__print_char__`
as a string `print` does and ends in `__print_err_flush__`, which writes the line to the error
output (diagnostics.md D6.1). Every reason source reserves the flush in the scan: `__trap__(msg)`
(and so `panic`, `x!`, a union `as!` and a std precondition, which lower to it), a numeric `as!`
(`__as_fail__`) and a guarded global read (`__init_fail__`). The lowering picks the flush per
string print (`printFlushToErr`), from whether the print is a trap's reason, and reads the index
through `errFlushIdx`, an emit failure where the scan reserved none. The map probe's
internal-invariant trap writes its reason only where the module already reserves the error flush,
so no module imports the flush for a trap that cannot fire.

**The readers.** `instantiate_program` in `scripts/vl-host/src/main.rs` (stderr under `vl run`, the
case's `.err` under `--batch`, the test's capture under `vl test`), `prints` in
`engine_shim.mjs`, and `vlHostImports` in `compiler/vlHostImports.ts`, which the playground and
the JS test hosts share; a host with one stream passes its print sink as the error sink.

## Gaps

- `floor_drift` checks names only; a row's permission entry in `NEEDS` and `deno_permissions` is
  hand-listed, so a new row can miss one. A host test that runs every row's std export on each
  engine would close it.
- Child CPU time is unmeasured on the JS engines (`__proc_cpu__` answers -1, std's `null`).
- The output imports' names are one list in `out_imports.vl`, but each host spells them again and no
  drift check compares the two, as `floor_drift` does for the floor.
- The scan reserves the flush from its own predicate over the arena (a `__trap__` with one
  argument, an `as!` trap, a guarded global), separate from the lowering's; a reason source added
  after `scanPrintUse`, or a new reason helper, must extend both.
