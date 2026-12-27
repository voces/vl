# Methods that a bound asks for (`core-lent`)

[Architecture](../README.md) › [`core`](README.md) › `core-lent`

**Status:** partial. The [walk](walk.md) refuses as not built what the program's text doesn't settle, listed under Gaps.

**Invariant.** In the body of a generic function, a method that the bound of a type parameter asks for is, on a value of
that type parameter, the function that met the bound for the whole type argument
([T9.2](../../spec/functions.md#t9-2)), also where a test left the value a narrower type. On any other value it is never
the caller's. At a place of a written function type, the bound of the function there, and of each that it gives, is met by
the module of the place.

**Class prevented.** A bound met by one function and a body that calls another, or that calls the caller's for a value of
its own.

## Interface

| Asks | Of | Read by |
|---|---|---|
| what meets a bound's method | `compiler/core/generics.vl:methodIn` | `generics.vl:isBounded` |
| the functions that a call lends | `compiler/core/generics.vl:lentTo` | `calls.vl:run` |
| the type parameter that an expression is declared with | `compiler/core/generics.vl:parameterOf`, `parametersOf` for the arguments of a call | `calls.vl:methodOf`, `calls.vl:run`, `generics.vl:boundBy` |
| the module that meets a bound at a written function type | `compiler/core/stands.vl:standingAt` | `routes.vl:throughsOf` |
| whether a function finds a method by who calls it | `compiler/core/stands.vl:bindsHere` | `stands.vl:staysAt`, `sets.vl:callOneOf`, `generics.vl:isTaken`, `calls.vl:run` |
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
- A function that goes to a place of a written function type (`const h: (x: string) => string = f`) is called by an
  instance of the module of that place (`stands.vl:standingAt`), so a bound of it, or of what it gives, is met as in a
  call written there. The place knows the written type alone (`stands.vl:staysAt`), as a caller in another module would
  look for the method in its own. In a set with the written type, such a function is called through that type too
  (`sets.vl:callOneOf`). `stands.vl:bindsHere` says which functions these are.
- A function value has one number, whichever module names it. Two modules that hand one over to a written type, each with
  a method of its own, are refused as not built (`routes.vl:throughsOf`).
- A function with no written type is called by its name: the module of the call meets its bound, also where that is the
  body of a function with a parameter `k` or `k: F`.

## Gaps

- The method is not built where the module of the generic function has another function of the name that takes the
  argument.
- A function that `bindsHere` names is refused as an argument of another module where the parameter's type is still open
  in the call, or is a type parameter bound by a function type: the body would call it by name
  (`calls.vl:run`, `generics.vl:isTaken`).
- One at a written type inside a generic function to which a caller lent the method is refused: the place doesn't say
  which type parameter its arguments are of. So is one that two modules hand over, each with a method of its own.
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
other names, and beside values of the body's own, and generic functions at written function types.
