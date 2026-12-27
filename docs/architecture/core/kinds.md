# Code that looks at a type (`core-kinds`)

[Architecture](../README.md) › [`core`](README.md) › `core-kinds`

**Status:** partial. `match T`, `if T is X`, `refuse`, `infer` and walks over the fields of a type parameter are
built (T9.11, T9.12), and so are bounds that list types (T9.13). What is not is under Gaps.

**Invariant.** In an instance each type parameter is one type, exactly one of those that its bound lists where it lists
any, and only the arm for that type is walked. In the walk of a function that nothing calls a type parameter whose bound
lists nothing has no type, so every arm is read and none is chosen.

## Interface

| Asks | Of | Read by |
|---|---|---|
| the arm or branch that the instance takes, with the names it binds | `compiler/core/kinds.vl:armFor`, `branchFor` | `matches.vl`, `exprs.vl`, `stmts.vl` |
| code in which those names mean their types | `compiler/core/kinds.vl:within` | the same, and `walks.vl` |
| whether nothing calls the function, and a walk of each of its arms | `Instance.alone`, set by `compiler/core/module.vl:walkUnknown`; `idle.vl:isIdle`, `eachArm`, `eachValue` | `matches.vl`, `exprs.vl`, `stmts.vl`, `walks.vl` |
| what is wrong with the form alone | `compiler/core/kind_forms.vl:formFaults` | `names.vl`, once for a module |
| the union that a bound writes or names, also through other names and modules | `compiler/core/kind_forms.vl:unionAt` | `kind_forms.vl`, `listed_bounds.vl` |
| the types that a bound lists | `compiler/core/listed_bounds.vl:listedIn`, `listsOf` | `generics.vl`, `module.vl` |
| a walk's copies | `compiler/core/walks.vl:fieldWalk`, `walkedRecord`, `copyFor` | `stmts.vl`, `exprs.vl` |

## How it works

**What fits.** A pattern fits a type by `joins.vl:split`: every value of the type passes the test. `record` and
`function` ask for the kind of value, and a pattern with `infer` binds the parts of the one list, set, map or
nullable type that it fits. A nominal type fits only a pattern that names it.

**A type that only the result names** has to be known before the callee is walked. A call of a function that
looks at such a type parameter binds it from the type of its place (`generics.vl:boundBy`).

**A function that nothing calls** still reports what is wrong in an arm whatever the type is (T9.11g). A union with a
part that nothing says is itself such a type (`annotations.vl:atOnce`), so nothing done with its value is wrong. `eachArm` walks
each arm as the one that runs, and joins what holds after them as after an `if`. A value of the open type is `UNKNOWN`,
which no question is asked about. Where each arm gives a value, `eachValue` keeps them
all (`Value.ways`), and a place with a written type that they go to checks each as the one that runs. Only that walk reads every arm: it has a key of its own, which no call asks for. In a
function that it calls, the walk ends at a choice by a type that is `UNKNOWN` or holds it.

**A bound that lists types**, `<T: i32 | f64>`, is a list and no union type (T9.13), so it is read from its spelling
and not from the type that this would make. Every reader of the spelling asks `unionAt`, which reads each name with
the names of the module that declares it, and where a type parameter hides a declaration of its name. Another module may
declare the list, so a build after an edit compares the listed types and not their names (`generics.vl:boundsText`),
and asks again what a module's text says where the answer rests on such a declaration (`ModuleNames.abroad`). A type argument is exactly one of the listed types
(`listed_bounds.vl:unlisted`); a function of the program, alone or in a list, a map or a record, is of the type that it
is written with (`isOf`). What the call writes out, with no name in it, takes the one that it fits (`fitsOf`). The declaration is checked whether or not something
calls it, by walking the body at the listed types (`module.vl:walkUnknown`). With several type parameters, each two
of them are walked at every pair of their types, the others at their first (`choices`): all combinations would grow
as a power of the number of type parameters. A type parameter beside them whose bound lists nothing is unknown there.
So a missing arm, or an operator that one of the types lacks, is a mistake of the function, and a `match` needs no
`_`.

**A test for a type that names a type parameter**, `x is P`, is a constant `false` where the types of the call rule
it out, and no mistake: another call may pass it (`tests.vl:isPerCall`, T9.11e).

**An arm that every path leaves** ends the code: what follows it is never reached (`matches.vl:theArm`).

**A walk over fields.** The body is walked once for each field of the type, in the order of their names, with the
field's name and type for the walk's variable and its type name. What an instance keeps about a syntax node
(what a literal was raised to, what a choice met) would be shared by those copies. `values.vl:factAt` therefore
gives a node in a copy a number of its own, and every such table is read and written through it.
`Instance.copies` numbers the copies the same way in every round. `r.[f] = v` and
`r.[f]` name the field of the copy (`walkedPlace`), so a record under construction ([its page](building.md))
gets one field from each copy.

**Reads only.** What fits a pattern may be `readonly`, or hold narrower values than the pattern says, so a
write through a value of a type parameter that its function looks at is refused by its text (T9.11e).

## Prevents by construction

- Two arms that disagree about which is taken: only `armFor` and `branchFor` choose, and where neither can, no arm is.
- A body that is right only for the types that calls happen to give: every listed type is walked.
- A bound that is a list to one check and none to another: only `unionAt` answers, and what is said of the text
  alone reads one list of the type names in force: parameters, `infer` names and walk names (`kind_forms.vl:Binder`).
- One field's facts read for another: a table keyed by a syntax node takes `factAt`'s number.

## How it is checked

`tests/vl/core/linked/kinds.vl` and `linked/walks.vl` compile programs and compare what they print, or their
refusal.

## Gaps

- A function value of a function that looks at a type that nothing has given it yet is refused.
- An arm of a called function that no call takes is not read.
- In a function that nothing calls, what an arm gives is not checked where a name, an operator, a `break`, a list with
  a spread or the result of a lambda is between it and a written type.
- In a function that nothing calls, a variable that may be `null` still may after an arm writes a value of the open type
  to it.
- In a function that nothing calls, two choices by the same type are not related: a variable that one sets and the other
  reads counts as unset. What an arm writes into a variable outside the function counts as written.
- A function inside another is walked for its calls alone, so a mistake in its body at a listed type that no call
  gives is not found. The same holds for a mistake that takes three type parameters at certain types.
- A list or a record written out that is the type argument itself, `f({ x: 1 })` with `T: { x: i64 } | string` or
  `f([1])` with `T: i64[] | string`, has the type that it has alone, and does not take a listed one.
- A function that chooses by a type is accepted as a value where nothing says that type (T9.11g).
- A function whose parameter has a default value is of no listed type (`export_slots.vl:writtenAs`).
- The code after `if T is X` alone is walked for `X` too, also where that branch always leaves.
- A literal given to a rest parameter, `...xs: T[]`, has the type that it has alone.
- Whether a function looks at its type parameter is asked without the `infer` and walk names that hide it
  (`kind_forms.vl:looks`), so a write, or a result with no annotation, can be refused for a choice by the hiding name.
- An instance walks at most 500 copies.
- A walk refuses a field that holds a function, and a walk's body holds no function (T9.12).
