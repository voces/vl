# Methods that a bound asks for (`core-lent`)

[Architecture](../README.md) › [`core`](README.md) › `core-lent`

**Status:** partial. The [walk](walk.md) refuses as not built what the program's text doesn't settle, listed under Gaps.

**Invariant.** In the body of a generic function, a method that the bound of a type parameter asks for is, on a value of
that type parameter, the function that met the bound for the whole type argument
([T9.2](../../spec/functions.md#t9-2)), also where a test left the value a narrower type. On any other value it is never
the caller's. A bound of a function value is met by the module that names the function.

**Class prevented.** A bound met by one function and a body that calls another, or that calls the caller's for a value of
its own.

## Interface

| Asks | Of | Read by |
|---|---|---|
| what meets a bound's method | `compiler/core/generics.vl:metBy` | `generics.vl:methodIn`, `generics.vl:lentTo` |
| the functions that a call lends | `compiler/core/generics.vl:lentTo` | `calls.vl:run` |
| the type parameter that an expression is declared with | `compiler/core/generics.vl:parameterOf`, `parametersOf` for the arguments of a call | `calls.vl:methodOf`, `calls.vl:run`, `generics.vl:boundBy` |
| which module meets the bounds of a function value | `compiler/core/lent.vl:namedIn`, `valueBy` | `generics.vl:metBy` |
| what was lent for a value | `compiler/core/generics.vl:lentIn` | `calls.vl:methodOf`, and `lentTo`, which lends it on |

## How it works

- A field of the argument that holds a function meets the bound first (`generics.vl:heldMethod`), then a function that the
  caller has in scope. Where the body's own module doesn't find that function, the call lends it.
- A lent function is a known function that captures its type argument, the name of its type parameter and the name of the
  method that it is lent for. Lent functions stand in front of the type arguments in `Instance.args`, so calls that lend
  different ones run different instances, and a build that takes from another tells them apart
  ([reuse](reuse.md)). A reader of the type arguments counts from the end.
- The body looks first at what was lent for the type parameter that the program's text declares the value with, then at
  what its own module means by the name. A method is lent only where that module has none for the whole type argument,
  so the two never compete there, and one that takes a narrower type is not asked. The text says it by a variable's
  written type, a field of a written record type or an element of a written list type, a `const` or a loop's variable
  that takes one of these (`Binding.declared`). Written type arguments say it themselves. A number, a string, a boolean,
  a variable of the module and one whose written type names no type parameter are of none.
- The type of a value never says it: a body may have values of its own of the same type, and two type parameters may be
  one type. Where the text doesn't say it, and the type has a member in common with that of a type argument whose bound
  asks for the method, the call is refused as not built.
- A function value is met by the module that names it, whoever calls it: the name of its type ends in that module
  (`lent.vl:namedIn`), as a function named in two modules may do two things. So it has a number and an object for each,
  and a written function type, a set, an open type or a bound that it goes through changes nothing. `tops.vl:functionOf`
  reads the module back (`Answer.by`), and `generics.vl:metBy` asks it. A function declared inside another is named by its
  own module. Where the module that names it has no such method, a call by name takes that of the caller's module.

## Gaps

- The method is not built where the module of the generic function has another function of the name that takes the
  argument.
- A function value that is called by its name, in a module that has another method for the bound than the module that
  names the function, is not built: with `export const k = f`, where it is given to a function with no written type or to
  a type parameter bound by a function type, and in what a generic function gives whose type argument is still open.
- A function that is named inside a generic function to which a caller lent a method is refused where a bound of it asks
  for one, unless that body calls it by name.
- `f === k` is false where two modules name one function whose bound asks for a method, also if both have the same method.
- A value handed on to another generic function is refused where the caller lent it a method and the module of that
  function has another that takes it. So is a call where a function made in the body has the method's name.
- A function with `self` that the calling function declares inside itself doesn't meet a bound.
- Refused, as the text doesn't say of which type parameter the value is: the result of a call, `a ?? b`, an `if`, `x as
  T`, an entry of a list or a record written out, a map's, a destructured variable, a variable without a type or whose
  type is `typeof x` or another type with the type parameter as an argument (`Id<T>`), a parameter without a type of a
  function inside it, and a `const` that a function inside it uses, unless that is a constant. So is a call that gives
  such a value to another function that needs the method.

## How it is checked

`tests/vl/core/linked/receivers.vl` runs lent methods through two modules, at types that hold each other's values, under
other names, and beside values of the body's own, and functions that two modules name as values.
