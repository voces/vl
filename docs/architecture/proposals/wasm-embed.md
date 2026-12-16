# A VL program embeds a wasm guest through `std:wasm` (`wasm-embed`)

[Architecture](../README.md) › [Proposals](README.md) › `wasm-embed`

**Status:** planned; nothing is built. `std:wasm` does not resolve, so a tool that loads the
seed in-process (the instruments and the seed-driving suites below) stays TypeScript.

**Invariant.** A VL program reaches a wasm guest only through `std:wasm`, each of whose handles
names at most one guest for the program's whole run, and every failure of a guest reaches the
program as a `WasmError` value, never as a trap of the program.

## Prevents by construction

- **A stale handle naming a newer guest.** Handles are never reused, so a use after `dropWasm`
  answers `handle` instead of reaching whatever took the slot.
- **A guest's failure ending the embedding program.** A trap in the guest, a module that does not
  validate and an import the host does not bind are each a value the caller narrows; none reaches
  the host's trap report or crash banner.
- **A guest import set drifting from the host's.** The import sets are host-defined kinds, each
  linked against the guest's own declared import types, as `register_fs_imports` links the floor:
  a mismatch is a `link` error naming the import, never a wrong answer.
- **A second reader of a guest's memory layout.** Text and bytes cross through the guest's own
  exported calls, so neither std nor a program decodes a guest's linear memory or GC heap.

## The problem

The seed is a wasm module whose compiler is driven through its exports. A VL program can run a
module through the `vl` CLI, but cannot load one, call its exports or read its globals, so every
tool that drives the seed in-process is TypeScript under Node: the census and diff instruments in
`scripts/` and the seed-driving `node --test` suites. "All code that can be VL is VL" keeps them on a named gap.

## Consumers

What each consumer does with the module, from the source. Every exported function any of them
calls takes only `i32`s and answers one `i32` or nothing.

| consumer | instance | imports | calls | text in | bytes out | globals |
|---|---|---|---|---|---|---|
| `scripts/pin-guard-census.ts:compile` (line 69) | fresh per program | none | `pinGuardArm`, `modReset`, `srcReset`, `srcNeedsModules`, `modCommit`, `modPendingCount`, `compileSrc`, `pinGuardRowCount`, `pinGuardRowN`; a missing `srcNeedsModules` is refused by name | `srcPush`, `modKeyPush`, `modSrcPush`, one code point per call | `modPendingLen(i)`/`modPendingAt(i, j)`, `pinGuardRowLen(i)`/`pinGuardRowAt(i, j)` | none |
| `scripts/probe-rollback-census.ts:compile` (line 72) | fresh per program | none | as above, `probeRollbackArm`, `probeRollbackRow*`, `diagCount`, `diagLine`, `diagCol`, `rbyteLen` | as above | as above, `diagMsgLen(i)`/`diagMsgAt(i, j)`, `rbyteLen()`/`rbyteAt(i)` | none |
| `scripts/shared-instance-diff.ts`, through `tests/node/support/sharedInstanceDiff.ts` `compileSig` (line 80) and `diffAfter` (line 109) | one instance compiles two programs in turn; a trap in the first is caught and the second runs on the same instance | none | `modReset`, `srcReset`, `compileSrc`, `diagCount`, `diagLine`, `diagCol` | `srcPush` | `diagMsg*`, `rbyteAt` hashed | none |
| `scripts/fn-coverage.ts:worker` (line 91) | fresh per program; a trap is counted and the run goes on | `env.log_execution(i32)`, which sets the id's bit in a whole-run set and a per-program set | as the census | as the census | `modPending*` | none |
| `scripts/alloc-census.ts:compileWith` (line 205), `--self` | fresh, no imports | none | as the census | as the census | `rbyteLen()`/`rbyteAt(i)` | the `__ac_*` `i64` counters, after the compile |
| `scripts/alloc-census.ts:runWasm` (line 28), a program or `--wasm` | one per module, through `runtime/loader.js` `load` | print, `std:io` and the default externs, output kept as lines | none: the start function is the program | none | none | the `__ac_*` `i64` counters, after the run |
| `tests/node/pin_guard.ts` `rows` (line 50), `tests/node/probe_rollback.ts` `rows` (line 48) | fresh per case | none | as their census | `srcPush` | the row channels | none |
| `tests/node/cli_args_entry.ts` `pump` (line 29) | fresh per argv | none | `cliArgReset`, `cliArgCommit`, `cliNext`, `cliExitCode`, `cliFileCommit`, `cliDirCommit` | `cliArgPush` | `cliCmdDataLen()`/`cliCmdDataAt(i)` | none |

The other suites that drive only the seed's exports on a fresh, import-free instance use the same
operations: `check_skip`, `check_within`, `checker_program_isolation`, `diag_code`, `elab_arg_rep`,
`elab_rets_reach`, `hole_row_binding`, `iface_hash`, `ident_audit`, `lint_parse_bank`,
`mint_facts`, `module_gate_seed`, `opt_inline_const`, `parse_image_stable`, `parse_replay` (which
also validates bytes: `compileWasm` answering `compile`), `shared_instance`,
`shared_instance_check_state` and `union_inst_renote`. A suite that tests a JavaScript host stays
TypeScript and is not a consumer: the LSP and playground suites, the loader's memory, extern and
`.d.ts` suites (`exported_memory`, `import_memory`, `shared_memory`, `shared_memory_bands`,
`bulk_intake`, `bulk_readback`, `initial_memory`, `extern`, `dts`), and the engine-specific ones
(`opt_js_host`, `addr2line`, `deep_nesting`, `deep_else_chain`).

`alloc-census.ts:funcNames` reads a module's `name` section; that is a parse of the file's bytes,
which a VL port does over `readFile`, with no `std:wasm` call.

## The std surface

One module, `std:wasm`, as it would read in `std/wasm.vl`:

```vl
// `std:wasm` — loading a WebAssembly module into this program and calling it.
//
//     import { WasmError, callWasm, compileWasm, dropWasm, instantiateWasm } from "std:wasm"
//
// Runs under `vl run` on its own engine; any other host refuses the program when it loads.
// A call takes and answers `i32`s. Text goes in one code point per call to a one-parameter
// export, and bytes come back through a length export and a per-byte export. An instance lives
// until `dropWasm` or the end of the program. Not here: other value types, a guest's memory or
// tables, listing exports, imports written in VL, threads.

// A compiled module. Only `compileWasm` makes one; any other value names no module.
export type WasmModule = new i32

// One instance of a module, with its own state. Only `instantiateWasm` makes one; a dropped
// instance, or any other value, names none.
export type WasmInstance = new i32

// How an instance's imports are bound. "none": the module imports nothing. "recorder": every
// import is a `(i32) -> ()` function that records its argument (`wasmRecorded`). "program": what
// `vl run` gives a module `vl build` wrote, without the host floor, its output kept (`wasmOutput`).
export type WasmImports = "none" | "recorder" | "program"

// Why a call failed: the bytes are not a module, an import is not bound, the guest trapped, the
// export is missing or not of the shape asked, a value does not fit, or the handle names nothing.
export type WasmErrorKind = "compile" | "link" | "trap" | "export" | "value" | "handle"

// A failed `std:wasm` call: its `kind`, and a sentence naming the export, import or trap.
export type WasmError = { kind: WasmErrorKind, msg: string }

// `self` validated and compiled, or `compile` with the validator's reason. Compiling the same
// bytes twice makes two modules that behave the same.
export function compileWasm(self: u8[]): WasmModule | WasmError

// A new instance of `self`, its imports bound as `imports` says and its start function run.
// `link` names an import the kind does not bind; `trap` is a trap in the start function.
export function instantiateWasm(self: WasmModule, imports: WasmImports): WasmInstance | WasmError

// Export `name` called with `args`: its result, or 0 for an export that answers nothing. It must
// take exactly `args.length` `i32`s and answer nothing or one `i32`, else `export`. A trap answers
// `trap` and leaves the instance usable, in the state the trap left it.
export function callWasm(self: WasmInstance, name: string, args: i32[]): i32 | WasmError

// The one-`i32` export `name` called once per code point of `text`, in order; its answers are
// dropped. A `text` that is not UTF-8 answers `value` before any call.
export function pushWasmCodePoints(self: WasmInstance, name: string, text: string): WasmError | null

// `len(...args)` called once, then `at(...args, j)` for each `j` below it, as bytes. A negative
// length or a byte outside 0 to 255 answers `value`. `decodeUtf8` reads the answer as text.
export function readWasmBytes(self: WasmInstance, len: string, at: string, args: i32[]): u8[] | WasmError

// The current value of exported global `name`, an `i32` one sign-extended; `export` for a name
// that is no global, or a global of another type.
export function wasmGlobal(self: WasmInstance, name: string): i64 | WasmError

// The distinct arguments a "recorder" instance's imports received since it was made, ascending;
// empty for an instance bound otherwise.
export function wasmRecorded(self: WasmInstance): i32[] | WasmError

// Everything a "program" instance wrote to standard output since it was made, its start function
// included; "" for an instance bound otherwise.
export function wasmOutput(self: WasmInstance): string | WasmError

// Frees `self` and its state; every later use of it answers `handle`. Dropping a dropped or a
// forged instance does nothing.
export function dropWasm(self: WasmInstance)
```

Every export is `self`-first, so a port reads `seed.callWasm("compileSrc", [])`. Each name
repeats `Wasm`, because the namespace is flat and `call` or `compile` alone would collide.

**Handles.** A handle is a `new i32` the host issues from one counter per program run, never
reused, starting above 0. A forged handle (`7 as WasmInstance`) is admitted by the type, as a
forged `std:io` `Stream` is; it names no guest, or one this program made, so it answers `handle`
or acts on the program's own guest, and never reaches memory the program does not own. When std
gains a brand whose admission is private to its module, both types take it.

**Lifetime.** A module lives until the program ends: a consumer compiles one or two. An instance
lives until `dropWasm` or the end of the program. The drop is explicit because VL has no
finalizer and an instance of the seed holds a heap the size of a compile; a corpus run makes one
per program.

**Imports.** No import calls VL. A guest's call back into the embedding program would re-enter
the program's store from inside a host call, and a VL closure has no host-callable form (`vl-abi`
has no function crossing kind). The one consumer with a function import only records ids, so the
recorder is that shape. "program" is the import set `runtime/loader.js` gives a module, served by
the native host's own print and `std:io` handlers with standard output kept, standard input
empty, standard error passed through, and the default externs; the host floor (`std:fs`,
`std:process`, `std:env`, `std:args`) is not bound, so a module that needs it answers `link`.

## The rule for `docs/spec/std.md`

A new row in STD3's table, `std:wasm` | a WebAssembly module loaded into this program
(STD3.8) | `WasmModule`, `WasmInstance`, `WasmImports`, `WasmErrorKind`, `WasmError`
*(types)*; `compileWasm`, `instantiateWasm`, `callWasm`, `pushWasmCodePoints`, `readWasmBytes`,
`wasmGlobal`, `wasmRecorded`, `wasmOutput`, `dropWasm`; and the rule:

> **STD3.8** `std:wasm` loads a WebAssembly module into the running program
> and calls it. `compileWasm(bytes)` validates and compiles a module; `instantiateWasm(m,
> imports)` makes an instance with its own state, its imports bound as one of three kinds says
> (`"none"`, `"recorder"`, `"program"`) and its start function run. `callWasm(i, name, args)`
> calls an export that takes only `i32`s and answers one `i32` or nothing (answered as 0).
> `pushWasmCodePoints(i, name, text)` calls a one-`i32` export once per code point of `text`,
> and `readWasmBytes(i, len, at, args)` collects the bytes a length export and a per-byte export
> hand out; `wasmGlobal(i, name)` reads an `i32` or `i64` exported global. A guest's failure is
> a `WasmError` whose `kind` says which ([STD2.4](../../spec/std.md#std2-4)): `compile`, `link`, `trap`,
> `export`, `value`, or `handle` for a module or instance that `std:wasm` did not make or that
> was dropped. A trap in a call leaves the instance usable. A handle names at most one instance
> for the program's run: `dropWasm(i)` frees it, and every later use answers `handle`. No import
> calls back into VL, and nothing reads a guest's memory. `vl run` on its own engine provides
> the module; a host that does not, such as the JavaScript loader, refuses the program when it
> loads, naming the import.
>
> ```vl
> import { WasmError, callWasm, compileWasm, instantiateWasm } from "std:wasm"
>
> // (module (func (export "answer") (result i32) i32.const 42))
> const m = compileWasm([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 127, 3, 2, 1, 0,
>   7, 10, 1, 6, 97, 110, 115, 119, 101, 114, 0, 0, 10, 6, 1, 4, 0, 65, 42, 11])
> if m is WasmError { print(m.msg) } else {
>   const i = m.instantiateWasm("none")
>   if i is WasmError { print(i.msg) } else {
>     const r = i.callWasm("answer", [])
>     if r is WasmError { print(r.msg) } else { print(r) } // prints 42
>     const s = i.callWasm("question", [])
>     if s is WasmError { print(s.kind) } // prints export
>   }
> }
> const bad = compileWasm([0, 97, 115, 109])
> if bad is WasmError { print(bad.kind) } // prints compile
> ```
>
> ```vl
> import { WasmInstance, callWasm } from "std:wasm"
>
> function answer(i: WasmInstance): i32 {
>   return i.callWasm("answer", []) // refused: expected i32, got i32 | WasmError
> }
> ```
>
> > Why: The compiler's own tools drive the seed through its exports, and a VL program can drive
> > it only if std can load a module. The shape is the WebAssembly JavaScript API's
> > (`WebAssembly.Module`, `Instance`, `Global.value`) and the wasmtime crate's (a module
> > compiled once, an instance per store, dropping the store frees it), cut to what those tools
> > use: `i32` calls, text in by code point and bytes out by index, because the seed exchanges
> > text that way on every host, and no guest memory, so no layout is read twice. Failures are
> > values as they are in `std:fs`, a trap included, because a tool that drives a compiler over
> > a corpus records a trap and goes on. An import is a host-defined kind, not a VL function,
> > because a call from the guest back into the program re-enters it mid-call. Handles are never
> > reused, so a dropped one cannot reach a newer instance. The kinds are a literal union, so a
> > kind added later fails an exhaustive `match` loudly; the `i32`-only call is two-way, since a
> > wider value type comes as a new export beside it.

The links become the chapter's own anchors there. The rule lands with the first build step, marked
**[planned]** with a `Status:` line until its examples run.

## The host mechanism

**Floor rows.** `std:wasm` wraps ten rows added to `FS_FLOOR` (`compiler/check_intrinsics.vl:fsIntrinsicSlot`
reads the table), so [`host-floor`](../host-floor.md) owns their names and signatures; a program
that does not import `std:wasm` declares none of them. Each row uses only the floor's existing
value types:

| row | signature | does |
|---|---|---|
| `__wasm_compile__` | `(u8[]) => i32` | a module handle, or -1 |
| `__wasm_instantiate__` | `(i32, i32) => i32` | module, import kind (0, 1, 2): an instance handle, or -1 |
| `__wasm_call__` | `(i32, u8[], u8[]) => i32` | instance, export name, arguments as little-endian `i32`s |
| `__wasm_push__` | `(i32, u8[], u8[]) => i32` | instance, export name, the text's UTF-8 bytes: 0, or -1 |
| `__wasm_read__` | `(i32, u8[], u8[], u8[]) => u8[]` | instance, length export, byte export, arguments |
| `__wasm_global__` | `(i32, u8[]) => i64` | instance, global name |
| `__wasm_recorded__` | `(i32) => u8[]` | the recorded ids, little-endian `i32`s, ascending |
| `__wasm_output__` | `(i32) => u8[]` | the kept standard output |
| `__wasm_drop__` | `(i32) => i32` | 0 |
| `__wasm_error__` | `() => u8[]` | empty after a call that succeeded, else the kind's code byte and the message |

A row answers one value, so the failure of the last `__wasm_*__` call is a per-program cell read by
`__wasm_error__`, the floor's one-errno, one-capture pattern. std reads it after each fallible row
and builds the `WasmError`; the cell is never visible in the surface.

**Native host** (`scripts/vl-host/src/main.rs`). The rows join `HOST_FLOOR` beside `floor_io_write`
and share the `Floor` struct, which gains one `Arc<Mutex<Embed>>`: a guest engine, the module
table, the instance table and the next handle. The guest engine is configured as the seed's
(`seed_engine`): wasm GC and the seed's wasm stack cap, so a guest seed compiles whatever `vl`
compiles; the program's native thread keeps headroom above that cap for the program's own frames.
Compiled code is cached by the bytes' hash as `seed_module` caches the seed, which the program
cannot observe. Each instance owns its own `Store`, so a drop frees the guest's heap. A call is
`Func::call` against the export's own `FuncType`, refused as `export` when that type is not the
shape asked; `pushWasmCodePoints` and `readWasmBytes` loop inside the host, one typed guest call
per element, as `StrIn` and `BytesOut` do without their bulk window. A trap is caught as `Err`,
rendered by its first line as `trapHeadOf` renders one, and set in the cell; the host function
itself returns `Ok`, so the embedding program never unwinds. "recorder" links every import to one
`Func::wrap` closure over a bit set; "program" links the guest through `instantiate_program`'s
print and `std:io` handlers with an output buffer as the sink.

**JavaScript hosts.** The plain loader (`runtime/loader.js:load`), and with it the playground and
the LSP, refuse a module that imports a floor row, naming it, before it runs; its `FLOOR` pattern
gains `wasm`, so a program that imports `std:wasm` is refused there as one that imports `std:fs`
is. The engine shim (`scripts/vl-host/src/engine_shim.mjs`, `vl run --engine`) serves the floor
on Node, Bun and Deno; its handling of the `__wasm_*__` rows is an open question below. Either
way, the host's advertised import surface lists the rows it serves, so a tool sees the gap by name.

## Entry points

- `compiler/check_intrinsics.vl:fsIntrinsicSlot`: the floor table the rows join.
- `scripts/vl-host/src/main.rs:register_fs_imports`: links the floor rows a module declares.
- `scripts/vl-host/src/main.rs:seed_engine`: the configuration the guest engine copies.
- `scripts/vl-host/src/main.rs:instantiate_program`: the print and `std:io` handlers "program" reuses.
- `scripts/vl-host/src/main.rs:seed_module`: the compiled-code cache the guest modules share.

## How it is checked

- A `vl test` file under `tests/vl/` drives each export over hand-encoded modules: each kind of
  `WasmError` once, a call after a trap, a use after a drop, a forged handle, a "recorder"
  module's ids and a "program" module's output and globals.
- The floor drift check (`floor_drift`) covers the ten rows as it covers the others.
- Each port below is shown byte-identical to the TypeScript it replaces before the TypeScript is
  deleted.

## Does not do

- Values other than `i32` in a call, `i64` beyond a global read, or `f32` and `f64` at all.
- A guest's linear memory, tables or GC heap, read or written; shared memory and threads.
- Listing a module's imports or exports, custom sections included.
- Imports written in VL, or any import kind but the three.
- A time or fuel limit on a guest: a guest that loops does not return.
- The component model, WASI for the guest, or a module loaded from a URL.

## Port plan

Each step lands its exports with the consumer that needs them, so no export lands without a user:

1. `compileWasm`, `instantiateWasm` ("none"), `callWasm`, `pushWasmCodePoints`, `readWasmBytes`,
   `dropWasm`: ports `pin-guard-census`, `probe-rollback-census` and their suites
   `pin_guard` and `probe_rollback`, then `cli_args_entry` and the import-free seed suites.
2. The same surface: `shared-instance-diff` and `shared_instance_diff`. Its `--jobs` mode spawns
   its shards concurrently, which `std:process` cannot yet; until it can, the workflow starts the
   shards.
3. `wasmGlobal` and "program", `wasmOutput`: `alloc-census` in both modes, then its callers
   (`self-compile-time.sh`, `bench-fuel.vl`, the CI job) switch to the VL script.
4. "recorder", `wasmRecorded`: `fn-coverage`, whose `--jobs` waits on concurrent spawn as step 2's
   does.

Parity for each: the TS and VL scripts run on the same inputs (the gate's own sample for a gated
script, a corpus shard for a census) and their standard output is compared byte for byte; the
comparison and its command are quoted in the port's PR. A suite ports when its VL test passes and
its failure control fails the same way.

## Cost

- **Programs that do not import it:** none. A row is declared only by a program that calls it, and
  the seed carries ten more `FS_FLOOR` entries.
- **A crossing:** each `std:wasm` call is one floor call, plus a `__wasm_error__` read when it may
  fail; a code point pushed or a byte read is one typed guest call inside the host, with no
  program-side crossing. Staging a compile's sources is about one guest call per source
  character, and reading the module back one per byte; the guest's compile dominates both.
- **Compile:** a guest module compiles once per `compileWasm`, and the cache makes a repeated
  compile of the same bytes a load.
- **Host:** the ten handlers, the embed table and the two import kinds; wasmtime is already linked.

## Alternatives considered

- **Pass text and bytes through the guest's memory**, with its own allocator: faster for large
  text, but std would read a guest's layout, and the seed's staging window is a host protocol of
  its own (`StrIn`'s bulk path) that a generic module does not follow. Rejected for a second
  reader of a layout; the per-element calls carry the consumers' volumes.
- **A VL function as an import:** the general shape, refused above for the re-entry and the
  missing crossing kind; the recorder is what the one function import needs.
- **An `i64[]` or tagged-value argument list for every value type:** speculative; no consumer
  passes anything but `i32`.
- **A handle that is a slot index, reused after a drop:** one counter fewer, but a stale handle
  would reach a newer guest.
- **Keeping the instruments on Node:** the standing rule ports what VL can run, and this is what
  lets it.

## Open questions

- Whether the engine shim implements the rows, or refuses them by name. The JavaScript API cannot
  read an export's parameter types without parsing the module, so `export`'s shape check costs the
  shim a type-section reader; no consumer runs under `--engine`.
- Whether an export that answers nothing answers 0 from `callWasm`, or the result is
  `i32 | null | WasmError`.
- Whether the suites that run the shared-instance contract on V8 move to wasmtime with their
  script, or keep a V8 copy: the leak class is in the seed's state, which is the same on both.
- Whether `wasm` joins std's floor-module list, which only a ruling extends.
