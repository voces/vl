# Code that looks at a type (`core-kinds`)

[Architecture](../README.md) › [`core`](README.md) › `core-kinds`

**Status:** partial. `match T`, `if T is X`, `refuse`, `infer` and walks over the fields of a type parameter are
built (T9.11, T9.12), and so are bounds that list types (T9.13). What is not is under Gaps.

**Invariant.** An instance has one type for each of its type parameters, so code that looks at one has one
answer there. The walk of the instance writes the arm that is taken and leaves the others unread. A type argument for
a bound that lists types is exactly one of them, and no variable or result whose type is not written keeps a function
that chooses by a type still open.

## Interface

| Asks | Of | Read by |
|---|---|---|
| the arm or branch that the instance takes, with the names it binds | `compiler/core/kinds.vl:armFor`, `branchFor` | `matches.vl`, `exprs.vl`, `stmts.vl` |
| code in which those names mean their types | `compiler/core/kinds.vl:within` | the same, and `walks.vl` |
| what is wrong with the form alone | `compiler/core/kind_forms.vl:formFaults` | `names.vl`, once for a module |
| whether a bound is a list, also through other names | `compiler/core/kind_forms.vl:unionAt` | `kind_forms.vl`, `names.vl`, `listed_bounds.vl` |
| the types that a bound lists | `compiler/core/listed_bounds.vl:listedIn`, `listsOf` | `generics.vl`, `module.vl` |
| the functions kept with a type open, `Instance.keeps` | `compiler/core/open_values.vl:keepsOpen` | `open_values.vl:refuseOpen` |
| a walk's copies | `compiler/core/walks.vl:fieldWalk`, `walkedRecord`, `copyFor` | `stmts.vl`, `exprs.vl` |

## How it works

**What fits.** A pattern fits a type by `joins.vl:split`: every value of the type passes the test. `record` and
`function` ask for the kind of value, and a pattern with `infer` binds the parts of the one list, set, map or
nullable type that it fits. A nominal type fits only a pattern that names it.

**A type that only the result names** has to be known before the callee is walked. A call of a function that
looks at such a type parameter binds it from the type of its place (`generics.vl:boundBy`).

**A bound that lists types**, `<T: i32 | f64>`, is a list and no union type (T9.13), so it is read from its spelling
and not from the type that this would make. A type argument is exactly one of the listed types
(`generics.vl:unlisted`); a function of the program is of the type that it is written with. What the call writes out,
with no name in it, takes the one that it fits (`fitsOf`). The declaration is checked whether or not something
calls it, by walking the body at the listed types (`module.vl:walkUnknown`). With several type parameters, each two
of them are walked at every pair of their types, the others at their first (`choices`): all combinations would grow
as a power of the number of type parameters. A type parameter beside them whose bound lists nothing is unknown there.
So a missing arm, or an operator that one of the types lacks, is a mistake of the function, and a `match` needs no
`_`.

**A test for a type that names a type parameter**, `x is P`, is a constant `false` where the types of the call rule
it out, and no mistake: another call may pass it (`tests.vl:isPerCall`, T9.11e).

**A function that chooses by a type, as a value** needs that type from its place (T9.11g). The type of a value names
the functions that it may be, so the type of a variable or a result says what it keeps, however the function got there.
A walk notes those with a type open (`keepsOpen`), but for what the caller handed to the instance, since each call
through a parameter says the types. A written function type says them too, and so does a function in the same place
that is written with its types. A function declared inside another, or a lambda that a `const` names, is a
declaration and no kept value. Once all is walked, `chooses` calls each at types nothing is known of
(`stands.vl:standingAt`) and asks whether a choice that this reaches rests on one. So a function that only hands
its type on counts, and one that calls such a function at a type of its own does not.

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
- A function whose code no type decides, kept by a holder or a way there that the check forgot: the type tells.
- One field's facts read for another: a table keyed by a syntax node takes `factAt`'s number.

## How it is checked

`tests/vl/core/linked/kinds.vl` and `linked/walks.vl` compile programs and compare what they print, or their
refusal.

## Gaps

- A function value of a function that looks at a type that nothing has given it yet is refused.
- A function inside another is walked for its calls alone, so a mistake in its body at a listed type that no call
  gives is not found. The same holds for a mistake that takes three type parameters at certain types.
- A record written out, `f({ x: 1 })` with `T: { x: i64 } | string`, has the type that it has alone, and does not take
  a listed one.
- An instance walks at most 500 copies.
- A walk refuses a field that holds a function, and a walk's body holds no function (T9.12).
