# Code that looks at a type (`core-kinds`)

[Architecture](../README.md) › [`core`](README.md) › `core-kinds`

**Status:** partial. `match T`, `if T is X`, `refuse`, `infer` and walks over the fields of a type parameter are
built (T9.11, T9.12). What is not is under Gaps.

**Invariant.** An instance has one type for each of its type parameters, so code that looks at one has one
answer there. The walk of the instance writes the arm that is taken and leaves the others unread. In the walk of a
function that nothing calls a type parameter has no type, so every arm is read and none is chosen.

## Interface

| Asks | Of | Read by |
|---|---|---|
| the arm or branch that the instance takes, with the names it binds | `compiler/core/kinds.vl:armFor`, `branchFor` | `matches.vl`, `exprs.vl`, `stmts.vl` |
| code in which those names mean their types | `compiler/core/kinds.vl:within` | the same, and `walks.vl` |
| whether nothing calls the function, and a walk of each of its arms | `Instance.alone`, set by `compiler/core/module.vl:walkUnknown`; `idle.vl:isIdle`, `eachArm` | `matches.vl`, `exprs.vl`, `stmts.vl`, `walks.vl` |
| what is wrong with the form alone | `compiler/core/kind_forms.vl:formFaults` | `names.vl`, once for a module |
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
which no question is asked about. Only that walk reads every arm: it has a key of its own, which no call asks for. In a
function that it calls, the walk ends at a choice by a type that is `UNKNOWN` or holds it.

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
- One field's facts read for another: a table keyed by a syntax node takes `factAt`'s number.

## How it is checked

`tests/vl/core/linked/kinds.vl` and `linked/walks.vl` compile programs and compare what they print, or their
refusal.

## Gaps

- A function value of a function that looks at a type that nothing has given it yet is refused.
- An arm of a called function that no call takes is not read.
- In a function that nothing calls, the value that an arm of a `match` or an `if` gives is not checked against its place,
  and a variable that may be `null` still may after an arm writes a value of the open type to it.
- In a function that nothing calls, two choices by the same type are not related: a variable that one sets and the other
  reads counts as unset. What an arm writes into a variable outside the function counts as written.
- An instance walks at most 500 copies.
- A walk refuses a field that holds a function, and a walk's body holds no function (T9.12).
