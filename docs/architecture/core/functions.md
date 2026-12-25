# Functions as values (`core-functions`)

[Architecture](../README.md) › [`core`](README.md) › `core-functions`

**Status:** partial. Functions inside others, lambdas, functions as arguments and written function
types are built. A variable or a list holds one known function, or any function of a written type.

**Invariant.** A function has one storage whatever its type says, so a function type changes no
layout, and a call never asks how the function that it runs is stored.

## How it works

A function value is an object that holds the function's number and, after that, the variables that
it captured (`closures.vl`). A function that captures none is one object, made once, so `===`
([T8.4](../../spec/functions.md#t8-4)) compares references.

**A known function.** The type of a function value names the declaration (`known`), so a call of it is
a call by name: `dispatch.vl` and the number take no part. The function is walked at the types of that
call, as a call of a declared function is. That is how `map` and `filter` (`list_calls.vl`) and an
un-annotated parameter call what they are given.

**A function inside another** (`functions.vl`) becomes an instance that takes the variables it reads
around it as parameters after its own. `reachedBy` finds them, by itself or through a function that it
calls, and `bringAround` gives them their names back in the instance. A name nearer than the
function's declaration doesn't hide them (`meantAt`). A function value captures the same variables,
and a call reads them out of the object (`capturedBy`).

**A written function type** `F` ([T8.3](../../spec/functions.md#t8-3)). A name written at `F` that only
ever holds one function keeps that function known beside `F` (`seenAs`). Anywhere else a value is
known as `F` alone, and a call goes to one function per type (`callThrough`), which branches on the
number (`dispatch.vl`). Each function that goes to a place of type `F` is delivered there once
(`stood`): an instance of its own (`Instance.stands`) takes the arguments at `F`'s types, calls the
function, and gives the result at `F`'s type. The same walk is the check that the function fits, so a
fault in it is reported where the function was handed over (`place.vl`).

A number is a slot of the unit until the module's functions are laid out (`Code.numbers`), and the
branches of a type are the functions that `Code.uses` says stand there. So the code of a function
that hands one over names both, and changes with neither the numbers nor the other functions.

## Prevents by construction

- A function stored one way and called another: every function value has the one storage.
- A call through `F` that reaches a function nobody checked at `F`: the branches are the instances
  that the check walked.
- A `call_ref` that an engine can't inline: a call through a type is a branch to calls by name.

## How it is checked

`tests/vl/core/functions.test.vl` compiles programs and compares what they print, or their refusal.
`scripts/both-cores.vl` runs every program of the repository on both compilers.

## Gaps

Each of these is refused by name.

- A variable that holds one of several functions, where no function type is written.
- A variable that a function inside another changes, and a function value that captures a variable
  which changes.
- A function inside another that nothing calls, one with a default or type parameters of its own,
  and any function inside one with an open type parameter.
- A container of functions at a type that other functions than its own fit, and a function of type
  `F` where a type with other parameters is written.
- An optional parameter in a function type, and type arguments of a function that is not called.
