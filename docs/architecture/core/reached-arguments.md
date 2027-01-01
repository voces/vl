# Calls that take their types from a place (`core-reached-arguments`)

[Architecture](../README.md) › [`core`](README.md) › `core-reached-arguments`

**Status:** partial. Calls that name a generic function with a written result, and `map`. The rest is under Gaps.

**Invariant.** The arguments of a call are walked at the types that its place gives the type parameters
([T9.6b](../../spec/functions.md#t9-6b)) where, in the finished program, the place refuses what the call gives, reads a
hexadecimal number in its arguments as another number, or something in the call is wrong. Every other call is as its
arguments alone decide.

**Class prevented.** A nested call, lambda or list that is refused at a place which the same text, written there without the
call around it, goes to. A hexadecimal number that, at a place that says a type, is another one with a call around it.

## Interface

| Asks | Of | Read by |
|---|---|---|
| the one type that a place gives a type parameter | `compiler/core/generics.vl:placeSays` | `reach.vl`, `generics.vl:atPlace` |
| the signature of a call at what its place says | `compiler/core/reach.vl:reached` | `calls.vl:ran`, before it walks the arguments |
| the type arguments of a call at its place | `compiler/core/generics.vl:atPlace` | `generics.vl:boundBy` |
| how the numbers in each part of a value came there | `compiler/core/written_numbers.vl:numbersIn`; `numbersAmong`, `numbersOfList` and `numbersOfRecord` for a new value, `numbersGiven` for what a call gives | `reach.vl:reaches`, `generics.vl:atPlace`, `hears`, `std_calls.vl:isWholeText` |
| to note a call for the round after | `compiler/core/reach.vl:reaches`, `refusedAt` | `calls.vl:ran`, `list_calls.vl:mapped` |
| whether a noted call has to be walked again | `compiler/core/reach.vl:reachesMore` | `module.vl:settleModule`, `askStill` |

## How it works

A walk says nothing of a place to the arguments of a call at first, and they bind the type parameters
(`generics.vl:boundBy`). It leaves on its instance four kinds of calls (`Instance.places`): those whose place
refuses what they give (`Places.refused`), those with a hexadecimal number that the place reads otherwise (`Places.read`),
those with something wrong in them (`Places.broken`), and the rest
(`Places.rest`). `reachesMore` reads these once all types of the module stand, and not before: in an earlier round a
place may refuse a result only because a variable, or a function in a ring, has no type yet. It reads them of the
instances that the program reaches: one that a call tried, and didn't choose, says nothing.

`reachesMore` keeps the refused and the read calls in `Instance.reaches`, and the module is walked again. In a program
without a mistake it takes the read ones alone: there each place took what it seemed to refuse. Only in a round without a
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
where each argument goes there as it is, or has written numbers alone: a number of a variable would have the function calculate in
another number type. Where one doesn't, only new values take the place's types, as in a call that isn't told
([T9.5b](../../spec/functions.md#t9-5b)). A type that doesn't meet the bound of its type parameter isn't taken.

Each value says how the numbers in it came there (`Value.numbers`), of each field of a record and of what a list or a map
holds by itself. A `typed` one, as of a variable, keeps its type at any place. `written` ones take the type of their place,
and `hex` ones are other numbers at some. A constant says it by its calculation, and a choice, a new list or a new record
has it from its parts. `numbersSaying` pairs the type of each parameter with its argument, and so finds what the arguments
say of one type parameter: there a typed number comes first. `numbersGiven` puts that in the written result of the function,
where any other number is the function's own and so `typed`. Whoever makes a new value of others has to hand it on
(`values.vl:held`, `writtenLike`), since a value that says nothing is `typed`. `reaches` counts a call that gives a
`hex` number as refused where the place has a wider number type, so that the next walk reads the arguments there. Where the
types decided are wider than what an argument was made at, `hears` has the argument walked at its parameter's type in
the next round (`Instance.raised`, at the place that `heardAt` says). If it still doesn't go there, the types of the
arguments stay.

`map` has no signature. It is noted in the same set where an element is refused, and its lambda then gives the
type of the place's elements (`list_calls.vl:listCall`).

An annotation may be all that says that a number is typed. `redundant.vl` keeps the hint, which `vl check --fix` follows, off
a variable that a generic call reads beside a hexadecimal number, and off one that begins with such a number, or reads a
variable in its first value, where the place would read it otherwise (`findsNeeded`), and off all in a function whose walk
without them has a call in `Places.read` (`keptIn`).

## How it is checked

`tests/vl/core/linked/reached.vl` runs such calls at each kind of place, and types that are known late.
`tests/cases/generics/` has grids made by `filled`.

`tests/cases/generics/hex-number-is-the-same-through-a-call.vl` has hexadecimal numbers at each kind of place.

## Gaps

- A lambda says nothing of a hexadecimal number that it gives: `const w: i64 = run(() => 0xFFFFFFFF)` is -1, with no
  message, and so is `go(0xFFFFFFFF, (x) => x)` for `go<T, U>(x: T, f: (x: T) => U): U`. Beside another argument that has one, as in `run(() => 0xFFFFFFFF, 0xFFFFFFFF)`, it is read at the place.
  Nor does a generic function by its name: `ap(0xFFFFFFFF, keep)` is -1 at an `i64`, for `ap<T>(a: T, f: (x: T) => T): T`.
- A module is walked again at most 100 times for refused calls (`module.vl:MOST_TELLS`), and 10 times for calls that only
  run something wrong. Each round tells those that run no other such call, so a call that runs more such calls, one in
  the other, is as its arguments alone decide: refused, or -1 for a hexadecimal number in it.
- A mistake in a function has the calls that run it take what their places say, so a correct one may be refused beside it
  until the mistake is gone. Those rounds make the check of such a program up to five times as long.
- Where the arguments don't go to what the place says, those made for it stay so, and may be refused in a second error
  beside that of the place: `ap(3, (x: i32) => x + 1)` at an `(i32 | null)[]`, for `ap<T>(a: T, f: (x: T) => T): T[]`.
- Where calls that run something wrong run each other in a ring, all of them take what their places say, also one that is
  right by its arguments: it may then be refused, or make its arguments at another type.
- Where the place takes the type that the arguments give, a variable or a literal that is an argument by itself
  keeps its type, though the call is refused at it: `half(7)` at an `f64` for
  `function half<T>(x: T): T { return x / 2 }`.
- A call that is an argument itself, and runs something wrong: `const x: f64 = id(half(fill(1, 7)))`, for a `half<T>(l: T[]): T`
  that takes only an `f64[]`.
- The left side of `??`, and a value whose field or element is read, have no place: `may(0xFFFFFFFF) ?? 0` and
  `filled(1, 0xFFFFFFFF)[0]` are -1 at an `i64`. So are an operand, a value before `as`, and a call in a choice or a list
  beside an `i64` where no type is asked for, which the spec says.
- A call that gives one type parameter in two places, to a function that has two for them: `sec(dup(0xFFFFFFFF))` is -1 at an
  `i64`, for `dup<T>(x: T): { a: T, b: T }` and `sec<A, B>(p: { a: A, b: B }): B`, since the place says nothing of `A`.
- What a cast to or from a nominal type gives says nothing of a hexadecimal number in it: `un(mk(0xFFFFFFFF))` is -1 at an
  `i64`, for an `mk<T>(v: T): W<T>` that gives `{ v } as W<T>`, where `type W<T> = new { v: T }`.
- A node taken out of a type that holds itself, by a function whose type parameter stands for the whole node, has one source for
  all numbers in it: a typed one there keeps a hexadecimal one at -1.
- A `let` that began as a literal doesn't grow for what a call gives: after `let y = 1`, `y = keep(0xFFFFFFFF)` makes it -1
  also where `y` goes to an `i64`.
- A `let` of functions with no written type takes a function that its place seems to refuse. So after `let r = (x: i64) => x`,
  the lambda in `r = same((x) => x + 2147483647)` has an `i32`, and an `i64` while another call in the program is refused, for
  `same<A>(f: (x: A) => A): (x: A) => A`. Removed when `reaches` notes a call as refused only where its place refuses it, and
  such a `let` counts as taking it.
- A message names the types, not the number: `keep(0xFFFFFFFF)` at an `f32`, which doesn't hold it, asks for `x as f32`.
- A place of `T | null` says `T` without `null`, and the calls in the arguments hear that: `may(first([may(0xFFFFFFFF)]))`
  is refused at an `i64 | null`, for `may<T>(x: T): T | null`.
- A number of a variable keeps its type, also a parameter of a lambda: `each(2, (i) => filled(1, i))` is refused at an
  `f64[][]`.
- A message names what a type given by a place is made of, not its name: `{x: i32, y: i32}` for a `P`.
- A place says nothing of what a method is called on: `filled(3, null).concat(…)` is
  refused at an `(i32 | null)[]`.
- A body that the place's type doesn't fit is refused, also where the arguments' own type fits it: `bits(0xFFFFFFFF)` at
  an `f64`, for `bits<T>(x: T): T { return x & 0xF0 }`.
- A function without a written result hands nothing on: `const g: f64[][] = twice(() => filled(3, 0))` for
  `function twice(f) { return [f(), f()] }`.
- A function that is named, not written in the call, keeps its result: `[1].map(row)` for `function row(i: i32) { return
  filled(1, i) }` is refused at an `f64[][]`.
