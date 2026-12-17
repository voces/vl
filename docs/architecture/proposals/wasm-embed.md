# A VL program embeds a wasm guest through `std:wasm` (`wasm-embed`)

[Architecture](../README.md) › [Proposals](README.md) › `wasm-embed`

**Status:** built. Steps 1 to 4 are built: `std:wasm` with its three kinds, `readWasmGlobal`,
`wasmRecorded` and `wasmStdout`, ten floor rows on the native host, and the censuses, differential,
coverage instrument and suites they ported. `alloc-census.ts` stays TypeScript for
`self-compile-time.sh` and `bench-fuel.vl` on step 3's conditions, and `fn-coverage.ts` for the
default population, where the VL costs more CPU (consumers). Children:
[consumers](wasm-embed-consumers.md).

**Invariant.** Every `std:wasm` handle names at most one guest for the program's run, and every
failure of a guest under a `std:wasm` call reaches the caller as a `WasmError` value, never as a
trap of the program. The raw `__wasm_*__` floor rows can be called as every floor row can, and
their contract is the error cell.

## Prevents by construction

- **A stale handle naming a newer guest.** Handles are never reused, so a use after `dropWasm`
  is a trap that names the drop, and never reaches whatever was made later.
- **A guest's failure ending the embedding program.** A trap in the guest, a module that does
  not validate and an import the host does not bind are each a value the caller narrows; none
  reaches the host's trap report or crash banner.
- **A coverage set that depends on call order or count.** The recorder keeps a set per `i32`, so a
  reader cannot depend on how often or in what order values arrived.
- **A guest import set drifting from the host's.** Each import kind is defined by the host and
  linked against the guest's own declared import types, as `register_fs_imports` links the floor.
  A mismatch is a `link` error naming the import, never a wrong answer.
- **A second reader of a guest's memory layout.** Text and bytes cross through the guest's own
  exported calls, so neither std nor a program decodes a guest's linear memory or GC heap.

## The problem

The seed is a wasm module, and its compiler is driven through its exports. A VL program can run a
module through the `vl` CLI, but it cannot load one, call its exports or read its globals. So
every tool that drives the seed in-process is TypeScript under Node, on a named gap in "all code
that can be VL is VL". [Consumers](wasm-embed-consumers.md) lists each tool and what it does;
that census is the whole of the surface below.

Admission: `std-design.md` D2 (b), "anything the toolchain itself drives". Each import kind
exists because a consumer needs it, and its contract names the behaviour, never the consumer. A
new kind needs a consumer of its own.

## The std surface

One module, `std:wasm`, as `std/wasm.vl` would read:

```vl
// `std:wasm` — loading a WebAssembly module into this program and calling its exports.
//
//     import { WasmError, callWasm, compileWasm, dropWasm, instantiateWasm } from "std:wasm"
//
// Needs the native vl host: vl run and vl test provide it; vl run --engine=node|bun|deno and the
// JavaScript loader refuse the program at load. A call takes and answers `i32`s; text goes in one
// code point per call, bytes come out one per call. Handles are plain numbers, so a forged one can reach another live
// instance of this program; a dropped or unknown one traps. A recorder keeps which values
// arrived, not how often or in what order. Not here: other value types, a guest's memory or
// tables, listing exports, imports written in VL, threads.

// A compiled module. Only `compileWasm` makes a live one; a value forged with `as` names no
// module, or a module this program compiled. A module is never freed: it lives until the program
// ends; `dropWasm` frees instances only.
export type WasmModule = new i32

// One instance of a module, with its own state. Only `instantiateWasm` makes a live one; a
// forged value names none, or a live instance this program made.
export type WasmInstance = new i32

// How an instance's imports are bound. "none": the module imports nothing. "recorder": every
// import is an `(i32) -> ()` function that records its argument. "program": the guest's `std:io`
// streams, with standard input empty, standard output kept for `wasmStdout`, standard error
// passed through; its print and exit are not bound. Any other import answers `link`, naming it,
// at instantiation or at its first call.
export type WasmImportKind = "none" | "recorder" | "program"

// Why a call failed: the bytes are not a module, an import is not bound, the guest trapped, the
// export is missing or not of the shape asked, or a value does not fit.
export type WasmErrorKind = "compile" | "link" | "trap" | "export" | "value"

// A failed `std:wasm` call: its `kind`, and a sentence naming the export, import or trap.
export type WasmError = { kind: WasmErrorKind, msg: string }

// `self` validated and compiled, or `compile` with the validator's reason. Compiling the same
// bytes twice makes two modules that behave the same.
export function compileWasm(self: u8[]): WasmModule | WasmError

// A new instance of `self`, with its imports bound as `imports` says and its start function run.
// `link` names an import the kind does not bind. `trap` is a trap in the start function: no
// instance is made, and what it printed is lost.
export function instantiateWasm(self: WasmModule, imports: WasmImportKind): WasmInstance | WasmError

// Export `name` called with `args`, answering its one `i32`. An export that takes other than
// `args.length` `i32`s, or answers other than one `i32`, answers `export`. A trap answers `trap`
// and leaves the instance usable, in the state the trap left it.
export function callWasm(self: WasmInstance, name: string, args: readonly i32[]): i32 | WasmError

// `callWasm` for an export that answers nothing; `export` if it answers anything.
export function callWasmVoid(self: WasmInstance, name: string, args: readonly i32[]): WasmError | null

// Export `name`, which takes one `i32` and answers nothing or one `i32` (ignored), called once
// per code point of `text`, in order. On a trap, the code points before it were delivered.
// A `text` that is not UTF-8 answers `value` before any call.
export function pushWasmCodePoints(self: WasmInstance, name: string, text: string): WasmError | null

// `len(...args)` called once, then `at(...args, j)` for each `j` below it, as bytes. A length
// that is negative or above 2^30, or a byte outside 0 to 255, answers `value`.
export function readWasmBytes(self: WasmInstance, len: string, at: string, args: readonly i32[]): u8[] | WasmError

// The current value of exported global `name`, sign-extended if it is an `i32`; `export` for a
// name that is no global, or a global of another type.
export function readWasmGlobal(self: WasmInstance, name: string): i64 | WasmError

// The distinct values a "recorder" instance's imports received since it was made, its start
// function included, ascending. Traps on an instance made with another kind.
export function wasmRecorded(self: WasmInstance): i32[]

// The bytes a "program" instance wrote to standard output since it was made, its start function
// included, as written. Traps on an instance made with another kind.
export function wasmStdout(self: WasmInstance): u8[]

// Frees `self` and its state. Using it afterwards traps, and so does dropping it again.
export function dropWasm(self: WasmInstance)
```

Every export is `self`-first, so a port reads `seed.callWasm("compileSrc", [])`. Each name repeats
`Wasm`, because the namespace is flat and `call` or `compile` alone would collide. `wasmStdout`
answers bytes, as `std:process`'s `ProcessOutput.stdout` does.

**Handles.** A handle is a `new i32` that the host issues from one counter per program run. The
counter starts above 0 and never reuses a value, and making a handle past `2^31 - 1` traps.
Using a dropped or unknown handle is a bug in the program, so it traps ([STD2.4](../../spec/std.md#std2-4)),
naming the handle. A forged handle can name a live guest that this program made; it never names
memory the program does not own. When std gains a brand whose admission is private to its
module, both types take it.

**Lifetime.** A module lives until the program ends. An instance lives until `dropWasm` or the end
of the program. The drop is explicit because VL has no finalizer, an instance of the seed holds a
heap the size of a compile, and a corpus run makes an instance per program.

**Imports.** No import calls VL. A guest's call back into the program would re-enter the
program's store from inside a host call, and a VL closure has no form the host can call: `vl-abi`
has no function crossing kind. The recorder is a sparse set over all of `i32`. "program" is
`std:io`'s three rows (`__io_write__`, `__io_read__`, `__io_terminal__`) and the drain of the
guest's `__vl_io_window__`: standard output kept as written, standard input at its end, standard
error passed through to this process's. It binds no file, process, environment, argument,
extern or nested `std:wasm` import, so a module that declares one answers `link` at
instantiation. A guest's trap reason becomes the `trap`'s message, never this process's standard
error. A guest's `print` is not bound.

## The rule

[STD2.7](../../spec/std.md#std2-7), a general rule that a std module reaching the host needs a
host that provides it, and [STD3.8](../../spec/std.md#std3-8), `std:wasm` itself, with its STD3
table row. STD3.8 marks what is not built **[planned]**.

## The host mechanism

**Floor rows.** `std:wasm` wraps ten rows in `FS_FLOOR` (`compiler/check_intrinsics.vl:fsIntrinsicSlot`),
so [`host-floor`](../host-floor.md) owns their names and signatures. Each row is appended with the
step whose export calls it: step 1 added all but `__wasm_global__` (step 3), `__wasm_stdout__`
(step 3) and `__wasm_recorded__` (step 4). A program declares them only if it imports `std:wasm`.
Each row uses only the floor's existing value types:

| row | signature | does |
|---|---|---|
| `__wasm_compile__` | `(u8[]) => i32` | a module handle, or -1 |
| `__wasm_instantiate__` | `(i32, i32) => i32` | module and import kind (0, 1, 2): an instance handle, or -1 |
| `__wasm_call__` | `(i32, u8[], u8[], i32) => i32` | instance, export name, arguments as little-endian `i32`s, results wanted (0 or 1) |
| `__wasm_push__` | `(i32, u8[], u8[]) => i32` | instance, export name, the text's UTF-8 bytes: 0, or -1 |
| `__wasm_read__` | `(i32, u8[], u8[], u8[]) => u8[]` | instance, length export, byte export, arguments |
| `__wasm_global__` | `(i32, u8[]) => i64` | instance, global name |
| `__wasm_recorded__` | `(i32) => u8[]` | the recorded values as little-endian `i32`s, ascending |
| `__wasm_stdout__` | `(i32) => u8[]` | the kept standard output |
| `__wasm_drop__` | `(i32) => i32` | 0 |
| `__wasm_error__` | `() => u8[]` | empty after a row that succeeded; else a code byte and the message, code 0 being a misuse (an unknown handle, the wrong kind) |

A row answers one value, so the outcome of the last `__wasm_*__` row sits in a per-program cell
that `__wasm_error__` reads: the floor's one errno, one capture. std reads
the cell after each row and builds the `WasmError`, or calls `__trap__` with a misuse's message.
The cell never appears in the surface. Its kind byte is 1 to 5 for `compile`, `link`, `trap`,
`export` and `value`, in `WasmErrorKind`'s order.

**Guest engine.** One guest engine per process, separate from the seed's, and one embed thread
per program, started on its first row, whose native stack is the seed's (`SEED_WASM_STACK` plus
headroom). A guest that loops therefore holds up only its own program: two programs in one
`vl test` run never wait on each other's guests. Its configuration
is wasm GC and the features of the module kind `vl build` writes, the seed's wasm stack cap with
`async_stack_size` at least that cap, and no epoch interruption or fuel, so no store needs a
deadline or fuel before it runs. A guest therefore recurses as deep under `vl test` as under
`vl run`, and past the cap it traps as `trap`, never aborting the process. A guest is not
interruptible: one that loops does not return, and `--case-timeout` does not reach it.

**Native host** (`scripts/vl-host/src/main.rs`). The rows join `HOST_FLOOR` beside `floor_io_write`.
Each row is one request to the program's embed thread and one reply, with the program's thread
waiting: one thread hop per floor call (`wasm_embed.rs:handoff`). The per-element loops of `pushWasmCodePoints` and
`readWasmBytes` run on the embed thread with one typed guest call per element, as `StrIn` and
`BytesOut` do without their bulk window. A program's embed thread
(`scripts/vl-host/src/wasm_embed.rs`) alone owns its module table, instance table and next handle,
so no table lock is held across a guest call. The program's link lock is held for the whole row,
because a program's rows are sequential; a guest therefore never calls back into its own
program's `std:wasm` rows, and an import kind that did would deadlock on that lock. The reply carries the cell, which the program's floor
keeps, so `__wasm_error__` is answered on the program's thread with no hop. A program's thread
ends, and its tables are freed, with its store. Each instance owns a `Store`, and a "program"
instance a `GuestIo` its import closures share (an `Arc` of locked buffers: its standard output,
a trap reason being streamed, its window), so a drop frees them with it. A "recorder" instance
owns a `Recorder` the same way: a bit per `i32`, in 2^16-bit pages made on first use and found
by the value's top two bytes, so a value already recorded costs two lookups and one load, with no
lock (only the embed thread writes it). Its pages are unbounded (up to 512 MB for adversarial
values); accepted, because the guest is the caller's own and pages are made on first use. The store's data stays `()`. **Compiled code** is
cached in memory per process, behind a lock that no compile holds, keyed by the bytes' SHA-256, so
a module's code outlives the program that compiled it until the process ends. On disk, the
resolved seed's bytes use the seed cache, as one more engine configuration in that seed's sidecar
group (`seed-<key>-<tag>.cwasm`), which the seed cache's pruning bounds; every other module uses
the user-module cache that `vl run` already uses, keyed by its SHA-256 and the guest engine's tag,
loaded only after the stored digest matches, and bounded in bytes, so a census that compiles one
instrumented module per program evicts the cache's least-recently-used entries, `vl run`'s
included, under a soft byte bound instead of growing the disk. `scripts/warm-seed.sh` writes the
seed's form with the seed's other tags, by running a program that hands the seed to `compileWasm`, so the one producer of its name and engine is this path. The seed's compile takes the seed cache's lock, so a seed compile that waits on
another in the same process may print `vl: waiting for another vl to finish compiling the
compiler` to the program's standard error. A trap keeps no wasm
backtrace, so a trap at the stack cap walks no frames. A call is `Func::call`, checked against
the export's own `FuncType`. A trap returns as `Err`; the embed thread renders its first line into
the cell and the row returns `Ok`, so the program never unwinds. The host's own two failures, an
engine that cannot be built and an embed thread that cannot start or has stopped, trap the
program. "recorder" checks that every import is `(i32) -> ()`, answering `link` with the import
and its type when one is not, and links each to one `Func::wrap` closure over the instance's
`Recorder`.
"program" links the guest through `wasm_embed.rs:program_linker`, its own handlers, never
`instantiate_program`'s: those end the process on a failed stdout write or `__proc_exit__`, read
the process's stdin, colour and decode output, report a trap's reason on the process's standard
error, arm `vl run`'s profile and fuel, and keep a running start's window and carried output in
thread-locals. A guest's handlers touch only its `GuestIo`, so no guest write ends the process
and nothing of a guest's reaches this process but its standard error. The window is drained
before every import but `__io_write__`, as the floor does, and after the start function and
every call.

**JavaScript hosts.** The plain loader (`runtime/loader.js:load`), and with it the playground and
the LSP, refuses a module that imports a floor row before it runs. Its `FLOOR` pattern gains
`wasm`, and its refusal names the module by host-floor's prefix convention (`__wasm_` is
`std:wasm`), as STD2.7 asks. The engine shim (`scripts/vl-host/src/engine_shim.mjs`) defines every `FS_FLOOR` row, as
host-floor requires, but withholds the `__wasm_*__` rows from the loader, whose refusal then names
`std:wasm` at load. So its rows are never called, it has no reader of export shapes, and `link`
keeps its one meaning.

## Entry points

- `compiler/check_intrinsics.vl:fsIntrinsicSlot`: the floor table the rows join.
- `scripts/vl-host/src/main.rs:register_fs_imports`: links the floor rows a module declares.
- `scripts/vl-host/src/wasm_embed.rs:program_linker`: the "program" kind's `std:io` handlers.
- `scripts/vl-host/src/main.rs:cached_module`: the disk cache the resolved seed's guest module shares.
- `scripts/vl-host/src/main.rs:cached_user_module`: the disk cache every other guest module uses.
- `scripts/vl-host/src/wasm_embed.rs`: the guest engine, its thread and the per-program tables.

## How it is checked

- `tests/vl/wasm_embed.test.vl` drives each export over hand-encoded modules. It covers each
  `WasmError` kind once, a call after a trap, a trap partway through a push, the read bounds, deep
  recursion trapping in a `vl test` worker and under `vl run`, and the traps for a dropped handle,
  a forged handle and the wrong kind; global reads; and a "program" guest's streams (standard
  output kept byte for byte, standard input empty, a trap's reason as its message with nothing on
  standard error, `exit` and `print` answering `link`); and a "recorder" guest's set (distinct
  values in ascending order across the whole of `i32`, its start function's included, kept after
  a trap and per instance, an import of another type answering `link`).
`tests/vl/engine.test.vl` pins the `--engine` refusal on each engine.
- `floor_drift` and the shim's row test cover the rows as they cover the others.
- Each port below is shown byte-identical to the TypeScript it replaces before that TypeScript is
  deleted.

## Does not do

- Values other than `i32` in a call, `i64` beyond a global read, or `f32` and `f64` at all.
- A guest's linear memory, tables or GC heap, read or written; shared memory and threads.
- Listing a module's imports or exports, custom sections included: a caller holds the bytes it
  compiled, and reads its sections from them (`alloc-census-run` finds its counters so).
- Imports written in VL, or any import kind beyond the three.
- A time limit or fuel limit on a guest.
- The component model, WASI for the guest, or a module loaded from a URL.

## Port plan

Each step lands its exports together with the consumer that needs them.

1. `compileWasm`, `instantiateWasm` ("none"), `callWasm`, `callWasmVoid`, `pushWasmCodePoints`,
   `readWasmBytes` and `dropWasm`, with STD2.7 and STD3.8. This step ports `pin-guard-census`,
   `probe-rollback-census`, `pin_guard`, `probe_rollback`, then `cli_args_entry` and the
   import-free seed suites ([consumers](wasm-embed-consumers.md) names those still to port).
2. `shared-instance-diff` and `shared_instance_diff`. Their `--jobs` mode starts its shards at
   once, which `std:process` cannot do yet; until it can, `sh` starts the shards.
3. `readWasmGlobal` and "program" with `wasmStdout`: `alloc-census-run` in both modes, after which
   its suite switches to it. `self-compile-time.sh` (and the CI job) switches when the VL census
   costs no more CPU than the TypeScript's. `bench-fuel.vl` stays on `alloc-census.ts` while its benchmarks print, which "program"
   answers `link`; it switches when they write through `std:io` ([`io`](io.md)'s step 2).
4. "recorder" and `wasmRecorded`: `fn-coverage`. Its `--jobs` starts its shards at once, so
   `sh` starts them, as step 2's do.

For each step, the TypeScript and VL scripts run on the same inputs and their standard output is
compared byte for byte; the port's PR quotes the command and the result. The inputs are the
gate's own sample for a gated script and a corpus shard for a census.

## Cost

- **A program that does not import `std:wasm`:** nothing. The seed carries ten more
  `FS_FLOOR` entries.
- **Each call:** a `std:wasm` call is one floor call plus a cell read. Each side of the hop polls
  its queue, yielding its core, for an adaptive window of at most `HANDOFF_SPIN_US` before it
  sleeps: a row that follows the previous one within that window costs no thread wake on either
  side, and rows spaced further apart shrink the window until each side sleeps at once, a wake
  on each side, as without polling. A code point pushed or a
  byte read is one typed guest call inside the host, with no crossing on the program's side.
  Staging a compile's sources costs about one guest call per source character, and reading the
  module back one per byte; the guest's own compile costs more than both.
- **Compiling a module:** once per `compileWasm`. The cache turns a repeat compile of the same
  bytes into a load.
- **The host:** the ten handlers, the embed table and the two import kinds. wasmtime is
  already linked.

## Alternatives considered

- **Passing text and bytes through the guest's memory:** rejected, because std would read a
  guest's layout. The seed's own staging window (`StrIn`'s bulk path) is a protocol that a
  generic module does not follow.
- **A VL function as an import:** refused above. The recorder is what the one function import
  needs.
- **A tagged value list for every value type:** speculative; no consumer passes anything but `i32`.
- **Reusing a slot after a drop:** rejected, because a stale handle would reach a newer guest.
- **A `handle` error kind:** rejected, because using a dropped handle is a bug in the program, and
  STD2.4 keeps bugs out of error values.

## Gaps

- `wasm_embed.rs:bind_print_until_io_step2` links `print`'s rows and `__trap_flush__`, which a
  module `vl build` writes still declares: a trap's reason streams through `__print_char__` to
  the `trap`'s message, and a print answers `link` at its first call. [`io`](io.md)'s step 2
  deletes the rows, and this arm with them.

## Open questions

- **A trap in the start function (accepted deviation).** The instance is lost, as under `vl run`.
  Deferring the start, as `runtime/loader.js` `deferStart` does, would add a host copy of that
  rewrite; if it is ever deferred, the emitter writes the body as an export.
- **Raw rows.** User code can call a floor row directly, as it can call `__env_get__`. Should a
  check refuse floor intrinsics outside floor modules, as its own family, or does the error-cell
  contract stay the rows' whole promise?
