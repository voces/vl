# One JavaScript loader over facts the module carries (`js-embed`)

[Architecture](../README.md) › [Proposals](README.md) › `js-embed`

**Status:** partial. Steps 1 and 2 are built: the section, the helpers, the loader, `VlApi`, and
the node shim on the loader. Step 3 is not.

**Invariant.** Every crossing kind a JavaScript host needs is written into the module's `vl-abi`
section, from the checked type and the rep that the import or export signature is written from.
`js/loader/loader.js` is the only JavaScript outside the seed loaders that turns a user module
into an instance.

## Prevents by construction

- **Glue that drifts from the binary.** A host that assumes how a `boolean`, a `string` or a
  `u8[]` crosses an export goes wrong silently when the emitter changes the representation.
  The loader reads each kind from the module, and it refuses an unknown kind by name.
- **A JS value outside its kind's domain crossing in.** Examples: a `boolean` that is neither 0
  nor 1, an `i32` that `ToInt32` silently truncates, a string with a lone surrogate, or bytes that
  are not UTF-8 leaving as a string. The loader checks every value that crosses, in either
  direction, and refuses a bad one by naming the export or extern and the parameter.
- **A host-built GC value under `--closed-world`.** An `-O3` build assumes the module allocated
  every GC value of its own types. A `string` or a `u8[]` handed in is built by the module's own
  helper exports. An opaque reference handed back must be one this instance handed out.
- **Dependence on cross-module type canonicalisation.** Today the JS engines read `u8[]` through a
  companion module that copies the program's type section, and that works only if the engine
  canonicalises the two type sections to the same types. With the readers exported by the
  program itself, no second module exists, and nothing rests on canonicalisation.
- **Copies of the same glue.** Today the print sinks exist in two places, and so does `renderF32`.
  Tests stub the print imports three different ways. Only one host marshals `u8[]`.

## The segmentation: compiler, loader, host

| owner | owns | why there |
|---|---|---|
| **The emitter** (VL) | The `vl-abi` section. The boundary helpers: exports that build and read a `u8[]` and a `string` inside the module. The `.d.ts` (`vl build --dts`, which exists today). | These are facts about one module's types. Only the compiler knows them, and every one of them changes when the emitter changes. |
| **The loader** (one JS file, the npm artifact) | `load(bytes, options)`. Print routed to a sink. Externs checked against the module's imports. The default externs. Exports wrapped and checked by kind. Opaque references branded. The program body deferred until the instance exists. A memory view that follows growth. | It must call `WebAssembly.instantiate`, so it cannot be VL. It does not depend on the module, so one copy serves every module. |
| **Each host** | Its own effects: the playground's DOM and worker, trap rendering through `compiler/trapHost.ts`, and the Node implementation of the [`host-floor`](../host-floor.md) rows in `engine_shim.mjs`. | These are one host's policy or capability, not facts about the module. |

**Why the facts go in a section and not in generated JS** (`vl build --js`):

- The glue is the same for every module. Generating it would ship one copy per output, tie it to
  the compiler's version, and leave nothing to publish once.
- The section is data. It survives `-O` and `-O3`, because binaryen keeps custom sections it
  does not know.
- Any host language can read the section. The Rust host reads it in place of `vl-extern-bool`.

**Why the helpers are program exports and not a host-built companion.**
[js-engine-executor-design](../../internals/js-engine-executor-design.md) preferred a companion
module so that module bytes would not change. Since then, `--closed-world` has forced the
constructors into the program (`__vl_u8_new__`, `__vl_u8_set__`, `__vl_u8_from__`), and the
companion now only reads. Exporting the readers as well removes the second module and the
loader's need for a type-section parser. That note is rewritten in step 2.

**Why the loader, not the emitter, defers the program body.** The body is the wasm start
function, and start runs inside `instantiate`. A JS host can see neither `memory` nor a helper
until `instantiate` returns, so an extern that the body calls cannot read memory. This is the
extern ABI's `(base, length)` contract, and it holds for every JS host.

The loader moves start to an export at the section level. It drops section 8 and adds one export
entry, with no type parsing. It calls the export once the instance exists, and it reports the
code-offset delta to the trap renderer.

The emitted module, and the raw ABI that a plain `instantiate` sees, do not change. This answers
the open line in [`thin-host`](thin-host.md) about `js_engine.rs`'s start rewrite: it becomes the
loader's job, done once, in JS.

## What is published, versioned, and how

- **One npm package, the loader.** Its source is `js/loader/` in this repo: `loader.js`,
  `package.json` and a README.
  - `loader.js` is plain ESM with JSDoc types, checked by `tsc --checkJs` in gate.sh's existing
    `tsc` row. `npm pack` generates its `.d.ts`; no declaration is written by hand.
  - It is JavaScript because it instantiates wasm (CLAUDE.md: JS only where VL cannot run).
  - It is JavaScript rather than TypeScript because `engine_shim.mjs`, the playground bundle and
    every engine load it with no build step.
- **The compiler is not published to npm.** `vl` stays a native binary. The package has no
  dependencies and carries no seed.
- **Two independent version numbers.**
  - The section carries an ABI *generation*: one byte, starting at 1. It changes only when an
    existing kind's meaning or a helper's signature changes. A new kind does not change it.
  - The package has its own semver. A minor release reads new kinds; a major release drops a
    generation.
  - The loader states which generations and kinds it reads, and refuses any others by name:
    "built by a newer vl: export `f` has crossing kind 9; this loader reads generation 1,
    kinds 0-8". Nothing is passed raw.
  - A module with no section, because it was built earlier or stripped, still loads. Print and
    externs work, and every export is raw, as the `.d.ts`'s `VlExports` describes.
  - Neither side moves in lockstep with the other, as in [`thin-host`](thin-host.md): each side
    names what it lacks.
- **The owner publishes.** The owner runs `cd js/loader && npm publish --access public` from the
  owner's npm account. No CI job holds a token.
- **The `vl` binary embeds the same file** (`include_str!`) for `engine_shim.mjs`. So
  `vl run --engine=node` and an npm user run the same bytes.

## How it works

**`vl-abi`** is a custom section. It is written when the module has an entry export or an
`extern` import; a module with neither keeps its bytes. The payload is:

- the generation, as one `u8`;
- four vectors: exported functions, exported globals, extern functions and extern globals;
- each vector's rows are `name, vec(kind), kind`, where the last kind is the result, or the
  global's type (a global has no parameters).

The export rows come from the calls the export section is written from: `exportPublicNames`,
`exportTargetSlots` and `exportGlobalShownRows` (`compiler/emit_sections.vl`). So duplicate
public names and `memory` are dropped exactly as the section drops them.

| byte | kind | JS side | refused crossing in |
|---|---|---|---|
| 0 | `void` | `undefined` | — |
| 1 | `i32` | number | not an integer in [-2^31, 2^31) |
| 2 | `i64` | bigint | not a bigint in range |
| 3 | `f32` | number | not a number |
| 4 | `f64` | number | not a number |
| 5 | `boolean` | `true`/`false` | not a boolean (out: a raw value not 0 or 1) |
| 6 | `string` | JS string | not a string, or not well-formed (`isWellFormed`); out: not UTF-8 (`TextDecoder` with `fatal`) |
| 7 | `u8[]` | `Uint8Array`, copied | not a `Uint8Array` |
| 8 | any other reference | opaque, branded | not a value this instance handed out |
| 9 | any other type held as a wasm scalar | a token object | not a token this instance handed out at a position of the same domain key |

- `never` is written as `void`.
- A position with a scalar valtype is kind 1-5 only when its type is exactly that primitive.
  Any other type a scalar holds, such as `boolean | null`, a literal union or a tagged function
  value, is kind 9. A kind-9 byte is followed by its domain key, the position type's canonical id
  ([`ty-canon`](../ty-canon.md)),
  and a token crosses back only into a position with an equal key. A type that may hold a
  function has the empty key and crosses out only, because two values of one function type may
  be numbered by different tag families. A position with a reference valtype is kind 6, 7 or 8. So `string | null`
  and `Buf` are kind 8. A later kind can widen either.
- `null` is exempt from the kind-8 brand in both directions. The engine's own parameter type
  check refuses `null` at a non-nullable reference, and only a reference valtype is kind 8.
- An exported global is exposed read-only through the loader's view, read by its kind. The raw
  `WebAssembly.Global` stays on `vl.instance`, unchecked.
- Extern rows carry kinds 1-5 only. Strings and lists do not cross an extern
  ([extern guide](../../guide/extern.md)); kinds 6-9 occur only on export rows.

**One producer of the kind.** One emitter function gives the kind of a signature position. It
reads two things:

- the position's checked type at its instance, never an annotation spelling;
- the valtype kind the signature is written from (`fnOwnParamKind`, `fnOwnResultKind`).

The function is exhaustive over the valtype kinds, so a new rep is classified before it can
cross. A scalar type at a reference valtype is a compiler defect: an internal error naming the
[`rep`](../rep/README.md) invariant, not a program refusal.

`vl-abi` and `emit_dts.vl` both read this function. This deletes `emit_dts.vl:dtsAnnIsBool`,
which reads the annotation's spelling and so misses an inferred `boolean` result.

Extern rows and exported globals pass their declared type through the same function. The checker
admits only the five scalar types there, and records them by name. Any other name is an internal
error, not a fallback.

**Boundary helpers.** The module exports the helpers when either of these holds:

- a `vl-abi` row has kind 6 or 7;
- a used `FS_FLOOR` row names `u8[]` in a parameter or its result.

That is one plan, `hostHelpersPlan` in `compiler/emit_abi_kind.vl`. It holds the helper table (names,
signatures, bodies), and every wiring site of the export, function, code and name sections loops
over it. It replaces `hostBuildsU8List`, which looked only at results.

The `__vl_*__` export names are reserved (spec M5.3 reserves every `__name__` spelling). The
checker refuses a public export so spelled, whether it is a declared export or the entry module's
re-export alias. The loader names the deferred start export with a name absent from the module's
exports. The helpers are:

- `__vl_u8_new__`, `__vl_u8_set__` and `__vl_u8_from__`, which exist today;
- `__vl_u8_len__` and `__vl_u8_get__`, which replace the companion's readers;
- `__vl_str_of_u8__`, which makes a `string` over a `u8[]`'s bytes;
- `__vl_u8_of_str__`, which gives a string's bytes as a `u8[]`.

The loader calls them once per byte, as print already crosses a string. A bulk path through
memory comes later, if a program measures a need.

**The loader.**

```js
import { load } from "<package>";
const vl = await load(bytes, {
  print: (line) => {},     // default: console.log
  externs: { drawRect },   // merged over the default externs
});
vl.exports.shout("hi");    // "hi!" for shout(s: string): string
vl.memory?.u8();           // the current Uint8Array view, re-made after growth
vl.instance;               // the raw instance
```

- **Imports.** Before instantiating, the loader checks every import against what it can supply.
  It refuses an extern nobody supplied, and any `FS_FLOOR` row the host did not pass, naming the
  import. A host that implements the floor (the node shim) passes its rows as `imports`. The
  loader's handle gives such a host `u8In` and `u8Out`, which cross a `u8[]` through the
  module's helpers.
- **Default externs.** The clock and entropy externs are the native host's `EXTERN_FNS`
  registry. A test asserts that the loader's default names equal that list.
- **Print.** Print reaches the sink, so a trap's reason is printed before `load` or the call
  rejects.

## Interface

- **Producer:** `compiler/emit_abi_kind.vl:abiKindOf`, which `compiler/driver.vl:emitAbiSection`
  reads (it replaced `emitExternBoolSection`). The same module plans the helpers
  (`hostHelpersPlan`). `compiler/emit_dts.vl` gains `VlApi`, the loader's view
  of the module, written from the same rows as `VlExports`.
- **Readers:**
  - `js/loader/loader.js`, and through it the playground (`playground/src/runtime.ts`),
    `engine_shim.mjs` and `tests/node/*`;
  - the Rust host, whose `extern_bool_names` reads `vl-abi` instead of `vl-extern-bool`. A module
    built before `vl-abi` exists has neither section after this change, so `--extern` stops
    refusing a non-0/1 value for its boolean globals. The fix is to rebuild the module. A module
    `vl run` compiles from source always carries the section.

## Gaps

- A `boolean` extern global is checked when the module loads. A later write by the host to a
  mutable one is not checked, because the JS API cannot tell a mutable `WebAssembly.Global` from an
  immutable one.
- `__vl_str_of_u8__` trusts its caller to pass UTF-8. The loader passes only `TextEncoder`
  output, but a host that calls the export directly can build a string that is not UTF-8.
- The helpers copy one byte per call.
- Step 3 is not built. Until it is, the tests keep their own print stubs.
- Five CI workflows key their cached `vl` binary by a `hashFiles` list that does not name
  `js/loader/loader.js`, which the binary embeds. `scripts/fetch-host.sh`'s source hash does name
  it.

## How it is checked

No new gate. The checks are added to existing test files:

- `tests/node/dts.ts` gains a golden for `VlApi`. Its drift guard checks three things:
  - every export and global row is a `WebAssembly.Module.exports` entry;
  - those rows equal `VlApi`'s members;
  - the extern rows equal the module's `extern` imports.
- A new `tests/node/loader.ts` covers:
  - every kind in both directions, at the default build and at `-O3`;
  - each refused value, refused by name;
  - an inferred `boolean` result;
  - an extern called from the program body that reads `memory`;
  - an unknown generation;
  - a module with no section;
  - `memory.u8()` after growth;
  - a foreign opaque reference.

  It is TypeScript because it tests the loader's JS API, which a VL program cannot call.
- A meta test (`tests/node/meta/`) refuses `WebAssembly.instantiate` or `new WebAssembly.Instance`
  on a user module outside the loader. The exceptions are named: the seed loaders, and the worker
  source strings in `shared_memory*.ts`, because a worker built from a string cannot import a
  file.
- `tests/vl_engine_test.ts` covers the shim once it uses the loader. It gains a program that only
  writes through the floor (`__fs_write__`).

## How it would be built

1. **The section, the helpers and the loader.**
   - It adds the crossing-kind function, the `vl-abi` writer, the four new helpers, the helper
     predicate, `js/loader/`, `VlApi`, the tests above, and a rewrite of the extern guide's
     "Providing the imports" section around `load`.
   - It deletes `compiler/vlHostImports.ts`, and `renderF32.ts` moves into the loader. Their
     callers import the loader instead: the playground's `runtime.ts`, and in `tests/node/`
     `exported_memory.ts`, `extern.ts`, `playground_runtime.ts`, `playground_lsp_wasm.ts` and
     `host_float_print.ts`; also `scripts/alloc-census.ts` and `bench/vs-rust/bench.ts`.
   - It also deletes `emitExternBoolSection`, `dtsAnnIsBool` and `hostBuildsU8List`.
   - The seed-size rise is named in a ratchet-ledger entry, because the seed has entry exports.
2. **The shim onto the loader.** `engine_shim.mjs` keeps the floor and the trap file. It takes
   print, the externs, `u8[]` marshalling and start deferral from the embedded loader. This step
   deletes:
   - the shim's print sinks and its `renderF32` copy;
   - `js_engine.rs`'s `companion`, `start_as_export` and the `u8_list` scan in `read_facts`;
   - the `u8.wasm` file and `refuseCompanion`.

   It also rewrites the companion section of js-engine-executor-design.
3. **The remaining hand-written stubs.** These move to `load(bytes, { print: () => {} })`:
   - in `tests/node/`: `initial_memory.ts`, `import_memory.ts`, `addr2line.ts` and the `Proxy`
     stubs;
   - the guide snippets in `workers.md` and `writing-bytes.md`.

   Then the meta test lands.

Seed loaders are out of scope. The seed has no imports and is not a user program.

## Open questions

- **The package name.** It belongs to the owner's npm account, so the owner sets it at the first
  publish. Until then `package.json` carries a placeholder, and no code depends on the name.
