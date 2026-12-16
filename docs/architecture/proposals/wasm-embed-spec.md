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
> `vl run` provides every std module. A host that does not, such as the JavaScript loader,
> refuses the program when it loads, naming the module.
>
> > Why: A program that needs a file system or a process can do nothing useful without one, and a
> > refusal before it runs names the module the program asked for, not a host import it never
> > wrote.

> **STD3.8** `std:wasm` loads a WebAssembly module into the running program and calls its
> exports. `compileWasm(bytes)` validates and compiles a module. `instantiateWasm(m, kind)` makes
> an instance with its own state and runs its start function, with its imports bound as the kind
> says: `"none"`, or **[planned]** `"recorder"` or `"program"`. `callWasm(i, name, args)` calls an
> export that takes only `i32`s and answers one `i32`; `callWasmVoid` calls one that answers
> nothing. `pushWasmCodePoints(i, name, text)` calls a one-`i32` export once per code point of
> `text`. `readWasmBytes(i, len, at, args)` collects the bytes that a length export and a
> per-byte export hand out. **[planned]** `wasmGlobal(i, name)` reads an `i32` or `i64` exported
> global. A guest's failure is a `WasmError` whose `kind` says which: `compile`, `link`, `trap`,
> `export` or `value` ([STD2.4](../../spec/std.md#std2-4)). A guest's trap is not a trap of the
> program ([diagnostics.md §D6.1](../../spec/diagnostics.md#d6-1)), and the instance stays
> usable after it. `dropWasm(i)` frees an instance. Using a dropped or unknown handle is a bug in
> the program and traps. A host must provide the module (STD2.7); under
> `vl run --engine`, every call answers `link`. **[planned]** A `WasmModule` or `WasmInstance`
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
> > Status: a forged handle is admitted today, under the row STD3.6's Status cites for a forged
> > `Stream`.
>
> > Why: The compiler's own tools drive the seed through its exports, so std must load a module,
> > and a guest's failure is a value because a tool that drives a compiler over a corpus records
> > a trap and goes on. `pushWasmCodePoints` and `readWasmBytes` are loops `callWasm` could
> > spell, kept so that a whole text or module crosses the boundary in one call. "program"
> > exists to read a built program's globals after its run, which `runProgram` cannot. The door
> > is one-way for an instance that stays usable after a trap, since a tool that reads state after
> > a trap depends on it.
