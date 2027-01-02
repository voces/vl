# Fields that are only read (`core-readonly`)

[Architecture](../README.md) › [`core`](README.md) › `core-readonly`

**Status:** partial. What is refused though a rule allows it is listed under Gaps.

**Invariant.** A `readonly` field gives, for every record that its place may hold, the value that the record has there, as
the type that the place names ([T4.9](../../spec/records.md#t4-9)), and nothing writes it through that place. The record
itself stays as it is stored.

**Class prevented.** A field read as another type than the record stores, a record changed through a place that only
reads it, and a list that the record's own type only reads written past a test.

## Interface

| Asks | Of | Read by |
|---|---|---|
| whether a field stored as one type is read as another | `compiler/core/fits.vl:standsInPart` | `fits.vl:records`, `deliver.vl:agrees` |
| the same for a test (`is`, `match`, `as?`) | `compiler/core/fits.vl:readsAs` | `fits.vl:fieldsTest`, `looks.vl:layoutLook` |
| whether a record may be of two types that read a field as numbers of two types | `compiler/core/fits.vl:readsOther` | `tests.vl:untold`, `listed_bounds.vl:staysAs` |
| whether places have records that read a number as two types, whatever more the records hold | `compiler/core/fits.vl:areReadApart` | `joins.vl:recordIs`, `fits.vl:isReadApart`, `into_places.vl:comesAs` |
| whether code that gets what a field holds may write to a list, a map or a set | `compiler/core/types.vl:mayFill` | `records.vl:readField`, which logs the read by `into_places.vl:lends`, and `into_places.vl:useLent` |
| whether a use of that read only reads it | `compiler/core/into_places.vl:useLent`, closed by `writesOfWalk` | `into_places.vl:deliveredNow`, `exprs.vl:element`, `partOf`, `binary`, `choices.vl:isNothing`, `matches.vl:isTest`, `stmts.vl:iterated`, `build_lists.vl:partsOf`, `calls.vl:methodOf` |
| whether the program puts a record there whose own type only reads that | `compiler/core/writes.vl:lentFrom` | `writes.vl:broken` |
| what a field gives of a record that code knows as another than its own type | `compiler/core/into_places.vl:comesOut` | `storage.vl:closed` |
| which records the program makes | `compiler/core/records.vl:newRecord`, by `storage.vl:makesOne` | `writes.vl:broken` |
| as which member a record comes to a place | `compiler/core/storage.vl:pairsFresh`, and `into_places.vl:comesAs` past a test | `writes.vl:readTwice` |
| the code of such a read | `compiler/core/unit.vl:partOf`, `compiler/core/boxes.vl:crossed` | every read of a field of several layouts |
| which stored numbers such a read converts | `compiler/core/boxes.vl:widening`, by `fits.vl:widens` | `unit.vl:partOf`, `boxes.vl:present`, `widened` |
| whether a read asks which member a record is that fits two | `compiler/core/writes.vl:readTwice` | `writes.vl:brokenWrites` |
| whether a write is one of a `readonly` field | `compiler/core/records.vl:writeField`, `compiler/core/grants.vl:isUnwritable` for a type parameter | `exprs.vl` |
| what a bound names, and which of it is only read | `compiler/core/grants.vl:grantsOf` | `grants.vl:grantOf`, `isUnwritable`, `writtenPast` |

## How it works

- The parser puts the type of a `readonly` field inside `RO_FIELD` (`compiler/ast.vl`).
  `compiler/core/annotations.vl:addField` makes it a mark of the record's node, and `readonly R` marks every field.
- A place of a record with `readonly` fields holds records of several layouts, as a slot that takes records with more
  fields does ([containers](containers.md)). The function that reads the field knows the layout, so it can convert a
  number, put a value in a box or take `null` as any reference that may be null. `standsInPart` allows what
  `boxes.vl:crossed` has code for: a list or a map in the field goes where it would as an element of a `readonly` list.
- The function that writes such a field has no code for a layout that stores it in another rep, and stops there. No
  write comes to a layout that stores the field narrower: only `__fill__` writes one, in a record that has just been made
  and so stores each field at its type ([kinds](kinds.md)).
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
- **Lists, maps and sets.** A test may find a record to have a list to write where its own type only reads it. So every read
  of such a field of a record from a place, which may hold one of another type, is logged as lent to code that writes
  (`into_places.vl:lends`), and each use of its value is noted (`useLent`).
  When the walk ends, `writesOfWalk` drops a read only where a use is known to only read it and no use may write: one value may
  go to several places, as where either of two functions runs. A use is a delivery (`deliveredNow`), which has the type of
  the place or of the function's parameter, or an index, a loop, a spread, a comparison, an `is`, a `length` or a built-in
  method that doesn't write. A use that takes out what is inside tells nothing where that may be written. An assignment whose
  value is used gives back what it stores, so what goes to its place counts as written (`Walk.givesBack`).
  `writes.vl:lentFrom` refuses what is left where the program puts a record in that place whose own type has the list, or one
  inside it, as `readonly`. A function that gets a list, a map or a field at a wider type keeps its own type and knows it as
  the wider one (`types.vl:seenAs`), and so what it takes out. There `lentFrom` asks the record's own type, if the program
  makes one of it, and what the program puts in a place of that type. A list or a record in a field of such a record comes
  out as what the test found, which is a put like any other (`into_places.vl:comesOut`), unless the code only reads a number,
  a text or a list straight out of it, as in `u.p.n` (`readOut`). An element of such a list may be written in turn, and so
  may one of a list that is handed on, so the list counts as only read where code takes no element, or only plain values
  of one (`Lent.parts`). What is read is known as what the test found and keeps the layout that it is stored in
  (`unions.vl:asSeen`).
- **Unions.** Where a field is read as numbers of two types, the read first tests which member the value is
  (`records.vl:memberAsked`), so a field that tells the members apart, such as a literal tag, is needed. A record that
  fits both members has no answer. So the walk logs the read (`into_places.vl:readsBy`), and `writes.vl:readTwice` refuses
  it once all logs are closed, where such a record comes as a member that the read doesn't test for. It is asked with
  the writes, so a check and a build say the same, at the read or where a module above puts the record. A read whose
  text is asked for, or that a cast makes one number type of, is the same by each, so its log is dropped
  (`into_places.vl:readAsText`, `readAsOne`). Each put says whether the value comes as that member or is only `aside` in
  its slot, since a test may find it to be one (`storage.vl:pairsFresh`). Where a test does, by the record, a union or
  what holds the record, it comes as the tested one from there on (`into_places.vl:comesAs`). Such a put is marked `found`:
  a read counts it, and no write is judged by it (`storage.vl:heldIn`), since the value's own puts say what a write
  there reaches. Only the type of a record that the program makes counts (`storage.vl:makesOne`): what a test shows of
  a record has the fields of two types. A record that another member of a union reads a number in as another type is
  logged where it goes there (`fits.vl:isReadApart`). A test by the text has an answer, and past it the field reads as
  the tested type says (`joins.vl:recordIs`), whichever member the value came as. `==` takes such a record as a member
  that the other side has too, if there is one (`unions.vl:waysFrom`). Two records that differ in `readonly` alone are
  read alike in a union, and `unit.vl:castTo` gives one that is taken out its own layout.
- A field that isn't `readonly` keeps the rule of a place that writes, also inside a `readonly` one.
- **Equality and hashes** read a field that the place names as the type that it is there, and the others as they are
  stored. `equals.vl:shownAs` finds the type that the place knows a value at, and `shownIn` logs the value's own layout
  for it, so that the function that compares the two knows every layout it can meet. The parts of maps and sets are read
  at the types of both places (`equals.vl:seenAt`).
- A getter meets a bound's `readonly` field, as it is read alone (`generics.vl:fieldIn`). The body of a function with a
  bound is walked at its own type parameters, and a write of a field that the bound names as `readonly` is refused there,
  whatever calls it. So is a value of the type parameter in a place that may write the field.
- **Bounds.** A type argument meets a bound only where the argument stores each value that the bound lets the body read or
  write as it is. `listed_bounds.vl:staysAs` answers it for every form of a bound, also of a value with a list that
  nothing tells the type of yet: what is known of it is asked at once. A bound that names its own type parameter
  (`{ kids: T[] }`) is asked again of what stands there (`generics.vl:fitsBound`), and a write there that
  the argument can't take is refused in the body. Functions in the argument have [their own page](bounds.md).

## Gaps

- Refused: a number in a field that is read as a union with two number types that take it.
- A new record in a `const` is built for a parameter that takes it, and not for a bound: `const s = { n: 5 }` doesn't
  meet `{ n: i32 | null }`. Neither does `{ c: [], a: 1 }` meet a bound that lists `{ c: f64[], a: f64 }`.
- A new record inside another keeps the numbers that it is written with where the bound names its own type parameter:
  `{ kids: [{ kids: [], n: 1 }], n: 1 }` doesn't meet `{ kids: T[], n: f64 }`, and `1.0` does. Nor does it where the call's
  place names the type; `f<Tree>(…)` does.
- A bound that names its own type parameter takes long for a stored record of a recursive union with 80 or more members.
- A write that a bound rules out is not refused in a function declared inside a generic one, through a helper whose
  parameter has no type or through a generic one whose own bound may write, nor after `is` or `as!` to a type that writes
  the field (`if x is { n: i32 } { x.n = 4 }`).
- A number stored beside other types is not converted: `{ n: i32 | null }` doesn't meet `{ readonly n: f64 | null }`, nor
  `{ xs: i32[] | null }` the type `{ readonly xs: readonly f64[] | null }`.
- Not built: a read of a field that two records of a union have as numbers of two types, where the program puts a
  record that fits both in a place for the two, or in one for each alone. A record with the fields of one of them is
  taken, and so are a read after a test, one of its text, unless one is an `f32`, and one that a cast makes an `f64`.
  Only a read written right in the print, the hole or the cast counts for that, and none of a record of a `new` type,
  whose code asks for the name. Of two `new` types a check may pass what the build refuses, where a holder typed by
  the union (a field, a list, a set, a map, a rest parameter) has a record that fits both, since only a layout says
  that the code can't tell the name.
- The message for a record that fits two members may name a type that a test made of one of them.
- After a test for one of two such records, a test for the other is false for a record that fits both.
- Not built: a test between records that read a field as numbers of two types, unless their other fields tell them
  apart, and so a read of that field in a union of the two.
- A test for an `i32[]` of a value known only as a `readonly f64[]` holds for a list that is seen as one, and its elements
  are still read as `f64`.
- Refused, though nothing is written, where a test finds a record whose list is `readonly`: `const l = u.l`; a function
  without a type or with a parameter of type `T` (`self: T`), or a record for a generic one (`put({ v: u.l })` for
  `{ v: readonly T[] }`), that gets `u.l`; `match u.l`; `(u.l ?? []).length`, `u?.l ?? []`, and the same with an `if`; `z = u.l` as a value;
  and a loop, an index or a method that takes lists out of a list of lists. The list as `readonly` in the tested type works.
- Refused, though the list is one to write: a write past a test to one that came by way of a place of type
  `{ readonly l: readonly i32[] }`, if the program makes a record of that type.
- Refused: a write to a field of an inner record (`{ n: i32 }`), or past a test to a list in it, where other code finds by a test
  one whose own type has that as `readonly`, and keeps, loops over or hands on the record (`const q = u.p`), or does so with a
  list or a map of such records.
  A number, a text or a truth read straight out of an element of a list (`u.p.ls[0].n`) is no such use, nor is `has`; an
  element of a map, and one that is compared, is.
- Not built: a read past a test of a list or a map of numbers as one of another number type beside `null` or another type
  (`u.p[0]` of an `i32[]` in `{ readonly p: readonly (f64 | null)[] }`), or of a map by keys of another number type. Such a
  read stops the build or the program; `length` works.
- `match` on a `readonly` field read as a union, of a record that stores one member, says that it is no union; `is` works.
- A getter meets a bound's `readonly` field, but a test for a record with that field doesn't take the getter as one.

## How it is checked

`tests/vl/core/linked/readonly_fields.vl` reads, writes, compares and hashes such fields for each pair of stored and
named type, and as bounds.
