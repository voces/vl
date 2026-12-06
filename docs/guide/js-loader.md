# Loading a module from JavaScript

[`js/loader.ts`](../../js/loader.ts) loads a module built with `vl build` in any JavaScript host
(Node, Deno, Bun or a browser). It wires the print functions, fills the `extern` namespace from an
object, keeps your views of memory current when the module grows it, and moves text in and out as
UTF-8. Copy `js/loader.ts` and `js/renderF32.ts` together: they have no other dependency, and
Node, Deno, Bun and any bundler take them as they are.

```ts
import { instantiate } from "./loader.ts";

const vm = await instantiate(await readFile("app.wasm"), {
  externs: { drawRect: (x, y, w, h) => ctx.fillRect(x, y, w, h) },
  stdout: (line) => console.log(line), // the default
  stderr: (line) => console.error(line), // the default
});
vm.exports.run();
```

`instantiate(bytes, options)` takes the module's bytes (or a compiled `WebAssembly.Module`) and
returns a promise of the loaded module. The program's top level runs while it loads, so what it
prints reaches `stdout` before the promise settles, and a trap there rejects it.

## Options

* `externs`: one entry for each `extern function`, `extern let` and `extern const` the module
  declares. A function for a function, a `WebAssembly.Global` for a global. An `i64` is a
  `BigInt` and a `boolean` an `i32` 0 or 1 ([extern.md](extern.md#types-that-cross)). The
  externs `vl run` provides are filled in when the module declares them and you do not:
  `nowMillis` is `Date.now()`, `monotonicNanos` is `performance.now()` in nanoseconds, and
  `entropyU64` comes from `crypto.getRandomValues`. An entry of yours replaces the default.
  Any other declared import you leave out rejects the load with one `LinkError` that names
  every missing import, not only the first.
* `stdout`: receives each line `print` writes. Default `console.log`.
* `stderr`: receives each line of a trap's or panic's reason, written through
  `__print_err_flush__`. Default `console.error`. A module built without that import writes the
  reason through `stdout`, before it traps.
* `memory`: for a module built with `vl build --import-memory`, the `WebAssembly.Memory` it
  imports as `env.memory`. The views below then read it.

## The loaded module

* `exports`: the module's exports, as `WebAssembly.Instance.exports`.
* `memory`: the module's `WebAssembly.Memory`, exported or imported, or `undefined` for a module
  with no linear memory.
* `u8`, `i32`, `f64`, `view` (a `DataView`): views of the whole memory. Each read of the property
  gives a view of the current buffer. Growing memory detaches the old buffer and every array on
  it, so keep the loaded module and read `vm.u8` again after any call into the module, including
  inside an extern the module called: a `Uint8Array` you took before it may have length 0.
* `readString(at, length)`: decodes `length` bytes of UTF-8 at `at`; throws past the memory's end.
* `writeString(at, text, capacity?)`: encodes `text` as UTF-8 at `at` and returns the byte count. It
  throws, writing nothing, when the encoding is longer than `capacity`.
* `readBytes(at, length)` returns a copy; `writeBytes(at, bytes)` copies in.

Strings and lists do not cross an extern or an export, so text goes through a `Buf` the module
owns: export its `base`, write at it, pass the length.

```vl
import { Buf, Buffer } from "std:buffer"
import { Utf8Error, decodeUtf8 } from "std:utf8"

const io: Buf = Buffer(65536)
export function base(): i32 { return io.base }
export function shout(n: i32): i32 {
  const s = decodeUtf8(io.loadBytes(0, n))
  if s is Utf8Error { return -1 }
  const b = ("\{s}!").bytes()
  io.storeBytes(0, b)
  return b.length
}
```

```ts
const at = vm.exports.base();
const n = vm.exports.shout(vm.writeString(at, "héllo", 65536));
vm.readString(at, n); // "héllo!"
```

## Not yet

`vl build` does not write the loader for you (`vl build --js`), and an export cannot take or
return a `string` or `u8[]` through it; both go through a `Buf` as above. `vl build --dts`
writes the types of the exports, to pass as `instantiate<VlExports>(...)`.
