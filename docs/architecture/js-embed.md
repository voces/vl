# One JavaScript loader over facts the module carries (`js-embed`)

[Architecture](README.md) › `js-embed`

**Status:** partial

**Invariant.** Everything a JavaScript host needs to know of a value that crosses, and of the records and lists it reads
in place, is in the module's `vl-abi` section and the names of the helpers that it exports, written from the checked type and the
rep that the signatures are written from, and `runtime/loader.js` is the only JavaScript outside the seed loaders that turns a user module into an
instance.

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
- **A host copy of a record that goes stale.** JavaScript has the record itself: each read of a field asks the module.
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
(`__vl_u8_new__`, `__vl_u8_set__`, `__vl_u8_from__`) must be in the program. `__vl_u8_from__` makes its list over an array that the host
allocated, whose type its export names. With the readers
exported beside them, no second module holds the program's types and the loader needs no type-section parser
(JS engine executors).

**Why the loader, not the emitter, defers the program body.** The body is the wasm start
function, and start runs inside `instantiate`. A JS host can see neither `memory` nor a helper
until `instantiate` returns, so an extern that the body calls cannot read memory. This is the
extern ABI's `(base, length)` contract, and it holds for every JS host.

The loader moves start to an export at the section level. It drops section 8 and adds one export
entry, with no type parsing. It calls the export once the instance exists, and it reports the
code-offset delta to the trap renderer.

## What is published, versioned, and how

- **One npm package, the runtime (`@voces/vl-runtime`).** Its source is `runtime/` in this repo: `loader.js`,
  `package.json` and a README.
  - `loader.js` is plain ESM with JSDoc types, checked by `tsc --checkJs` in gate.sh's existing
    `tsc` row. `npm pack` generates its `.d.ts`; no declaration is written by hand.
  - It is JavaScript because it instantiates wasm, and not TypeScript because `engine_shim.mjs`, the playground bundle and
    every engine load it with no build step.
- **The compiler is not published to npm.** `vl` stays a native binary. The package has no
  dependencies and carries no seed.
- **Two independent version numbers.**
  - The section carries an ABI *generation*: one byte. A new kind does not raise it, since a loader
    refuses a kind it does not know. What such a loader would pass wrongly in silence does. The
    emitter writes the lowest generation that holds for the file:

    | generation | the file |
    |---|---|
    | 1 | its extern rows carry kinds 0-5 only, no kind has a flag, and it has no live types |
    | 2 | an extern row carries a later kind, which a loader of generation 1 passes as it is, a kind has a flag, or an export returns a record or list that JavaScript reads in place |
  - The package has its own semver. A minor release reads new kinds; a major release drops a
    generation.
  - The loader refuses a generation or kind it does not read, says to update the package, and names
    both: "(vl-abi generation 3; this loader reads 1 to 2)". Nothing is passed raw.
  - A module with no section, because it was built earlier or stripped, still loads. Print works,
    and every export and extern is raw, as the `.d.ts`'s `VlExports` and `VlImports` describe: an
    extern is given a string as a reference.
  - Neither side moves in lockstep with the other: each side
    names what it lacks.
- **A tag stages, a maintainer publishes.** To release the package:
  1. push the tag `runtime-v<version>`, with the `version` of `runtime/package.json`;
  2. wait for the `publish-runtime` job of `release.yml`, which stages the release through npm trusted publishing, so no
     CI job holds a token;
  3. approve the release on npm with 2FA, which makes it public.

  npm's trusted publisher names the workflow file, so after a rename of `release.yml` it has to name the new file, or
  the release fails.
- **The `vl` binary embeds the same file** (`include_str!`, and `tools/vl/native_carried.vl` in the native one) for `engine_shim.mjs`. So
  `vl run --engine=node` and an npm user run the same bytes.

## How it works

**`vl-abi`** is a custom section. It is written when the module has an entry export or an
`extern` import; a module with neither keeps its bytes. The payload is:

- the generation, as one `u8`;
- four vectors: exported functions, exported globals, extern functions and extern globals;
- each vector's rows are `name, vec(kind), kind`, where the last kind is the result, or the
  global's type (a global has no parameters);
- in generation 2, a vector of the live types (below): a byte that is 1 for a list, the number of its type, and
  `vec(name, kind)`, its fields, or one element with the name "".

The export rows are those the export section is written from (`compiler/core/abi.vl:shownOf`), so duplicate public
names and `memory` are dropped exactly as the section drops them.

| byte | kind | JS side | refused crossing in |
|---|---|---|---|
| 0 | `void` | `undefined` | — |
| 1 | `i32` | number | not an integer in [-2^31, 2^31) |
| 2 | `i64` | bigint | not a bigint in range |
| 3 | `f32` | number | not a number |
| 4 | `f64` | number | not a number |
| 5 | `boolean` | `true`/`false` | not a boolean, except that an extern may return 0 or 1 (out: a raw value not 0 or 1) |
| 6 | `string` | JS string | not a string, or not well-formed (`isWellFormed`); out: not UTF-8 (`TextDecoder` with `fatal`) |
| 7 | `u8[]` | `Uint8Array`, copied | not a `Uint8Array` |
| 8 | any other reference | a live object for a live type (below), else opaque, branded | not a value this instance handed out |
| 9 | any other type held as a wasm scalar | a token object | not a token this instance handed out at a position of the same domain key |
| 10, 11, 12, 13 | `u8`, `i8`, `u16`, `i16` | number | not an integer that the type holds |
| 14 | `u32` | number | not an integer in [0, 2^32) |
| 15 | `u64` | bigint | not a bigint in [0, 2^64) |

- `never` is written as `void`.
- **Two flags on a kind.** `0x40`: the value may be `null`, which is `null` in JavaScript. `0x20`: the value is one of a
  few written ones, which follow the kind as `vec(text)`: each string, or each number in decimal. A value of another
  type or another choice is refused, as is `undefined`. The flags stand on kinds 1-7 and 10-15 only.
- A number that may be `null` is an object of the module's, so a null check and the two helpers of its type
  stand between it and its kind. A string or a `u8[]` that may be `null` is the same reference as one that may not.
- The range of a small integer or a `u32`, and that a value is one of its choice, is checked by the loader alone. `vl run`
  and a host that calls the raw exports can pass any value of the wasm type.
- A position with a scalar valtype is kind 1-5 or 10-15 only when its type is exactly that number type or `boolean`.
  Any other type a scalar holds, such as a nominal number or a tagged function value, is kind 9, as is a choice
  that no one type stores, such as `1 | "a"`. A kind-9 byte is followed by its domain key, the position type's canonical id
  ([`core`](core/README.md)),
  and a token crosses back only into a position with an equal key. A type that may hold a
  function has the empty key and crosses out only, because two values of one function type may
  be numbered by different tag families. Any other position with a reference valtype is kind 8, such as `Buf`
  or `i32 | string`. A later kind can widen either.
- `null` is exempt from the kind-8 brand in both directions. The engine's own parameter type
  check refuses `null` at a non-nullable reference, and only a reference valtype is kind 8.
- A union of types that are stored in different ways, such as `i32 | string | null`, has its `null` in a box. For the type
  with number *n* (below) the
  module exports `__vl_null<n>_is__` and, where a signature has it, `__vl_null<n>_new__`, which the loader finds by name and
  tells and makes such a `null` with. A file without such a union has neither. A loader of version 0.2.0 doesn't look
  for them: it hands out the box and takes it back, as it does for a module that has none, so the generation stays.
- A build stores many types as one reference type, such as `{ k: "a" }` and `{ k: string }`. So after the
  four vectors it writes which kind-8 type may stand in for which, and a loader that finds
  that part refuses the rest by name:
  - for each position of the export and global rows, and then of the live types, in order, the number of its
    type, or 0 where it is no kind 8. `null` beside a type doesn't change its number, unless it is in a
    box;
  - for each type, from number 1, `vec(number)`: the types whose positions take its values.

  A type goes where its values fit as they are, with `null` left out, since the host can test for it
  (`compiler/core/abi.vl:mayGo`). A record or a string goes among other types as it is, and what is in a box
  goes from one union to another. A number that may be `null` is stored as neither, so an `i32 | null`
  doesn't go to an `i32 | string`. A loader of an earlier release doesn't read this part.
- An exported global is exposed read-only through the loader's view, read by its kind. The raw
  `WebAssembly.Global` stays on `vl.instance`, unchecked.
- Extern function rows carry kinds 0-7 and 10-15 with their flags, and extern global rows 1-5 without
  ([extern guide](../guide/extern.md)); kinds 8 and 9 occur only on export rows.
- An extern's strings and `u8[]`s go through the same helpers as an export's, so the loader can
  pass one only once the instance exists.

**One producer of the kind.** `crossingOf` in `compiler/core/crossing.vl` gives the kind and the flags of a signature
position from its type, never from an annotation's spelling. Types that differ may be stored as one reference, where the engine can't tell a
value of `"a" | "b"` from one of `"a" | "b" | "c"`. So the section lists the values of a choice, and a mixed choice and a
function value are kind 9, each with its type's own domain key.

`vl-abi` and `emit_dts.vl` both read this function, so an inferred `boolean` result is a
`boolean` in both; neither reads an annotation's spelling.

Extern rows and exported globals pass their declared type through the same function.
`compiler/core/hosts.vl:declareHosts` reads an extern's annotations as types and refuses each that
`crossing.vl:mayCross` says no host can have, which are those outside [M8.2](../spec/modules.md#m8-2).

**Boundary helpers.** The module exports the helpers of a `u8[]` and a `string` when either of these holds:

- a `vl-abi` row has kind 6 or 7;
- a used `FS_FLOOR` row names `u8[]` in a parameter or its result.

`compiler/emit_abi_kind.vl:hostHelperCode` writes their bodies. A type that crosses beside `null` brings its own two, whatever else crosses.

The `__vl_*__` export names are reserved (spec M5.3b reserves every `__name__` spelling). The
checker refuses a public export so spelled, whether it is a declared export or the entry module's
re-export alias. The loader names the deferred start export with a name absent from the module's
exports. The helpers are:

- `__vl_u8_new__`, `__vl_u8_set__` and `__vl_u8_from__`, which build a `u8[]`, the last one over a byte array that the
  host hands over and no longer writes to;
- `__vl_u8_len__` and `__vl_u8_get__`, which read one;
- `__vl_u8_load8__` and `__vl_u8_store8__`, which read and write eight bytes as an `i64`;
- `__vl_str_of_u8__`, which makes a `string` over a `u8[]`'s bytes;
- `__vl_u8_of_str__`, which gives a string's bytes as a `u8[]`;
- `__vl_turn__`, in a module with timers, sockets or requests, which calls what is due;
- `__vl_ready__` and `__vl_job0__` and on, in a module with jobs that helpers may run, for a helper to call
  ([`core-jobs`](core/jobs.md#helpers)), and `__vl_make0__` and on, which `__vl_ready__` calls;
- `__vl_some_T__` and `__vl_value_T__` for each number type `T` and `boolean` that crosses beside `null`, which make the
  object of one that isn't `null` and read it. `compiler/core/host_entries.vl:nullHelpers` writes these as functions
  of the program, so they follow however it stores such a number.

A list of 64 bytes or more crosses in bulk. JS can read a GC array only by a call per byte, so the
loader makes one small module with a page of memory (`runtime/loader.js:copierFor`). That module
imports the word helpers and moves eight bytes per call between the two modules, and JS copies
the page. It names none of the program's types, since the list crosses to it as an `eqref`, and it
allocates nothing in them, so the two rules above hold for it. A long text costs about a tenth of
what it does by the byte on V8. The last few bytes, a shorter list, and a module built
without the word helpers go a byte a call.

**Live objects.** JavaScript reads a record or a list that an export returns in place, and can't write it. A *live
type* is a record or list type, alone or beside `null`, that the result of an exported function has, or a part of
another live type. Maps, sets, functions, unions of several types and `flat type` records are opaque. So is a record type that
only parameters have, since no value of it gets out. `compiler/core/live.vl:livesOf` finds them, and the module exports for live type *n*:

- `__vl_live<n>_<i>__` for each field of a record, which reads it, and `__vl_live<n>_size__` and
  `__vl_live<n>_at__` for a list. They are functions of the program, like those of `nullHelpers`, so they follow however
  the program stores the type;
- `__vl_live<n>_read__` and `__vl_live<n>_write__` for a record, which read and write its *slot*.

The slot is a last field `(mut externref)` in each struct that stores a live record type, `null` in a new record. Nothing of the
program reads it, so it is no part of `==`, a field walk or `toJson`. The loader keeps the record's JavaScript object there,
so one record is one object. A `WeakMap` would do the same, but one that gets thousands of new keys per frame stops V8's
collector for 0.1 to 3 s. A list has no slot and uses a `WeakMap`, since a program makes few lists that reach JavaScript.
Native builds have no live types.

`runtime/loader.js:liveObjects` makes the objects:

- A record's object has an accessor of its own for each field, so `{ ...u }`, `JSON.stringify` and `structuredClone` work.
  Each setter throws. The prototype is a `Proxy` with only a `set` trap, so that a write to a name that no field has throws too;
  freezing each object instead takes 1.5 times as long to make one.
- A list is a `Proxy` over an array, so index reads, loops and the array methods that don't write work. `structuredClone`
  refuses a `Proxy`; it takes `[...list]`.
- One record handed out at two live types has an object for each, which shows that type's fields. The second one is in a
  `WeakMap`. A list has an object for each type too.
- An object crosses back as its record, to a position that takes its type by the `goes` table. An opaque reference has every
  type that it was handed out at, and a live object the one it shows. So the table lists, of the types that a value may go
  to, only those of signatures.

A program whose exports return no record or list has none of this, and keeps its bytes.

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
- **Start.** The program's top level runs after the instance exists, so an extern it calls can read `memory`.
  Until it has ended, and for good if it failed, the loader refuses each export with a `VlLoadError`, since a variable may have no value
  yet. An extern that the top level calls may use them: the compiler has made sure of the variables there (S3.2a). A host that
  makes the instance by hand has no such guard.
  `vl.codeOffsetDelta` is how far that moved every code offset in a trap's stack.
- **Later calls.** In a module with timers, sockets or requests the loader calls `__vl_turn__` from `setTimeout` and when something comes of its `WebSocket`s and requests
  ([host-floor](host-floor.md)), first after `load` has resolved. `vl.ended` is a promise for the timers, sockets and requests of the moment: it
  resolves once none is left and rejects with the error that ended a call. An export that makes one where none is left starts a new one.
- **Helpers of `std:thread`.** `helpersFor` serves `__thread_jobs__` for loops and `hostJobs` for `background`, and both make workers
  ([`core-jobs`](core/jobs.md#helpers)). Each has an instance of the same module, with imports that do nothing.
- **Default externs.** The clock and entropy externs are the native host's `EXTERN_FNS`
  registry. A test asserts that the loader's default names equal that list.
- **Print and trap.** Print reaches the `print` sink. A trap's reason ends at its own import,
  `__trap_flush__`, and reaches the `trap` sink (by default `console.error`) before `load` or the
  call rejects ([diagnostics.md D6.1](../spec/diagnostics.md#d6-1)). A failed index reaches
  the same sink, read from the exported globals `__vl_trap_index__` and `__vl_trap_length__`.
- **`std:io`.** The loader serves `__io_write__` itself: fd 1 to the `print` sink, fd 2 to the
  `stderr` sink. The sinks take lines, so text short of a newline waits per stream and goes out
  when the program body returns or throws, or with timers, sockets or requests once none is left, before a trap's reason, and (stdout's) before a print
  or a stderr line, which keeps call order. Any other fd writes nothing. It serves `__io_read__`
  from the `stdin` option's bytes, empty unless given (a browser has no standard input); any fd
  but 0 reads empty.

## Interface

- **Producer:** `compiler/core/crossing.vl:crossingOf`, which `abi.vl:abiOf`, `hosts.vl:declareHosts`, `host_entries.vl:nullHelpers`,
  `live.vl:livesOf`, `unit.vl:helpersOf` and `boundary.vl` read. `crossing.vl:boxesNull` says which types have their `null` in a
  box. `abi.vl:refsOf` numbers the kind-8 types, for the section and for the names that `host_entries.vl:boxedNullHelpers`
  gives. `host_entries.vl:turnHelper` writes `__vl_turn__` from `Walked.turn`. `livesOf` gives `Walked.lives`, and `live.vl:slotLives` writes `Layouts.slotted`, which says which structs have a slot. `compiler/emit_dts.vl` writes `VlApi`, the loader's view
  of the module, written from the same rows as `VlExports`: its `Boundary`. `VlExterns`, what the loader takes
  as `externs`, and the `extern` member of `VlImports` are written from its extern rows.
- **Readers:**
  - `runtime/loader.js`, and through it the playground (`playground/src/runtime.ts`),
    `engine_shim.mjs` and `tests/node/*`;
  - the Rust host, whose `extern_bool_names` reads `vl-abi`. A module built without the section
    has no boolean rows there, so `--extern` does not refuse a non-0/1 value for its boolean
    globals; a module `vl run` compiles from source always carries the section.

## Gaps

- A record, another list and a union of several types don't cross an extern.
- A union of several types, a map, a set and a `flat type` record are opaque to JavaScript, which can't read them in place.
- A live record costs the program one more reference in each record, which slows loops over many records, most where a
  loop makes them anew.
- A kind-9 value is a new token at each read, so a field of a `new` number type or a function never equals itself in
  JavaScript. A field whose type is `null` alone is such a token too.
- An exported parameter's own storage may be narrower than the types `goes` allows: `first()` gives `{ hp, pos }`, and handing it
  to a parameter `{ hp: i32 }` is the engine's `TypeError`.
- An extern's type that uses `typeof` is refused as not built yet: externs are declared before the values of their module.
  Reading those types where a function's signature is read removes this.
- A `boolean` extern global is checked when the module loads. A later write by the host to a
  mutable one is not checked, because the JS API cannot tell a mutable `WebAssembly.Global` from an
  immutable one.
- A host that calls the byte or word helpers itself with an index past the list's length, but inside
  its backing, reads or writes bytes that the program doesn't see, with no trap.
- `__vl_str_of_u8__` trusts its caller to pass UTF-8. The loader passes only `TextEncoder`
  output, but a host that calls the export directly can build a string that is not UTF-8.

## How it is checked

- `tests/node/dts.ts`: the rows, `VlApi` and the module's own exports and imports are equal.
- `tests/node/live.ts`: records and lists read in place at each build level, what each refuses, identity, that the slot
  is in no comparison, walk or JSON, and the `null` of a union in both directions.
- `tests/node/loader.ts`: every kind in both directions at the default build and at `-O3`, each refused
  value by name, an unknown generation, a module with no section, memory after growth, and timers with `ended` and
  an error in a call.
- `tests/node/thread_helpers.ts`: calls of `std:thread` on 0 to 7 helpers that are late, stop or are ended.
- `tests/node/thread_background.ts`: `background` with 0, 1 and 3 helpers, cancelled, stopped and lost ones.
- `tests/vl-scripts/runtime_sites.test.vl` refuses a JS or TS file outside the loader that instantiates a
  module, unless `tests/vl-scripts/wasm-instantiate-sites.txt` lists it with its reason.
- `tests/vl/engine.test.vl`: the Node shim on the loader.
