# Methods that a bound asks for (`core-lent`)

[Architecture](../README.md) › [`core`](README.md) › `core-lent`

What the program's text says of a value whose type a call decides: whose methods it has, and what a failed cast of it gives.

**Status:** partial. The [walk](walk.md) refuses as not built what the program's text doesn't settle, listed under Gaps.

**Invariant.** In the body of a generic function, a method that the bound of a type parameter asks for is, on a value of
that type parameter, the function that met the bound for the whole type argument
([T9.2](../../spec/functions.md#t9-2)), also where a test left the value a narrower type. On any other value it is never
the caller's.

**Invariant of function values.** A bound of a function value is met by the module that names it, and where that has
nothing for it, by the caller in a call by name, and at a written type by the function's own module if the type named
there brings that method. Where a module that is asked has several for it, the bound is refused.

**Invariant of failed casts.** A failed plain `as` hands back the value if the program's text gives it a union where the
cast stands, and else `null`, whatever types the call has; where the text doesn't say it, the cast is refused.

So it hands back the value where the text gives it a union, by a written
type that it is read from, the result of a function called or the arms of a choice, once the tests that it passed took
off what they name, and else `null` ([E8.6](../../spec/expressions.md#e8-6)). Where those tests aren't known, it is refused unless
every answer that the text allows is the same. A type parameter that no test names stays, and a parameter without a type
is as one of a type parameter. So a fact keeps the tests that showed it as the text writes them (`known.vl:Fact.told`),
and `says.vl:leftSays` takes them off the text in order, and off what has the value first: a test of a field also takes
the records of a union off that can't pass it (`Asks.field`). They don't go with the value to another name: a variable
without a written type keeps what they left of the text (`record.vl:Binding.left`), apart from what is said for its
methods. What is made of such values by a call, a literal or an operator is read out of the text twice, by one code: as
written, and with `Walk.lefts.on`, where `saysIn` gives of a name or a step what `leftSays` has of it. One value inside
of which that isn't known makes it unknown of the whole. So it is of a new list or record that gets a name, as something
else may be put into it. Each arm of a choice notes what it gives where it ends, as what the tests there left of a value
is known only there (`says.vl:noteArm`, in `Lefts.arms`). An arm that the types of the call rule out gives nothing where
the text rules it out too or it leaves, and else what it says (`noteDead`). Where paths meet and the types of the call
rule one out, what is told of a value holds for that one as well, if it comes to its end by the text
(`paths.vl:toldBeside`). There, a type that a test took out of a type parameter is that type parameter's again, if it is
left on the other path (`says.vl:backInto`); the arms of a choice keep their own types. A body without a written result is read by what tests
left of the variables around it (`outerSays`); a test or a call in it makes what it gives unknown where nothing else
says it. A function inside another is handed what the tests left of each variable around it where it is
called, or where it is declared if it is read as a value (`says.vl:handsLeft`, in the types and the key of its instance,
`functions.vl:leftsFor`): a fact that reaches it has lost its tests.

**Class prevented.** A failed cast whose result changes because a call made a type parameter a union, or because a test
took the type of a type argument off the value. A bound met by one function and a body that calls another, or that calls
the caller's for a value of its own, and a function value that does what another module than the one that names it says.

## Interface

| Asks | Of | Read by |
|---|---|---|
| what meets a bound's method | `compiler/core/generics.vl:metBy` | `generics.vl:methodIn`, `generics.vl:lentTo` |
| the functions that a call lends | `compiler/core/generics.vl:lentTo` | `calls.vl:run` |
| the type parameter that the text says an expression is of | `compiler/core/says.vl:parameterOf`, `parametersOf` for the arguments of a call | `calls.vl:methodOf`, `calls.vl:run`, `generics.vl:boundBy` |
| the type parameters that the type texts of a module name | `compiler/core/says.vl:textsOf`, by `kinds.vl:namedParts` where patterns name types | `says.vl:nameMarks` |
| what the text says of a value | `compiler/core/says.vl:saidOf`; of a call and an operator what ran, by `noteCall` and `noteOperator` | `says.vl:parameterOf`, `beginSays`, `argumentsSay`, `handsBack` |
| whether a use of a variable leaves what is said of its parts | `compiler/core/says.vl:onlyReads` | `says.vl:everySays`, `lambdaSays`, `isChanging` |
| the type that a small integer has where no type is written ([numbers](numbers.md)) | `compiler/core/says.vl:wideAt` | `unions.vl:asTaken`, `lists.vl:intoSlot`, `stands.vl`, `generics.vl:smallOrWide` |
| whether a failed plain `as` hands back its value or null (E8.6) | `compiler/core/says.vl:handsBack` | `stmts.vl:missed` |
| what is told of a value where paths meet, one of which the types of the call rule out | `compiler/core/paths.vl:toldBeside` | `paths.vl:knowBeside`, `knowPast` |
| what each arm of a choice gives, by what tests left where it ends | `compiler/core/says.vl:noteArm`, `noteDead`, in `Walk.lefts`, which `exprs.vl:armOf`, `exprs.vl:ifValue` and `matches.vl:armsFrom` call | `says.vl:armsSay` |
| the tests that showed what is known of a value, or null where they aren't known | `compiler/core/known.vl:Fact.told`, which `nulls.vl:tell` and `matches.vl:askArm` add to for each test and pattern, also one that says nothing new in this call | `nulls.vl:toldOf`, for `says.vl:leftSays` |
| what the text says of what a call or an operator gives, by what tests left of its operands | `compiler/core/says.vl:noteMade`, in `Walk.lefts` | `says.vl:notedAt` |
| whether a test or an assignment showed something of what a cast reads | `compiler/core/nulls.vl:testedTo` | `says.vl:handsBack` |
| whether a method can only be the one that every list or map has | `compiler/core/says.vl:isBuiltIn`, asked before `calls.vl:methodOf` finds what runs | `says.vl:partSays`, `aheadSays` |
| whether a module below has a public name | `compiler/core/tops.vl:isBelow`, which `reuse.vl:answerNow` answers again in a later build | `says.vl:isBuiltIn` |
| which module meets the bounds of a function value | `compiler/core/lent.vl:namedIn`, which `tops.vl:functionOf` reads back | `generics.vl:metBy` |
| whether the types that a place names bring the methods found for their shape | `compiler/core/bind.vl:metByNames` | `stands.vl:stood` |
| whether `===` has two objects of one function | `compiler/core/lent.vl:twiceNamed` | `unit.vl` |
| the method of a value of a type parameter: lent, or its own module's for the whole type argument | `compiler/core/generics.vl:lentIn` | `calls.vl:methodOf`, and `lentTo`, which lends it on |

## How it works

- A field of the argument that holds a function meets the bound first (`generics.vl:heldMethod`), then a function that
  the caller has in scope. Where the body's own module doesn't find that function, the call lends it.
- A lent function is a known function that captures its type argument, the place of its type parameter and the name of
  the method that it is lent for. Lent functions stand in front of the type arguments in `Instance.args`, so calls
  that lend different ones run different instances, and a build that takes from another tells them apart
  ([reuse](reuse.md)). A reader of the type arguments counts from the end.
- The body looks first at what was lent for the type parameter that the program's text says the value is of, then
  at what its own module means by the name. A method is lent only where that module has none for the whole type
  argument, or has several, where its own call is refused. So the two never compete there, and one that takes a
  narrower type is not asked. Written type arguments say it themselves.
- What the text says of an expression is a type in which each type parameter is a mark, a type of its own, and so is a
  part of which nothing is said (`says.vl:saidOf`). It comes from written types: that of a variable, a field, an
  element, an entry or a cast, and the result that is written for the function called, with what the arguments say for
  its type parameters (`argumentsSay`). A variable without a type has what is said of its value and of all that is
  assigned to it (`Binding.declared`, `Instance.varies`), a parameter of a lambda in a call what the callee's
  signature gives it (`noteLambdas`), and a function of the module without a written result what its body says where
  that is one expression of its parameters (`lambdaSays`). Of a call of a member of a bound, the bound says what it
  gives (`noteMember`).
- What is said of what a list, a map, a set, a record or a function holds stands only where its type is written or
  every use of it reads, by the language itself (`says.vl:stepSays`), a part that is none of these
  (`says.vl:onlyReads`): anything else may put another value there, through any name for it. Of the parts of any other
  the text says nothing (`says.vl:loosened`). That holds of one that is given as a value of a callee's type parameter,
  which may write into it (`meetAt`), and of one that a call gives, which something else may hold (`resultSays`),
  unless the callee is of the same module and its body is one expression of which the text says the same
  (`givesSays`), or a cast asks of one whose result is written (`resultOf`).
- A method of a list or a map counts as the language's own only where neither the function nor its module declares one
  of its name, and no module below has a public one (`isBuiltIn`): the type of the value may bring that by its name.
  Else the call is a use. A module above isn't asked: a value has a name of its types only where the text of the
  function doesn't say that it is a list or a map.
- What is written is believed: what is read from a variable, a parameter, a field or an element whose place is written
  `T` counts as a `T`, whatever was put there and through whatever name, and so does what a function written to give a
  `T` gives.
- What a lambda gives is asked before the walk is in its body. `says.vl:aheadSays` then finds what a call there runs by
  its name alone, and says nothing where the module has several functions of that name, nor of an operator that a program
  can declare. In the body itself, the function or the operator that ran says it (`noteCall`, `noteOperator`), so what
  is asked before may only say less.
- Where two values meet, in the arms of an `if`, after `??`, in a list written out or at one type parameter of a
  callee, they are of a type parameter only where both are said to be. A literal, a number or a boolean that an
  operator gives, a variable of the module and a value whose written type names no type parameter are of none.
- What the text says goes into a function inside the body with its parameters and with the variables that it reads, and
  is a part of its name there: an instance walked where less was known is another one.
- Nothing is lent where the body's own module finds the method for the whole type argument, also by the name of its
  type. For a value that a test left narrower, `generics.vl:ownFor` still gives that one: with `T` as `U`, a named `R |
  null`, `y.show()` after `y == null` is the `show` of `U`, whether `R` brings another by its name or in a field.
- A type parameter is told by the function that declares it and its place there: `says.vl:textsOf` reads,
  once for a module, which type texts name one, by the scope that each is written in. So a type of the module and a
  type parameter of an inner function may have one name, and an `infer` or a loop over fields may take that of a type
  parameter: where they give names a type is what `kinds.vl:namedParts` says, beside the code that runs them.
- A value in a text (`"\{y}"`) is written by the `toString` of the type that it has there
  ([L7.3a](../../spec/lexical.md#l7-3a)), and not by the method that met a bound.
- A function without a bound asks for no method: in one with an unwritten parameter, the type of the value that a call
  gives says which it is.
- The type of a value never says it: a body may have values of its own of the same type, and two type parameters may
  be one type. Where the text doesn't say it, and a value of the type may be one of a type argument whose bound asks for
  the method, also in a wider type or as a test left it (`says.vl:isShared`), the call is refused as not built.
- A function value is met by the module that names it, whoever calls it: the name of its type ends in that module
  (`lent.vl:namedIn`), as a function named in two modules may do two things, and a type is all that goes with a value
  everywhere. So it has a number and an object for each, and a written function type, a set, an open type or a bound
  that it goes through changes nothing. `tops.vl:functionOf` reads the module back (`Answer.by`), and
  `generics.vl:metBy` asks it. A function declared inside another is named by its own module, whose method then serves
  at any written type. Where the module that names it has no such method, a call by name takes that of the caller's
  module, which is where T9.2 looks: `export const k = f` works from a module without the method.
- Function types of one shape are one type, so the instance for a call through one knows no names of types
  (`stands.vl:standingAt`). Where the naming module has no method for the shape, it takes the public one of the module
  that declares the function, which often declares the type too (E11.6). A place knows the names: `stands.vl:stood`
  asks `bind.vl:metByNames` whether the type it names brings that very method, and refuses the function if not. The
  type asked is what each type parameter stands for there, by the matching that binds the type arguments of a call
  (`bind.vl:metBySaid`): `R` for a `T | null` at `R | null`, whatever that union is named. In a function that
  nothing calls, a type parameter of the place stands for nothing yet and is not asked: each instance at real types asks
  again. One that a call leaves unbound is asked. `Types.knownFits` says whether a function fits a shape, to
  deliveries, tests and bounds alike.

## Gaps

- In a function called for a `u8[]`, a byte of which the text says nothing keeps the type `u8` in a place without a
  written type where a `T` or a function that may have one went into it: `let b = xs.map((_p) => s.charCodeAt(0))[0]`,
  and `b = 1000` is then refused. So does one out of a list or record that a call made of it, as `wrap(ys[0])` for
  `function wrap<U>(x: U): U[]`, or that a function declared in the body gives.
- The method is not built where the module of the generic function has another function of the name that takes the
  argument.
- A function value that is called by its name, in a module that has another method for the bound than the module that
  names the function, is not built: with `export const k = f`, where it is given to a function with no written type,
  and in what a generic function gives whose type argument is still open.
- A function that is named inside a generic function to which a caller lent a method is refused where a bound of it
  asks for one, unless that body calls it by name.
- At a written function type, a union with a name brings no method where a list, a record or a map holds it: a slot
  knows the members alone.
- `===` on functions isn't built in a program where such a function has two objects: where two modules name it, or one
  module does inside an instance to which a method was lent and outside. It would be false for one function (T8.4).
- At a written function type, a method that only the module of the type brings is not found where that is another than
  the module of the function: the type has to be imported with its method. Where both bring one, or only some of the
  parts that the method takes agree, also of another type parameter in the same parameter, the function is not built
  there. Nor is it where arguments of several types meet at one that the place doesn't name (`i32` and `f32` at `f64`),
  unless the naming module has the method for that type.
- Nor is one built at a place whose record type names the function to take of two in the module
  ([M5.1a](../../spec/modules.md#m5-1a)): `const h: (x: Q) => string = f` with a `show` for `P` and one for `Q`, which has
  a field more. A slot knows the shape alone, and `f(q)` runs.
- A test (`h is ((x: P) => string)`) sees the shape alone. It holds for a type that brings no such method where the
  function's own module has one for the shape, though a place of that type refuses the function.
- A value handed on to another generic function is refused where its method is that of the whole type argument, lent or
  not, and the module of that function has another that takes it. So is a call where a function made in the body has the
  method's name.
- A function with `self` that the calling function declares inside itself doesn't meet a bound.
- Refused: a part of a list, a map or a set without a written type after a call of a method of the language for which a
  module below has a public name, whatever that takes.
- A plain `as` in a function with type parameters, or with a parameter without a type, is refused where the tests
  aren't known and the types of the call leave more than one answer (`handsBack`): after an assignment of the value,
  or a write to a field of its name that the tests still hold for by the types of the call (`nulls.vl:stillTold`), for
  a field tested itself that a lambda reads, in a function read as a value by an inner one that is called below the
  test, for a new name of a tested value that is assigned, a named new list or record that holds one, or the result of
  a call that takes a type argument from one, and past a test of the record that has it, if the value can no longer be
  what the call gave a type parameter, or if two types of the text are one in the call; and, where a type argument is
  a union, if nothing is said of the value. So is one of a value of which nothing is said in a lambda inside a
  function or lambda that has a parameter without a type.
- So is one where two types of the text are one in the call, and the text doesn't say which the value is: of what a
  function without a written result gives whose body has several statements, a test, a type text that names a type
  parameter around it or a call of another that has none, of a part of a new list or record that it gives and that has
  a name (`r.v` for `const r = g()`), of a part of a named list or record that holds a tested value, also as an arm of
  a choice, of a choice with a whole number, a constant or an operator for an arm (`x ?? 1`), of a loop variable or a
  choice of one, past a path that the types of the call rule out and that tests or writes the value, also in a chain
  (`if x is f64 { … } else if x is string { … }`, then `x as i32`), of a field of a `new` type with type arguments, and
  of a variable that gets values of two types.
- All this reads the text a second time beside the walk. The reading of casts (`Walk.lefts`, `toldBeside`, `mayTell`) goes
  once the walk runs a body with a type of its own for each type parameter and notes what each cast reads.
- A function inside another has an instance for each set of what tests left of the variables around it, so one that calls
  itself below a test of each of ten has about a thousand, and takes seconds to build.
- A lambda without parameter types whose place says no function type or has a type parameter that may take it has them
  from its calls, so such an `as` in it is refused too, though each call may give one type. The key of an instance says
  that its place had one (`functions.vl:PLACED`).
- Refused, as the text doesn't say of which type parameter the value is: one whose written type is a union or an
  intersection with the type parameter other than `T | null`, the value of a `match` or of a block of several
  statements, what a lambda gives that is more than four deep in others, what a function without a written result
  gives whose body is more than one expression, calls another or is in another module, a part of a list or a record
  that a function of another module gives (`wrap(t).v`), an element that `push` put in a list without a written type,
  a part of any list, map or record without one that is more than read or that a function took as a value of its type
  parameter (`pick([t])[0]`), what a function value in a variable without a type gives, a `let` that gets a value of
  the body's own too or that functions share, a variable of a pattern, a type that is `typeof x`, and a parameter
  without a type of a function that a name stands for. So is a call that gives such a value to another function that
  needs the method. This holds for a value that may be of a type argument that a method was lent for, and of a union
  with a name whose module has the method, where the value's own type finds another: also for one of the body's own,
  which a written type then settles.

## How it is checked

`tests/vl/core/linked/receivers.vl` runs lent methods through two modules, at types that hold each other's values, under
other names, and beside values of the body's own, and functions that two modules name as values. `says.vl` beside it hands
values on in each way that the text follows, and in ways that it must refuse.
