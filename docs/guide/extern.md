# `extern function` — calling the host

An `extern function` declares a function the **host** provides. The host is whatever loads
the compiled module: a browser page, a Deno or Node script, or the `vl` runner. The
declaration has no body. If the host does not supply the function, the module fails to load
and the error names what is missing.

```vl
extern function canvasWidth(): i32
extern function drawRect(x: i32, y: i32, w: i32, h: i32): void

drawRect(0, 0, canvasWidth(), 10)
```

You need no flag and no manifest file. An extern may sit in any module. The compiler puts
every extern into the wasm import section, under the import module name `extern`. If two
modules declare the same name, that is one import, and the two signatures must agree.

To keep the host boundary in one place, declare the externs in one module with `export
extern function` and import them like any other function:

```vl
// file: host.vl
export extern function log(code: i32): void
// file: main.vl
import { log } from "./host"

log(1)
```

`vl run` provides three externs: `nowMillis`, `monotonicNanos` and `entropyU64`. Do not
declare them yourself; import the std module that wraps them:

```vl
import { monotonicNanos, nowMillis } from "std:time"

print(nowMillis() > 0) // prints true
```

Importing anything from `std:time` declares both clocks, so a JS host that runs the module
must supply both. `std:random` declares `entropyU64`.

## A function only some hosts have

Every host must supply every extern a module declares. Where a browser has a function that
`vl run` lacks, such as a progress report, let the shared code take the function as a parameter,
and give each host an entry file of its own. Only the browser's entry file declares the extern:

```vl
// file: sim.vl
export function simulate(steps: i32, report: (done: f64) => void): i32 {
  let total = 0
  for i in 0 until steps {
    total += i
    report((i + 1) as f64 / steps)
  }
  return total
}
// file: web.vl
import { simulate } from "./sim"

extern function progress(done: f64): void

export function run(steps: i32): i32 { return simulate(steps, progress) }
// file: main.vl
import { simulate } from "./sim"

print(simulate(4, (done) => print(done)))
```

`vl build web.vl` imports `progress`, and `vl run main.vl` needs nothing from its host.

## Types that cross

Parameters and results may be numbers of any type, `boolean`, `string` and `u8[]`, a choice of
written strings, or of whole numbers that all fit `i32` or all don't, and any of these or `null`:

```vl
type Format = "text" | "markdown"

extern function ask(question: string): string | null
extern function format(): Format
extern function save(name: string, data: readonly u8[], format: Format): boolean

export function saveNote() {
  const note = ask("What is the note?")
  if note == null { return }
  save("note", note.bytes(), format())
}
```

A string and a `u8[]` are copied, so neither side sees what the other changes later. Write
`readonly u8[]` for a parameter, and the function also takes a list that you may only read.

No other type crosses. Pass a record or another list as text, with `toJson` and `fromJson` from
`std:json`:

```vl
import { JsonError, fromJson, toJson } from "std:json"

type Unit = { name: string, hp: i32 }
extern function draw(units: string): void
extern function load(id: i32): string

export function show(id: i32) {
  const unit = fromJson<Unit>(load(id))
  if unit is JsonError { return }
  const text = [unit].toJson()
  if !(text is JsonError) { draw(text) }
}
```

```vl
extern function draw(units: i32[]): void // refused: cannot cross a host boundary
```

A `new` type doesn't cross either. Write the type it is made of, and convert the value with `as`.

To share many bytes without a copy, pass a `Buf`'s `base` and `length` as two `i32`s. The host
reads the bytes through the module's exported `memory`.

A host function cannot answer later. When a JavaScript function returns a promise, the loader makes
the call fail, unless the extern is `: void`: then the promise is ignored.

## The return type is required

An extern has no body, so the compiler cannot infer its result. Always write it. A function
that returns nothing is `: void`:

```vl
extern function log(code: i32) // refused: has no return type
```

A call to a `: void` extern is a statement. You can call it anywhere a statement goes,
including as a function's last statement or as an arrow function's body:

```vl
extern function log(code: i32): void

export function report(x: i32) { log(x) }
export const each = (x: i32) => log(x)
```

Its result is not a value, so you cannot bind it, print it, compare it or return it from a
function that returns `i32`:

```vl
extern function log(code: i32): void

const x = log(1) // refused: returns no value (`void`), so it cannot initialize `x`
```

A parameter cannot be `void`. The full rule is [T1.4](../spec/types.md#t1-4).

An extern may also return `never`, for a host function that does not come back, such as one
that exits the process. A call to it ends its path, like `panic` from `std:panic`
([T1.5](../spec/types.md#t1-5)):

```vl
extern function exit(code: i32): never

export function half(x: i32 | null): i32 {
  if x == null { exit(2) }
  return x ~/ 2
}
```

## Running a module from JavaScript

The loader in `runtime/` (`loader.js`, published to npm) runs a built module in a browser,
Node, Deno or Bun. It wires `print` to a sink (by default `console.log`). It fills the
`extern` imports from what you pass, and refuses by name an extern nobody supplied. It also
converts each export's arguments and result, using the `vl-abi` section `vl build` writes into
the module:

```js
import { load } from "<the loader package>";

const vl = await load(bytes, {
  print: (line) => console.log(line),
  externs: {
    drawRect: (x, y, w, h) => ctx.fillRect(x, y, w, h),
    log: (code) => console.log(code), // `: void`, so the return value is ignored
    ask: (question) => prompt(question), // a JS string in, and one out, or null
    save: (name, data) => store(name, data), // `data` is a Uint8Array
  },
});
vl.exports.shout("hi"); // a `string` parameter takes a JS string, and a `string` result is one
```

How the values of exports and externs cross:

* An `i64` or a `u64` is a `BigInt`, and any other number a `number`.
* A `boolean` is `true` or `false`.
* A `string` is a JS string.
* A `u8[]` is a `Uint8Array`.
* A value of a choice, such as `"on" | "off"`, is that string or number.
* `null` is `null`. `undefined` is not.
* A record or another list that an export returns is an object that reads it in place ([Exported records](#exported-records)).
* Any other value of an export is an opaque object you can pass back to the same instance.

The loader refuses, by name, a value outside its type. Examples are an `i32` argument of `1.5`,
an extern that returns `undefined` for a `string | null`, a string holding a lone surrogate, such as half an emoji,
or a string of the program that is not valid UTF-8. The call throws a `VlLoadError`, and `load`
rejects with it when the program's top level made the call.

Version 0.1 of the loader knows only `i32`, `i64`, `f32`, `f64` and `boolean` in an extern, and no
choice, `| null` or returned record or list in an export. It refuses to load a module with more and names the
`vl-abi generation`: update the package to 0.2.0 or later. Version 0.2.0 gives the `null` of a union of several types,
such as `i32 | string | null`, as an opaque object; later ones give `null`.

`nowMillis`, `monotonicNanos` and `entropyU64` have defaults, so a program using `std:time` or
`std:random` runs without passing them.

The program's top level runs once the instance exists. So an extern that the top level calls
can read the module's memory through the loader. Pass `externs` as a function to get the handle:

```js
await load(bytes, {
  externs: (vl) => ({
    show: (base, len) => console.log(new TextDecoder().decode(vl.memory.u8().subarray(base, base + len))),
  }),
});
```

Functions that the program gives to `after` and `every` of `std:timer`, and to `connect` of `std:websocket`, and to `onDone` of a task, are called from the
event loop, after `load` has returned. `await vl.ended` waits until no timer, WebSocket or request is left, and throws the error that
such a function ended in. Read `vl.ended` again after a call that makes one ([more on them](../../runtime/README.md#timers-websockets-and-requests)).

`vl.memory.u8()` is a view that follows the memory when it grows.

`vl build --dts app.d.ts` writes a TypeScript declaration with these parts:

* `VlApi`: the exports as `load` gives them;
* `VlExterns`: the `externs` that `load` takes;
* `VlExports`: the raw wasm exports;
* `VlImports`: the raw wasm imports;
* an interface for each type of [records read in place](#exported-records), under the type's name. A type without a name
  that TypeScript can use is `VlRecord` and a number, which may change when you add an export: give the type a name.
  A list that holds itself, such as `type Nest = Nest[]`, has an interface too: `VlList` and a number, without a usable name.

TypeScript also accepts a plain object where a parameter has one of these interfaces, and the loader then refuses it.

**Without the loader.** A compiled module has two import namespaces:

* `extern` holds your externs.
* `imports` holds the `__print_*__` functions that `print` calls, and `__trap_flush__`. A module with timers also has
  `__timer_next__(ms)`, which asks you to call the export `__vl_turn__` in so many milliseconds in place of when it asked
  before, and below 0 not at all. Return 0, and call `__vl_turn__` only while no code of the program runs. The first
  request comes while the top-level code runs. If `__vl_turn__` throws, don't call it again. A module that uses `std:thread` may
  have `__thread_jobs__`, which takes five numbers: return 0, and the program runs all its jobs itself.

`WebAssembly.Module.imports(module)` lists the ones this module needs. At this level a string, a
list, a record, or a number or `boolean` that may be `null`, is an opaque reference, and a `boolean` is 0 or 1. A
module exports the `__vl_*__` functions that read and build the values its externs and exports take
or return. `VlExports` lists them.

**Wire up `__trap_flush__` to see why a module trapped.** A failed runtime check, such as a failed
`as!` cast, sends its reason one byte at a time to `__print_char__`, calls `__trap_flush__` and
then traps. If your host stubs them out, you see only the engine's `RuntimeError: unreachable`.

**Read `__vl_trap_index__` and `__vl_trap_length__` to see which index failed.** After a call
throws, `exports.__vl_trap_length__.value` is the length of the list or string and `exports.__vl_trap_index__.value`
the index, unless the length is -1, which means no index failed. Set the length back to -1
once you have read it, or a later trap of another kind looks like an index. When one instance's
exports are another's externs, read the pair of the instance whose code failed. A module with no
index that can fail exports neither.

A VL module's `export function f(a: i32): void` is a wasm function with no result. So a unit
built separately can use it to satisfy its own `extern function f(a: i32): void`. You can link
them either way:

* pass one instance's exports as the other's `extern` imports;
* use `wasm-merge` (below).

Link only numbers and booleans this way, without a choice or `| null`. Two units can hold a `string` or a `u8[]` in different
wasm types, and then the link fails. If the types match, the link works, but both units share one
list, so a change in one shows in the other. Load both with the loader instead, and pass
`vl.exports` of the one as the `externs` of the other. It copies each value.

## `extern let` and `extern const` — globals the host owns

A module can also import a wasm **global**: `extern let` for a mutable one, `extern const` for
an immutable one. It has a type and no initializer; whoever provides it sets its value.

```vl
extern let rax: i64 // read and written by this module and by its owner
extern const width: i32 // read only

function step(): void { rax = rax + (width as i64) }
step()
print(rax)
```

Every read and write goes straight to the imported global. If the host or another unit
changes it between two reads, the second read sees the new value. The type is `i32`,
`i64`, `f32`, `f64` or `boolean`. Functions and globals share the `extern` namespace, so
one name cannot be both. If two modules declare the same global, they must agree on the type
and on `let` versus `const`.

From JavaScript, pass a `WebAssembly.Global` (an `i64` one holds a `BigInt`):

```js
const rax = new WebAssembly.Global({ value: "i64", mutable: true }, 0n);
const width = new WebAssembly.Global({ value: "i32", mutable: false }, 8);
await WebAssembly.instantiate(bytes, { imports: { /* print functions */ }, extern: { rax, width } });
console.log(rax.value); // what the program last wrote
```

With `vl run`, give each extern global a value with `--extern NAME=VALUE`:

```sh
vl run step.vl --extern rax=5 --extern width=3
vl test tools/ --extern CTXB=0
```

The value is an integer for `i32` and `i64` (decimal, or hex with `0x`); `true`, `false`, `1`
or `0` for `boolean`; and a number for `f32` and `f64` (`inf`, `-inf`, `nan` and `-0.0` work,
a value too large for the type is refused). Every extern global needs a value, even one
nothing reads, and every `NAME` must be one the program declares. `vl test` and `vl run
--batch` take the same flag.

## `export let` — a global another unit imports

In the module you build (the entry module), an `export let` or `export const` of one of those
scalar types becomes a wasm global export, the way an `export function` becomes a function
export ([M2.5](../spec/modules.md#m2-5)):

```vl
export let rax: i64 = 0 // a mutable global
export const width = 8 // an immutable global

export function incr(): void { rax = rax + 1 }
```

A unit built separately that declares `extern let rax: i64`, `extern const width: i32` and
`extern function incr(): void` links to these, and both units then share one global.

Watch the mutability:

* An `export const` with a constant initializer (`export const width = 8`) is exported
  immutable. Import it with `extern const`; `extern let` fails to link.
* An `export const` whose initializer is computed (`export const seed = hash(1)`) is exported
  **mutable**, because the module writes it when it starts. Import it with `extern let`;
  `extern const` fails with a `LinkError`.

An `export let` of any other type (a string, a list, a record) is not exported to the host. An
`export let` in an imported module, not the entry module, stays an ordinary VL export. When
the module uses linear memory, the memory takes the name `memory`: a variable of that name is
not exported, and a function of that name is refused.

### Linking units with `wasm-merge`

`wasm-merge` resolves `extern` imports against the input named `extern`. For two units, name
the exporting one `extern`. For more, write a small facade module that imports each name from
the unit that defines it and re-exports it, then merge the facade as `extern`:

```sh
# facade.wat: one import/export pair per extern name
# (module
#   (import "ua" "rax" (global $rax (mut i64)))  (export "rax" (global $rax))
#   (import "ua" "incr" (func $incr))            (export "incr" (func $incr)))
wasm-as facade.wat -o facade.wasm
wasm-merge facade.wasm extern ua.wasm ua ub.wasm ub -o linked.wasm --rename-export-conflicts \
  --enable-gc --enable-reference-types --enable-bulk-memory --enable-tail-call \
  --enable-multivalue
```

After the merge every call is direct and every global access uses the defining unit's global.
No `extern` import is left. Two units that index a list or string both export `__vl_trap_index__` and
`__vl_trap_length__`, so the merge needs `--rename-export-conflicts`, and the later unit's pair gets a
number after its name.

## Exported records

An entry-module `export function` may take or return a record, a list or a union. With the
[JavaScript loader](#running-a-module-from-javascript), a host reads a returned record or list in place:

```vl
type Pos = { x: f64, y: f64 }
type Unit = { hp: i32, pos: Pos, target: Unit | null }
const units: Unit[] = [{ hp: 100, pos: { x: 1.0, y: 2.0 }, target: null }]

export function all(): Unit[] { return units }
export function hurt(u: Unit, by: i32) { u.hp -= by }
```

```js
const units = vl.exports.all();
const u = units[0];
u.hp; // 100
vl.exports.hurt(u, 5);
u.hp; // 95: `u` is the record itself, not a copy
for (const { pos, hp } of units) draw(pos.x, pos.y, hp);
```

* **Changes go through exported functions.** `u.hp = 1` and `units.push(u)` throw.
* **One record is one object**, so `units[0] === units[0]`. If one function returns it as a `Unit` and another as a
  `{ hp: i32 }`, there are two objects, and each has the fields of its type. The same holds for a list at two types.
* **A list acts like an array that can't change.** `units[3]`, `length`, `for`, `map` and `filter` work.
* **Copies:** `{ ...u }`, `JSON.stringify(units)` and `structuredClone(u)` work. `structuredClone` throws for a list, and
  for a record that holds a list or an opaque value; `structuredClone([...units])` works where the records hold none.
* **Arguments:** a parameter takes an object that the same instance returned. A plain object or a copy throws.
* **Opaque:** maps, sets, `flat type` records and unions of several types, such as `Unit | string` or `i32 | string`.
  A host can keep one, compare it with `===` and pass it back. A `null` among them is `null`. A function, a number of a `new` type and a choice such as
  `1 | "a"` are opaque too, and each read may give another object, so `===` does not work on them. Export a function that gives the plain number or compares two.
* **Only results of functions** are read in place. An `export const` that holds a record isn't on `vl.exports`.

Reading a field calls the module, which takes about 30 ns. To give the host many numbers each frame, or records that the
program replaces each frame, `storeRows` in `std:buffer` is faster.

Without the loader, each of these is an opaque object.

`-O` and `-O3` keep the memory layout of every record type an export's or import's signature
can reach, through fields, list elements and union members. A list of small records that no
signature reaches may be stored as one array of their fields.

So another wasm module can link against your unit and read those records field by field, whichever
way each of the two is built. A record type that JavaScript reads in place has one more field at its end,
a `(mut externref)` for the loader, which is `null` in a record that wasm makes.
