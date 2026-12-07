# VL loader

Loads a WebAssembly module that `vl build` wrote, and runs it from JavaScript (browsers, Node 22+,
Deno, Bun). The module's `vl-abi` section tells the loader how each export's values cross, so a
`string` or `u8[]` parameter takes a JS string or a `Uint8Array`, and a `boolean` result is
`true` or `false`.

```js
import { load } from "@voces/vl";

const bytes = await (await fetch("app.wasm")).arrayBuffer();
const vl = await load(bytes, {
  print: (line) => console.log(line), // the default
  externs: { drawRect: (x, y, w, h) => ctx.fillRect(x, y, w, h) },
});
vl.exports.shout("hi"); // "hi!" for `export function shout(s: string): string`
vl.memory?.u8(); // the current byte view of the module's memory, re-made after it grows
```

- `print` receives each printed line, including the reason a failed runtime check traps with.
- `externs` supplies the module's `extern function`s and, as `WebAssembly.Global`s, its
  `extern let`/`extern const` globals. `nowMillis`, `monotonicNanos` and `entropyU64` have
  defaults. A missing extern is refused by name before the module loads. Pass a function
  `(vl) => ({ ... })` to reach `vl.memory` and `vl.exports` from an extern. A `boolean` global's
  value is checked when the module loads; a later write to a mutable one is not checked.
- A value outside its kind is refused by name (`VlLoadError`): an `i32` argument of `1.5`, a
  `boolean` argument of `1`, a string with a lone surrogate.
- A record, list or other reference crosses as an opaque value. It can be passed back only to
  the instance that returned it. So does a value the module holds as a number but whose type is
  not one (`boolean | null`, a literal union, a function value): JS gets a token object.
- The program's top level runs after the instance exists, so an extern it calls can read
  `memory`. `codeOffsetDelta` is how far that moved every code offset in a trap's stack.
- The std host floor (`std:fs`, `std:process`, `std:env`, `std:args`) is not provided: a module
  that imports it is refused by name. Run such a program with `vl run`.

A module with no `vl-abi` section (built before it existed, or stripped) still loads. Its
exports are then the raw wasm exports, as `vl build --dts` declares them in `VlExports`.

`vl build --dts app.d.ts` writes `VlApi`, the type of `vl.exports`:
`load(bytes) as Promise<Loaded & { exports: VlApi }>`.

## Versions

The module's `vl-abi` section carries a generation (`ABI_GENERATION`). A loader refuses a module
whose generation it does not read, and a crossing kind it does not know, naming both. A minor
release reads new kinds; a major release drops a generation.

## Publishing (the owner's step)

The package's name, and its license, are set by the owner at the first publish:

    cd js/loader && npm publish --access public

`prepack` writes `loader.d.ts` from the JSDoc in `loader.js` with `tsc`.
