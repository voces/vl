# Tests of empty lists, maps and sets (`core-tested-empty`)

[Architecture](../README.md) › [`core`](README.md) › `core-tested-empty`

**Status:** partial. Lists, maps, sets and `new` types whose argument a call left open, also in fields, elements and
functions. Gaps lists the rest.

**Invariant.** An empty container that no use gives a type has the type of the first test that it passes, if which one that is
depends on nothing but the container ([T6.1a](../../spec/records.md#t6-1a)). A later test of the same variable that it can
never pass is refused. If something else settles which is first, and the tests ask for different types, it has no type: it
passes each, and nothing is put in it.

## Interface

- `OpenType.tests`: the tests that an open part passed while nothing said its type, by place. A `Tested` has the place, the test
  itself (another node where a call runs it) and what the test says of the part. It is `sure` where a part of that type always
  passes, and `met` where each run of its function comes to it.
- `opens.vl:testSays`: notes a test, for each open part in what was tested.
- `opens.vl:toldBy`: ends a call. Each open part of an argument, or of what the function has from around it, gets the tests
  that the function's own part passed, at the place of the call.
- `opens.vl:decides`: gives the parts that have a first test (`firstOf`) the type that it says.
- `opens.vl:keepsApart`, `Run.apart`: the parts whose tests disagree with none first for certain.
- `build_lists.vl:asEmpty`: a value with such a part, as the arm of a test reads it.
- `Run.passed`: by part, the tests that it passed before this round of the module.
- `opens.vl:clashOf`: the mistake of a later test, or null.
- `opens.vl:shownHere`, `opens.vl:asHere`: what the tests around a place show of a part, and a type with that in it.
- `opens.vl:inArms`, `Run.arms`: the same for a function that is declared there, for parts of the module.
- `Opens.firm`, `Opens.skips`: whether code past a test that leaves no value is skipped, and whether this round would have.

## The problem

`if xs is i32[] { xs } else { y }`, where `xs` is `[]` and `y` a `string[]`, joins a list shown to be an `i32[]` with one of
another type. If that gave the open list the type of `y`, the next round would find that `xs` is no `i32[]`, take the other
arm, and give the length of `y`.

## How it works

1. **What a test shows.** A value that passed a test has a type of form `proved` or `seen`: its own, with the open parts, and
   the tested one. `opens.vl:saidOf` walks the two side by side and finds what the test says of each part. A test of one field
   says nothing of the others.
2. **In the arm a part hears nothing.** `opens.vl:rise`, by which every use tells a part its type, returns where a test around
   the place shows the part. The value of every expression there is of the tested type (`exprs.vl:expr` calls `asHere`), and so
   is what a function made there captures (`closures.vl:newFunction`). So whatever a value in the arm meets, it meets as the
   tested type.
3. **Uses outside come first.** A function is walked in rounds until no use says more. Only then `decides` gives the
   parts that the first test passed their type, and the function is walked again. A part of the module waits for all of the
   module's functions (`module.vl:settleModule`).
4. **Calls.** A parameter's part belongs to the caller. The function's own walk decides nothing for it: `toldBy` hands its tests to
   the caller's part, where all of them have the place of the call, in the order of the function. The first one decides there, and
   the function is then walked for that type, so its later arms are skipped for this call.
5. **Which test is first.** `testSays` asks whether a value with a part of the tested type would pass for certain: `{ k: "b", v: [] }`
   may fail a test for `{ k: "a", v: i32[] }` whatever its list is. `Opens.isArm` and `Opens.mayEnd` say that a run of the function may
   not come to where the walk stands, and `Opens.isOneOf` that a call runs one of several functions. A test that comes out of a
   call is sure only without all of these. In the code of the variable itself a condition before a test changes nothing.
6. **No test is first.** `keepsApart` has the part keep no type, once nothing else decides. In the arm of a test its container is
   read as a new empty one of the tested type that is `readonly` (`asEmpty`). So loops, spreads and calls that read take it, and each
   place that may write refuses it. A write straight into it is refused by `into_places.vl:wrote`.
7. **Parts that outlive their walk.** Where a function that a walk gives back holds a part (`isKept`), the module's round decides it, once
   it has seen what calls of that function test. The type and the tests go into the next round by `Run.filled` and `Run.passed`, so
   the walk that made the part still finds a later test that is a mistake.
8. **The mistake.** `clashOf` compares what the first place says with each later place. A place is no mistake where one of its tests
   can pass, so a call of a function with an arm for the type is fine. A parameter's part never has the mistake itself, since its
   function is called with other types too.
9. **Values that no code gives.** An open element or a `T | null` past `!= null` may have no value at all, and code that is
   given none is skipped. That code may also be what says the type, so it is walked until no use says more (`Opens.skips`), and
   skipped from then on (`Opens.firm`). A parameter's part is always skipped.
10. **Past the arm.** Where two paths meet, what a test on one of them showed stays, as far as both know it, but for the open
   parts: each is open again (`opens.vl:untold`).
11. **A generic `new` type.** `mk()` for `type N<T> = new { v: T[] }` and `mk<T>(): N<T>` gives an `N` whose argument nothing
   decided. It passes a test for an `N` with another argument if some value of that does (`fits.vl:isUndecidedOf`). An argument
   that the stored form lacks, as in `type Id<T> = new i32`, is told by no use, so `mk() is Id<string>` is false.
12. **What `==` makes of it.** An empty list passes every test of its elements, so such a test says nothing of how it was made, and
   `equality.vl:asMade` leaves it out. Two sides that only tests tell apart (`areTold`) are compared as members of the types
   of their places ([containers](containers.md)).

## Prevents by construction

- An empty container that leaves an arm at a type other than the tested one: every expression in the arm gives the tested type,
  and no use in it reaches the part.
- A use that counts in the arm and not in a function there: both ask `shownHere`.
- A later test of the same variable that is false without a word, but for the ways that Gaps names.
- A type taken from a test that another field, a condition or the choice of a function makes false: only a sure test decides
  against another.
- A write that an open container loses: where no test decides, every reader gets a `readonly` one.
- A test of one field that is taken for one of another field: what is told is what `saidOf` finds at the part.

## How it is checked

`tests/vl/core/linked/containers.vl` and `open_tests.vl` there run each way out of an arm and each way to a second test. Random
programs with lists, maps and sets, alone, in records and in lists, are compared with outputs worked out from the rule.

## Gaps

- Past an arm that returns, or in its `else`, a value is one of the other types alone, so a use there says nothing of the list:
  `if b is { v: i32[] } { print(7); return }` and then `take(b)`, for a parameter `{ v: string[] } | { k: string }` and a
  `b` that is `{ v: [] }` or `{ k: "s" }`, prints 7. The step that removes it: a place tells the members that a test
  took out of a value, too.
- Of two records that differ in a field which holds a record each, `{ v: { w: [] } }` beside `{ v: { u: 1 } }`, a test
  decides nothing, so a later one for another type passes. The step that removes it: the two join to one record with a field of
  both types, as `{ v: if q { { w: [] } } else { { u: 1 } } }` is.
- A function of the module that is called in an arm and is declared outside of it counts as in the arm where its variable is known
  by the closure alone: a write in it doesn't come first. The step that removes it: `functions.vl:isBefore` knows the functions of
  every walk around.
- In a type that holds itself, what two different tests showed stays for the outermost record only, where two paths meet. The step
  that removes it: `opens.vl:stillOpen` gives a type that holds itself.
- A type parameter alone in a field tells an argument nothing, though the call says what it stands for: after `g(c, [1])` for
  `g<X>(x: { w: X }, z: X)` and `const c = { w: [] }`, a test of `c` decides, and the call may then be refused. The
  step that removes it: the open part is told once the call has bound `X`.
- The bound of a type parameter refuses a map, a set, a `new` type or a list of lists that nothing said the type of:
  `const m = Map()`, `g(m)` for `g<T: Map<string, i32>>(x: T)`. The step that removes it: `listed_bounds.vl:staysAs`
  takes each as it takes an open list.
- `slice`, `get`, `indexOf` and `concat` on a list in a field of one of several records aren't built: `b.r.v.slice(0)` past
  `b is { r: { v: i32[] } }` for a `b` that is `{ r: { v: [], s: 1 } }` or `{ r: { z: 1 } }`. The step that removes it:
  `unions.vl:eachWay` takes each such part by its own type for every method.
- A `Map<T, T | null>` in a list fails the test for a `Map<string, string>`, since its shape leaves out the open member
  (`shapes.vl:partShape`), and so does a `new` type whose argument holds such a union in a list or a record. The step that
  removes both: the shape of every container and record keeps the open members of its parts.
- An open container of another module has no type in any module that imports it: two of them may test it for different types, and
  past `if other is { l: string[] }` for an imported `const other = { l: [] }`, `other.l.push("t")` is refused. The step that
  removes it: a test in a module that imports the container tells the open part of the module that declares it.
- A record past a test that no test decides is passed on as it is, so a place of the tested type refuses it, also one that only
  reads: `show(r)` for `show(r: Ok)` past `r is Ok`. The step that removes it: `asEmpty` makes the record anew for such a place.
- An alias that holds a `new` type with the open argument in its name alone, `type N<T> = { v: T[], next: Id<T> }`, fails the
  test, though a place takes it. The step that removes it: a field's test takes each open argument at what the tested type says.
- A type parameter that a function in the record takes, `{ f: (x: T) => i32 }`, fits no test while nothing says it.
