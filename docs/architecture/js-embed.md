# One JavaScript loader over facts the module carries (`js-embed`)

[Architecture](README.md) › `js-embed`

**Status:** built

**Invariant.** Every crossing kind a JavaScript host needs is written into the module's `vl-abi`
section, from the checked type and the rep that the import or export signature is written from.
`runtime/loader.js` is the only JavaScript outside the seed loaders that turns a user module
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
- **Dependence on cross-module type canonicalisation.** A JS host reads a `u8[]` through
  readers the program exports itself, so no second module copies its type section, and nothing
  rests on an engine canonicalising two type sections to the same types.
- **Copies of the same glue.** The print sinks, `renderF32` and the print stubs exist once, in the
  loader, and every JS host marshals `u8[]` through it.

## The segmentation: compiler, loader, host

| owner | owns | why there |
|---|---|---|
| **The emitter** (VL) | The `vl-abi` section. The boundary helpers: exports that build and read a `u8[]` and a `string` inside the module. The `.d.ts` (`vl build --dts`). | These are facts about one module's types. Only the compiler knows them, and every one of them changes when the emitter changes. |
| **The loader** (one JS file, the npm artifact) | `load(bytes, options)`. Print routed to a sink. Externs checked against the module's imports. The default externs. Exports wrapped and checked by kind. Opaque references branded. The program body deferred until the instance exists. A memory view that follows growth. | It must call `WebAssembly.instantiate`, so it cannot be VL. It does not depend on the module, so one copy serves every module. |
| **Each host** | Its own effects: the playground's DOM and worker, trap rendering through `compiler/trapHost.ts`, and the Node implementation of the [`host-floor`](host-floor.md) rows in `engine_shim.mjs`. | These are one host's policy or capability, not facts about the module. |

**Why the facts go in a section and not in generated JS** (`vl build --js`):

- The glue is the same for every module. Generating it would ship one copy per output, tie it to
  the compiler's version, and leave nothing to publish once.
- The section is data. It survives `-O` and `-O3`, because binaryen keeps custom sections it
  does not know.
- Any host language can read the section. The Rust host reads it in place of `vl-extern-bool`.

**Why the helpers are program exports and not a host-built companion.** `--closed-world`
assumes the module allocated every GC value of its own types, so the constructors
(`__vl_u8_new__`, `__vl_u8_set__`, `__vl_u8_from__`) must be in the program. With the readers
exported beside them, no second module holds the program's types and the loader needs no type-section parser
(JS engine executors).

**Why the loader, not the emitter, defers the program body.** The body is the wasm start
function, and start runs inside `instantiate`. A JS host can see neither `memory` nor a helper
until `instantiate` returns, so an extern that the body calls cannot read memory. This is the
extern ABI's `(base, length)` contract, and it holds for every JS host.

The loader moves start to an export at the section level. It drops section 8 and adds one export
entry, with no type parsing. It calls the export once the instance exists, and it reports the
code-offset delta to the trap renderer.

The emitted module, and the raw ABI that a plain `instantiate` sees, do not change. `js_engine.rs`
does no start rewrite of its own: the loader does it,
once, in JS.

## What is published, versioned, and how

- **One npm package, the runtime (`@voces/vl-runtime`).** Its source is `runtime/` in this repo: `loader.js`,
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
    "built by a newer vl: export `f` has crossing kind 10; this loader reads generation 1,
    kinds 0-9". Nothing is passed raw.
  - A module with no section, because it was built earlier or stripped, still loads. Print and
    externs work, and every export is raw, as the `.d.ts`'s `VlExports` describes.
  - Neither side moves in lockstep with the other: each side
    names what it lacks.
- **A tag stages, a maintainer publishes.** On a `runtime-v<version>` tag, `publish-runtime.yml`
  stages the release through npm trusted publishing, so no CI job holds a token; it goes live when
  a maintainer approves it with 2FA. The first version is published by hand (`runtime/README.md`,
  "Publishing").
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
  ([`ty-canon`](ty-canon.md)),
  and a token crosses back only into a position with an equal key. A type that may hold a
  function has the empty key and crosses out only, because two values of one function type may
  be numbered by different tag families. A position with a reference valtype is kind 6, 7 or 8. So `string | null`
  and `Buf` are kind 8. A later kind can widen either.
- `null` is exempt from the kind-8 brand in both directions. The engine's own parameter type
  check refuses `null` at a non-nullable reference, and only a reference valtype is kind 8.
- The new core stores many types as one reference type, such as `{ k: "a" }` and `{ k: string }`. So after the
  four vectors it writes which kind-8 type may stand in for which, and a loader that finds
  that part refuses the rest by name:
  - for each position of the export and global rows, in order, the number of its type, or 0 where
    it is no kind 8;
  - for each type, from number 1, `vec(number)`: the types whose positions take its values.

  A type goes where its values fit as they are, with `null` left out, since the host can test for it
  (`compiler/core/abi.vl:mayGo`). A record or a string goes among other types as it is, and what is in a box
  goes from one union to another. A number that may be `null` is stored as neither, so an `i32 | null`
  doesn't go to an `i32 | string`. A loader of an earlier release doesn't read this part.
- An exported global is exposed read-only through the loader's view, read by its kind. The raw
  `WebAssembly.Global` stays on `vl.instance`, unchecked.
- Extern rows carry kinds 1-5 only. Strings and lists do not cross an extern
  ([extern guide](../guide/extern.md)); kinds 6-9 occur only on export rows.

**One producer of the kind.** One emitter function gives the kind of a signature position. It
reads two things:

- the position's checked type at its instance, never an annotation spelling;
- the valtype kind the signature is written from (`fnOwnParamKind`, `fnOwnResultKind`).

The function is exhaustive over the valtype kinds, so a new rep is classified before it can
cross. A scalar type at a reference valtype is a compiler defect: an internal error naming the
[`rep`](rep/README.md) invariant, not a program refusal.

The new core's function is `kindOf` in `compiler/core/abi.vl`. It stores more types as references,
where the engine can't tell a value of `"a" | "b"` from one of `"a" | "b" | "c"`. So a choice of
literals and a function value are kind 9 there, each with its type's own domain key, and a function
value crosses back into a position of its type. `boolean | null` and `1 | null` are kind 8, and one
literal string (`"a"`) is kind 6.

`vl-abi` and `emit_dts.vl` both read this function, so an inferred `boolean` result is a
`boolean` in both; neither reads an annotation's spelling.

Extern rows and exported globals pass their declared type through the same function. The checker
admits only the five scalar types there, and records them by name. Any other name is an internal
error, not a fallback.

**Boundary helpers.** The module exports the helpers when either of these holds:

- a `vl-abi` row has kind 6 or 7;
- a used `FS_FLOOR` row names `u8[]` in a parameter or its result.

That is one plan, `hostHelpersPlan` in `compiler/emit_abi_kind.vl`. It holds the helper table (names,
signatures, bodies), and every wiring site of the export, function, code and name sections loops
over it.

The `__vl_*__` export names are reserved (spec M5.3b reserves every `__name__` spelling). The
checker refuses a public export so spelled, whether it is a declared export or the entry module's
re-export alias. The loader names the deferred start export with a name absent from the module's
exports. The helpers are:

- `__vl_u8_new__`, `__vl_u8_set__` and `__vl_u8_from__`, which build a `u8[]`;
- `__vl_u8_len__` and `__vl_u8_get__`, which read one;
- `__vl_u8_load8__` and `__vl_u8_store8__`, which read and write eight bytes as an `i64`;
- `__vl_str_of_u8__`, which makes a `string` over a `u8[]`'s bytes;
- `__vl_u8_of_str__`, which gives a string's bytes as a `u8[]`.

A list of 64 bytes or more crosses in bulk. JS can read a GC array only by a call per byte, so the
loader makes one small module with a page of memory (`runtime/loader.js:copierFor`). That module
imports the word helpers and moves eight bytes per call between the two modules, and JS copies
the page. It names none of the program's types, since the list crosses to it as an `eqref`, and it
allocates nothing in them, so the two rules above hold for it. A long text costs about a tenth of
what it does by the byte on V8. The last few bytes, a shorter list, and a module built
without the word helpers go a byte a call.

**The loader.**

```js
import { load } from "<package>";
const vl = await load(bytes, {
  print: (line) => {},     // default: console.log
  trap: (reason) => {},    // default: console.error
  stderr: (line) => {},    // std:io's stderr; default: console.error
  stdin: "a\nb\n",         // std:io's stdin, a string or a Uint8Array; default: empty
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
- **Print and trap.** Print reaches the `print` sink. A trap's reason ends at its own import,
  `__trap_flush__`, and reaches the `trap` sink (by default `console.error`) before `load` or the
  call rejects ([diagnostics.md D6.1](../spec/diagnostics.md#d6-1)). A failed index reaches
  the same sink, read from the exported globals `__vl_trap_index__` and `__vl_trap_length__`.
- **`std:io`.** The loader serves `__io_write__` itself: fd 1 to the `print` sink, fd 2 to the
  `stderr` sink. The sinks take lines, so text short of a newline waits per stream and goes out
  when the program body returns or throws, before a trap's reason, and (stdout's) before a print
  or a stderr line, which keeps call order. Any other fd writes nothing. It serves `__io_read__`
  from the `stdin` option's bytes, empty unless given (a browser has no standard input); any fd
  but 0 reads empty.

## Interface

- **Producer:** `compiler/emit_abi_kind.vl:abiKindOf`, which `compiler/today_build.vl:emitAbiSection`
  reads. The same module plans the helpers
  (`hostHelpersPlan`). `compiler/emit_dts.vl` writes `VlApi`, the loader's view
  of the module, written from the same rows as `VlExports`: its `Boundary`, which the new core fills too.
- **Readers:**
  - `runtime/loader.js`, and through it the playground (`playground/src/runtime.ts`),
    `engine_shim.mjs` and `tests/node/*`;
  - the Rust host, whose `extern_bool_names` reads `vl-abi`. A module built without the section
    has no boolean rows there, so `--extern` does not refuse a non-0/1 value for its boolean
    globals; a module `vl run` compiles from source always carries the section.

## Gaps

- A `boolean` extern global is checked when the module loads. A later write by the host to a
  mutable one is not checked, because the JS API cannot tell a mutable `WebAssembly.Global` from an
  immutable one.
- A host that calls the byte or word helpers itself with an index past the list's length, but inside
  its backing, reads or writes bytes that the program doesn't see, with no trap.
- `__vl_str_of_u8__` trusts its caller to pass UTF-8. The loader passes only `TextEncoder`
  output, but a host that calls the export directly can build a string that is not UTF-8.

## How it is checked

No gate of its own. The checks live in these test files:

- `tests/node/dts.ts` holds a golden for `VlApi`. Its drift guard checks three things:
  - every export and global row is a `WebAssembly.Module.exports` entry;
  - those rows equal `VlApi`'s members;
  - the extern rows equal the module's `extern` imports.
- `tests/node/loader.ts` covers:
  - every kind in both directions, at the default build and at `-O3`;
  - lists and texts across the copier's page boundary, and a module without the word helpers;
  - each refused value, refused by name;
  - an inferred `boolean` result;
  - an extern called from the program body that reads `memory`;
  - an unknown generation;
  - a module with no section;
  - `memory.u8()` after growth;
  - a foreign opaque reference.

  It is TypeScript because it tests the loader's JS API, which a VL program cannot call.
- `tests/vl-scripts/runtime_sites.test.vl` refuses a tracked JS or TS file outside the loader
  that calls `WebAssembly.instantiate` or `new WebAssembly.Instance`, unless
  `tests/vl-scripts/wasm-instantiate-sites.txt` lists it with one of a closed set of reasons:
  - the seed;
  - a test of the raw ABI the loader sits on (`extern.ts`, `dts.ts`, `import_memory.ts`);
  - a module compiled once and posted to Workers (`shared_memory*.ts`, the guide's `workers.md`);
  - a module VL did not build;
  - a bundle of the loader.
- `tests/vl/engine.test.vl` covers the shim on the loader, with a program that only writes
  through the floor (`__fs_write__`).
