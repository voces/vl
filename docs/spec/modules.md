# Modules

A program is one or more files, and each file is a module. The file that you give to `vl run` or
`vl build` is the entry module. The program is the entry together with every module that it imports,
directly or through another one. This chapter says what a module exports, how another one imports
it, which names you can use without an import, and in what order modules run.

An example with several files marks each with a `// file: <path>` line. The paths start from one
directory, and the last file is the entry.

## <a id="m1"></a>M1. Modules

### <a id="m1-1"></a>**M1.1** Private unless exported

Everything declared at the top level belongs to its own module, unless you mark it with `export`.
Two modules can use the same private name:

```vl
// file: a.vl
function helper(): i32 { return 1 }
export function one(): i32 { return helper() }
// file: main.vl
import { one } from "./a"

function helper(): i32 { return 10 }
print(one() + helper()) // prints 11
```

### <a id="m1-2"></a>**M1.2** Two levels

A name is exported or private. There is nothing in between.

> Why: A module needs no more than this to keep its insides to itself. Finer levels would belong together
> with read-only exports ([M2.3a](#m2-3a)), not in a separate mechanism.

## <a id="m2"></a>M2. Exports

### <a id="m2-1"></a>**M2.1** `export`

Write `export` before a `function`, `const`, `let` or `type` at the top level. Generic functions can
be exported too.

```vl
// file: geo.vl
export type Pt = { x: i32, y: i32 }
export function sum(p: Pt): i32 { return p.x + p.y }
export function first<T>(xs: T[]): T { return xs[0] }
// file: main.vl
import { Pt, first, sum } from "./geo"

const p: Pt = { x: 3, y: 4 }
print(sum(p)) // prints 7
print(first(["a", "b"])) // prints a
```

> Why: You can find everything a module offers by searching for one word, which matches `import`.

### <a id="m2-2"></a>**M2.2** Exports are shared, not copied

An importer always sees the current value of an exported variable. If the module assigns an exported
`let`, every importer sees the new value:

```vl
// file: c.vl
export let count = 0
export function bump() { return count = count + 1 }
// file: main.vl
import { bump, count } from "./c"

bump()
bump()
print(count) // prints 2
```

### <a id="m2-3"></a>**M2.3** Assigning an imported variable

An importer can assign an imported `let`. The exporting module and every other importer see the new
value:

```vl
// file: c.vl
export let count = 0
export function get(): i32 { return count }
// file: main.vl
import { count, get } from "./c"

count = 5
print(get()) // prints 5
```

This also works through a re-export ([M4](#m4)). It does not if the variable is exported as
`readonly let` ([M2.3a](#m2-3a)).

A `const` cannot be assigned:

```vl
// file: c.vl
export const K = 1
// file: main.vl
import { K } from "./c"

K = 5 // refused: cannot reassign `const` K
```

You can still change the fields of what either holds:

```vl
// file: c.vl
export const cfg = { n: 1 }
// file: main.vl
import { cfg } from "./c"

cfg.n = 9
print(cfg.n) // prints 9
```

> Why: Modules often assign each other's variables. If they could not, each such variable would need a
> function that sets it. The price is that VL can never assume that only its own module writes an exported
> `let`.

### <a id="m2-3a"></a>**M2.3a** `export readonly let`

`export readonly let` exports a variable that importers can read but only its own module can assign.
Importers see every new value, as with any export ([M2.2](#m2-2)).

- **It covers the name, not the value.** Importers cannot assign it, with `=`, `+=`, `++` or in any
  other way. They can still change a list that it holds, unless the list's type is `readonly` too
  ([records.md §T6.2](records.md#t6-2)).
- **A re-export** keeps it `readonly`. The module that re-exports the name is an importer too.
- **You can write it only there.** It is refused on a `const`, which nobody can assign, and on a
  `let` that is not exported.
- **The host can still assign it.** A number that the entry module exports is a WASM global
  ([M2.5](#m2-5)), and WASM has no such mark.

> Why: A module can then keep a value that others watch, without a function to read it. And an ordinary
> `export let` needs no function to write it. `let` says that the value changes, and `readonly` says who
> cannot change it.

> Status: planned.

### <a id="m2-4"></a>**M2.4** Using a type that is not exported

An exported declaration can use a type that is private to its module. An importer can use such a value,
its fields and the functions that take it, but cannot write the type's name:

```vl
// file: r.vl
type Secret = { v: i32 }
export function make(): Secret { return { v: 4 } }
// file: main.vl
import { make } from "./r"

print(make().v) // prints 4
```

### <a id="m2-5"></a>**M2.5** What the host sees

What the entry module exports, the built WASM module exports too. Other modules' exports are only
for the VL modules that import them. `docs/guide/extern.md` says how the host calls an export. An
`export extern function` is not exported to the host ([M8.1](#m8-1)). [M8](#m8) is the other direction: what a
program uses of the host.

**Numbers in JavaScript.** Through the JavaScript loader, an `i64` or a `u64` is a `BigInt` and any other number a
`number`, and a `u32` or a `u64` has no sign. An export of the module that is called without the loader gives the bits
of a `u32` or a `u64`, which JavaScript reads as signed: 4294967295 is -1 there.

**An export whose result may be a `Task`** is refused by `vl build`, since no host can wait for one: hand the answer to an
`extern function` in `onDone`. Other modules may import such a function, so `vl check` accepts it.

> Why: Every function that the host can call must be kept in the output, so exporting those of all modules
> would keep code that nobody calls. A string, a list, a record or a number or `boolean` that may be `null` crosses
> as a reference that the host cannot read or build itself. The module has helper functions, with which the
> JavaScript loader copies a string or a `u8[]`, turns such a number or `boolean` into a JavaScript one, and shows a
> record or a list that a function returns as an object that reads it in place. JavaScript cannot change one: a write
> there could break what the checker knows of the record, so a program exports a function that makes the change.

## <a id="m3"></a>M3. Imports

### <a id="m3-1"></a>**M3.1** `import`

`import { a, b } from "./file"` takes the names `a` and `b` from another module. It must export them:

```vl
// file: geo.vl
export function area(): i32 { return 6 }
function hidden(): i32 { return 0 }
// file: main.vl
import { hidden } from "./geo" // refused: "hidden" is not exported by "./geo"
```

You name everything you take. There is no default import, and no import of a whole module under one
name:

```vl
// file: c.vl
export function f(): i32 { return 3 }
// file: main.vl
import c from "./c" // refused: default imports are not supported — a VL module has only named exports
```

```vl
// file: c.vl
export function f(): i32 { return 3 }
// file: main.vl
import * as c from "./c" // refused: namespace imports
```

An operator cannot be imported, because its name is not an ordinary one ([expressions.md
§E17.2](expressions.md#e17-2)).

### <a id="m3-2"></a>**M3.2** Importing under another name

`import { a as b }` gives the export `a` the name `b` in this module. The import does not bind the
name `a` here.

```vl
// file: geo.vl
export function area(): i32 { return 6 }
// file: main.vl
import { area as size } from "./geo"

print(size()) // prints 6
```

### <a id="m3-3"></a>**M3.3** Where to import from

| you write | it means |
| --- | --- |
| `./…` or `../…` | a file, starting from the directory of the importing file |
| `root:…` | a file, starting from the root of the importing file's project ([M3.7](#m3-7)) |
| `std:…` | a module of the standard library, such as `std:str` |
| `vl:intrinsics` | the operations built into the compiler ([M5.3](#m5-3)); there is no other `vl:` module |

```vl
// file: lib/a.vl
export const A = 2
// file: sub/b.vl
import { A } from "../lib/a"

export const B = A + 1
// file: main.vl
import { B } from "./sub/b"

print(B) // prints 3
```

```vl
import { __sqrt__ } from "vl:intrinsics"

print(__sqrt__(9.0)) // prints 3
```

```vl
import { f } from "vl:io" // refused: Unsupported import specifier "vl:io" — the one `vl:` module is "vl:intrinsics"
```

**Leave out the `.vl`.** The path always names a file, never a directory:

```vl
// file: geo.vl
export function area(): i32 { return 6 }
// file: main.vl
import { area } from "./geo.vl" // refused: Cannot resolve import "./geo.vl"
```

**Absolute paths and plain names** are refused:

```vl
import { f } from "/abs/x" // refused: an absolute path is not an import specifier; write the path relative to this file
```

```vl
import { f } from "x" // refused: an import names a relative path ("./x"), a `root:` path ("root:x") or a std module ("std:x"); a bare name has no meaning
```

> Why: The part before the `:` says where a module comes from, and `./` starts a file name. `root:` stands
> for this project, and what follows is a path in it. `std/x` would look like a path too. A package registry
> would get its own word before the `:`. Since every file ends in `.vl`, leaving it out is never unclear,
> and VL never has to guess at a directory or an index file.

### <a id="m3-4"></a>**M3.4** Imports come first

Imports stand at the top level, before every other statement and declaration. You can use their
names in the whole module.

```vl
// file: c.vl
export function f(): i32 { return 3 }
// file: main.vl
import { f } from "./c"

print(f()) // prints 3
```

```vl layout
// file: c.vl
export function f(): i32 { return 3 }
// file: main.vl
print("start")
import { f } from "./c" // refused: imports run before the module's code: move this import above the first statement
print(f())
```

```vl
function g() {
  import { f } from "./c" // refused: expected an expression but found `import`
}
```

> Why: Imported modules run before the module's own code ([M6.1](#m6-1)). An import further down would look as
> if it ran there.

### <a id="m3-5"></a>**M3.5** Importing only to run a module

`import {} from "./c"` takes no names, and runs the module ([M6.1](#m6-1)).

```vl
// file: c.vl
print("c ran")
// file: main.vl
import {} from "./c"

print("main")
// prints c ran, main
```

### <a id="m3-6"></a>**M3.6** Unneeded imports

VL warns about an import that is not used, and about one that takes the same declaration twice. The
program still runs.

```vl
// file: a.vl
export function area(): i32 { return 6 }
// file: main.vl
import { area } from "./a"
import { area } from "./a" // warns: Duplicate import `area` from "./a" (remove one)

print(area()) // prints 6
```

### <a id="m3-7"></a>**M3.7** The root of a project

`root:` lets a file deep inside a project name another one without counting `../`:

```vl
// file: vl.json
// file: lib/geo.vl
export function area(): i32 { return 6 }
// file: tools/deep/main.vl
import { area } from "root:lib/geo"

print(area()) // prints 6
```

**What the root is.** Starting from the module's own directory and going up, it is the first
directory with a `vl.json` file or a `.git`. The `.git` may be a file or a directory. The `vl.json`
must be empty or hold only white space, until it is decided what it can contain.

**The path** is one or more names with `/` between them. An empty name, `.` or `..` is refused, so
it always names a file inside the root:

```vl
// file: vl.json
// file: main.vl
import { f } from "root:../x" // refused: a `root:` path is names separated by `/`, with no empty, `.` or `..` segment, so it names a file inside the root
```

**Without a root**, `root:` is refused. It is also refused in the modules of std. A program from
`-e` or standard input has no root of its own. For modules that have none, every command that
compiles a program takes `--root=<dir>`. A relative `<dir>` starts from the working directory. A
module that has a root keeps it.

**One file is one module.** If one import reaches it with a relative path and another with `root:`,
it still runs once ([M6.1](#m6-1)).

> Why: You name a module by its place in the project. Such a path never leaves the project, and does not
> depend on where the project is stored.

## <a id="m4"></a>M4. Re-exports

### <a id="m4-1"></a>**M4.1** Passing on another module's exports

`export { a, b as c } from "./file"` exports names of another module as this module's own, here `a`
and `c`. You can use those names in this module too, as after an import.

```vl
// file: m2.vl
export function f(): i32 { return 3 }
// file: m1.vl
export { f, f as g } from "./m2"

export function h(): i32 { return f() + 1 }
// file: main.vl
import { g, h } from "./m1"

print(g() + h()) // prints 7
```

> Why: One line is then enough to use a name and pass it on. `std:fs` does this with `Buf`.

### <a id="m4-2"></a>**M4.2** Under a new name only

If you re-export `f` as `g`, this module exports `g` and not `f`:

```vl
// file: m2.vl
export function f(): i32 { return 3 }
// file: m1.vl
export { f as g } from "./m2"
// file: main.vl
import { f } from "./m1" // refused: "f" is not exported by "./m1"
```

### <a id="m4-3"></a>**M4.3** Importing what you re-export

If you re-export a name, you do not need to import it from the same module as well. VL warns about
such an import, as it does about one that takes a name twice.

> Why: You can already use the name ([M4.1](#m4-1)).

> Status: partial: no warning is given.

### <a id="m4-4"></a>**M4.4** `export { … }` needs a `from`

A list of names without `from` is refused:

```vl
// file: m2.vl
export function f(): i32 { return 3 }
// file: main.vl
import { f } from "./m2"
export { f } // refused: `export { f }` names an imported binding; re-export it with `export { f } from "./m2"`
```

To export your own declaration, write `export` before it. To pass on an import, write
`export { x } from "./file"`.

> Why: There is then one way to write each.

### <a id="m4-5"></a>**M4.5** A re-export is the same variable

A re-exported `let` is still shared, as [M2.2](#m2-2) says.

## <a id="m5"></a>M5. Names in a module

### <a id="m5-1"></a>**M5.1** One meaning for each name

At the top level of a module, a name means one thing. You cannot import two different declarations
under one name, or import something under a name that the module declares itself:

```vl
// file: a.vl
export function area(): i32 { return 6 }
// file: b.vl
export function area(): i32 { return 7 }
// file: main.vl
import { area } from "./a"
import { area } from "./b" // refused: Duplicate binding "area"
```

```vl
// file: a.vl
export function area(): i32 { return 6 }
// file: main.vl
import { area } from "./a" // refused: Duplicate binding "area"

function area(): i32 { 1 }
```

Give one of them another name with `as` ([M3.2](#m3-2)):

```vl
// file: a.vl
export function area(): i32 { return 6 }
// file: b.vl
export function area(): i32 { return 7 }
// file: main.vl
import { area } from "./a"
import { area as areaB } from "./b"

print(area() + areaB()) // prints 13
```

```vl
// file: a.vl
export function area(): i32 { return 6 }
// file: main.vl
import { area as areaA } from "./a"

function area(): i32 { return 1 }
print(area() + areaA()) // prints 7
```

Importing one declaration twice, also through a re-export, only gives the `duplicate-import` warning.

The one exception is functions for different kinds of values ([M5.1a](#m5-1a)).

> Why: What counts is the declaration and not the path you wrote. The same declaration twice is unneeded,
> but not unclear.

### <a id="m5-1a"></a>**M5.1a** Functions with one name for different kinds of values

Functions can share a name if their first parameters are of different kinds. A method call `x.f()`
then chooses by the type of `x`:

```vl
type P = { n: i32 }
function show(self: P): string { return "P" }
function show(self: i32 | boolean): string { return "nb" }
const p: P = { n: 1 }
print(p.show()) // prints P
print((3).show()) // prints nb
```

```vl
// file: s.vl
export function size(self: string): i32 { return self.length }
// file: l.vl
export function size(self: i32[]): i32 { return self.length * 100 }
// file: main.vl
import { size } from "./s"
import { size } from "./l"

print("abc".size()) // prints 3
print([1, 2].size()) // prints 200
```

```vl
function show(self: f64): string { return "f" }
function show(self: i32 | boolean): string { return "nb" } // refused: redeclared show
```

**A call without a dot**, `f(x)`, does not choose between functions that share a name. It calls the
one that this module declares itself, whatever it imports. If the module declares none of them, or
several, the call is refused:

```vl
function show(self: string): string { return "s" }
function show(self: i32): string { return "i" }
print(show("a")) // refused: several functions are named `show`, and only a method call says which
```

**The kinds** are `string`, list, `Map`, `Set`, `IdentityMap`, `IdentitySet`, `boolean`, number,
function, and each declared record or `new` type.

- All number types are one kind.
- An alias of one type has that type's kind.
- A union has the kinds of all its members.
- A function without parameters has a kind of its own.

**If two first parameters share a kind**, they overlap, and the functions cannot share a name. These
overlap with every kind: a type parameter, a parameter without an annotation, a record type without
a name, and a type that may be `null`.

**If `x` is a union**, all its members must lead to the same function. Otherwise the call is refused:

```vl
function show(self: string): string { return "s" }
function show(self: i32): string { return "i" }
function f(v: string | i32): string { return v.show() } // refused: no method 'show' for string | i32
```

**If several functions accept a record**, the one for its own named type is called. That can happen
because a function also takes records with more fields than it asks for ([records.md
§T4.6](records.md#t4-6)):

```vl
type P = { x: i32 }
type Q = { x: i32, y: i32 }
function show(self: P): string { return "P" }
function show(self: Q): string { return "Q" }
const q: Q = { x: 1, y: 2 }
print(q.show()) // prints Q
```

If none of them is for its own named type, the call is refused:

```vl
type P = { x: i32 }
type Q = { x: i32, y: i32 }
type S = { x: i32, y: i32, z: i32 }
function show(self: P): string { return "P" }
function show(self: Q): string { return "Q" }
const s: S = { x: 1, y: 2, z: 3 }
print(s.show()) // refused: `.show(…)` on S matches more than one of
```

If the record's type has no name, no function is for its own type. So if several accept it, the call
is always refused:

```vl
type P = { x: i32 }
type Q = { x: i32, y: i32 }
function show(self: P): string { return "P" }
function show(self: Q): string { return "Q" }
const r = { x: 1, y: 2 }
print(r.show()) // refused: `.show(…)` on {x: i32, y: i32} matches more than one of
```

**Functions in scope go first.** The functions that the module of the record's type exports can be
called without an import, but VL looks there only if no function in scope accepts the record
([expressions.md §E11.4](expressions.md#e11-4)). So here the
function for `P` takes the call, although `lib.vl` has one for `Q` itself. `show(q)` calls the same
one:

```vl
// file: lib.vl
export type Q = { x: i32, y: i32 }
export function show(self: Q): string { return "Q" }
// file: main.vl
import { Q } from "./lib"

type P = { x: i32 }
function show(self: P): string { return "P" }
const q: Q = { x: 1, y: 2 }
print(q.show()) // prints P
print(show(q)) // prints P
```

> Why: Modules such as `std:str` and `std:array` need the same names for different kinds of values. If the
> kinds differ, a method call is never unclear, also when one of them is a union. Among functions that all
> accept the value, the one for its own type is the closest. A call without a dot has no value in front to
> choose by.

> Status: partial: a function without parameters and one with a first parameter cannot share a name in one
> module, and a union of records takes the function that accepts all its members, instead of being refused.

### <a id="m5-2"></a>**M5.2** Hiding an import

A declaration inside a function or block can hide an imported name, as it can any outer name:

```vl
// file: a.vl
export function area(): i32 { return 6 }
// file: main.vl
import { area } from "./a" // warns: Unused import `area` (remove it)

function f(): i32 {
  const area = 5
  return area
}
print(f()) // prints 5
```

### <a id="m5-3"></a>**M5.3** Names you can use without an import

Only these are there from the start. Everything else you declare or import:

| kind | names |
| --- | --- |
| types | `i32`, `i64`, `f32`, `f64`, `boolean`, `string`, `void`, `null`, `never`, `u8`, `i8`, `u16`, `i16`, `u32`, `u64`, `v128` ([types.md §T1.1](types.md#t1-1)) |
| functions | `print`, `fromCodePoint`, `fromCodePoints`, `Map`, `Set`, `IdentityMap`, `IdentitySet` |
| compiler intrinsics | names spelled `__name__`, such as `__trap__` |

So you import what you use from std:

```vl
import { trim } from "std:str"

print(trim(" a ")) // prints a
```

```vl
print(trim(" a ")) // refused: undeclared identifier 'trim' — `trim` is exported by "std:str"
```

**Methods need no import** in two cases. A method of a named type is found in the module that
declares the type ([M5.4](#m5-4)), so `b.loadI8(0)` works on a `Buf` from `std:buffer`. A method of
a list, a string or a number is found in its std module.

**Number operations of the processor** come from `std:math`:

```vl
import { popcnt, sqrt } from "std:math"

print(sqrt(9.0)) // prints 3
print(popcnt(7)) // prints 3
```

- **For floats:** `abs`, `min`, `max`, `sqrt`, `floor`, `ceil`, `trunc`, `nearest`, `copysign`. The
  first three also take integers ([expressions.md §E2.7](expressions.md#e2-7)).
- **For integers:** `clz`, `ctz`, `popcnt`, `rotl`, `rotr`.
- **Between a float and its bits,** as an integer of the same size: `f32bits`, `f32fromBits`,
  `f64bits`, `f64fromBits`.

To divide or compare without a sign, use `u32` or `u64` with the ordinary `~/`, `%` and `<`
([types.md §T1.8](types.md#t1-8)).

`std:math` re-exports each from `vl:intrinsics` under this plain name ([M4](#m4)), so it is the
operation itself and not a function around it. If you use one of these names without an import or a
declaration, the error names `std:math`, even if another std module has a function with that name
for its own types:

```vl
print(sqrt(9.0)) // refused: undeclared identifier 'sqrt' — `sqrt` is exported by "std:math"
```

**The compiler intrinsics** are what std is built on. Every program can see them, but std is the
supported way to what they do.

> Why: `std:str` and `std:array` share several names, so if all of std were there from the start, a plain
> call would have to choose by type. Your editor can add the import for you.

### <a id="m5-3a"></a>**M5.3a** Names that will need an import

**[planned]** Fewer names will be there from the start:

- **The compiler intrinsics** move to `vl:intrinsics`, with the same `__name__` spelling. It becomes
  the one home of all intrinsics, those for numbers included. Any module can import it, but nothing
  in it is promised to stay. Once std offers raw memory and what depends on the place of a call,
  only std can import it. (To stop the program, std has `panic`, [statements.md
  §S8.2a](statements.md#s8-2a).)
- **`__callsite__`** stays, as part of the language. You still cannot declare a `__name__` yourself.
- **`fromCodePoint` and `fromCodePoints`** move to `std:str`. `Map`, `Set`, `IdentityMap` and
  `IdentitySet` stay, since they make values of built-in types.
- **`print`** stays until step 2 of the io plan, now that std has a module for output. Then a call
  of `print` that the module does not declare or import is refused, with the note in
  [STD2.3](std.md#std2-3). A program that declares its own `print` is not affected. Each call can be
  rewritten to `stdout.writeLine` by a tool.

Each move breaks programs that use the name without the import, so the error will name the import to
add.

A name spelled `__name__` is one that the compiler provides and that VL code could not express. The
spelling does not mean private. `__callsite__` is stable, and a name imported from `vl:intrinsics`
is not.

> Why: Every intrinsic then has one home and one spelling. If only std may use them later, there is one place
> to close.

> Status: partial: only the 24 numeric intrinsics are in `vl:intrinsics`; the compiler intrinsics and the other moves are not built. Six of the 24 (`__divU__`, `__remU__`, `__ltU__`, `__leU__`, `__gtU__`, `__geU__`) do what `u32` and `u64` do, and go once std uses those types.

### <a id="m5-3b"></a>**M5.3b** Using such a name for something else

You can declare or import a name from the table in [M5.3](#m5-3) yourself, at any level. It then
hides the original there, as an inner name hides an outer one ([statements.md
§S3.3](statements.md#s3-3)). There is no message for this, but the warnings about hidden names in
[diagnostics.md §D3.1](diagnostics.md#d3-1) still apply.

```vl
type f64 = { x: i32 }
const a: f64 = { x: 5 }
function f() {
  const print = (x: i32): i32 => x + 100
  return print(3)
}
print(a.x + f()) // prints 108
```

**Types and values are separate.** A `type` hides a type, where you write types. A variable,
parameter or function hides a value, in expressions:

```vl
const i32 = 3
const y: i32 = 4
print(i32 + y) // prints 7
```

A `flat type` hides both, because `T.size` uses its name as a value ([records.md
§T4.8](records.md#t4-8)).

**You cannot reuse:**
- `null`, which is a keyword ([lexical.md §L3.2](lexical.md#l3-2));
- a name spelled `__name__`. Declaring one is refused, and an import can only give it to the
  intrinsic with that name, as in `import { __sqrt__ } from "vl:intrinsics"`.

```vl
function __trap__() {} // refused: '__trap__' is a compiler intrinsic and cannot be redefined
```

```vl
// file: lib.vl
export function f(): i32 { return 1 }
// file: main.vl
import { f as __f__ } from "./lib" // refused: '__f__' is a reserved spelling: a name that begins and ends with `__` belongs to the compiler — rename it
```

**What else to know:**
- Outside the block, the name means the original again.
- Inside a `type` declaration, its name is the type being declared ([records.md
  §T4.7](records.md#t4-7)).
- An intrinsic that you imported keeps working if you give its plain name to something else: a
  function of your own called `sqrt` does not change what `__sqrt__` calls.
- A function with `self` hides the built-in method with its name, for all values of the kinds that
  its `self` takes. So `push(self: string[])` hides the built-in `push` of every list, and
  `xs.push(1)` on an `i32[]` is refused ([expressions.md §E11.6](expressions.md#e11-6)).

> Why: There is one rule for all names. If a later version of VL adds a name, a program that already uses it
> keeps its meaning.

### <a id="m5-4"></a>**M5.4** Where a method is found

`x.f(…)` finds a function `f` that is in scope. If the type of `x` has a name, it also finds one
that the module of that type exports ([expressions.md §E11.4](expressions.md#e11-4)). So the methods
of a type come with it:

```vl
// file: geo.vl
export type P = { x: i32 }
export function twice(self: P): i32 { return self.x * 2 }
// file: main.vl
import { P } from "./geo"

const p: P = { x: 3 }
print(p.twice()) // prints 6
```

Such a function goes before a built-in method with its name, if it accepts `x`.

**For a list, a string or a number**, the std module of that kind is searched too. Booleans, maps
and sets have none, so their std methods need an import.

```vl
print(" a ".trim()) // prints a
```

A call without a dot needs the function in scope:

```vl
print(trim(" a ")) // refused: undeclared identifier 'trim' — `trim` is exported by "std:str"
```

**No other module is searched.** If a third module declares a method for the type, you must import it.

**The name of the type** is the one that `x`'s type was written with, from a `type` declaration. A
value with the same fields whose type was not written with that name finds only what is in scope
([functions.md §T10.1](functions.md#t10-1)).

> Why: There is one module to look in. If others were searched too, you could call a function that you cannot
> find from the file, and two modules could give two answers. Your editor knows the type of `x`, so it can
> add a missing import.

## <a id="m6"></a>M6. Running a program

### <a id="m6-1"></a>**M6.1** The order in which modules run

Before a module's own code runs, every module that it imports has run, in the order of the imports.
So the entry runs last:

```vl
// file: y.vl
export function fy(): i32 { return 1 }
print("y")
// file: x.vl
export function fx(): i32 { return 2 }
print("x")
// file: main.vl
import { fy } from "./y"
import { fx } from "./x"

print("main")
// prints y, x, main
```

```vl
// file: a.vl
export let n = 1
print("a")
// file: b.vl
import { n } from "./a"

export const m = n + 1
print("b")
// file: main.vl
import { m } from "./b"

print(m)
// prints a, b, 2
```

- **Each module runs once**, at its first import, however many modules import it.
- **It runs even if nothing of it is used**, or only its functions or types.

```vl
// file: a.vl
print("a runs")
export function f(): i32 { return 1 }
// file: main.vl
import { f } from "./a" // warns: Unused import `f`

print("main")
// prints a runs, main
```

- **`vl check --fix`** removes an unused import only if it is from a `std:` module. Removing an
  import of one of your own modules would skip the code in it.
- **When modules import each other** ([M6.2](#m6-2)), one that is still running is not run again.
  They run in the order in which the entry's imports first reach them.

### <a id="m6-2"></a>**M6.2** Modules that import each other

**[planned]** Modules can import each other in a circle, as long as no code at the top level reads a
variable across it. Their functions and types can use each other freely:

```vl
// file: a.vl
import { isOdd } from "./main"

export function isEven(n: i32): boolean {
  return if n == 0 { true } else { isOdd(n - 1) }
}
// file: main.vl
// diverges: see Status
import { isEven } from "./a"

export function isOdd(n: i32): boolean {
  return if n == 0 { false } else { isEven(n - 1) }
}
print(isEven(10)) // prints true
```

A top-level statement or first value must not reach a variable of another module in the circle,
directly or through a function that it calls. The error names the circle:

```vl
// file: a.vl
import { base } from "./main"

export const k = base + 1 // refused: a top-level initializer reads `base` across an import cycle
// file: main.vl
// diverges: see Status
import { k } from "./a"

export const base = [1].length
print(k)
```

- **Naming a function** is not a read. Putting it where a function type is written is a point where it may
  run ([statements.md §S3.2a](statements.md#s3-2a)).
- **A call** counts as a read if VL cannot tell which function it calls.
- **A `const` that holds just a lambda** (`const f = (n: i32) => …`) counts as a function. What its
  body reads is still followed.
- **A constant** that can be read above its declaration ([statements.md §S3.1](statements.md#s3-1))
  can be read across the circle too.
- **Every other `const` or `let`** is a variable.

This is the check of [statements.md §S3.2](statements.md#s3-2), applied to all modules of the circle
together. The modules run in the order of [M6.1](#m6-1). Since no top-level code reads across the
circle, only the order of their output shows it.

> Status: partial: every import cycle is refused ("Import cycle detected").

## <a id="m7"></a>M7. Types across modules

### <a id="m7-1"></a>**M7.1** A module's types come from that module

VL works out the type of every export from its own module alone. How an importer uses it is checked
against that type and never changes it. No export needs an annotation but a function that waits
([expressions.md §E18.2](expressions.md#e18-2)).

```vl
// file: lib.vl
export let origin = { x: 1, y: 2 }
export function half() { return origin.x ~/ 2 } // () => i32, from lib.vl alone
// file: main.vl
import { half } from "./lib"

print(half()) // prints 0
```

> Why: A module then means something by itself. Compiling modules one at a time and answering an editor's
> questions need that.

## <a id="m8"></a>M8. Functions and variables of the host

### <a id="m8-1"></a>**M8.1** `extern function`

An `extern function` is one that the host provides: the web page, script or runner that loads the program. You write
its parameters and its result, and no body. You can call it, pass it and store it like
any other function, but you cannot call it as a method:

```vl
extern function canvasWidth(): i32
extern function drawRect(x: i32, y: i32, w: i32, h: i32): void

export function clear() { drawRect(0, 0, canvasWidth(), 10) }
```

- **You must write the result.** It is `void` if the function returns nothing, and `never` if it does not come back
  ([statements.md §S8.2](statements.md#s8-2)).
- **It stands at the top level** of a module. It has no type parameters, defaults or rest parameter.
- **`export extern function`** lets other modules import it. The entry module does not export it to the host.

```vl
extern function log(code: i32) // refused: extern `log` has no return type
```

**The host must provide it.** Otherwise the program is refused when it is loaded, and the error names the function.
A build may leave out one that is never used, as `-O` does, but do not count on it: provide every one that a
module of the program declares. `vl run` provides only those that std declares ([std.md §STD2.7](std.md#std2-7)).

**Two modules can declare the same name.** They then mean the same function of the host, so the types must be the
same:

```vl
// file: a.vl
extern function log(code: i64): void
export function a() { log(1) }
// file: main.vl
import { a } from "./a"

extern function log(code: i32): void // refused: extern `log` is declared
log(1)
a()
```

The host's function may call what the entry module exports before it returns ([statements.md
§S3.2a](statements.md#s3-2a)).

> Why: There is no body from which VL could work out the result. A name stands for one thing that the host
> provides, so two declarations with different types cannot both be right.

> Status: partial: one module can declare the same `extern function` twice.

### <a id="m8-2"></a>**M8.2** What can cross

The parameters and the result of an `extern function` can be:

- **a number** of any type, a `boolean`, a `string`, a `u8[]` or a `readonly u8[]`;
- **a choice** of written strings, or of whole numbers that all fit `i32` or all don't: `"red" | "blue"`, `1 | 2 | 3`;
- **any of these or `null`**: `string | null`.

Another name for such a type is fine too. The result can also be `void` or `never` ([M8.1](#m8-1)).

```vl
type Color = "red" | "blue"

extern function ask(question: string): string | null
extern function pick(last: Color | null): Color
extern function setPixel(at: i32, value: u8): void
extern function save(name: string, data: readonly u8[]): boolean
extern function show(names: string[]): void // refused: extern `show` takes `string[]`, which cannot cross a host boundary
```

No other type is accepted. To share bytes without a copy, put them in a buffer of `std:buffer` and pass its `base` and
`length`. To pass a record or another list, pass its JSON text, with `toJson` and `fromJson` of `std:json`. For a
`new` type of one of the types above, pass that type.

**What JavaScript sees.** An `i64` or a `u64` is a `BigInt`, any other number a `number`, a `u8[]` a `Uint8Array`, and a
written string or `null` is itself. The loader checks each value that comes from JavaScript: if it doesn't fit its
type, the call fails, and the error names the function. `undefined` is not taken for `null`. A
result of `1` or `0` is taken for `true` or `false`, and a number for an `f32` is rounded:

```js
const externs = {
  ask: (question) => prompt(question), // the text, or null
  pick: (last) => "green", // the call fails: "green" is not one of "blue", "red"
};
```

**A string or list is copied.** If one side changes the list later, the other doesn't see it. With
`readonly u8[]`, a parameter also takes a list that may only be read:

```vl
extern function save(name: string, data: readonly u8[]): boolean

export function saveTwice(data: u8[]) {
  save("a.bin", data) // the host gets a copy
  data.push(0) // the host still has the old bytes
  save("b.bin", data)
}
```

The JavaScript loader makes the copy. The call also fails if a string is not valid UTF-8 ([types.md
§T1.7](types.md#t1-7)). Two programs that are linked without the loader can share the list, so pass only numbers and
booleans between them, without a choice or `| null`, which nothing checks there.

> Why: Every host has numbers, text, bytes and some form of null of its own, which can be copied, but nothing that
> matches a record of VL. A JavaScript function that forgets its `return` gives `undefined`, so taking that for `null`
> would hide the mistake. A `new` type is refused because the host could make a value of it that no `as` in the program
> allowed.

> Status: partial: a type that uses `typeof` is refused in an `extern` as not built yet.

### <a id="m8-3"></a>**M8.3** `extern let` and `extern const`

These are variables that the host or another program owns. You write the type, which is `i32`, `i64`, `f32`, `f64` or
`boolean`, and no value. Another name for one of these is fine too:

```vl
extern let counter: i64
extern const width: i32

export function step() { counter += width as i64 }
```

- **An `extern let`** can change at any time. Each read gives its value at that moment, and an assignment changes it
  for its owner too.
- **An `extern const`** can only be read.
- **An `export extern let`** or `export extern const` in the entry module is exported to the host as well.
- **The rules of [M8.1](#m8-1)** hold here too: the host must provide the variable, and two modules that declare one
  name must agree, also on `let` or `const`. A function and a variable cannot share a name.

```vl
extern let counter: i64 = 0 // refused: `extern let counter` has no initializer
```

`vl run` takes the values from `--extern counter=5`.

> Status: partial: a type that uses `typeof` is refused here too.
