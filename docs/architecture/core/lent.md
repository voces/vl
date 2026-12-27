# Methods that a bound asks for (`core-lent`)

[Architecture](../README.md) › [`core`](README.md) › `core-lent`

**Status:** partial. The [walk](walk.md) refuses as not built what the program's text doesn't settle, listed under Gaps.

**Invariant.** In the body of a generic function, a method that the bound of a type parameter asks for is, on a value of
that type parameter, what its own module means by the name, or else the function that met the bound at the call
([T9.2](../../spec/functions.md#t9-2)). On any other value it is never the caller's.

**Class prevented.** A bound met by one function and a body that calls another, or that calls the caller's for a value of
its own.

## Interface

| Asks | Of | Read by |
|---|---|---|
| what meets a bound's method | `compiler/core/generics.vl:methodIn` | `generics.vl:isBounded` |
| the functions that a call lends | `compiler/core/generics.vl:lentTo` | `calls.vl:run` |
| the type parameter that an expression is declared with | `compiler/core/generics.vl:parameterOf`, `parametersOf` for the arguments of a call | `calls.vl:methodOf`, `calls.vl:run`, `generics.vl:boundBy` |
| what was lent for a value | `compiler/core/generics.vl:lentIn` | `calls.vl:methodOf`, and `lentTo`, which lends it on |

## How it works

- A field of the argument that holds a function meets the bound first (`generics.vl:heldMethod`), then a function that the
  caller has in scope. Where the body's own module doesn't find that function, the call lends it.
- A lent function is a known function that captures its type argument, the name of its type parameter and the name of the
  method that it is lent for. Lent functions stand in front of the type arguments in `Instance.args`, so calls that lend
  different ones run different instances, and a build that takes from another tells them apart
  ([reuse](reuse.md)). A reader of the type arguments counts from the end.
- The body looks first at what its own module means by the name, then at what was lent for the type parameter that the
  program's text declares the value with: a variable's written type, a field of a written record type or an element of a
  written list type, a `const` or a loop's variable that takes one of these (`Binding.declared`). Written type arguments
  say it themselves.
- The type of a value never says it: a body may have values of its own of the same type, and two type parameters may be
  one type. Where the text doesn't say it, and the type has a member in common with that of a type argument whose bound asks for the
  method, the call is refused as not built.

## Gaps

- The method is not built where the module of the generic function has another function of the name that takes the
  argument. A generic function at a place of a written function type gets no method lent.
- A value that a test narrowed calls the function of the generic's own module where that one takes it, though the
  caller lent another for the whole type argument.
- Refused, as the text doesn't say of which type parameter the value is: the result of a call, `a ?? b`, an entry of a
  list or a record written out, a map's or a rest parameter's, a variable without a type or with a type of another
  name, a parameter of a function inside it, and a list of the body's own beside a type argument that is such a list.
  So is a call that gives such a value to another function that needs the method.

## How it is checked

`tests/vl/core/linked/receivers.vl` runs lent methods through two modules, at types that hold each other's values, under
other names, and beside values of the body's own.
