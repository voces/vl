# Calls that take their types from a place (`core-reached-arguments`)

[Architecture](../README.md) › [`core`](README.md) › `core-reached-arguments`

**Status:** partial. Calls that name a generic function with a written result, and `map`. The rest is under Gaps.

**Invariant.** Where the place of a call refuses the result that the arguments give, the arguments are walked at the types
that the place gives the type parameters ([T9.6](../../spec/functions.md#t9-6)). Else the arguments alone decide.

**Class prevented.** A nested call, lambda or list that is refused at a place which the same text, written there without the
call around it, goes to.

## Interface

| Asks | Of | Read by |
|---|---|---|
| the signature of a call at what its place says | `compiler/core/reach.vl:reached` | `calls.vl:ran`, before it walks the arguments |
| the type arguments of a call | `compiler/core/reach.vl:boundAtPlace` | `calls.vl:run`, `calls.vl:boundAt` |
| to hand on what the place says from the next round | `compiler/core/reach.vl:reaches`, `reachesIn` | `calls.vl:ran`, `list_calls.vl:mapped` |

## How it works

The first round walks the arguments with nothing said of them, and they bind the type parameters
(`generics.vl:boundBy`). If the place refuses what the call gives, if something in the call is wrong, or if a lambda in it gives no
type, the call is noted in `Instance.reaches`, and the function is walked again. The note says only that the place counts:
each round reads the type of the place anew, so none rests on what an earlier round took it for. A note is never taken
back.

A noted call pairs its written result with the type of the place (`reach.vl:saidOf`) and gives each argument its
parameter's type at that. A call there passes it on to its own arguments in the same way, and a lambda has it as the type of
its result ([Functions](functions.md)). A type parameter that the place says nothing of stays one, and says nothing of the
argument. The arguments then bind the type parameters again. Those without a bound take the place's types where the result is
still refused and every argument goes there.

`map` has no signature. It is noted in the same set where an element is refused, and its lambda then gives the
type of the place's elements (`list_calls.vl:listCall`).

## How it is checked

`tests/vl/core/linked/reached.vl` runs such calls at each kind of place, and `tests/cases/generics/` has grids made by `filled`.

## Gaps

- A place says nothing of what a method is called on: `const xs: f64[] = filled(3, 0).concat(filled(2, 0))` is refused.
- A function without a written result hands nothing on: `const g: f64[][] = twice(() => filled(3, 0))` for
  `function twice(f) { return [f(), f()] }`.
- Where the two arms of an `if` each give a new list and one began with other number types, they can meet at both types:
  `if c { [0].map((_) => 2) } else { my([0], (_) => 2.5) }` at an `f32[]`.
