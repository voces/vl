# Native backend design

VL compiles its own machine code for the five release targets (`scripts/build-binary.sh`:
x86-64 and aarch64 Linux, x64 and arm64 macOS, x64 Windows), so `vl` ships with neither Rust nor
wasmtime. The wasm backend stays: a browser runs only wasm, so native is a second target beside
it, never a replacement.

## Pipeline

```
closed Logical IR ──► MachIR (SSA, virtual registers) ──► register allocation and frame layout
                 └──► wasm (browser target)          ──► x86-64 / aarch64 encoder
                                                     ──► ELF / Mach-O / PE writer
```

- **Input.** The native backend lowers closed Logical IR directly. WasmGC's physical choices
  (`rec`-group heap indices, `$uBox`, `funcref` tables, `stackify`) stay below Logical IR, in
  the wasm backend only, so no operation the native backend reads was shaped by wasm. What each kind of
  object holds is data (`compiler/heap_types.vl`), from which the wasm backend writes its type
  section. Those layouts are wasm's; the first native backend uses them as they are, and a layout of
  its own replaces them type by type.
- **What the IR gives that wasm hides.** The checker's proved types, so no cast where wasm needs a
  `ref.cast`; the proved bounds `ir_bce.vl` keeps; a typed code pointer for a function value, so
  `fnrep`'s Direct and Tag classes need no table and no signature check; and layout freedom: a
  list as one object with an inline backing, inline aggregates, unboxed unions and interior
  pointers for zero-copy slices.
- **MachIR.** A small typed SSA with virtual registers. Linear-scan register allocation across
  blocks, a frame layout with a stack-limit compare in every prologue, and tail calls in the first
  stage, because the compiler's own code depends on them.
- **Writers.** ELF for Linux; Mach-O with an ad-hoc code signature for macOS, calling the system
  through `libSystem` because Darwin system calls are not a stable ABI; PE/COFF with `kernel32`
  imports for Windows.

## Runtime in VL

- **GC.** A precise copying collector (semispace, the same algorithm as the compiler's copying
  collector under wasmtime) with stack maps at safepoints. A generational collector comes only if
  measured. Every layout the backend chooses is a scanning rule the collector shares.
- **Traps.** Explicit checks branching to a trap stub that unwinds with VL's own frame table and
  prints the `vl-src` line, with no signal handlers.
- **Memory and stacks.** `mmap` reserve and commit; a large mapped stack, so deep recursion is
  bounded by a limit VL sets.
- **Host floor.** The `fs`, `args`, `env` and `proc` rows over raw system calls on Linux
  (`fork`, `execve`, `pipe`), `libSystem` on macOS and `kernel32` on Windows. Native code keeps
  the host's no-sandbox contract: full user privileges.
- **Fuel.** An instrumented build mode counts executed operations for the fuel gates. wasmtime
  stays in CI as the fuel instrument until that mode exists.

## Host tool logic in VL (stage H)

The Rust host's logic that is not tied to wasmtime moves into VL under every backend choice, and it
needs no native code:

| part | needs | portable |
|---|---|---|
| help, flags, version, source maps, `vl-src` rows, `vl addr2line`, fault injection | the existing floor | now |
| the `vl test` runner and check pool, std and seed resolution, the `-O` pipe, caches | `remove`, `rename`, `mkdir -p`, `canonicalize`, a clock, a SIGINT hook, and a non-blocking `__proc_spawn__` with a wait for parallel work | after those floor rows, each an `FS_FLOOR` row, a Rust handler and a `std:fs` or `std:process` export |
| fuel and profiler knobs, the `.cwasm` caches | the runtime | rewritten with the native runtime |

The compiler seed imports nothing, and the LSP and playground load it in a browser. Tool logic in
VL therefore builds as a second artifact from the same source: an import-free compiler for editors,
and a driver that imports the floor for `vl`.

## Stages

Each stage ships something a user or a gate runs. "Graded" means against wasmtime or V8 on the
same program: identical stdout, exit code and trap reason.

| stage | ships | gate |
|---|---|---|
| N1 | `vl build --target=x86_64-linux` for scalars, control flow, calls and tail calls, globals; ELF; `write`, `exit` and `mmap`; the print family | graded on the integer and control subset of `tests/cases`; anything else is a loud `cannot yet target` naming the IR op |
| N2 | heap objects, function values, the collector, traps, stack limits; the compiler itself runs native on linux-x64 | the self-compile's output is byte-identical to the wasm seed's; all of `tests/cases` graded |
| N3 | `vl` on linux-x64 without wasmtime: the host floor over system calls, `vl run` as compile and exec | everything in `scripts/gate.sh` on a native-built `vl`; fuel gates rebaselined once |
| N4 | linux-aarch64 | as N3, on an arm64 runner |
| N5 | macOS x64 and arm64 | as N3 |
| N6 | Windows x64; the release builds `vl` with `vl` | as N3; `Cargo.toml`, `build.rs` and the cargo steps leave CI |
| N7 | optimizing tier: SIMD, atomics, a sampling profiler over the frame table | self-compile wall time against the wasmtime build |

Stage H runs beside N1 to N6. N1 starts once Logical IR is closed and its
mid-end passes are in place. The Rust host is gone at N6 plus H.

## Policies

- **Default.** Native is opt-in at any speed. It becomes the default `vl` once its self-compile
  wall time is close to the wasmtime build's on the same machine (about 1.25×, a guide, not a
  cutoff).
- **wasmtime.** After N6 it stays in CI only, as the differential oracle, and for architectures
  the native backend does not cover. A WASI build of `vl` is not a target.
- **LSP.** The server's feature logic is VL compiled to wasm and run in Node behind a thin JS
  interface (VS Code) or a Web Worker (playground). V8 runs VL modules about twice as fast as
  wasmtime, and a native `vl lsp` would need to beat that.
- **JS.** The JS a user receives is the loader (generated by `vl build --js`), the LSP and
  playground interfaces, and the playground's DOM glue.
- **Native-only APIs.** A capability only native code has (a C ABI, processes and signals, a
  shared mutable heap) needs a gate so the browser build refuses it; the gate's shape is open.
  A capability with a browser fallback (weak references through JS, stack switching through JSPI)
  is a std API whose contract both targets meet.

## Risks

| risk | mitigation |
|---|---|
| native code slower than wasmtime's Cranelift code | opt-in until the default bar is met; N7 owns the gap; the self-compile is the benchmark from N2 |
| a miscompile looks like a compiler bug | every graded run diffs against wasmtime on the same program; a disagreement is filed against the native backend until the IR is shown wrong |
| the fuel gates lose their instrument | wasmtime stays in CI until the counting mode exists |
| GC pauses on large compiles | semispace first; generational only if measured |
| an IR that is still changing | N1 waits for closed Logical IR; the IR verifier (`ir-verify`) runs before lowering |
