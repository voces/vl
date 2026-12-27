# Code that looks at a type (`core-kinds`)

[Architecture](../README.md) › [`core`](README.md) › `core-kinds`

**Status:** partial. `match T`, `if T is X`, `refuse`, `infer` and walks over the fields of a type parameter are
built (T9.11, T9.12), and so are bounds that list types (T9.13). What is not is under Gaps.

**Invariant.** An instance has one type for each of its type parameters, so code that looks at one has one
answer there. The walk of the instance writes the arm that is taken and leaves the others unread.

## Interface

| Asks | Of | Read by |
|---|---|---|
| the arm or branch that the instance takes, with the names it binds | `compiler/core/kinds.vl:armFor`, `branchFor` | `matches.vl`, `exprs.vl`, `stmts.vl` |
| code in which those names mean their types | `compiler/core/kinds.vl:within` | the same, and `walks.vl` |
| what is wrong with the form alone | `compiler/core/kind_forms.vl:formFaults` | `names.vl`, once for a module |
| the types that a bound lists | `compiler/core/listed_bounds.vl:listedIn`, `listsOf` | `generics.vl`, `module.vl` |
| the names kept as values with no type to choose by | `compiler/core/open_values.vl:openValues` | `module.vl`, once for a module |
| a walk's copies | `compiler/core/walks.vl:fieldWalk`, `walkedRecord`, `copyFor` | `stmts.vl`, `exprs.vl` |

## How it works

**What fits.** A pattern fits a type by `joins.vl:split`: every value of the type passes the test. `record` and
`function` ask for the kind of value, and a pattern with `infer` binds the parts of the one list, set, map or
nullable type that it fits. A nominal type fits only a pattern that names it.

**A type that only the result names** has to be known before the callee is walked. A call of a function that
looks at such a type parameter binds it from the type of its place (`generics.vl:boundBy`).

**A bound that lists types**, `<T: i32 | f64>`, is a list and no union type (T9.13), so it is read from its spelling
and not from the type that this would make. A type argument is exactly one of the listed types
(`generics.vl:unlisted`), and something written out in the call takes the one that it fits (`fitsOf`). The
declaration is checked by walking the body once for each choice of one type per type parameter
(`module.vl:walkUnknown`), whether or not something calls it. A type parameter beside it whose bound lists nothing is
unknown in those walks. So a missing arm, or an operator that one of the types lacks, is a mistake of the
function, and a `match` needs no `_`.

**A test for a type that names a type parameter**, `x is P`, is a constant `false` where the types of the call rule
it out, and no mistake: another call may pass it (`tests.vl:isPerCall`, T9.11e).

**A function that chooses by a type, as a value** needs that type from its place (T9.11g). One that a `let`, a
`const`, a list or a record in one, or a result keeps with no type written is refused. To tell whether a function is
one, `open_values.vl:chooses` walks it at types nothing is known of, and asks whether a choice that this walk
reaches rests on one of them. So a function that only hands its type on counts, and one that calls such a
function at a type of its own does not.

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

- Two arms that disagree about which is taken: only `armFor` and `branchFor` choose.
- A body that is right only for the types that calls happen to give: every listed type is walked.
- One field's facts read for another: a table keyed by a syntax node takes `factAt`'s number.

## How it is checked

`tests/vl/core/linked/kinds.vl` and `linked/walks.vl` compile programs and compare what they print, or their
refusal.

## Gaps

- A function value of a function that looks at a type that nothing has given it yet is refused.
- A function inside another is walked for its calls alone, so a mistake in its body at a listed type that no call
  gives is not found. One that only hands its type on counts as no function that chooses.
- A function that chooses by a type and is added to an untyped list or map by a call, such as `push`, is accepted.
- The numbers in a list written out, `f([1, 2])` with `T: i64 | f64`, are `i32`s, and take no listed type.
- An instance walks at most 500 copies.
- A walk refuses a field that holds a function, and a walk's body holds no function (T9.12).
