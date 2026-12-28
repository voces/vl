# Functions at a bound (`core-bounds`)

[Architecture](../README.md) › [`core`](README.md) › `core-bounds`

**Status:** partial. What is refused though a rule allows it, and what gives a wrong number, is listed under Gaps.

**Invariant.** In the body of a generic function, a function that a type argument holds where its bound names a function
type takes and gives what that type says ([T9.2](../../spec/functions.md#t9-2)), whatever its own types are.

**Class prevented.** A body that reads a function's result, or passes it an argument, at the function's own type where the
bound names another: `() => 1` at `<T: () => f64>`, whose result divided by 2 is 0.

## Interface

| Asks | Of | Read by |
|---|---|---|
| the type arguments of a call as their bounds have them | `compiler/core/generics.vl:atBounds` | `boundBy` for bound ones, `writtenArgs` for written ones |
| how the functions in a type stand to those that a bound names | `compiler/core/listed_bounds.vl:functionsAt` | `bound_funcs.vl:asSpelled`, `listed_bounds.vl:staysAs`, `generics.vl:methodBy` |
| the type that a bound spells, a method as a field that holds it | `compiler/core/bound_funcs.vl:spelledAt` | `bound_funcs.vl:asSpelled` |

## How it works

- A type argument keeps a function that is known by name, so a call of it in the body is a call by name, at the types of
  the body's own arguments. That does what the bound says only where each parameter is written with the bound's type and
  the function gives the bound's result by itself. `functionsAt` answers it, also for functions in unions, records, lists
  and maps: "same", "asked" or "no". A record that it gives may have more fields than the bound names.
- "asked": all else that a place of the bound's type would take with no number converted in the result. The type argument
  then has the bound's type there (`asSpelled`), and a call converts what it passes as one through any written function
  type ([functions](functions.md)). A result of type `T` then is of that type too: `() => 1` at `() => i32 | null` gives an
  `i32 | null`.
- "no": what it gives would have to be converted. One that is already made is refused, as a stored field of another type is.
  One that is written in the call (`isInside`) is made for its place, so it is "asked".
- A bound may name another type parameter, before or after its own, so `asSpelled` repeats, each time from the types that
  the call has, until none changes.
- A parameter or a result of the bound's function that is the type parameter itself (`{ go: (o: T) => i32 }`) is what `T`
  stands for as it is, and a `null` is a `T | null` (`isAt`). Where the bound's type holds `T`, the type argument can't
  have that type, which would hold itself without end. A function that is "asked" there is refused (`needsTypes`).
- A method in scope that meets a bound's method is called by name, so one that gives another number type by itself is
  refused (`listed_bounds.vl:givesNumber`).

## Gaps

- A function with a `self` parameter that meets a bound's method takes the body's argument, and gives its result, at its own
  types where these take in the bound's: with `{ val(x: f64): f64 }` and `function val(self: P, x) { return x }`, or one with
  `x: i32 | f64`, `t.val(1)` passes an `i32`, and an `i32` stands for an `i32 | null`. This gives a wrong number.
  One that gives `[]` or `null` keeps that type, so a number put there later has its own type.
- An argument in the body for a parameter that is the type parameter itself is passed at its own type, also where `T` would
  convert it: `t.g({ n: 1, g: t.g })` at `{ n: f64, g: (o: T) => f64 }`. This gives a wrong number.
- Refused: functions at bounds that name each other, as in `<A: (b: B) => f64, B: (a: A) => f64>`.
- Refused: a function that is "asked" where the bound's type holds the type parameter, also where no number is involved:
  `(o, x) => x` at `{ g: (o: T, x: i32) => i32 }`, `() => "x"` at `{ at: () => T | string }`. A value of a named type is
  taken, and so is a type written on each parameter where only those are missing.
- Refused: a method whose result is of a member of a union with the same fields as another member that has other number
  types.
- Not refused: an argument in the body that `T` wouldn't take, as `t.g(7)` there.
- Refused: a type parameter that only the bound of another names, as `B` in `<A, B, F: (x: A) => B>(a: A, g: F)`.

## How it is checked

`tests/vl/core/linked/bound_funcs.vl` runs functions at bounds of each form, with inferred and written type arguments, and
refuses those with another result.
