# Functions at a bound (`core-bounds`)

[Architecture](../README.md) › [`core`](README.md) › `core-bounds`

**Status:** partial. What is refused though a rule allows it, and one wrong answer, are listed under Gaps.

**Invariant.** In the body of a generic function, a function that a type argument holds where its bound names a function
type takes and gives what that type says ([T9.2](../../spec/functions.md#t9-2)), whatever its own types are.

**Class prevented.** A result read, or an argument passed, as another number type than the bound names: `() => 1` at
`<T: () => f64>`, whose result divided by 2 is 0.

## Interface

| Asks | Of | Read by |
|---|---|---|
| the type arguments of a call as their bounds have them | `compiler/core/generics.vl:atBounds` | `boundBy` for bound ones, `writtenArgs` for written ones |
| how the functions in a type stand to those that a bound names | `compiler/core/listed_bounds.vl:functionsAt` | `bound_funcs.vl:asSpelled`, `listed_bounds.vl:staysAs`, `generics.vl:methodBy` |
| the type that a bound spells, a method as a field that holds it | `compiler/core/bound_funcs.vl:spelledAt` | `bound_funcs.vl:asSpelled` |

## How it works

- A type argument keeps a function that is known by name, so a call of it in the body is a call by name, at the types of
  the body's own arguments. That does what the bound says only where the function's parameters have types written and its
  own result is what the bound names. `functionsAt` answers it for functions in unions, records, lists and maps too: "same", "asked" or
  "no".
- "asked": a parameter has no type written, or one that a type parameter of the function gives, or the result is not
  known without a place. The type argument then has the bound's type there (`asSpelled`), and a call converts
  what it passes and gets as one through any written function type ([functions](functions.md)). The type of a result `T`
  is that type too.
- "no": the function gives another type. One that is already made is refused, as a stored field of another type is. One
  that is written in the call (`isInside`) is made for its place, so it is "asked".
- A bound may name another type parameter, so `asSpelled` repeats until no type argument changes.
- A parameter of the bound's function that is the type parameter itself (`{ go: (o: T) => i32 }`) takes a `T` as it is.
- A method in scope that meets a bound's method gives what the bound says, also where its result is not written.

## Gaps

- A function with a `self` parameter that meets a bound's method and has a parameter with no type written, or typed by a
  type parameter of its own, takes the argument of the body's call as it is, not as the bound's type: with
  `{ val(x: f64): f64 }` and `function val(self: P, x) { return x }`, `t.val(1)` gives an `i32`. This gives a wrong number.
- Refused: a function without parameter types where the bound's function takes the type parameter and something else, as in
  `{ g: (o: T, x: f64) => f64 }`.
- Refused: a type parameter that only the bound of another names, as `B` in `<A, B, F: (x: A) => B>(a: A, g: F)`.

## How it is checked

`tests/vl/core/linked/bound_funcs.vl` runs functions at bounds of each form, with inferred and written type arguments, and
refuses those with another result.
