# Spec wording for the settled lookups (draft, C134)

For the pull request that goes to Robert with chapter 4. The choices and their programs are in `tools/core-tests/lookup/open.md`. The spec reviewer read the first draft on 2026-12-24 and found it contradictory in places; this version has its corrections, and the integrator has read it.

## T9.2: the method a bound names

Replaces the paragraph "A bound may also name a method …" up to "in scope at the call":

> A bound may also name a method, `<T: { show(): string }>`. It is met where `T` gets its type: at the call of the generic function, or where the function is used as a value of a function type. It is met by what `x.show()` calls there ([E11.6]), if that has the bound's type.
>
> - **In the body.** `x.show()` on a `T` calls what met the bound, whatever `show` the body's own module has.
> - **Passed on.** A parameter handed to another generic's bounded parameter takes that bound ([T9.7]), written or not, and both functions call what met it.
> - **Not named.** A method no bound names is looked up from the body.

```vl
// file: lib.vl
function show(self: i32): string { return "lib" }
export function describe<T: { show(): string }>(x: T): string { return x.show() }
// file: main.vl
import { describe } from "./lib"

function show(self: i32): string { return "main" }
print(describe(3)) // prints main
```

Its two `Why:` lines become one: "A method bound means `x.m(a)` type-checks where the caller stands, so the caller's method is the one that runs, and a private helper added to a library cannot change its callers' results."

> Status: partial: a bound met only in the caller's module, or beside the type, is refused, and a `show` in the body's module runs instead.

## E11.6: the bound comes first

Before the numbered list:

> Where `x`'s type is a type parameter with a bound that names `f`, `x.f(a)` calls the field or function that met the bound ([T9.2]). Every other call resolves in this order:

- "Inside a generic function, a call whose receiver's type …" becomes "Inside a generic function, **any other** call whose receiver's type …".
- The sentence "A method bound … is satisfied by exactly what `x.f()` calls under this order" gets "where `T` gets its type".
- In its Why, "a generic body means at each instance …" gets "for a method no bound names". "An edit to a function's body never moves a call" gets "unless it passes a parameter on to a bound that names the method".

## M5.1: which functions may share a name, and what takes a receiver

The exception's first sentence:

> The exception is receiver overloading: functions that take `self` may share a name when their first parameters are of disjoint kinds, whether declared, imported or re-exported. A method call `x.f()` chooses among them by the type of `x`. A function without `self` may share its name only with imported ones that take `self`, and the module then exports only one of the two.

"And a function with no parameters has a class of its own" goes, and D18338 closes as intended. STD3.1's "first parameters" becomes "`self` parameters".

The class paragraph becomes a list. New in it:

> - **A declared record** is one class with every declared record of its shape ([T4.1]), and with no other: a method for a declared `{ x: i32 }` does not take a declared record that also has `y`. Call it as `show(q)`. A generic record is one class whatever its arguments.
> - **A flat record or a `new` type** is a class of its own.
> - **An anonymous record** as a parameter overlaps every class. As a receiver it has the class of each declared record its shape fits, and a call that reaches more than one function is refused.

```vl
type P = { x: i32 }
type Q = { x: i32, y: i32 }
function show(self: P): string { return "P" }
const q: Q = { x: 1, y: 2 }
print(show(q)) // prints P
print(q.show()) // refused: `show` takes P, a record of another shape; call it as `show(q)`
```

```vl
type P = { x: i32 }
type Q = { y: i32 }
function show(self: P): string { return "P" }
function show(self: Q): string { return "Q" }
const r = { x: 1 }
print(r.show()) // prints P
const both = { x: 1, y: 2 }
print(both.show()) // refused: it matches both
```

> Status: partial: a method for a record with fewer fields takes the call, and a re-export beside a function of the module is refused.

## T10.1: two exceptions, not one

> They are the same type everywhere, except in a method call: the name picks the module searched ([M5.4]) and, for a record, whether it counts as declared ([M5.1]).

## M5.4: which name a value has

After "a structurally equal value typed without that name is not named":

> Where several expressions give one type (the arms of an `if` or `match`, the sides of `??`, a list's elements, a function's returns, the arguments that bind one type parameter), a record in the result keeps its name only when all of them have that name. A fresh record literal takes the others' name. A binding, parameter or result with a written type has the name written there, and a `new` type is never lost.
>
> A place that `is T` or a `match` arm narrows to `T`'s own shape is typed by `T` as written there. One that keeps more fields than `T` keeps its own name.

```vl
// file: a.vl
export type P = { x: i32 }
export function show(self: P): string { return "P" }
// file: b.vl
export type S = { x: i32 }
export function show(self: S): string { return "S" }
// file: main.vl
import { P } from "./a"
import { S } from "./b"

const p: P = { x: 1 }
const s: S = { x: 2 }
const j = if p.x == 1 { p } else { s }
print(j.show()) // refused: 'show' is not imported
```

> Status: partial: the result has one arm's name, usually the first's.

## E11.4: a name in scope that is no method

After "does not stop the search":

> Nor does a name that is not bound to a function with a `self` parameter, a declared one or a lambda: a number, a function without `self`, or a value whose function type only names a parameter `self` ([T8.1]). It still hides an outer binding of the name ([S3.3]).

```vl
function f() {
  const trim = 5
  print(" a ".trim()) // prints a
  print(trim)
}
f()
```

```vl
function show(self: i32): string { return "outer" }
function f() {
  const show = 5
  print((3).show()) // refused: the outer `show` is hidden
  print(show)
}
f()
```

> Status: partial: a name bound to no method stops the search.

`docs/architecture/home-methods.md` keeps today's refusal on purpose, to leave this choice open. That paragraph changes with it. Refusing again later would break programs.

## Status lines elsewhere, and one guide

- **E17.1**: an operator for a record with fewer fields takes the use, and one on a joined value runs one arm's.
- **L7.3a**: a hole over a joined value uses one arm's `toString`; a union of strings ignores its own (D21111).
- `docs/guide/methods.md`, step 2, "whose `self` accepts `v`": as M5.1.

## What the pull request must tell Robert

1. **One generic may use two methods for one type in one program.** Today vl refuses that ("incoherent bound"). With T9.2 as above, a map filled through one module's `key` and read through another's misses its entries, with no error:
   ```vl
   // set.vl:  put<T: { key(): i32 }>(m, k, v) does m[k.key()] = v; look<T: { key(): i32 }>(m, k) reads m[k.key()]
   // w.vl:    key(self: P) returns self.x * 10, and fill(m) puts { x: 3 }
   // main.vl: key(self: P) returns self.x; after fill(m), look(m, { x: 3 }) finds nothing
   ```
   Keeping the refusal needs a look at the whole program, so a module's meaning would no longer come from itself and its imports (M7.1). Rust and Swift avoid it by tying the method to the type.
2. A method does not take a declared record with more fields. In Kotlin a method for a supertype does.
3. Importing a plain function and a method of one name from two modules is refused; today the method can be called. The same goes for an imported plain function beside a method of the module. No program in the repository does either.

## As built in the new core (PR #14112)
- `x.f(a)` may mean every function that takes `x` as an argument. Of several at one step (scope, then the module of the type), the one for the receiver's own type; with none, refused with all named.
  Program: `show(self: P)` and `show(self: R)` on a `Q` with the fields of both.
- An old record behind a parameter first takes what it fits as it is; only when nothing fits is it tried as a new one.
- An exported `f<T>` nothing calls takes its type from its body: `export function f<T>(x: T): T { const w: i64 = x; return x }` is an `i64` to the host.
