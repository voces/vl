# Methods that a bound asks for (`core-lent`)

[Architecture](../README.md) › [`core`](README.md) › `core-lent`

**Status:** partial. The [walk](walk.md) refuses as not built what the program's text doesn't settle, listed under Gaps.

**Invariant.** In the body of a generic function, a method that the bound of a type parameter asks for is, on a value of
that type parameter, the function that met the bound for the whole type argument
([T9.2](../../spec/functions.md#t9-2)), also where a test left the value a narrower type. On any other value it is never
the caller's.

**Invariant of function values.** A bound of a function value is met by the module that names it, and where that has
nothing for it, by the caller in a call by name, and at a written type by the function's own module if the type named
there brings that method.

**Class prevented.** A bound met by one function and a body that calls another, or that calls the caller's for a value of
its own, and a function value that does what another module than the one that names it says.

## Interface

| Asks | Of | Read by |
|---|---|---|
| what meets a bound's method | `compiler/core/generics.vl:metBy` | `generics.vl:methodIn`, `generics.vl:lentTo` |
| the functions that a call lends | `compiler/core/generics.vl:lentTo` | `calls.vl:run` |
| the type parameter that an expression is declared with | `compiler/core/generics.vl:parameterOf`, `parametersOf` for the arguments of a call | `calls.vl:methodOf`, `calls.vl:run`, `generics.vl:boundBy` |
| which module meets the bounds of a function value | `compiler/core/lent.vl:namedIn`, which `tops.vl:functionOf` reads back | `generics.vl:metBy` |
| whether the types that a place names bring the methods found for their shape | `compiler/core/bind.vl:metByNames` | `stands.vl:stood` |
| whether `===` has two objects of one function | `compiler/core/lent.vl:twiceNamed` | `unit.vl` |
| what was lent for a value | `compiler/core/generics.vl:lentIn` | `calls.vl:methodOf`, and `lentTo`, which lends it on |

## How it works

- A field of the argument that holds a function meets the bound first (`generics.vl:heldMethod`), then a function that
  the caller has in scope. Where the body's own module doesn't find that function, the call lends it.
- A lent function is a known function that captures its type argument, the name of its type parameter and the name of
  the method that it is lent for. Lent functions stand in front of the type arguments in `Instance.args`, so calls
  that lend different ones run different instances, and a build that takes from another tells them apart
  ([reuse](reuse.md)). A reader of the type arguments counts from the end.
- The body looks first at what was lent for the type parameter that the program's text declares the value with, then
  at what its own module means by the name. A method is lent only where that module has none for the whole type
  argument, so the two never compete there, and one that takes a narrower type is not asked. The text says it by a
  variable's written type, a field of a written record type or an element of a written list type, a `const` or a
  loop's variable that takes one of these (`Binding.declared`). Written type arguments say it themselves. A number, a
  string, a boolean, a variable of the module and one whose written type names no type parameter are of none.
- The type of a value never says it: a body may have values of its own of the same type, and two type parameters may
  be one type. Where the text doesn't say it, and the type has a member in common with that of a type argument whose
  bound asks for the method, the call is refused as not built.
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

- The method is not built where the module of the generic function has another function of the name that takes the
  argument.
- A function value that is called by its name, in a module that has another method for the bound than the module that
  names the function, is not built: with `export const k = f`, where it is given to a function with no written type or
  to a type parameter bound by a function type, and in what a generic function gives whose type argument is still
  open.
- A function that is named inside a generic function to which a caller lent a method is refused where a bound of it
  asks for one, unless that body calls it by name.
- A union with a name brings no method where a list, a record or a map holds it, in a call by name (`f(x)` with an `x:
  U[]`) as at a written function type: a slot knows the members alone.
- After a test, a value whose type parameter stands for a union with a name calls the method of the member's type where
  that brings one, and not that of the union: a wrong answer, where nothing was lent for it (`generics.vl:lentIn`).
- `===` on functions isn't built in a program where such a function has two objects: where two modules name it, or one
  module does inside an instance to which a method was lent and outside. It would be false for one function (T8.4).
- At a written function type, a method that only the module of the type brings is not found where that is another than
  the module of the function: the type has to be imported with its method. Where both bring one, or only some of the
  parts that the method takes agree, also of another type parameter in the same parameter, the function is not built
  there. Nor is it where arguments of several types meet at one that the place doesn't name (`i32` and `f32` at `f64`),
  unless the naming module has the method for that type.
- A test (`h is ((x: P) => string)`) sees the shape alone. It holds for a type that brings no such method where the
  function's own module has one for the shape, though a place of that type refuses the function.
- A value handed on to another generic function is refused where the caller lent it a method and the module of that
  function has another that takes it. So is a call where a function made in the body has the method's name.
- A function with `self` that the calling function declares inside itself doesn't meet a bound.
- Refused, as the text doesn't say of which type parameter the value is: the result of a call, `a ?? b`, an `if`, `x
  as T`, an entry of a list or a record written out, a map's, a destructured variable, a variable without a type or
  whose type is `typeof x` or another type with the type parameter as an argument (`Id<T>`), a parameter without a
  type of a function inside it, and a `const` that a function inside it uses, unless that is a constant. So is a call
  that gives such a value to another function that needs the method.

## How it is checked

`tests/vl/core/linked/receivers.vl` runs lent methods through two modules, at types that hold each other's values, under
other names, and beside values of the body's own, and functions that two modules name as values.
