# Calls that take their types from a place (`core-reached-arguments`)

[Architecture](../README.md) › [`core`](README.md) › `core-reached-arguments`

**Status:** partial. Calls that name a generic function with a written result, and `map`. The rest is under Gaps.

**Invariant.** Where the place of a call refuses what the call gives in the finished program, the arguments are walked at
the types that the place gives the type parameters ([T9.6](../../spec/functions.md#t9-6)). Every other call is as its
arguments alone decide.

**Class prevented.** A nested call, lambda or list that is refused at a place which the same text, written there without the
call around it, goes to.

## Interface

| Asks | Of | Read by |
|---|---|---|
| the one type that a place gives a type parameter | `compiler/core/generics.vl:placeSays` | `reach.vl`, `generics.vl:atPlace` |
| the signature of a call at what its place says | `compiler/core/reach.vl:reached` | `calls.vl:ran`, before it walks the arguments |
| the type arguments of a call at its place | `compiler/core/generics.vl:atPlace` | `generics.vl:boundBy` |
| to note a call that its place refuses | `compiler/core/reach.vl:reaches`, `refusedAt` | `calls.vl:ran`, `list_calls.vl:mapped` |
| whether a noted call has to be walked again | `compiler/core/reach.vl:reachesMore` | `module.vl:settleModule`, `askStill` |

## How it works

A walk says nothing of a place to the arguments of a call at first, and they bind the type parameters
(`generics.vl:boundBy`). It leaves on its instance the calls that their place refuses (`Instance.refused`) and those that
their place says something of (`Instance.sayable`). `reachesMore` reads these once all types of the module stand, and
not before: in an earlier round a place may refuse a result only because a variable, or a function in a ring, has no type
yet. It keeps each refused call, and each one that runs something wrong, in `Instance.reaches`, and the module is walked again.
So a program without a refusal is walked as if there were no such rule. `Instances.reaches` has the same by the key of the
instance, since the instances of a round are let go of. Each level of calls in calls takes one more walk of the module.

The next walk pairs the written result of such a call with the type of the place (`placeSays`) and gives each argument its
parameter's type at that. A call there passes it on to its own arguments in the same way, and a lambda has it as the type of
its result ([Functions](functions.md)). A type parameter that the place says nothing of stays one, and says nothing of the
argument. The arguments then bind the type parameters again. If the result is still refused, `atPlace` takes the place's types,
where each argument goes there as it is or is a literal: a number of a variable would have the function calculate in
another number type. A type that doesn't meet the bound of its type parameter isn't taken.

`map` has no signature. It is noted in the same set where an element is refused, and its lambda then gives the
type of the place's elements (`list_calls.vl:listCall`).

## How it is checked

`tests/vl/core/linked/reached.vl` runs such calls at each kind of place, and types that are known late.
`tests/cases/generics/` has grids made by `filled`.

## Gaps

- A place says nothing of what a method is called on: `const xs: f64[] = filled(3, 0).concat(filled(2, 0))` is refused.
- A function without a written result hands nothing on: `const g: f64[][] = twice(() => filled(3, 0))` for
  `function twice(f) { return [f(), f()] }`.
- A function that is named, not written in the call, keeps its result: `[1].map(row)` for `function row(i: i32) { return
  filled(1, i) }` is refused at an `f64[][]`.
- A place that is a union of several lists says nothing: `const u: f64[] | string[] = filled(1, 3)` is refused.
- Where the two arms of an `if` each give a new list and one began with other number types, they can meet at both types:
  `if c { [0].map((_) => 2) } else { my([0], (_) => 2.5) }` at an `f32[]`.
