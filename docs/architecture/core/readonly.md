# Fields that are only read (`core-readonly`)

[Architecture](../README.md) › [`core`](README.md) › `core-readonly`

**Status:** partial. What is refused though a rule allows it is listed under Gaps.

**Invariant.** A `readonly` field gives, for every record that its place may hold, the value that the record has there, as
the type that the place names ([T4.9](../../spec/records.md#t4-9)), and nothing writes it through that place. The record
itself stays as it is stored.

**Class prevented.** A field read as another type than the record stores, and a record changed through a place that only
reads it.

## Interface

| Asks | Of | Read by |
|---|---|---|
| whether a field stored as one type is read as another | `compiler/core/fits.vl:standsInPart` | `fits.vl:records`, `deliver.vl:agrees` |
| the same for a test (`is`, `match`, `as?`) | `compiler/core/fits.vl:readsAs` | `fits.vl:fieldsTest`, `looks.vl:layoutLook` |
| whether two records read a field as numbers of two types | `compiler/core/fits.vl:readsOther` | `tests.vl:untold`, `listed_bounds.vl:staysAs` |
| the code of such a read | `compiler/core/unit.vl:partOf`, `compiler/core/boxes.vl:crossed` | every read of a field of several layouts |
| whether a write is one of a `readonly` field | `compiler/core/records.vl:writeField`, `compiler/core/grants.vl:isUnwritable` for a type parameter | `exprs.vl` |
| what a bound names, and which of it is only read | `compiler/core/grants.vl:grantsOf` | `grants.vl:grantOf`, `isUnwritable`, `writtenPast` |

## How it works

- The parser hands both cores one spelling: the type of a `readonly` field stands inside `RO_FIELD` (`compiler/ast.vl`).
  `compiler/core/annotations.vl:addField` makes it a mark of the record's node, and `readonly R` marks every field.
  Today's core refuses the wrapper by name (`compiler/check_relate_core.vl:roFieldFail`).
- A place of a record with `readonly` fields holds records of several layouts, as a slot that takes records with more
  fields does ([containers](containers.md)). The function that reads the field knows the layout, so it can convert a
  number, put a value in a box or take `null` as any reference that may be null. `standsInPart` allows what
  `boxes.vl:crossed` has code for: a list or a map in the field goes where it would as an element of a `readonly` list.
- In a box, a number takes the box's one number type. With two that it could be, nothing says which, and it is refused.
  A `readonly` field may hold a narrower number than it says, so it doesn't go to one with two number types either
  (`fits.vl:losesNumber`). Refused too is a number that the record stores beside other types (`i32 | null` read as
  `f64 | null`), if it would be converted.
- **Tests.** A value is a record that a place would take it as, so a test asks the same relation. The layout of a record
  can rule out what its place leaves open (`joins.vl:splitFresh`). A test between two records that read one field as
  numbers of two types, also in a list or a map there, has no answer in the type of the value, as a stored `i32` is of
  both. `tests.vl:untold` refuses it, but not of a value of a type that the test names, which is one. A `readonly` field
  never proves that a writable one stores its type: the layout does. So a failed test that asks to write a `readonly`
  field says nothing of any field (`nulls.vl:onlyField`).
- **Unions.** Where a field is read as numbers of two types, the read first tests which member the value is
  (`records.vl:storedApart`), so a field that tells the members apart, such as a literal tag, is needed. Two records that
  differ in `readonly` alone are read alike in a union, and `unit.vl:castTo` gives one that is taken out its own layout.
- A field that isn't `readonly` keeps the rule of a place that writes, also inside a `readonly` one.
- **Equality and hashes** read a field that the place names as the type that it is there, and the others as they are
  stored. `equals.vl:shownAs` finds the type that the place knows a value at, and `shownIn` logs the value's own layout
  for it, so that the function that compares the two knows every layout it can meet.
- A getter meets a bound's `readonly` field, as it is read alone (`generics.vl:fieldIn`). The body of a function with a
  bound is walked at its own type parameters, and a write of a field that the bound names as `readonly` is refused there,
  whatever calls it. So is a value of the type parameter in a place that may write the field.
- **Bounds.** A type argument meets a bound only where the argument stores each value that the bound lets the body read or
  write as it is. `listed_bounds.vl:staysAs` answers it for every form of a bound, also of a value with a list that
  nothing tells the type of yet: what is known of it is asked at once. A bound that names its own type parameter
  (`{ kids: T[] }`) is asked again of what stands there (`generics.vl:fitsBound`), and a write there that
  the argument can't take is refused in the body.
- **Functions at a bound** (`<T: (x: f64) => f64>`) do in the body what the bound says. A lambda in the call is written at
  the bound's type (`bound_funcs.vl:placesIn`). One that is already made has to give the bound's result
  (`listed_bounds.vl:functionsAt`), and one without parameter types has the bound's type in the type argument
  (`bound_funcs.vl:asSpelled`), so the body calls it through that.

## Gaps

- Refused: a function in a field read as a union that is in a box, and a number in a field that is read as a union with
  two number types that take it.
- A new record in a `const` is built for a parameter that takes it, and not for a bound: `const s = { n: 5 }` doesn't
  meet `{ n: i32 | null }`. Neither does `{ c: [], a: 1 }` meet a bound that lists `{ c: f64[], a: f64 }`.
- A new record inside another keeps the numbers that it is written with where the bound names its own type parameter:
  `{ kids: [{ kids: [], n: 1 }], n: 1 }` doesn't meet `{ kids: T[], n: f64 }`, and `1.0` does. Nor does it where the call's
  place names the type; `f<Tree>(…)` does.
- A new list at a bound's `readonly` list is a `readonly` one in the call's result too: after `const q = id({ c: [] })`,
  `q.c.push(2)` is refused.
- A bound that names its own type parameter takes long for a stored record of a recursive union with 80 or more members.
- A method that a bound asks for is not asked of a value with an empty list that nothing tells the type of.
  Where one gives another number type than the bound says, this gives a wrong number.
- A bound's `readonly` field takes what goes to the asked type as it is: an `i32` field doesn't meet `{ readonly n: f64 }`.
- A write that a bound rules out is not refused in a function declared inside a generic one, through a helper whose
  parameter has no type or through a generic one whose own bound may write, nor after `is` or `as!` to a type that writes
  the field (`if x is { n: i32 } { x.n = 4 }`).
- A number stored beside other types is not converted: `{ n: i32 | null }` doesn't meet `{ readonly n: f64 | null }`, nor
  `{ xs: i32[] | null }` the type `{ readonly xs: readonly f64[] | null }`.
- `==` of two values of a union of such records is not built.
- Not built: a test between records that read a field as numbers of two types, unless their other fields tell them
  apart, and so a read of that field in a union of the two. Where only the names of those fields differ, a value with
  the fields of both passes both tests, and is read as the first.
- Reading a `readonly` field that one record of a union holds as an `A` and another as an `A | B`, where `A` has all the
  fields of `B`, traps, or is an internal error where the fields of `A` and `B` may be written.
- A test for an `i32[]` of a value known only as a `readonly f64[]` holds for a list that is seen as one, and its elements
  are still read as `f64`.
- `match` on a `readonly` field read as a union, of a record that stores one member, says that it is no union; `is` works.
- A getter meets a bound's `readonly` field, but a test for a record with that field doesn't take the getter as one.
- `as?` and `as!` to a type that would write a `readonly` field say that the cast does nothing, though the place then
  refuses the value.

## How it is checked

`tests/vl/core/linked/readonly_fields.vl` reads, writes, compares and hashes such fields for each pair of stored and
named type, and as bounds.
