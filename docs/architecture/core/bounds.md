# Functions at a bound (`core-bounds`)

[Architecture](../README.md) › [`core`](README.md) › `core-bounds`

**Status:** partial. What is refused though a rule allows it is listed under Gaps.

**Invariant.** In the body of a generic function, a function that a type argument holds where its bound names a function
type, and a method in scope that is called on a value of a type parameter whose bound it meets, takes and gives what the bound says
([T9.2](../../spec/functions.md#t9-2)), whatever its own types are.

**Class prevented.** A body that reads a function's result, or passes it an argument, at the function's own type where the
bound names another: `() => 1` at `<T: () => f64>`, whose result would be read as an `i32`, so that `t() / 2` is refused.

## Interface

| Asks | Of | Read by |
|---|---|---|
| the type arguments of a call as their bounds have them | `compiler/core/generics.vl:atBounds` | `boundBy` for bound ones, `writtenArgs` for written ones |
| how the functions in a type stand to those that a bound names | `compiler/core/listed_bounds.vl:functionsAt` | `bound_funcs.vl:asSpelled`, `listed_bounds.vl:staysAs`, `generics.vl:methodBy` |
| how a body calls what met member `name` of a bound | `compiler/core/generics.vl:throughAt` | `calls.vl:methodOf` for calls, `exprs.vl:boundPart` for reads, `generics.vl:methodIn` and `fieldIn` for a value that is handed on |
| the types of the parts that a bound spells, a method as a field that holds it | `compiler/core/bound_funcs.vl:spelledAt` | `bound_funcs.vl:asSpelled` |
| the types that a bound names a member at | `compiler/core/bound_funcs.vl:memberAt` | `generics.vl:throughAt`, `says.vl:boundSays` |

## How it works

- A type argument keeps a function that is known by name, so a call of it in the body is a call by name, at the types of
  the body's own arguments. That does what the bound says only where each parameter is written with the bound's type and
  the function gives the bound's result by itself. `functionsAt` answers it, also for functions in unions, records, lists
  and maps: "same", "told", "asked" or "no". A record that it gives may have more fields than the bound names.
- "told": all that is missing are the types of parameters that the bound has as `i32`, `string` or `boolean`. The type
  argument has the bound's type there, as for "asked", or keeps the function where it couldn't hold that type.
- "asked": all else that a place of the bound's type would take with no number converted in the result. The type argument
  then has the bound's type there (`asSpelled`), and a call converts what it passes as one through any written function
  type ([functions](functions.md)). A result of type `T` then is of that type too: `() => 1` at `() => i32 | null` gives an
  `i32 | null`.
- "no": what it gives would have to be converted. One that is already made is refused, as a stored field of another type is.
  One with a parameter without a type has no type of its own until a place gives it one, and neither has one that is written
  in the call (`isInside`), so they are "asked". One whose parameters are all written, or that has none, has its own result
  type, and is refused though a place would convert it. A written result is a type of its own in each.
- Each part of a bound `A & B` counts by itself, and so does each member that is listed in `{ … }`. A part that is a
  number, a text, a list, a map or a function names no member and leaves those that the others name. Nor does one that is
  a union, since only a test says which of its types a value has there. A function in the type argument is asked at each
  part, those that are one type first, and in a union at every member that a test in the body can find it to be (`listed_bounds.vl:goalsOf`). A
  type argument that is some of these already, by the types that its functions are written with, and can't be the
  others, has the types of those that it is. One that could be told to be one or another, but not both, is refused, also
  where two parts are unions.
- A bound may name another type parameter, before or after its own. So `asSpelled` works in rounds, each from the types that
  the call bound (`asBounds` included), until none changes or there were more rounds than type parameters.
- A parameter or a result of the bound's function that is the type parameter itself (`{ go: (o: T) => i32 }`) is what `T`
  stands for as it is, and a `null` is a `T | null` (`isAt`). Where the bound's type holds `T`, the type argument can't
  have that type, which would hold itself without end. A function that is "asked" there is refused (`needsTypes`).
- The type argument can't say what a method in scope takes and gives, nor what a field does whose type in the bound holds
  the type parameter. So the body says it at each use. `throughAt` finds the type parameter that the program's text
  says the value is of ([lent methods](lent.md)), reads the member's type from its bound at the type arguments of the
  instance, with the value's type for `self`, and asks `functionsAt`. For all but "same" a call converts each argument to that
  type, runs the function by its name, and converts the result (`calls.vl:ran`, `stands.vl:callThrough`). A read of a field
  gives the value at that type, but as it is in a place of its own type, as in a new `T`.
- Where the text doesn't say of which type parameter the value is, it may be of each with a member that goes to
  one of the value's type, or the other way round (`says.vl:isShared`): `if c { t } else { q }` may have a wider type than
  `T`, and a test leaves a narrower one. A call by its name stands if, for every one of them, each argument has the bound's type and the
  function gives the bound's result by itself (`calls.vl:isAlike`). Any other use is refused.
- Where a bound names a method at several types, a call by its name stands if its arguments have the types of one of them and the
  function gives that one's result by itself. Any other is refused.
- `val(t, 1)` is an ordinary call, at the function's own types, and so is one in a function without a bound that
  gets the `t`, or on a variable written as another type.
- A value that goes on to another generic function, whose bound names the member at another type, is refused too: that
  function would call the method by its own types.

## Gaps

- Refused: a function that is read out of a `T` into a variable or a new record and then goes into a `T`, where the bound's type
  for it holds `T` and has other types than the function: `const h = t.g; t.g = h`, `const r = { n: 1, g: t.g }` given as a
  `T`. The type argument keeps the function, and the variable has the bound's type. A value of a named type is taken, and so
  is `t.g({ n: 1, g: t.g })`.
- Refused: a value of which the text doesn't say that it is a `T` ([lent methods](lent.md), Gaps), unless a call of it does the
  same by name: what a `match` gives, an element of `const l = []` after `l.push(t)`, a `T | string` that a test left
  as `T`. A variable with `T` written is taken.
- Refused: a method of that name on a value of the body's own whose type isn't written and goes to that of a type argument, or
  the other way round: `mk().val(4)` where `mk` has no written result. A variable with its type written is taken.
- Refused: a call of a method that a bound names at several types, where only one can take the argument once it is converted:
  `t.val(1)` at `{ val(x: f64): f64, val(x: string): string }`.
- Refused: a value handed on to a bound that names a method at another type, also where no number is involved: `string` for
  `string | null`.
- A new record anywhere in the call lets `asBounds` settle a function's type before `asSpelled`. So
  `f((b) => b.h(1), { h: (x) => x })` is refused at `<C: (b: B) => f64, B: { h: (x: f64) => f64 }>`, and `r(k, { n: 1 })` takes
  a function made already that `r(k, q)` refuses.
- Refused: functions at bounds that name each other, as in `<A: (b: B) => f64, B: (a: A) => f64>`, unless their types have
  names. The message asks for the function in the call also where it is written there.
- Refused: two functions at `<T: (x: i32) => i32, U: T>`, since `T` keeps the first one by name and the second is no such
  function. The message shows both by the same type.
- `functionsAt` keeps no answers, so a chain of 13 type parameters takes seconds to check.
- Refused: a function that is "asked" where the bound's type holds the type parameter: `(o, x) => x` at
  `{ g: (o: T, x: f64) => f64 }`, `() => "x"` at `{ at: () => T | string }`. A value of a named type is
  taken, and so is a type written on each parameter where only those are missing.
- Refused: a method whose result is of a member of a union with the same fields as another member that has other number
  types.
- Refused: a value that is a member of a union without a function, where another member names one that the value has with
  another result: `{ id: 7, val: () => 2 }` at `({ val: () => f64 } | { id: i32 }) & { id: i32 }`. `() => 2.0`
  is taken.
- Not refused: a value whose function has no written result and gives an `i32`, at a union of one record whose function of that name gives an `f64`
  and another where it gives an `i32`: a test finds it to be the first too, and the call gives the `i32`.
- Not refused: `(x) => x * 2` written in the call for a field that is `((x: f64) => f64) | null` in one record of a union and
  `((x: i32) => i32) | null` in another. It becomes one of them.
- Not refused: an argument in the body that `T` wouldn't take, as `t.g(7)` there.
- Refused: a type parameter that only the bound of another names, as `B` in `<A, B, F: (x: A) => B>(a: A, g: F)`.

## How it is checked

`tests/vl/core/linked/bound_funcs.vl` runs functions at bounds of each form, with inferred and written type arguments, and
refuses those with another result, methods in scope and fields that take the type parameter among them.
