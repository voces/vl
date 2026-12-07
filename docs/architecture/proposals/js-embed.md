# One JavaScript loader over facts the module carries (`js-embed`)

[Architecture](../README.md) › [Proposals](README.md) › `js-embed`

**Status:** planned

**Invariant.** Every fact a JavaScript host needs to call a built module is written by the
emitter into the module, from the same tables its import and export sections are written from.
One JavaScript file, the loader, reads those facts and owns all the glue, and nothing else
in the tree instantiates a user program by hand.

## Prevents by construction

- **Glue that drifts from the binary.** A host that assumes how a `boolean`, a `string` or a
  `u8[]` crosses an export goes wrong silently when the emitter changes the representation.
  When the loader reads the crossing kind from the module itself, an unknown kind is refused
  by name, and nothing is guessed.
- **A value the module did not allocate.** An `-O3` build assumes the module allocates every
  GC value of its own types ([D18014](../../internals/inventory/D18014.md)). A host that builds a
  `u8[]` or a `string` some other way breaks that assumption. Here every value handed in is
  built by an export the emitter writes.
- **Copies of the same glue.** The print sinks exist twice today (`compiler/vlHostImports.ts`
  and `scripts/vl-host/src/engine_shim.mjs`), and so does `renderF32`. Tests stub the print
  imports three different ways: the shared factory, a `Proxy`, and hand-written no-ops. Only one
  host marshals `u8[]`, and it does so through a module built in Rust (`js_engine.rs:companion`).
  [#11295](https://github.com/voces/vl/issues/11295) counts eight copies outside the tree.

## The segmentation: compiler, loader, host

| owner | owns | why there |
|---|---|---|
| **The emitter** (VL) | The `vl-abi` custom section, which gives each entry export, each `extern` import and each `extern` global its crossing kinds. The boundary helpers: exports that build and read a `u8[]` and a `string` inside the module. The `.d.ts` (`vl build --dts`, which already exists). | These are facts about one module's types. Only the compiler knows them, and every one of them changes when the emitter changes. |
| **The loader** (one JS file, the npm artifact) | `load(bytes, options)`. Print routed to a sink, `console.log` by default. Externs checked against the module's imports, with missing ones refused by name. The default clock and entropy externs. Exports wrapped from `vl-abi`: `boolean` to `true`/`false`, `string` to a JS string, `u8[]` to a `Uint8Array`. A memory view that follows growth. | It must call `WebAssembly.instantiate`, so it cannot be VL. It is module-independent, so one copy serves every module. |
| **Each host** | Its own effects: the playground's DOM and worker, the trap report through `compiler/trapHost.ts`, the Node floor (`std:fs`, `std:process`, `std:env`, `std:args`) in `engine_shim.mjs`, and the `start_as_export` rewrite that the floor's memory rows need. | These are policy or capability of one host, not of the module. |

Why the facts go in a section and not in generated JS (`vl build --js`, the issue's first option):

- The glue is the same for every module. Generating it per module would ship one copy per output,
  version it with the compiler, and leave nothing to publish once.
- The section is data. It survives `-O` (binaryen keeps custom sections it does not know), costs
  a few bytes per export, and can be read by any host language. The Rust host reads it in place
  of `vl-extern-bool`.
- The `.d.ts` already gives a TypeScript embedder the types without any generated code.

Why the helpers are exports of the program and not a companion module built by the host:

- D18014 requires every value handed in to be made by the program itself. The floor already
  meets this with `__vl_u8_new__`, `__vl_u8_set__` and `__vl_u8_from__`.
- The companion module (the program's own type section copied, with four functions added) is
  built in Rust today. Moving that to JavaScript would mean a GC type-section parser inside the
  loader. If the emitter writes the helpers, the loader needs no wasm parser at all, apart from
  reading one custom section.

## What is published, versioned, and how

- **One npm package.** Its source is `js/loader/` in this repo: `loader.js` (plain ESM, typed with
  JSDoc and checked by `tsc --checkJs` in gate.sh's existing `tsc` row), `package.json` and a
  README. `npm pack` generates the `.d.ts` with `tsc --declaration --allowJs --emitDeclarationOnly`.
  No hand-written declaration exists.
  - The file is JS, not VL or TS. It is JS because it is the code that instantiates wasm
    (CLAUDE.md: JS only where VL cannot run). It is not TS because `engine_shim.mjs`, the
    playground bundle and every engine (Node 22, Bun, Deno, browsers) load it with no build step.
- **The compiler is not published to npm.** `vl` stays a native binary. The package depends on
  nothing and does not contain the seed.
- **Two independent version numbers.**
  - The section carries an ABI *generation*: one byte, starting at 1. It changes only when an
    existing kind's meaning or a helper's signature changes. A new kind is added without bumping
    it.
  - The package has its own semver. A minor release adds kinds. A major release drops a
    generation.
  - The loader states the generations it reads. A module with an unknown generation, or an
    export with an unknown kind, is refused by name ("built by a newer vl: export `f` has crossing
    kind 9; this loader reads generation 1, kinds 0-8"). Nothing is passed raw.
  - A module with no `vl-abi` section (built before it existed, or stripped) still loads. Print
    and externs still work, and every export is raw, as the `.d.ts`'s `VlExports` already
    describes.
  - Nothing is versioned in lockstep, as in [`thin-host`](thin-host.md): each side names what it
    lacks.
- **The publish step is the owner's.** The owner runs `cd js/loader && npm publish --access
  public` from the owner's npm account. The package name is an open question (below). The tree
  never publishes: no CI job holds a token.
- **The vl binary embeds the same file** (`include_str!`) for `engine_shim.mjs`, so
  `vl run --engine=node` and an npm user run the same bytes.

## How it works

**`vl-abi`** is a custom section, written by `compiler/driver.vl` only when the module has an
entry export or an `extern` import. A module with neither keeps its bytes. Payload:
generation `u8`; then three vectors (exports, extern functions, extern globals) of rows
`name, vec(kind), kind`, where the last kind is the result (a global has no params).

The kinds:

| byte | kind | JS side |
|---|---|---|
| 0 | `void` | `undefined` |
| 1 | `i32` | number |
| 2 | `i64` | bigint |
| 3 | `f32` | number |
| 4 | `f64` | number |
| 5 | `boolean` | `true`/`false` (0/1 on the wire) |
| 6 | `string` | JS string; the module's UTF-8, decoded and encoded by the loader |
| 7 | `u8[]` | `Uint8Array`, copied |
| 8 | any other reference | opaque, passed through |

`never` is written as `void`. Any type outside rows 1-7 is row 8. That includes `string | null`
and `Buf`. A later kind can widen this. One function, `abiKindOf`, maps a checked type to its
kind, and both `vl-abi` and `emit_dts.vl` read it. So the section, the `.d.ts` and the binary
cannot disagree.

**Boundary helpers.** When any `vl-abi` row has kind 6 or 7, or a floor import uses `u8[]` (as
`hostBuildsU8List` decides today), the module exports these:

- `__vl_u8_new__` and `__vl_u8_set__` (these exist today);
- `__vl_u8_len__` and `__vl_u8_get__` (new; they replace the companion's `len` and `get`);
- `__vl_str_of_u8__` (new): a `string` over a `u8[]`'s bytes. The loader passes only
  `TextEncoder` output, which is valid UTF-8.
- `__vl_u8_of_str__` (new): a string's bytes as a `u8[]`.

They are copies, and the loader calls them once per byte. That matches how print already crosses
a string (`__print_char__`). A bulk path through the module's memory is added later, if a
program measures a need for it.

**The loader.**

```js
import { load } from "<package>";
const vl = await load(bytes, {
  print: (line) => {},  // default: console.log
  externs: { drawRect },  // merged over nowMillis, monotonicNanos, entropyU64
});
vl.exports.shout("hi");  // "hi!" when shout(s: string): string
vl.memory?.u8();  // the current Uint8Array view, re-made if memory grew
vl.instance;  // the raw instance, for anything else
```

- **Missing imports are refused by name before instantiation.** That covers an extern the module
  declares but nobody supplied, and a floor row the loader does not provide ("imports std:fs, which
  this loader does not provide; run it with `vl run`").
- **A trap** rejects `load` (the program body is the start function) or the call. Its reason has
  already gone to `print`.

## Interface

- **Producer:** `compiler/driver.vl:emitAbiSection` writes `vl-abi`. Its rows come from the export
  alias rows (`reExpName`, `reExpTarget`) and the extern manifest (`externNameAt`,
  `externParamAt`, `extGNames`, `extGTys`), through `abiKindOf`. `compiler/emit_sections.vl`
  writes the helpers. `compiler/emit_dts.vl` adds `VlApi`, the loader's view of the exports, beside
  `VlExports`, from the same rows.
- **Readers:** `js/loader/loader.js`, and through it the playground (`playground/src/runtime.ts`),
  `engine_shim.mjs`, and `tests/node/*`. The Rust host (`extern_bool_names` becomes a `vl-abi`
  read).

## How it is checked

No new gate. The existing rows carry it:

- `tests/node/dts.ts` grows a `VlApi` golden. Its drift guard checks that the section's rows equal
  `WebAssembly.Module.exports` and `imports`.
- A `tests/node/loader.ts` covers:
  - every kind both ways, at default and `-O3` (the D18014 class);
  - #11295's `shout` with no `Buf`;
  - a missing extern refused by name;
  - an unknown generation refused by name;
  - a sectionless module loading raw;
  - `memory.u8()` after a `memory.grow`.
- `tests/vl_engine_test.ts` keeps covering the shim once it reads through the loader.
- gate.sh's `tsc` row type-checks `loader.js`.

## How it would be built

1. **The section, the helpers and the loader.** This closes #11295.
   - Add: `abiKindOf`, `emitAbiSection`, the four new helpers, `js/loader/` (about 200 lines),
     `VlApi` in `emit_dts.vl`, `tests/node/loader.ts`, and the guide's `extern.md` "Providing the
     imports" section rewritten around `load`.
   - Delete: `compiler/vlHostImports.ts`, with `compiler/renderF32.ts` moving into the loader. Its
     callers (playground `runtime.ts`, `tests/node/exported_memory.ts`, `extern.ts`,
     `scripts/alloc-census.ts`, `bench/vs-rust/bench.ts`) import the loader.
   - Also delete `emitExternBoolSection` and `extern_bool_names`; the Rust host reads `vl-abi`.
   - Measure the seed-size rise (the seed has entry exports), with a ratchet-ledger entry.
2. **The shim onto the loader.**
   - `engine_shim.mjs` keeps the floor and the trap file and takes print, the externs and `u8[]`
     marshalling from the embedded loader.
   - Delete: its print sinks, its `renderF32` copy, `js_engine.rs:companion`, the `u8.wasm` file,
     `refuseCompanion`, and the `u8_list` scan in `read_facts` (about 200 lines of Rust and
     JS).
3. **Tests' hand-written stubs.** `initial_memory`, `import_memory`, `addr2line`, the `Proxy`
   stubs, and the doc snippets in `workers.md` and `writing-bytes.md` move to `load(bytes,
   { print: () => {} })`. The worker-source strings in `shared_memory*.ts` stay, because a worker
   built from a string cannot import a file.

Seed loaders are out of scope. The seed has no imports and is not a user program, so the LSP,
the playground checker and the census scripts keep `new WebAssembly.Instance(seed, {})`.

## Open questions

- **The package name** belongs to the owner's npm account, so it is set at the first publish.
  Until then, `package.json` carries the placeholder `@voces/vl`, and no code depends on the name.
