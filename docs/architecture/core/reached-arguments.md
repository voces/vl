# Calls that take their types from a place (`core-reached-arguments`)

[Architecture](../README.md) › [`core`](README.md) › `core-reached-arguments`

**Status:** partial. Calls that name a generic function with a written result, and `map`. The rest is under Gaps.

**Invariant.** Where the place of a call refuses what the call gives in the finished program, or something in it is wrong,
the arguments are walked at the types that the place gives the type parameters
([T9.6b](../../spec/functions.md#t9-6b)). Every other call is as its arguments alone decide.

**Class prevented.** A nested call, lambda or list that is refused at a place which the same text, written there without the
call around it, goes to.

## Interface

| Asks | Of | Read by |
|---|---|---|
| the one type that a place gives a type parameter | `compiler/core/generics.vl:placeSays` | `reach.vl`, `generics.vl:atPlace` |
| the signature of a call at what its place says | `compiler/core/reach.vl:reached` | `calls.vl:ran`, before it walks the arguments |
| the type arguments of a call at its place | `compiler/core/generics.vl:atPlace` | `generics.vl:boundBy` |
| to note a call for the round after | `compiler/core/reach.vl:reaches`, `refusedAt` | `calls.vl:ran`, `list_calls.vl:mapped` |
| whether a noted call has to be walked again | `compiler/core/reach.vl:reachesMore` | `module.vl:settleModule`, `askStill` |

## How it works

A walk says nothing of a place to the arguments of a call at first, and they bind the type parameters
(`generics.vl:boundBy`). It leaves on its instance three kinds of calls (`Instance.places`): those whose place
refuses what they give (`Places.refused`), those with something wrong in them (`Places.broken`), and the rest
(`Places.rest`). `reachesMore` reads these once all types of the module stand, and not before: in an earlier round a
place may refuse a result only because a variable, or a function in a ring, has no type yet. It reads them of the
instances that the program reaches: one that a call tried, and didn't choose, says nothing.

`reachesMore` keeps the refused calls in `Instance.reaches`, and the module is walked again. Only in a round without a
new one does it look at calls with something wrong in them, or in what they run (`calls.vl:isRight`), since a refusal
below may be all that is wrong there. Of those it takes the ones that run no other. So a program that is accepted
without the rule is walked as if there were none, and a call whose place takes its result is left as it is beside one
that is refused. Only a lambda in a list or record that nothing calls differs: its own mistakes are left out while
something it calls is refused, and told once the rule mends that. `Instances.reaches` has the same by the key of the
instance, since the instances of a round are let go of. What `isRight` asked is kept with the module
(`module.vl:keepAsks`), since a later build may find it answered in another way.
Each level of calls in calls takes one more walk of the module.
A mistake in a function has all calls above it look wrong, so there are few walks for those (`module.vl:MOST_GUESSES`).

The next walk pairs the written result of such a call with the type of the place (`placeSays`) and gives each argument its
parameter's type at that. A call there passes it on to its own arguments in the same way, and a lambda has it as the type of
its result ([Functions](functions.md)). A type parameter that the place says nothing of stays one, and says nothing of the
argument. The arguments then bind the type parameters again. If the result is still refused, `atPlace` takes the place's types,
where each argument goes there as it is or is a literal: a number of a variable would have the function calculate in
another number type. Where one doesn't, only new values take the place's types, as in a call that isn't told
([T9.5b](../../spec/functions.md#t9-5b)). A type that doesn't meet the bound of its type parameter isn't taken.

`map` has no signature. It is noted in the same set where an element is refused, and its lambda then gives the
type of the place's elements (`list_calls.vl:listCall`).

## How it is checked

`tests/vl/core/linked/reached.vl` runs such calls at each kind of place, and types that are known late.
`tests/cases/generics/` has grids made by `filled`.

## Gaps

- A module is walked again at most 100 times for refused calls (`module.vl:MOST_TELLS`), and 10 times for calls that only
  run something wrong. Each round tells those that run no other such call, so a call that runs more such calls, one in
  the other, is refused as its arguments alone decide.
- A mistake in a function has the calls that run it take what their places say, so a correct one may be refused beside it
  until the mistake is gone. Those rounds make the check of such a program up to five times as long.
- Where the arguments don't go to what the place says, those made for it stay so, and may be refused in a second error
  beside that of the place: `ap(3, (x: i32) => x + 1)` at an `(i32 | null)[]`, for `ap<T>(a: T, f: (x: T) => T): T[]`.
- Where calls that run something wrong run each other in a ring, all of them take what their places say, also one that is
  right by its arguments: it may then be refused, or make its arguments at another type.
- Where the place takes the type that the arguments give, a variable or a literal that is an argument by itself keeps its
  type, though the call is refused at it: `half(7)` at an `f64` for `function half<T>(x: T): T { return x / 2 }`, and
  `two(k, (_) => null)` at an `i32 | null` for `function two<T>(a: T, f: (x: T) => T): T`.
- A call that is an argument itself, and runs something wrong: `const x: f64 = id(half(fill(1, 7)))`, for a `half<T>(l: T[]): T`
  that takes only an `f64[]`.
- A call or an `if` that gives a literal number keeps the literal's own type: `filled(1, id(7))` is refused at an `f64[]`.
- A number of a variable keeps its type, also a parameter of a lambda: `each(2, (i) => filled(1, i))` is refused at an
  `f64[][]`.
- A message names what a type given by a place is made of, not its name: `{x: i32, y: i32}` for a `P`.
- A place says nothing of what a method is called on: `const xs: f64[] = filled(3, 0).concat(filled(2, 0))` is refused.
- A function without a written result hands nothing on: `const g: f64[][] = twice(() => filled(3, 0))` for
  `function twice(f) { return [f(), f()] }`.
- A function that is named, not written in the call, keeps its result: `[1].map(row)` for `function row(i: i32) { return
  filled(1, i) }` is refused at an `f64[][]`.
- A place that is a union of several lists says nothing: `const u: f64[] | string[] = filled(1, 3)` is refused.
