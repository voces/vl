# Operators declared for a type in the core (`core-operators`)

[Architecture](../README.md) › [`core`](README.md) › `core-operators`

**Status:** partial. Every operator that E17.1 lets a program declare, on records and nominal types over
records.

**Invariant.** A use of an operator is a call. One function finds the declaration, and the call goes
through the same steps as a call by name, so its arguments, type parameters and rules of reuse are those of
any call.

## Interface

- `compiler/core/calls.vl:operatorOf` answers which declaration `a + b`, `a[i]` or `a[i] = v` calls, from the
  value on its left, or null where the operator is the language's own.
- `compiler/core/calls.vl:operatorCall` makes the call. Operands that are walked already are handed over as
  values.
- `compiler/core/calls.vl:leftFor` gives a record written out on the left the type that the operator takes.

## How it works

**Names.** The parser spells a declaration `+@V`, one name for each type on the left. `module.vl` keeps
those of one operator together under `+`, as it keeps the functions of one method name, and
`overloads.vl:checkShared` refuses two that take one record.

**Finding one.** The operators in scope come first, then the public ones of the module that declares the
named type the left value was written through. Numbers, booleans, strings, lists, maps and sets never
ask, nor does a nominal type over one. The question is logged as a name's is, so a build that takes from
the one before it notices an operator that is added or taken away.

**Stores.** `a[i] = v` needs both `[]=` and `[]`. A plain store whose value nothing uses is one call. Any
other puts the object, the index and the value in variables first, each evaluated once from left to right;
`a[i] += v` reads with `[]` between the index and `v`. The value of an assignment is its right side.

## Prevents by construction

- An operator and a method of the same receiver that are looked up in different places.
- An operand that a compound store evaluates twice.

## How it is checked

`tests/vl/core/linked/operators.vl` covers both kinds of lookup, the order of a store, reuse and each refusal.
`scripts/both-cores.vl` runs the repository's programs with a declared operator on both cores.

## Gaps

- A parameter whose type is not written has no type name, so an operator beside its argument's type is not
  found in the body.
- An operator for a type parameter that only numbers reach is accepted: the numbers use the language's own.
- Where a module exports an operator for some of its types and keeps it private for others, no other
  module finds any of them.
