# Lessons: unions, `new` types, records and containers

Read before changing `is`, `match`, how a value picks a member, `new` types, `readonly` fields, or slots that hold several containers. Pages: [`unions.md`](../../architecture/core/unions.md), [`union-compares.md`](../../architecture/core/union-compares.md), [`readonly.md`](../../architecture/core/readonly.md), [`containers.md`](../../architecture/core/containers.md), [`tested-empty.md`](../../architecture/core/tested-empty.md).

## Who decides

| Question | Ask |
|---|---|
| does X fit Y | `deliver` (`how == "asIs"`), which does not mean "stored that way" |
| is it stored that way | `listed_bounds.vl:staysAs` |
| which member a number goes to | `unions.vl:landsAs` |
| which member a new record takes | `deliver.vl:contenders`, with `isTorn` |
| the parts of a type | `types.vl:openedType`, never the `new` type itself |
| the kind of a container under a `new` type | `fits.vl:madeKind`, and `baseOf` in walks |
| a literal beside a `new` type | `fits.vl:isLiteralMember`, `literalsOf` |
| a part past a test | `joins.vl:passedPart`; whether it has its name again, `namedAgain` |
| what a second test asks | `joins.vl:askedPart`, `inParts` |
| the type behind a slot | `slotType`, before `isNew` or a compare of types |

A second decider beside one of these is what reviews block, and what gives wrong answers later.

## Rules about values that meet

- They cover every maker of a type: `armType`, `choice`, `boundBy`, a function's `self` (`callTo`), reads of a part, `asTyped`, and function types.
- Compare union members pairwise, never each with the first (`records.vl:memberAsked`). Two members hide the fault.
- A relation that looks at number members also looks into lists, maps and sets beside them (`fits.vl:isOtherNumber`).
- Where a value can't tell which type it has, refuse (`tests.vl:untold`). Answering case by case fails.
- A walk over types needs a stop for types that hold themselves, and one map for the whole walk, not the path so far: five types with five links each never finish otherwise.
- "Every member goes there" is true of a part that nothing writes. Ask for what must be there.
- A preference for one member does not belong in `made.vl:madeAt`, which delivers variables too.
- Anything that rebuilds a union with `unionOf` loses its name. `shapes.vl:namesKey` is the one producer that tells types apart whose argument no member shows.
- `overloads.vl:admits` asks about a bare type parameter first.

## `new` types

- A comparison opens both sides. `== null` has a path of its own (`choices.vl:isNothing`), and `??` and narrowing are in `nulls.vl`, so a repair in `equal` alone misses them. A repair in `isTest` alone leaves `match` and casts wrong.
- Whether two types share a value (`alike.vl`) does not depend on type names.
- Past a test at its base a part reads as the base in that arm, and has its name again where paths meet. Keeping the name during the arm, hiding it, or converting a record at every read all fail.
- `ts.met` is shared by the whole program: only what no `new` type made may stand there.
- `N<nothing>`, whose argument a call left open, passes a test for `N<X>` where `fits.vl:isUndecidedOf` says so, and the arm takes its type from `joins.vl:filledAs`. A yes without a type in the arm gives dropped calls. In a question inside `solve`, ask parts by `testPart`, never by `tests`.
- `shapes.vl:rewrite` leaves a generic `new` type with changed arguments without a base (`baseOf` gives -1).
- Guard the cost with `ts.brands.length > 0`, then `holdsName` of the type.

## Records, choices and containers

- `Made.parts` is a tree with a part per arm and per element. An arm's constant must not count for the others.
- A stored record does not say which member it came as. T4.9 needs the arms numbered, as for records that only functions tell apart; letting the stored record decide changes the spec.
- A function may be the tested type by its number, unless that type is itself a member of the union (`fits.vl:testsIn`).
- A container in a slot of a union is logged at the members of its own layout (`storage.vl:pairsFresh`), except where a `new` type is anywhere in the slot. `storage.vl:readAs` tells a slot a layout and is no put.
- A guard of an optimization asks for the thing itself (`hasReads`), not for a sign of it (`usesMap`).
- `lists.vl:intoEach` converts per member, so the value goes into a variable first.
- `build_records.vl:isWider` refuses a small integer field set in a loop. Taking it needs a check in `std:json` first, or 300 reads as 44.
- In a `match` on types, a narrower number fits a wider arm: put `u8` before `i32`, and the small-integer arm before `(infer E)[]`. `1 | 2` fits `u8`.
- `match T` arms take any type that fits, so a union's member lands in the union's arm and can call itself for ever. Send members to a function of their own.
- `refuse` directly in an `if N !is T` branch fires when std is checked alone. Call a function that matches and refuses.

## Field walks

- `x.[f]` in a walk over `M` is accepted where `x` passed `x is M` (`nulls.vl:hasPassed`), at the type of the field in `x`.
- A field written in a walk goes the same way as `e.hp = v` (`walks.vl:walkedPlace`, `records.vl:writeField`), so the rules by name hold.
- Each walked type is code of its own. A walk can't build a record that holds functions anywhere inside.
- `for k, v in m` allocates three times per map; `for k in m` with `m[k]` does not.
