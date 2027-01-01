# Code that looks at a type (`core-kinds`)

[Architecture](../README.md) › [`core`](README.md) › `core-kinds`

**Status:** partial. `match T`, `if T is X`, `refuse`, `infer` and walks over the fields or the members of a
type are built (T9.11, T9.12, T9.12a, T9.12b), and so are bounds that list types (T9.13). What is not is under Gaps.

**Invariant.** In an instance each type parameter is one type, exactly one of those that its bound lists where it
lists any, and only the arm for that type is walked; a variable or a result keeps a function that chooses by a type
only where its place decides every type parameter, or a caller handed it over. In the walk of a function that nothing
calls a type parameter whose bound lists nothing has no type, so every arm is read and none is chosen.

## Interface

| Asks | Of | Read by |
|---|---|---|
| the arm or branch that the instance takes, with the names it binds | `compiler/core/kinds.vl:armFor`, `branchFor` | `matches.vl`, `exprs.vl`, `stmts.vl` |
| code in which those names mean their types | `compiler/core/kinds.vl:within` | the same, and `walks.vl` |
| whether nothing calls the function, and a walk of each of its arms | `Instance.alone`, set by `compiler/core/module.vl:walkUnknown`; `idle.vl:isIdle`, `eachArm`, `eachValue` | `matches.vl`, `exprs.vl`, `stmts.vl`, `walks.vl` |
| whether a pattern with `infer` is one of the forms that may have it | `compiler/core/kinds.vl:namesParts` | `kind_forms.vl:pattern`, `kinds.vl:fits` |
| what is wrong with the form alone | `compiler/core/kind_forms.vl:formFaults` | `names.vl`, once for a module |
| the union that a bound writes or names, also through other names and modules | `compiler/core/kind_forms.vl:unionAt` | `kind_forms.vl`, `listed_bounds.vl` |
| the types that a bound lists | `compiler/core/listed_bounds.vl:listedIn`, `listsOf` | `generics.vl`, `module.vl` |
| the functions that a variable or a result keeps with a type open | `compiler/core/open_values.vl:keepsOpen` (`Instance.keeps`), `resultOf` | `open_values.vl:refuseOpen` |
| a walk's copies | `compiler/core/walks.vl:partWalk`, `walkedRecord` | `stmts.vl`, `exprs.vl` |
| the changes of a call of `std:copy`, and the record of what a copy remembers | `compiler/core/records.vl:changesFor`, `changesOf`, `noCopies`, over `repeats.vl:repeatedParts` | `calls.vl`, `std/copy.vl` |
| the field of that record which is for a type | `compiler/core/records.vl:copiesOf`, over `repeats.vl:partKey` | `calls.vl`, `std/copy.vl` |
| the field that a write of `x.[f]` names | `compiler/core/walks.vl:walkedPlace` | `exprs.vl` |
| the copy, and so the field, that a walk's variable means | `compiler/core/values.vl:copyFor` | `walks.vl`, `nulls.vl:partName`, `tops.vl:partType` |
| whether a variable passed a test for the record walked, and that still holds | `compiler/core/nulls.vl:hasPassed` | `walks.vl:walkedField` |

## How it works

**What fits.** A pattern fits a type by `joins.vl:split`: every value of the type passes the test. `record`,
`union` and `function` ask for the kind of value, and a pattern with `infer` binds the parts of the one list, set, map or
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
it out, and no mistake: another call may pass it (`tests.vl:isPerCall`, T9.11e). So is one for `typeof v` in a
function with type parameters, where `v` is a variable of the function that has no written type, or one that names a
type parameter. That it never varies is not asked. A variable of a module has one type in every call.

**A function that chooses by a type, as a value,** needs that type from its place (T9.11g). The type of a value names
the functions that it may be, so the type of a variable or a result says what it keeps, however the function got
there. A walk notes those with a type open (`keepsOpen`). A written function type says the types, and so does a
function in the same place that is written with its types, unless two say others (`saidBy`). They decide a type
parameter that stands in what they say (`isDecided`). Where a variable's own type is written, the delivery to it
decides. A function declared inside another, or a lambda that a `const` names, is a declaration and no kept value.
Once all is walked, `refuseOpen` asks two things of each note:

- *Does it choose?* `chooses` calls the function with nothing known of its open types and asks whether a choice that
  this reaches rests on one. So a function that only hands its type on counts, and one that calls such a function at a
  type of its own does not.
- *Is it the instance's own?* A parameter may be handed one, since each call through it says the types (T9.6). So
  `unhanded` walks the instance again with nothing known of the functions handed to it. What is still kept is its own.

Both walk functions with nothing known of some types, only to ask: these walks are *probes* (`Instances.probes`),
whose mistakes are dropped. An instance of an unknown type is made for probes alone, and all that they make are let go
of. A probe counts what a walk that tells mistakes can't rest on. Something unknown may call the functions that it is
given, or any generic function of a method's name, with anything (`open_values.vl:callAtNothing`). And something
unknown that passes a test for a type without parts is of that type (`nulls.vl:showPart`), so `if v is string { return
kind(v) }` leaves nothing open.

**An arm that every path leaves** ends the code: what follows it is never reached (`matches.vl:theArm`).

**A walk over fields, or over members** (`eachPart`). The body is walked once for each field of the type, in the order
of their names, with the field's name and type for the walk's variable and its type name, if it has one. What it walks is a
written type (`typeAt`); only which fields there are must be known, not what each holds. The type name means the type
that the field is written at (`types.vl:slotType`), and `x.[f]` gives what reading the field does: the body may write
`F | null`, or store a value that no field gave. `r.[f]` keeps the written type, whatever goes in. Over a union, it is walked
once for each of `shapes.vl:membersOf`, which has them in the order of their content, whatever the text says. A turn
that every path leaves is the last. Where nothing calls the function and a path of the one turn walked leaves the
walk, whether the code after it is reached is open, and its value is of no known type. `values.vl:endsPath` ends each such
path and says how far out it goes (`Walk.left`). What an instance keeps about a syntax node
(what a literal was raised to, what a choice met) would be shared by those copies. `values.vl:factAt` therefore
gives a node in a copy a number of its own, and every such table is read and written through it.
`Instance.copies` numbers the copies the same way in every round. `r.[f] = v` and
`r.[f]` name the field of the copy (`walkedPlace`), so a record under construction ([its page](building.md))
gets one field from each copy. `std:json`'s `toJson` is such a walk, so it writes a record's fields in that order, which
the spec leaves free to change (STD3.10a).

**The changes that a call of `std:copy` writes** (`records.vl:changesFor`): the second argument of `clone`, `with` or `assign` is
read at the type of the first. It alone decides which changes are merged, and the type of the record that it hands over says so: a
change that replaces a field has that field's very type, and one that is merged lacks a field of it, or has a part that
is merged. Changes written out are made so, and those in a variable are read field by field into a new record (`changesOf`), all but a whole
record, which goes in itself by the rules of any place (`replacing`), and one of another `new` type, which is refused (T10.2).
`std:copy` only asks whether the two types are one. Until then a whole value is what a slot of that type holds (`types.vl:heldAt`),
as it may have more fields than the type names; `addChange` gives it the written type. An error is told at the field (STD3.14). For `assign`, which
writes them into the record that is there by `r.[f] = v`, a change that replaces a `readonly` field of a record that is merged is told
there too (`changed`, STD3.14c). Only these three exports are read so,
because no type says "any of these fields".

**What a copy remembers** (`repeats.vl:repeatedParts`): `__copies__` gives `clone` an empty record with one field for each
type of record, list, map or set of which the type of the value can hold one in two places: below a list, map or set, or
where the type comes twice. For another type `clone` keeps nothing, and its records get no number. `__copies_of__<T>` gives
the field for `T`, so std never looks for it by comparing types. The copies of records, maps
and sets are in an `IdentityMap`, whose key is a record with every field `readonly`, as it is only looked for. A list has no
number, so `std:copy` writes one over its room (`__set_room__`), where nothing else runs, and gives it back. The number is
negative, so a list whose clone was stopped grows at its next push, and no clone gives one twice, so a later clone does not take it
for its own. The copy is noted before its parts are copied, so its fields are filled afterwards, by
`__fill__(r.[f], v)` (`walks.vl:filledField`), which takes a `readonly` field too and ends no fact: the record was made at the very type that it
has there, so no other place stores a field of it narrower, and the program has not seen it yet. Std alone can call it, and every other
`r.[f] = v` is judged as a write by name, in `std:copy` too. So `clone` gives two places one copy exactly
where they hold one value at one type.

**What may be read as the record walked** (`walkedField`): in `x.[f]`, each member of the type of `x` is that record by
`fits.vl:tests`, or `x` is a variable that passed a test for it (`hasPassed`, [nulls](nulls.md)). The field is read at the type
that its name gives in `x` there, not at the walked record's, so a wider `x` is no wrong value: the body checks it as the type that it is.
A write of `x.[f]` is a write by name (`walkedPlace` gives the `Member` that `records.vl:writeField` takes), so what may go
into `x`, `readonly` fields and the facts that end are decided there, and by nothing of the walk's. Only a record under
construction must be of the very type walked. What is known of `x.[f]` is what is known of that field by its name
(`nulls.vl:partName`), and a fault keeps the field that each walk was at (`Fault.turns`), which its sentence names.

**Writes through a looked-at value.** What fits a pattern may be `readonly`, or hold narrower values than the pattern
says, so a write through a value of a type parameter that its function looks at is refused by its text (T9.11e). A
write of `x.[f]` is not: it is checked against that field.

## Prevents by construction

- Two arms that disagree about which is taken: only `armFor` and `branchFor` choose, and where neither can, no arm is.
- A pattern of a form that may not have `infer`, refused by the check and still bound by an instance: both ask
  `namesParts`.
- A body that is right only for the types that calls happen to give: every listed type is walked.
- A bound that is a list to one check and none to another: only `unionAt` answers, and what is said of the text
  alone reads one list of the type names in force: parameters, `infer` names and walk names (`kind_forms.vl:Binder`).
- A kind word taken for a type: `names.vl` accepts `record`, `union` and `function` (`kinds.vl:KINDS`) only as the whole
  pattern of a type match or a type test.
- A holder of functions, or a way into one, that the check of T9.11g forgot: it reads the type of what is kept.
- `x.[f]` of a value that no test showed to be the record walked, or that no longer is it: `hasPassed` reads a fact, which
  ends as any other.
- A wrong change of a call of `std:copy` told inside std, or one that is merged by one rule and checked by another: `changesFor`
  gives each the type that it goes in at, literal or not.
- A type that the record of copies has a field for and `std:copy` looks up under another: `repeatedParts` and `copiesOf` ask
  the same `partKey`.
- A write by a walk judged by other rules than the same write by name: `walkedPlace` only names the field.
- One field's or member's facts read for another: a table keyed by a syntax node takes `factAt`'s number.

## How it is checked

`tests/vl/core/linked/kinds.vl` and `linked/walks.vl` compile programs and compare what they print, or their
refusal, as do the cases `tests/cases/generics/shape-*.vl` and `member-walk-*.vl`.

## Gaps

- `clone` copies a record that is two members of a union of records, neither with all fields of the other, as the first.
- `clone(changes: c, self: x)` reads `c` before the type of `x` is known, so it may refuse a change that needs the type of its
  field, as `{ u: 3 }` for a `u8`. A user's own function around `clone` has its changes read at the call of `clone`.
- A change that an `if` or a `match` gives has the type that it has alone, so one that is merged may be refused where the
  field is a `u8` or a choice of literals: `{ k: if c { { s: "a" } } else { { s: "b" } } }`.
  So is a whole one with a field of a `new` type, which an assignment takes.
- `x.assign(…)` and `x.clone(…)` inside a test `x is T` that narrows what the fields of `x` hold are refused (N1.2), and the
  error proposes a copy, which the changes of `assign` would miss.
- Changes in a variable with a function that the field's own names don't know may be refused as not built yet.
- `Map<infer Map, V>` is refused: `binds` reads the whole pattern again, where the new name hides `Map`.
- A declared type named `Map` or `Set` isn't seen in a pattern with `infer`, which goes by the name's text.
- `((infer U) | null)` is refused for its outer parentheses.
- A function value of a function that looks at a type that nothing has given it yet is refused.
- An arm of a called function that no call takes is not read.
- In a function that nothing calls, two choices by the same type are not related: a variable that one sets and the other
  reads counts as unset. What an arm writes into a variable outside the function counts as written.
- A function inside another is walked for its calls alone, so a mistake that takes three type parameters at certain
  types is not found.
- A list or a record written out that is the type argument itself, `f({ x: 1 })` with `T: { x: i64 } | string` or
  `f([1])` with `T: i64[] | string`, has the type that it has alone, and does not take a listed one.
- A function that chooses, kept in an arm that no call takes or in a callback of a function that nothing calls, is
  accepted.
- A function that calls `x.show()` of an open `x` counts as choosing where any generic `show` in scope does.
- One place that holds both a function handed over and one of the instance's own, `[p, name]`, is accepted.
- A function whose lambda hands an open parameter of its own on counts as choosing only where a call may give that
  parameter an open type: `[1].map((v) => kind(v))` does not, though T9.11d counts it.
- The code after `if T is X` alone is walked for `X` too, also where that branch always leaves.
- A literal given to a rest parameter, `...xs: T[]`, has the type that it has alone.
- Whether a function looks at its type parameter is asked without the `infer` and walk names that hide it
  (`kind_forms.vl:looks`), so a write, or a result with no annotation, can be refused for a choice by the hiding name.
- In a function that nothing calls, a walk that a path leaves hides a missing `return` anywhere in the function
  (`Walk.doubt`), until a call tells it.
- An instance walks at most 500 copies.
- Only a variable of the function is read as the record walked by a test. A variable of the module, `r.at.[f]` after `r.at is M`, `(x).[f]`,
  a copy of `x`, `x.[f]` past a call of a function that tests it, and one in a function inside the test go by the type alone.
- A walk sets no field of a record under construction that holds a function, though it reads one, builds one in `{ for field … }` and writes
  one of a finished record, and a walk's body holds no function (T9.12, T9.12a, S2.3a).
