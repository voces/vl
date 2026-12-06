# Method calls

`v.f(a)` calls a function `f(v, a)` whose first parameter is named `self`. VL has no classes
and no `impl` block: a method is an ordinary function.

```vl
function double(self: i32): i32 { return self * 2 }
const n = 4
print(n.double()) // prints 8
print(double(n)) // prints 8
```

A function whose first parameter has another name is not a method, and `v.f()` does not find
it. The precise rules are [spec E11.4](../spec/expressions.md#e11-4) to
[E11.7](../spec/expressions.md#e11-7).

## What `v.f(…)` finds, in order

1. **A built-in method of `v`'s type**: `push`, `pop`, `slice` and the other operations the
   compiler provides for lists, strings, maps and sets.
2. **A field `f` of `v`'s type** that holds a function, which is then called.
3. **A `self`-function**, looked up in two places:
   - the names in scope in the calling module: functions declared there, and functions it
     imports;
   - the module that declares `v`'s named type. For `type Rng = { … }` or `type Id = new i32`,
     a `self`-function declared beside the type is found from `v` alone.

A list, a string, a map, a number or an anonymous record `{ … }` has no home module, so for
those only the names in scope count.

So whether a call needs an import depends on whose method it is:

```vl
// file: rng.vl
export type Rng = { state: i32 }
export function rng(): Rng { return { state: 1 } }
export function range(self: Rng, lo: i32, hi: i32): i32 { return lo }
// file: main.vl
import { rng } from "./rng"
import { includes } from "std:array"

const r = rng()
print(r.range(1, 6)) // prints 1

const xs: i32[] = [1, 2, 3]
print(xs.includes(3)) // prints true
```

`r.range` needs no import: importing the type, or getting a value of it from a call, is enough.
`xs.includes` does need one, because `i32[]` is built in. Without the import, the error names
the module and the line to add, and `vl check --fix` adds it:

```text
'includes' is not imported — a free `includes(self: …)` accepting i32[] is exported by
"std:array"; a UFCS call resolves only names in scope, so import `includes` from there —
add `import { includes } from "std:array"`
```

A function in scope wins over one found through the type's home module.

## A method cannot replace a built-in one or a field

Because built-in methods and fields come first, a `self`-function with the same name could
never be called as a method. Declaring one is refused:

```vl
function push(self: i32[], x: i32) {} // refused: `push` is already a method of `i32[]`, so `xs.push(…)` would never call this function — rename it
```
