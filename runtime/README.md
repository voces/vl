# VL runtime

Loads a WebAssembly module that `vl build` wrote, and runs it from JavaScript (browsers, Node 22+,
Deno, Bun). The module's `vl-abi` section tells the loader how each value crosses, so a
`string` or `u8[]` parameter takes a JS string or a `Uint8Array`, and a `boolean` result is
`true` or `false`.

```sh
npm install @voces/vl-runtime
```

```js
import { load } from "@voces/vl-runtime";

const bytes = await (await fetch("app.wasm")).arrayBuffer();
const vl = await load(bytes, {
  print: (line) => console.log(line), // the default
  trap: (reason) => console.error(reason), // the default
  externs: {
    drawRect: (x, y, w, h) => ctx.fillRect(x, y, w, h),
    ask: (question) => prompt(question), // `extern function ask(question: string): string | null`
  },
});
vl.exports.shout("hi"); // "hi!" for `export function shout(s: string): string`
vl.memory?.u8(); // the current byte view of the module's memory, re-made after it grows
```

- `print` receives each printed line.
- `trap` receives the reason a failed runtime check traps with (`as!`, `__trap__(msg)`, a std
  precondition, a list or string index out of range), just before `load` or the call rejects.
- `externs` supplies the module's `extern function`s and, as `WebAssembly.Global`s, its
  `extern let`/`extern const` globals. `nowMillis`, `monotonicNanos` and `entropyU64` have
  defaults. An extern takes and returns every number type, `boolean`, `string` and `u8[]`, a choice such as
  `"on" | "off"`, and each of these beside `null`, all as an export does. A missing extern is refused by name before
  the module loads. Pass a function `(vl) => ({ ... })` to reach `vl.memory` and `vl.exports` from an extern. A `boolean` global's
  value is checked when the module loads; a later write to a mutable one is not checked.
- An `i64` or a `u64` is a `BigInt`, and any other number a `number`. A `string` is a JS string, a `u8[]` a
  `Uint8Array` copy, and a choice (`"on" | "off"`, `1 | 2`) that string or number. `null` beside one of these, or beside a
  record or a list, is `null`.
- A value outside its kind is refused by name (`VlLoadError`): an `i32` argument of `1.5`, a
  `boolean` argument of `1`, a string with a lone surrogate.
- A record or a list that an export returns is read in place: `vl.exports.units()[0].hp` is the value of that moment.
  JavaScript can't change it: a write throws, and a program exports functions that make changes. `structuredClone` takes
  a record, but not a list: clone `[...list]`. This needs version 0.2.0.
- Any other value is opaque, as an export's result and as a field or an element: a map, a set, a function, a number of a
  `new` type, a `flat type` record, and a union of several types, such as `i32 | string`, `1 | "a"` or two records. JS
  gets an object without fields, which can be passed back only to the instance that returned it. A `null` in such a
  union is `null`, in both directions.
- The program's top level runs after the instance exists, so an extern it calls can read
  `memory`. `codeOffsetDelta` is how far that moved every code offset in a trap's stack.
- The std host floor (`std:fs`, `std:process`, `std:env`, `std:args`, `std:wasm`) is not provided:
  a module that imports it is refused, naming the std module. Run such a program with `vl run`, or pass the rows you
  implement as `imports: (vl) => ({ ... })`. `vl.u8In(bytes)` and `vl.u8Out(list)` cross a `u8[]`.

A module with no `vl-abi` section (built before it existed, or stripped) still loads. Its
exports are then the raw wasm exports, as `vl build --dts` declares them in `VlExports`.
Its externs are given raw wasm values too, as in `VlImports`: a string is an opaque reference.

`vl build --dts app.d.ts` writes `VlApi`, the type of `vl.exports`:
`load(bytes) as Promise<Loaded & { exports: VlApi }>`. It writes `VlExterns` too, the type of the
`externs` option.

## Versions

The module's `vl-abi` section carries a generation. A loader refuses a module of a generation above
its `ABI_GENERATION`, or with a crossing kind it does not know, and says to update. A minor release
reads new kinds and generations; a major release drops a generation.

Generation 2 is a module with an extern that takes or returns more than an `i32`, `i64`, `f32`, `f64` or
`boolean`, with an export that has a choice (`"on" | "off"`) or `| null`, or with one that returns a record or a list. It needs
version 0.2.0. Any other module is of generation 1.

## Publishing

Releases are published by the `publish-runtime` job of `.github/workflows/release.yml` when a `runtime-v<version>` tag
is pushed. The workflow uses npm trusted publishing: GitHub's OIDC token stands in for an npm
token, and npm attaches the provenance attestation itself. The tag must match the `version` in
`package.json`. npm knows the publisher by the workflow's file name, so renaming `release.yml` needs
step 2 below again. `prepack` writes `loader.d.ts` from the JSDoc in `loader.js` with the repo's
`tsc`, so run `npm ci` at the repo root first.

npm sets up a trusted publisher only for a package that already exists, so the owner does these
steps once:

1. Publish `0.1.0` by hand, with the account's 2FA:
   `npm ci` at the repo root, then `cd runtime && npm publish --access public`.
2. On npmjs.com, open `@voces/vl-runtime`, then Settings, then Trusted publishing. Choose GitHub
   Actions and fill in:
   - organization `voces`;
   - repository `vl`;
   - workflow filename `release.yml`.

   Leave `npm publish` unticked under allowed actions, so the workflow's `npm stage publish`
   uploads a staged version that goes live only after a maintainer approves it with 2FA.

   The configuration expires unless a publish through it succeeds within 2 days, so push the
   next `runtime-v*` tag soon after.
3. Optionally, under Publishing access, choose "Require two-factor authentication and disallow
   tokens". Trusted publishing keeps working under that setting.

Trusted publishing needs npm 11.5.1 or later, Node 22.14 or later, a GitHub-hosted runner, the
`id-token: write` permission, and `repository.url` in `package.json` matching the repo.
