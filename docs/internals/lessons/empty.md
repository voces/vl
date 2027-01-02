# Lessons: empty lists, open parts and results without values

Read before changing what an empty `[]`, `Map()` or `Set()` is, open parts of types, or what an `is` test says of them. Pages: [`empty-lists.md`](../../architecture/core/empty-lists.md), [`tested-empty.md`](../../architecture/core/tested-empty.md).

- An open part is known by its alias name alone. `structure()` and `shapeOf()` strip it, so build types with `fits.vl:asWritten`. Whether a union's part is null asks `shapeOf(ts, ty) == NULL`.
- What decides an open part and what tells it (`tellIn`) both read `opens.vl:toldMembers`. When they disagree, ordinary generic types break: try option, result, list and tree types at written places first.
- After a change to how unions keep open members, test nulls first: `if z != null { z.x }`, `match z { null => …, _ => z.x }`, `let a = id(null)` and then `a = 3`. Code behind a null test is checked at a `T` that has no value (`opens.vl:hasNoValue`).
- A record with a field of no type yet has no value (`shapes.vl:isVacant`). A union's shape leaves it out and its name keeps it. Ask `untyped`, `leftOut` or `allMembers`; don't decide emptiness again. Every place where types meet keeps what one side leaves out (`joins.vl:withLeft`).
- A record in a union is told apart by what `deliver.vl:land` does, not by field names.
- `shapes.vl:hasPart` doesn't look through a type that holds itself; `fits.vl:holdsAny` does.
- **In an arm.** A test that shows an open part decides what a value there is, so no use there may tell the part anything (`opens.vl:rise`), and every value that leaves the arm is of the tested type (`asHere`). A rule that tells looks from uses needs a list for each way to read a value, and misses some.
- What a function made in an arm captures is of the tested type too, also where the part is in a field or in an element, or the variable is the module's (`opens.vl:inArms`). Generate those: a direct read hides the fault.
- What a round learns in code past a test that no value passes stays. So a parameter's part is skipped there from the first round (`opens.vl:hasNoValue`).
- A bound tells an argument only what every type that meets it has alike (`generics.vl:toldByBounds`): a list of records with more fields meets a bound of records, so nothing in such a list is told. Anything more cuts records down to the bound. Later uses don't reach filled copies.
- What a `new` type is stored as decides its tests (`shapes.vl:nameless`). Comparing its declared base misses an argument that is in the names inside it alone. The arm must ask of the same form of the type as the test: a slot holds it as `held` (`slotType`).
- A `new` type in a field of one of two records is stored apart from the tested one until a use tells it, so a place for both needs the two as a union. Random programs need `new` lists, maps and records under `{ a: … } | { b: … }`, with a write in the arm as well as looks.
- `opens.vl:untold` says what stays past an arm. Random programs need unions of an open and a closed record, containers of records, types that hold themselves, two tests in a row, and a field read afterwards.
- **Empty lists beside small integers** (`f() ?? [1]` as a `u8[]`, T3.6). Each numeral can say which types hold it. The hard half is a list that began empty and becomes a `u8[]` by meeting one: later writes are cut to 8 bits without a word. A flag on the walking function, or the list keeping the types of its writes, misses `e.push(e[0] + 299)`. What is left to try: such a list stays open to its writers, and two that meet keep both records.
- State set in one round is undone by the next. A counter that makes everyone forget rises only for lists that several functions know, or nothing settles.
