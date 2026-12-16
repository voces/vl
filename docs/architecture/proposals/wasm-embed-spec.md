# The spec text `std:wasm` adds (`wasm-embed`)

[Architecture](../README.md) › [Proposals](README.md) › [`wasm-embed`](wasm-embed.md) › spec text

**Status:** planned

The text below stays here until the first build step's PR adds it to the chapter. That PR also
deletes it from this page and turns the links into the chapter's own anchors. The new row in STD3's
table is: `std:wasm` | a WebAssembly module loaded into this program (STD3.8) | `WasmModule`,
`WasmInstance`, `WasmImportKind`, `WasmErrorKind`, `WasmError` *(types)*; `compileWasm`,
`instantiateWasm`, `callWasm`, `callWasmVoid`, `pushWasmCodePoints`, `readWasmBytes`,
`wasmGlobal`, `wasmRecorded`, `wasmStdout`, `dropWasm`.

> **STD2.7** A std module that reaches the host beyond `std:io` needs a host that provides it.
> `vl run` provides every std module, and `vl run --engine` every one but `std:wasm`
> ([STD3.8](../../spec/std.md#std3-8)). The JavaScript loader provides `std:io`, `std:time` and
> `std:random`, and refuses `std:fs`, `std:process`, `std:env`, `std:args` and `std:wasm`. A host
> refuses a program that imports a module it does not provide when the program loads, naming the
> module: loaded by the JavaScript loader, a program that imports `std:fs` is refused, naming
> `std:fs`.
>
> > Status: the JavaScript loader's refusal names the host import (`__fs_read__`), not the module;
> > the chapter cites the row filed for it.
>
> > Why: A program that needs a file system or a process can do nothing useful without one, and a
> > refusal before it runs names the module the program asked for, not a host import it never
> > wrote.

> **STD3.8** `std:wasm` loads a WebAssembly module into the running program and calls its
> exports. `compileWasm(bytes)` validates and compiles a module. `instantiateWasm(m, kind)` makes
> an instance with its own state and runs its start function, with its imports bound as the kind
> says: `"none"`, or **[planned]** `"recorder"` or `"program"`. A trap in the start function
> answers `trap`; no instance is made, and what it wrote to standard output is lost. `callWasm(i, name, args)` calls an
> export that takes only `i32`s and answers one `i32`; `callWasmVoid` calls one that answers
> nothing. `pushWasmCodePoints(i, name, text)` calls a one-`i32` export once per code point of
> `text`. `readWasmBytes(i, len, at, args)` collects the bytes that a length export and a
> per-byte export hand out. **[planned]** `wasmGlobal(i, name)` reads an `i32` or `i64` exported
> global. A guest's failure is a `WasmError` whose `kind` says which: `compile`, `link`, `trap`,
> `export` or `value` ([STD2.4](../../spec/std.md#std2-4)). A guest's trap is not a trap of the
> program ([diagnostics.md §D6.1](../../spec/diagnostics.md#d6-1)), and the instance stays
> usable after it. `dropWasm(i)` frees an instance. Using a dropped or unknown handle is a bug in
> the program and traps. `vl run` provides the module, and `vl run --engine` and the JavaScript
> loader refuse a program that imports it (STD2.7). **[planned]** A `WasmModule` or `WasmInstance`
> is made only by `std:wasm`, and `7 as WasmInstance` outside it is refused.
>
> ```vl
> import { WasmError, callWasm, compileWasm, instantiateWasm } from "std:wasm"
>
> // (module (func (export "answer") (result i32) i32.const 42))
> const bytes: u8[] = [
>   0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 127, 3, 2, 1, 0, 7, 10, 1, 6,
>   97, 110, 115, 119, 101, 114, 0, 0, 10, 6, 1, 4, 0, 65, 42, 11,
> ]
> const m = compileWasm(bytes)
> if m is WasmError {
>   print(m.msg)
> } else {
>   const i = m.instantiateWasm("none")
>   if i is WasmError {
>     print(i.msg)
>   } else {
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
>   return i.callWasm("answer", []) // refused: return: expected i32, got i32 | WasmError
> }
> ```
>
> > Status: a forged handle is admitted today; the chapter cites the forged-brand row STD3.6's
> > Status cites for `Stream`.
>
> > Why: The compiler's own tools drive the seed through its exports, and a guest's failure is a
> > value, one-way for an instance that stays usable after a trap, because a tool that drives a
> > compiler over a corpus records a trap and goes on. `pushWasmCodePoints`, `readWasmBytes` and
> > "program" do what `callWasm` and `runProgram` cannot do in one step: move a whole text or
> > module across, and read a built program's globals after its run. A trap in a start function
> > loses the instance, as it does under `vl run`, because deferring the start would add a second
> > producer of the loader's start rewrite (if it is ever deferred, the emitter writes the body as
> > an export).
