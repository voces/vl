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

**Invariant of failed casts.** A failed plain `as` hands back the value where the text of its function gives it a union
or a type with null, and else `null` ([E8.6](../../spec/expressions.md#e8-6)), whatever one call makes of it. The text
is not read by rules of its own: a function of a module's top that has such a cast is walked once as its text has it,
with a type of its own, a mark (`Types.inText`), for each type parameter and for each parameter without a type. The type
that the operand has in that walk, after every test, choice, call and assignment on the way, is the answer for every
call. So a value has one meaning there as anywhere else in the walk, and a mark needs only what no other type does: a
test may hold for it or not, leaves it the tested type or the mark without that type (`joins.vl:splitInText`), which are
the mark again where the two paths meet (`joins.vl:meetInText`), stay off in a function that captures it
(`types.vl:keptInText`), and may be null for a `??`. A mark of a type parameter has the parts and methods that the bound
names (`grants.vl:grantedBy`). Any other expression of which the walk makes nothing has what the function that it calls
by name is written to give, and else a mark of its own (`readings.vl:inText`), so what an untyped callback gives is no
union, nor what `xs.pop()` gives of an untyped `xs`. Each name, parameter and type parameter has a mark of its own, so a choice of two is a union.

What something unknown runs may write anything that another name reaches. So in such a walk a call, a method, an
operator that a program can declare (E17.1), an index that is read or written and a text of a mark, a turn of a loop over
one and a call of a function value end every test of such a place (`exprs.vl:runsCode`, `walk_state.vl:Walk.isText`). A
variable that no inner function writes keeps its tests, and so do the direct fields and elements of a `const` that a
literal begins and that only its name reaches (`nulls.vl:notesAlone`). A function called with a function value that the text doesn't name has a walk of its
own for this (`Instance.asText`). A call that hands in a function that writes nothing gets the same answer as one whose
function writes: the value, if the place is of a union.

A method or an operator of a mark runs as the ordinary call of each function that it can mean, with a receiver of the
type that the function takes (`readings.vl:mayMean`). Each argument is walked at the type of its place there, or at that
which the bound of a type parameter writes (`grants.vl:wantedBy`), and one that is or holds a mark goes to any place
(`into_places.vl:deliveredNow`). If that is one function, the use gives what that call gives. A function that doesn't take the
arguments isn't meant where another one does. Of several that do, and of an operator, which the language has too, the
use gives a union if one of them alone gives a union, and else a mark, as no single call of it finds one.

The walk reaches what a call may run: each arm of a `match` on a marked type (`idle.vl:isIdle`), the body of a loop over
a mark or over its fields or members, and a function value that nothing in the text calls, as something unknown may
(`readings.vl:callMade`). An instance that is walked while the readings of its function still go on is walked again after
(`readings.vl:walkEarly`). Of several walks of one function value, those that the last round asked for answer, as an
earlier one may have known less. A cast that no reading reaches is refused.

These walks, and those of all that they call, leave nothing in what the walks of the program read
(`record.vl:isAside`): no type in a variable, a list or a map that outlives them, nor a word of them in a message. Who
asks for an instance decides this (`Instances.aside`), not its types, so one is walked again where the program calls it
too. What they declare is their own (`common_records.vl:commonName`).
A function that a build takes from the one before asks whether its casts find the same
(`readings.vl:castsText`), as the type of a call doesn't say so.
What a walk of a text called is never taken from that build, nor saved for the next.

A function inside another is walked with it, at each set of facts that reaches it, and each of these walks is a reading
with answers of its own. Where they differ, the name of a real instance ends with the readings that it stands for
(`readings.vl:nameHere`): those of the code that calls it, or makes it as a value, at the same node.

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
| what the text says of a value | `compiler/core/says.vl:saidOf`; of a call and an operator what ran, by `noteCall` and `noteOperator` | `says.vl:parameterOf`, `beginSays`, `argumentsSay` |
| whether a use of a variable leaves what is said of its parts | `compiler/core/says.vl:onlyReads` | `says.vl:everySays`, `lambdaSays`, `isChanging` |
| the type that a small integer has where no type is written ([numbers](numbers.md)) | `compiler/core/says.vl:wideAt` | `unions.vl:asTaken`, `lists.vl:intoSlot`, `stands.vl`, `generics.vl:smallOrWide` |
| whether a failed plain `as` hands back its value or null (E8.6) | `compiler/core/readings.vl:handsBack`, from what `casts.vl:castOf` notes in the walk of the text | `stmts.vl:missed` |
| which reading an instance of a function inside another stands for | `compiler/core/readings.vl:nameHere`, `notesCall` | `functions.vl:calledLocal`, `calls.vl:run` |
| whether a function, or any of a module, has a plain `as` that a call may decide | `compiler/core/says.vl:castsIn`, `hasCasts` | `readings.vl` |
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
  (`givesSays`).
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
- In the walk of a text, a call of a function that calls itself, also through others, without a written result, ends every
  test of a place that another name reaches, also where it writes nothing, if the function is an inner one or is given a
  value of a mark or a function. A plain `as` of such a place that fails then hands back the value, or is refused, where the
  text before the call leaves no union.
- A plain `as` that fails is refused as not built in a lambda without a parameter type that no place says and no function
  around it or `const` of the module holds (`f = (x) => x as i32`), and where one instance stands for readings with
  different answers: for two values that one inner function gives below different tests, for
  a lambda that two methods of a mark take at different types, and for a function inside a generic
  inner one that is called at two types (`mk<V>(x: V)` that gives `() => x as i32`). The key of an instance says that the place of its lambda had a function type
  (`functions.vl:PLACED`).
- A compound write through a mark (`k.v += 1.0`) ends a test of every field of that name, as nothing says what type its
  operator gives. So does a write to an index of a mark, for which a program may declare `[]=`.
- A cast in a lambda that one method of a mark takes is refused where the lambda was walked for another of the name too,
  which can't take the other arguments.
- Where several methods of one name take a lambda at different types, each level of such calls of one mark in another
  (`o.el((h) => o.el(…))`) is walked once for each of them, so ten levels take seconds.
- A variable of the module without a written type, whose value rests on a call of the function with the cast, is refused
  where only an arm that no call enters reads it.
- A method of a mark that only the module of its type has (`o.val()`, not imported) gives a mark, which is no union.
- A function inside another is walked in each reading of the one around it, and has an instance for each set of readings
  that its calls stand for.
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
