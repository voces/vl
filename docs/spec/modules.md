# Modules

A program is one or more files. Each file is a module. The file given to `vl run` or
`vl build` is the entry module, and the program is the entry together with every module it
imports, directly or through another import. This chapter says what a module exports, how
another module imports it, which names are visible without an import, and in what order
modules run.

An example of several files marks each with a `// file: <path>` line. The paths are relative
to one directory, and the last file is the entry.

## <a id="m1"></a>M1. Modules

<a id="m1-1"></a>**M1.1** Every top-level declaration is private to its module unless it is marked `export`.
Two modules may each declare a private name, and the two do not collide.

```vl
// file: a.vl
function helper(): i32 { return 1 }
export function one(): i32 { return helper() }
// file: main.vl
import { one } from "./a"

function helper(): i32 { return 10 }
print(one() + helper()) // prints 11
```

<a id="m1-2"></a>**M1.2** Visibility has two levels: exported or private. There is no level between them.

> Why: Two levels are what a module needs to keep its internals its own. Finer levels sit on the same axis as read-only exports and belong with that design rather than
> a separate mechanism.

## <a id="m2"></a>M2. Exports

<a id="m2-1"></a>**M2.1** `export` is written on a top-level declaration: `function`, `const`, `let` or
`type`. A type, a function and a generic function export alike.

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

> Why: A module's public surface is the declarations marked `export`, so it can be found by
> search. The keyword is `export` to match `import`.

<a id="m2-2"></a>**M2.2** An exported binding is shared, not copied. An importer reads the exporter's
binding as it is at the moment of the read, so a write the exporter makes to an exported
`let` is seen by every importer.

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

<a id="m2-3"></a>**M2.3** An imported `const` is read-only in the importing module. An imported `let` may be
assigned unless it is exported as `readonly let` ([M2.3a](#m2-3a)), and the write lands in the exporter's binding, so the exporter and every other
importer read the new value; a re-exported `let` is written the same way through the
re-export. The value either names may still be changed through its fields.

```vl
// file: c.vl
export const K = 1
// file: main.vl
import { K } from "./c"

K = 5 // refused: cannot reassign `const` K
```

```vl
// file: c.vl
export let count = 0
export function get(): i32 { return count }
// file: main.vl
import { count, get } from "./c"

count = 5
print(get()) // prints 5
```

```vl
// file: c.vl
export const cfg = { n: 1 }
// file: main.vl
import { cfg } from "./c"

cfg.n = 9
print(cfg.n) // prints 9
```

> Why: Exports are live references, and modules routinely
> assign imported `let`s, the compiler's own included; a read-only rule would need a setter for
> each. The price is that no analysis of a module's `let` may assume only its own module writes it.

<a id="m2-3a"></a>**M2.3a** `export readonly let` exports a name that importers can read and only its own module can
assign. An importer sees every new value, as with any export ([M2.2](#m2-2)).

- **The name, not the value.** `readonly` before `let` covers assigning the name, compound assignment
  and `++` included. A list stays writable through it unless its type is `readonly` too
  ([records.md §T6.2](records.md#t6-2)).
- **A re-export** keeps the mark, and the module that re-exports the name is an importer of it.
- **Elsewhere** it is refused: on a `const`, which no module can assign, and on a `let` that is not
  exported.
- **The host** is not bound by it: a number the entry module exports is a WASM global
  ([M2.5](#m2-5)), and WASM has no such mark.

> Why: A module can then keep a value that others watch without exporting a function that reads it, and
> a plain `export let` needs no function that writes it. `let` says that the value changes, and
> `readonly` says who cannot change it.

> Status: planned.

<a id="m2-4"></a>**M2.4** A type that an exported declaration uses need not be exported itself. An importer
can use a value of that type through its fields and the functions that take it, but cannot
write the type's name.

```vl
// file: r.vl
type Secret = { v: i32 }
export function make(): Secret { return { v: 4 } }
// file: main.vl
import { make } from "./r"

print(make().v) // prints 4
```

<a id="m2-5"></a>**M2.5** The entry module's exports are also the exports of the built wasm module. An
export of any other module is visible only to the VL modules that import it. The export
ABI is in `docs/guide/extern.md`.

> Why: A wasm export is a dead-code root, so exporting every module's functions would keep code no
> host calls. An export is a thin wrapper with no closure environment. A scalar crosses as its wasm
> value; a string, list or record crosses as a reference the host cannot read or build, which the
> module's own helpers convert for a loader that asks for it.

## <a id="m3"></a>M3. Imports

<a id="m3-1"></a>**M3.1** An import names the bindings it takes: `import { a, b } from "spec"`. The names
must be exported by the module `spec` resolves to. There is no default import and no
namespace import. A name is an identifier, so an operator declaration's quoted name cannot be
imported ([expressions.md §E17.2](expressions.md#e17-2)).

```vl
// file: geo.vl
export function area(): i32 { return 6 }
function hidden(): i32 { return 0 }
// file: main.vl
import { hidden } from "./geo" // refused: "hidden" is not exported by "./geo"
```

```vl
// file: c.vl
export function f(): i32 { return 3 }
// file: main.vl
import * as c from "./c" // refused: namespace imports
```

```vl
// file: c.vl
export function f(): i32 { return 3 }
// file: main.vl
import c from "./c" // refused: default imports are not supported — a VL module has only named exports
```

<a id="m3-2"></a>**M3.2** `import { a as b }` binds the export `a` under the name `b` in the importing
module. The name `a` is then not bound there.

```vl
// file: geo.vl
export function area(): i32 { return 6 }
// file: main.vl
import { area as size } from "./geo"

print(size()) // prints 6
```

<a id="m3-3"></a>**M3.3** A specifier is one of:

- a relative path starting `./` or `../`, resolved against the importing file's directory;
- `root:` followed by a path, resolved against the importing file's root ([M3.7](#m3-7));
- `std:` followed by a standard-library module name, such as `std:str`;
- `vl:intrinsics`, the compiler's module of intrinsics ([M5.3](#m5-3)). No other `vl:` name resolves.

A relative or `root:` specifier omits the `.vl` extension, and names a file, never a directory.
An absolute path and a bare name are refused.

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
// file: geo.vl
export function area(): i32 { return 6 }
// file: main.vl
import { area } from "./geo.vl" // refused: Cannot resolve import "./geo.vl"
```

```vl
import { f } from "x" // refused: an import names a relative path ("./x"), a `root:` path ("root:x") or a std module ("std:x"); a bare name has no meaning
```

```vl
import { f } from "/abs/x" // refused: an absolute path is not an import specifier; write the path relative to this file
```

```vl
import { __sqrt__ } from "vl:intrinsics"

print(__sqrt__(9.0)) // prints 3
```

```vl
import { f } from "vl:io" // refused: Unsupported import specifier "vl:io" — the one `vl:` module is "vl:intrinsics"
```

> Why: A `scheme:` names where a module comes from, while
> `./` names a file; `root:` names this project as the source, and the path after it is a file in
> it, so it takes a relative path's rules; `std/x` would read like a path from a `std` root, and a
> package registry would be another scheme. With one extension and no registry, appending `.vl` is
> unambiguous, so the extension is omitted and no index or directory is guessed.

<a id="m3-4"></a>**M3.4** An import is a top-level statement. It binds its names in the whole module.
Imports come before every other top-level statement and declaration; an import after
one is refused, since imports run before the module's own code ([M6.1](#m6-1)), and an import
placed lower would read as running where it does not.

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

<a id="m3-5"></a>**M3.5** An import with an empty list, `import {} from "./c"`, binds nothing and runs the
module ([M6.1](#m6-1)).

```vl
// file: c.vl
print("c ran")
// file: main.vl
import {} from "./c"

print("main")
// prints c ran, main
```

<a id="m3-6"></a>**M3.6** An unused import is reported with a warning. Importing the same declaration twice
is reported with a warning, and the program runs.

```vl
// file: a.vl
export function area(): i32 { return 6 }
// file: main.vl
import { area } from "./a"
import { area } from "./a" // warns: Duplicate import `area` from "./a" (remove one)

print(area()) // prints 6
```

<a id="m3-7"></a>**M3.7** A module's root is the nearest directory, starting at the module file's
own directory and going up, that holds a `vl.json` file or a `.git` entry. A `vl.json` that marks a
root is empty or holds only whitespace; one with any other content is refused until its fields are
ruled. A `.git` may be a file or a directory, as a worktree's is. A module read from `-e` or
standard input has no root of its own. Every command that compiles a program takes `--root=<dir>` (a
relative `<dir>` is taken from the working directory), which is the root of every module that has
none of its own; a module that has one keeps it. A `root:` specifier is one or more names separated
by `/`, resolved against the importing module's root. An empty, `.` or `..` segment is refused, so a
`root:` path names a file inside the root. A `root:` import from a module with no root is refused,
as is one written in a `std:` module. A file reached by a relative specifier and by a `root:`
specifier is one module, run once ([M6.1](#m6-1)).

```vl
// file: vl.json
// file: lib/geo.vl
export function area(): i32 { return 6 }
// file: tools/deep/main.vl
import { area } from "root:lib/geo"

print(area()) // prints 6
```

```vl
// file: vl.json
// file: main.vl
import { f } from "root:../x" // refused: a `root:` path is names separated by `/`, with no empty, `.` or `..` segment, so it names a file inside the root
```

> Why: A scratch script outside a tree, and a file deep inside one, name a module by where it sits
> in the project, so no path leaves the root or names a file whose meaning depends on where the checkout
> sits.

## <a id="m4"></a>M4. Re-exports

<a id="m4-1"></a>**M4.1** `export { a, b as c } from "spec"` publishes the named exports of `spec` as
exports of this module, under the alias where there is one. It also binds each public
name in this module, as an import would.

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

> Why: Binding the re-exported name locally lets one line both use and publish a name, as
> `std:fs` does with `Buf` in its signatures.

<a id="m4-2"></a>**M4.2** Under an alias, the source name is not part of the module's surface.

```vl
// file: m2.vl
export function f(): i32 { return 3 }
// file: m1.vl
export { f as g } from "./m2"
// file: main.vl
import { f } from "./m1" // refused: "f" is not exported by "./m1"
```

<a id="m4-3"></a>**M4.3** An import of a name that the same module also re-exports from the same module is
redundant, and is reported with the duplicate-import warning.

> Why: The re-export already binds the name locally ([M4.1](#m4-1)), so the import adds nothing.

> Status: partial: no warning is given.

<a id="m4-4"></a>**M4.4** An export list without `from` is refused, whether it names an import or a local
declaration. A local declaration is exported by writing `export` on it; an import is
passed on by `export { x } from "spec"`.

```vl
// file: m2.vl
export function f(): i32 { return 3 }
// file: main.vl
import { f } from "./m2"
export { f } // refused: `export { f }` names an imported binding; re-export it with `export { f } from "./m2"`
```

> Why: Passing an import on then has one spelling, `export { x } from "m"`, and exporting a local
> declaration has one, `export` on the declaration.

<a id="m4-5"></a>**M4.5** A re-exported binding is the same binding: a re-exported `let` stays shared, as
in [M2.2](#m2-2).

## <a id="m5"></a>M5. Names in a module

<a id="m5-1"></a>**M5.1** A name at a module's top level has one binding. Two imports of different
declarations under one name are refused, and so is an import beside a top-level
declaration of the same name. `as` resolves either.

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

`as` gives one of them another name ([M3.2](#m3-2)), and both run:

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

> Why: A name bound to two different declarations has no single meaning. The test is on the
> resolved declaration, not the specifier text: importing one declaration twice, directly or
> through a re-export, is redundant rather than ambiguous and only draws the `duplicate-import`
> warning.

The exception is receiver overloading: functions whose first parameters are of disjoint
kinds may share a name, and only a method call `x.f()` chooses among them, by the type of
`x`. A plain call `f(x)` names the local declaration where there is one, and is refused
when only imports carry the name.

A first parameter's kind is its class: `string`, a list, a map, a `Set`, `boolean`, a number
(every numeric type is one class), a function, or one declared record or `new` type. A union
has its members' classes, so two first parameters overlap when they share a class. A type
parameter, an un-annotated parameter, an anonymous record and a nullable type overlap every class.
A one-member alias has its member's class, and a function with no parameters has a class of its
own. A method call on a union receiver whose members reach different candidates is refused.

A record receiver also reaches the functions declared for records with fewer fields
([records.md §T4.6](records.md#t4-6)). Where several functions
found at one step of [expressions.md §E11.4](expressions.md#e11-4) accept the receiver, one declared
for the receiver's own named type takes the call. With none, the call is refused, as it is for a
receiver whose type has no name. An earlier step still comes first: a function in scope for a record
with fewer fields takes the call before one that only the type's home module exports, and the plain
call `f(x)` reaches the same function.

```vl
type P = { n: i32 }
function show(self: P): string { return "P" }
function show(self: i32 | boolean): string { return "nb" }
const p: P = { n: 1 }
print(p.show()) // prints P
print((3).show()) // prints nb
```

```vl
type P = { x: i32 }
type Q = { x: i32, y: i32 }
function show(self: P): string { return "P" }
function show(self: Q): string { return "Q" }
const q: Q = { x: 1, y: 2 }
print(q.show()) // prints Q
```

```vl
type P = { x: i32 }
type Q = { x: i32, y: i32 }
type S = { x: i32, y: i32, z: i32 }
function show(self: P): string { return "P" }
function show(self: Q): string { return "Q" }
const s: S = { x: 1, y: 2, z: 3 }
print(s.show()) // refused: `.show(…)` on S matches more than one of
```

```vl
type P = { x: i32 }
type Q = { x: i32, y: i32 }
function show(self: P): string { return "P" }
function show(self: Q): string { return "Q" }
const r = { x: 1, y: 2 }
print(r.show()) // refused: `.show(…)` on {x: i32, y: i32} matches more than one of
```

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

```vl
function show(self: f64): string { return "f" }
function show(self: i32 | boolean): string { return "nb" } // refused: redeclared show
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

> Why: Std modules such as `std:str` and `std:array` need the same method names for different
> receivers. A method call picks by the receiver's type, so first parameters of disjoint
> kinds never make it ambiguous, and between two
> functions in reach the one for the receiver's own type is the closer; a plain call has no receiver to pick by, so it does not choose among imports.
> A union's classes are exactly the receivers that can reach it, so a union beside a disjoint
> candidate gives no receiver two callees.

<a id="m5-2"></a>**M5.2** A declaration in a function or a block may shadow an imported name, as it may any
outer binding.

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

<a id="m5-3"></a>**M5.3** There is no prelude. A name is visible in a module only if the module declares
it, imports it, or it is one of the ambient names. Every standard-library name is imported
from its `std:` module, except through a method call: a named type's declaring module is
searched ([M5.4](#m5-4)), so `b.loadI8(0)` on a `Buf` from `std:buffer` needs no import; and,
a list's, a string's or a number's std home module is searched too. The ambient names are:

| kind | names |
| --- | --- |
| types | `i32`, `i64`, `f32`, `f64`, `boolean`, `string`, `void`, `null`, `never`, `u8`, `i8`, `u16`, `i16`, `v128` ([types.md §T1.1](types.md#t1-1)) |
| functions | `print`, `fromCodePoint`, `fromCodePoints`, `Map`, `Set` |
| compiler intrinsics | names spelled `__name__`, such as `__trap__` |

The numeric intrinsics are imported from `std:math`, which gives each plain name over its
`vl:intrinsics` intrinsic by a renaming re-export ([M4](#m4)), so the name is the intrinsic itself:
the float ones `abs`, `min`, `max`, `sqrt`, `floor`, `ceil`, `trunc`, `nearest`, `copysign`; the
integer ones `clz`, `ctz`, `popcnt`, `rotl`, `rotr`, `divU`, `remU`, `ltU`, `leU`, `gtU`, `geU`;
and the bit casts `f32bits`, `f32fromBits`, `f64bits`, `f64fromBits`, a float's bits as the
integer of its width and back. `abs`, `min` and `max` also take integers
([expressions.md §E2.7](expressions.md#e2-7)). A read of one of these names that no import or
declaration of the module binds is refused, naming `std:math`, the plain names' home, even where
another std module exports a same-named function over its own types.

The compiler intrinsics are the floor std is written on. They are visible to every program, and
std is the supported way to reach what they do.

**[planned]** The ambient set shrinks:
- The compiler intrinsics move to a reserved module, `vl:intrinsics`, with the same `__name__`
  spelling; it is the one home of every intrinsic, the numeric ones included. Any module may import
  it, with no stability promise, until std offers raw memory and call-site operations (std's
  trap is `panic`, [statements.md §S8.2a](statements.md#s8-2a)); then only std may. `__callsite__` stays ambient, as a language form, and declaring any
  `__name__` stays refused. `__name__` means compiler-provided, not expressible in VL, and not
  private: the ambient `__callsite__` is stable, and a name imported from `vl:intrinsics` is not.
- `fromCodePoint` and `fromCodePoints` move to `std:str`. `Map` and `Set` stay, as type
  constructors.
- `print` stays as the bootstrap output, and is retired once a std io module exists. **[planned]** Step 2 of the io plan retires it: the functions row
  loses `print`, and a call of an unbound `print` is refused with the removal note of
  [STD2.3](std.md#std2-3). A program that declares its own `print` is unaffected, as for any
  ambient name it binds. The migration is mechanical
(a rewrite of each call to `stdout.writeLine`).

Each move refuses a program that calls the name without the new import, so each lands with a
refusal naming the import to add.

```vl
import { divU, popcnt, sqrt } from "std:math"

print(sqrt(9.0)) // prints 3
print(popcnt(7)) // prints 3
print(divU(-2, 2)) // prints 2147483647
```

```vl
print(sqrt(9.0)) // refused: undeclared identifier 'sqrt' — `sqrt` is exported by "std:math"; add `import { sqrt } from "std:math"`
```

```vl
print(trim(" a ")) // refused: undeclared identifier 'trim' — `trim` is exported by "std:str"; add `import { trim } from "std:str"`
```

```vl
import { trim } from "std:str"

print(trim(" a ")) // prints a
```

> Why: `std:str` and `std:array` collide on several names, so a prelude would need type-directed
> dispatch; tooling carries the typing cost instead, adding the import. Every intrinsic is to have one home and one spelling, `vl:intrinsics` and `__x__`, so a
> later std-only restriction has one surface to close.

> Status: partial: only the 24 numeric intrinsics are in `vl:intrinsics`; the compiler intrinsics and the other moves are not built.

The ambient names, values and types alike, form the outermost scope, outside every module's
top level. A binding at any scope (a declaration, a parameter or an import), a module's top level
included, may shadow one in its own namespace, as it shadows any outer name
([statements.md §S3.3](statements.md#s3-3)) and with no diagnostic of its own; the shadowing findings of
[diagnostics.md §D3.1](diagnostics.md#d3-1) apply by their own rules. A `type` shadows an ambient type, in
annotations; a value shadows an ambient value, in expressions. A `flat type` binds its name in both,
since `T.size` reads it as a value ([records.md §T4.8](records.md#t4-8)). After the scope ends the name means
the ambient one again. Inside a `type` declaration's own body its name is the type being declared
([records.md §T4.7](records.md#t4-7)). `null` is a keyword, not a name ([lexical.md §L3.2](lexical.md#l3-2)), and a name
spelled `__name__` is a reserved spelling, not a scope: declaring one is refused, and an import
may bind one only to the intrinsic of that name (`import { __sqrt__ } from "vl:intrinsics"`). An
imported intrinsic is never captured by a binding of its plain name: that binding shadows only its
own references, so the import still reaches the intrinsic. A `self`-function shadows a
built-in method of its name in its scope too, though only on the receivers its `self` admits
([expressions.md §E11.6](expressions.md#e11-6)), where a lexical shadow is total.

```vl
// file: lib.vl
export function f(): i32 { return 1 }
// file: main.vl
import { f as __f__ } from "./lib" // refused: '__f__' is a reserved spelling: a name that begins and ends with `__` belongs to the compiler — rename it
```

```vl
type f64 = { x: i32 }
const a: f64 = { x: 5 }
function f() {
  const print = (x: i32): i32 => x + 100
  return print(3)
}
print(a.x + f()) // prints 108
```

```vl
const i32 = 3
const y: i32 = 4
print(i32 + y) // prints 7
```

```vl
function __trap__() {} // refused: '__trap__' is a compiler intrinsic and cannot be redefined
```

> Why: one scoping rule covers every name, and a program that declares a name keeps its own
> meaning when a later release adds that name to the ambient set, so adding a primitive or an
> ambient function never breaks a program.

> Status: partial: a type parameter named like a built-in type, and an import renamed to one (`import { Circle as f64 }`), do not shadow it.

<a id="m5-4"></a>**M5.4** A method call `x.f(…)` reaches a function `f` that is in scope, or, when `x`'s type is a
named type, one that the module declaring that type exports ([expressions.md §E11.4](expressions.md#e11-4)); such a
function that admits `x` takes the call over `x`'s built-in method of that name. It finds no
other function the module has not imported: not one a third module declares for the type (an
orphan method). A named type is one `x`'s type was written with, through a `type` declaration's
name; a structurally equal value typed without that name is not named, and finds only what is in
scope ([functions.md §T10.1](functions.md#t10-1)). A built-in type has no declaring module. A list,
a string and a number have a std home module instead, searched the same way
([expressions.md §E11.4](expressions.md#e11-4)); booleans, maps and sets have none, so
their std methods need their import.

It exists so that a value's methods come with its type, with exactly one module to look in. A
free call keeps its import, as the refused example shows.

```vl
// file: geo.vl
export type P = { x: i32 }
export function twice(self: P): i32 { return self.x * 2 }
// file: main.vl
import { P } from "./geo"

const p: P = { x: 3 }
print(p.twice()) // prints 6
```

```vl
print(" a ".trim()) // prints a
```

```vl
print(trim(" a ")) // refused: undeclared identifier 'trim' — `trim` is exported by "std:str"; add `import { trim } from "std:str"`
```

> Why: Any other implicit source would make callable a name the reader cannot find in the file,
> and every such source is a place for two answers to disagree. Writing the missing import is the
> editor's job, since it knows the receiver's type.

## <a id="m6"></a>M6. Running a program

<a id="m6-1"></a>**M6.1** Before a module's own top-level code runs, every module it imports has
run, each once, in the order of the module's import statements; an import's position orders it only
among the other imports, never against the module's own code. So the entry runs last, and a module
that several modules import runs once, at its first import. In an import cycle ([M6.2](#m6-2)), a
module reached again while it is still running is not run again; the cycle's modules run in the
order the entry's imports first reach them. A module runs even when its importer uses only its
functions or types, and even when nothing it imports is used. An unused import gets a warning, and
`vl check --fix` removes it only from a `std:` module, since removing an import of the program's own
module would skip that module's top-level code.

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

```vl
// file: a.vl
print("a runs")
export function f(): i32 { return 1 }
// file: main.vl
import { f } from "./a" // warns: Unused import `f`

print("main")
// prints a runs, main
```

<a id="m6-2"></a>**M6.2** **[planned]** An import cycle is allowed when no top-level code in it
reads across it. Every module in the cycle may declare functions and types (declarations, not value
bindings) that refer to each other freely. No top-level statement or initialiser of a member may
reach a value binding of another member of the same cycle, directly or through any function it
calls; such a read is refused, naming the cycle. Naming a declared function is
not a read; a function value escaping is a run point as in [statements.md §S3.2a](statements.md#s3-2a). A call whose callee cannot be resolved statically counts as a read. This is the same
check as the within-module rule ([statements.md §S3.2](statements.md#s3-2)), whose set of bindings a
function reaches spans the cycle's modules; it is not a separate mechanism. A within-module read is refused at check.
A read across a cycle is refused exactly as a within-module read is. A top-level `const`
initialised by a bare lambda literal (`const f = (n: i32) => …`) counts as a declaration: naming or
calling it across the cycle is treated as for a `function`, and what its body reads is still
followed. A `const` that [statements.md §S3.1](statements.md#s3-1) lets be read above its declaration
crosses the cycle freely. Any other initialiser makes a value
binding. The modules run in [M6.1](#m6-1)'s order, a module reached again while it is still running
not being run again, and since nothing at the top level reads across the cycle, only the order of
their output can be observed.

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

> Status: partial: every import cycle is refused ("Import cycle detected").

## <a id="m7"></a>M7. Inference across modules

<a id="m7-1"></a>**M7.1** A module's declarations are typed from that module alone. An exported binding or
function takes the type inferred from its own module; an importer's use is checked against that
type at the use and never changes it. No export needs an annotation.

It exists so that a module has a meaning on its own, which separate compilation and editor queries
need.

```vl
// file: lib.vl
export let origin = { x: 1, y: 2 }
export function half() { return origin.x / 2 } // () => i32, from lib.vl alone
// file: main.vl
import { half } from "./lib"

print(half()) // prints 0
```

> Status: planned.
