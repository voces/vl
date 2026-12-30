# Native backend design

VL compiles its own machine code for the five release targets (`scripts/build-binary.sh`:
x86-64 and aarch64 Linux, x64 and arm64 macOS, x64 Windows), so `vl` ships with neither Rust nor
wasmtime. The wasm backend stays: a browser runs only wasm, so native is a second target beside
it, never a replacement.

## Pipeline

```
closed Logical IR ──► register allocation and frame layout ──► x86-64 / aarch64 encoder
                 └──► wasm (browser target)                ──► ELF / Mach-O / PE writer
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
- **No IR between.** Registers are given to Logical IR's own variables, by a linear scan over its
  statement tree, and each statement writes its instructions at once. An IR of machine operations
  (SSA, virtual registers) comes only when a measured program needs what this can't do: splitting a
  variable's life, or choosing instructions over several statements. Tail calls and a stack-limit
  compare in every prologue are in the first stage, because the compiler's own code depends on them.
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

The compiler in VL parses every command line and owns help, messages, the build steps, the `-O` chain, source maps,
`vl addr2line` and `vl test`'s plan and report ([`cli-pump`](../architecture/cli-pump.md)). The native host is
`scripts/vl-host`, about 10,000 lines of Rust with its tests. By what each part waits for:

| part | about | waits for |
|---|---|---|
| the engine: configuration, the compiler's own calls, collectors, stacks, fuel, profilers, traps, the instance and value plumbing, `std:wasm`'s guests, the names in a validator's message | 3,300 lines | native code, which has no engine; `std:wasm` and the validator's message need an answer of their own there |
| the caches of machine code (seed, functions, programs) and finding the seed | 1,550 | native code, which has neither |
| the floor beneath `std` (`fs`, `args`, `env`, `process`, `io`, clocks) | 1,350 | native code, which makes system calls |
| the pump: reading, writing and running tools for the compiler | 1,000 | native code; `tools/vl/main.vl` is its replacement |
| `vl test`, `vl check` and `--batch` on several workers | 900 | a way to run several processes at once, or threads |
| the compile cache and the kept records | 900 | native code: a hit answers in 3 ms because it loads no compiler, and a small build that loads one takes 40 ms |
| JavaScript engines (`--engine=node`) | 450 | nothing: a driver that can spawn can do it |
| finding `std` and a module's root | 500 | a carried copy of `std` as VL source |

**The driver.** `tools/vl/main.vl` is the compiler and a host for it in one VL program, which imports the floor.
`compiler/entry.vl` is the other build of the same source and imports nothing, for the editor, the playground and the
Rust host. The driver builds itself, byte for byte, on any engine that serves the floor, and is the program the native
backend compiles at N2:

```sh
vl build tools/vl/main.vl -o vlc.wasm
VL_STD=$PWD/std vl run vlc.wasm -- build tools/vl/main.vl -o vlc2.wasm
```

**Order.** Each step is a PR of its own.

1. Carry `std` in the driver as VL source, so it is one file, and `vl std --list`, `--hash` and `--dump` answer.
2. Floor rows: the working directory (the driver reads `$PWD`), a real path, a private temporary file, and a child that
   runs beside others. Each is a row of `FS_FLOOR` and a name of `std` that the owner approves.
3. `vl run` and `vl test` in the driver: the program built and started as a process, tests on several at once.
4. The compile cache in the driver, once it starts as fast as a hit answers.
5. At N3 the driver is `vl` on linux-x64, and the Rust host leaves with the last target at N6.

## Stages

Each stage ships something a user or a gate runs. "Graded" means against wasmtime or V8 on the
same program: identical stdout, exit code and trap reason.

| stage | ships | gate |
|---|---|---|
| N1 | `scripts/native.vl` for scalars, control flow, calls and tail calls, globals; ELF; `write`, `exit` and `mmap`; the print family | graded on the integer and control subset of `tests/cases`; anything else is refused by name |
| N2 | heap objects, function values, the collector, traps, stack limits; the compiler itself runs native on linux-x64 | the self-compile's output is byte-identical to the wasm seed's; all of `tests/cases` graded |
| N3 | `vl` on linux-x64 without wasmtime: the host floor over system calls, `vl run` as compile and exec | everything in `scripts/gate.sh` on a native-built `vl`; fuel gates rebaselined once |
| N4 | linux-aarch64 | as N3, on an arm64 runner |
| N5 | macOS x64 and arm64 | as N3 |
| N6 | Windows x64; the release builds `vl` with `vl` | as N3; `Cargo.toml`, `build.rs` and the cargo steps leave CI |
| N7 | optimizing tier: SIMD, atomics, a sampling profiler over the frame table | self-compile wall time against the wasmtime build |

Stage H runs beside N1 to N6. N1 has all but the prints of floats and of made
strings: [`native-code`](../architecture/native-code.md) says how it works, and
`vl run scripts/native.vl -- grade` compares it. `vl build` gets its `--target` with N2. The Rust host is gone at N6 plus H.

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
| an IR that is still changing | the backend reads only closed Logical IR (`compiler/core/closed.vl`); the IR verifier (`ir-verify`) runs before lowering |
