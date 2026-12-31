# Values of several types (`core-unions`)

[Architecture](../README.md) › [`core`](README.md) › `core-unions`

**Status:** partial. A union is a value of the core: it is made, stored, joined, tested by `is`,
`match` and `==`, read, cast from and written into a string.

**Invariant.** What a value of several types is, is asked in one way by every construct: the types answer
what they can (`joins.vl:split`), and one look at the value answers the rest (`looks.vl:lookOf`).

## Interface

| Asks | Of | Read by |
|---|---|---|
| what a test leaves of a type on either side | `compiler/core/joins.vl:split` | `is`, `match`, `==`, `??` and the facts of `nulls.vl` |
| what a part of a nominal type is for a test that doesn't name it | `compiler/core/joins.vl:passedPart` | a read past the test (`shownPart`), the meeting of two records (`meetNamed`) |
| what to look at in the value | `compiler/core/looks.vl:lookOf`, by what each arm of a box may hold, asked once a type (`compiler/core/looks.vl:boxedAt`) | `unit.vl`, which has `boxes.vl` write it |
| whether a test can be written at all | `compiler/core/tests.vl:mayPass` | `is` and `match` |
| how a value is held at another type | `compiler/core/unions.vl:restored` | every delivery and every read at what a test showed |
| the member a number written out goes to | `compiler/core/unions.vl:landsAs`; beside `==` `tests.vl:landsOn`, which asks it before a `new` type is opened | deliveries; `toldBy` and `pair` for what `==` gives, `equalTells` for what it shows |
| which records of a union a new one may be | `compiler/core/deliver.vl:contenders`, `tornBetween` where several are left; for a value made elsewhere, which is of no nominal type, `usualIn` | `landRecord`, `isBetween` for values that meet (after `records.vl:onlyOne`), the message of `values.vl:tornAt` |
| whether two members are one type when the program runs | `compiler/core/joins.vl:twinsIn` | written unions, `values.vl:twinsMeet` for values |
| whether a write can undo what a test found | `compiler/core/looked.vl:looksOf`, and `leaves` for one write | the facts of `is` and `match`, `writes.vl:brokenTrusts` |
| whether a length or a hash tells one of a few fixed texts | `compiler/core/text_keys.vl:needsMore`, `isApart` | `textKeys` for the tests of a variable, `boxes.vl:areTold` for any other |
| the members of a parameter's union that say its type parameters | `compiler/core/bind.vl:closest` | `addIn`, `generics.vl:goesNear` |
| the types that numbers meet at, and how a radix constant beside them is read | `compiler/core/joints.vl`, at a place of one number type `exprs.vl:chosen` | choices, `match` and new lists |
| how a union reads a radix constant ([T2.3a](../../spec/types.md#t2-3a)) | `compiler/core/unions.vl:readFor` | `landsAs`, `literalInto`, `tests.vl:readBeside`, `matches.vl:numberFor`, `joints.vl:readAt` |

## How it works

**How a member is told.** Where storage tells the members of a type apart, a value says by its heap type which one it is
(`compiler/core/boxes.vl`). A record or a text is stored as itself, on the type it has everywhere. Any other member is in a
box whose heap type is that member's own, named by the content of its layout (`unit.vl:memberKey`) and not by its place in a
union. So a value goes from a union to a wider one as it is, two modules agree without asking each other, and a test is one
compare of types. The boxes of lists, maps and functions extend one type, at which code reads a member that may be on
several. A record that only function types tell from another member is in such a box too, one for each
([functions](functions.md)), and a record beside them that fields tell is in none, though it may be laid out as one of those
is (`unions.vl:take`). A union whose members storage does not tell apart, as `{ k: "a" } | { k: "b" }`, is stored as one of
them is, with no box, and a union of texts is a text.

**Its text.** A string's hole asks for the `toString` of the value's own type (`overloads.vl:rendererOf`), and a type
is that one by its declared name. A union of records keeps its name in a place, where each member may be a record
of more fields (`types.vl:heldBy`). One without a name takes the `toString` of a union with its members, if one has, and a name for another declared type takes that one's.

**From one type to another.** `unions.vl:restored` writes every step between two stored forms: into a box, out of one, or
from one member's form to another's. A place written at several types holds what the type says, with the layouts that its
slots were given. A record is no step from one union to another (`unions.vl:isKeptAsIs`). A record that fits several members
stored alike goes to the one that each function in it picks by itself (`unions.vl:closest`,
[T3.1](../../spec/types.md#t3-1)). A test accepts each of those layouts as the member (`boxes.vl:heapsAt`), and a list read
through a `readonly` view is in the box of its own layout.

**A test.** `split(ts, t, target)` gives what is left of `t` where a test for `target` holds and where it does not, and each
member is on one side at least: a record whose place gives its functions another type than `target` is on the second,
whatever its own functions fit. A value that an earlier test showed more of stays on the first side of a test for the type it
had before. Where one side is empty the test has its answer. Otherwise `lookOf` says what to look at: the heap type, the
slot's layout, a literal, a field, each element of a list, or each entry of a map. `is` on a record that fits several members
holds for each ([N2.2](../../spec/narrowing.md#n2-2)). Records that are laid out alike and told apart only by the functions
in them are asked as one type, whose parts have the types of all of them (`looks.vl:together`): each part is then told by its
function's number. In a numbered arm the functions are of that member's types, so its type answers. A test is refused by name
where a function of the program would pass and the type of its place says no (`looks.vl:passesPast`). A record that came with
more fields than its member has may be laid out as another member is, and `Layouts.owns` says which types the program lays
out so. A test that no value of the declared type passes is false, with a warning ([findings](findings.md)). It is refused
where that rests on how a wider place stores a number, a record or a map, and where the tested record has a field that no
member declares. Where no type is written for a variable, a test for a record goes by the type that its values give it
(`tests.vl:givenAt`, for a part by its variable's, `wholeIn`), whatever tests show (`Binding.whole`). Where the type comes from a caller, also one of a function
around, the arm is skipped. A list that nothing gave an element type yet passes each test for a list. In a loose program
([core](README.md)) one of some fixed texts is told by its length if no other has it, else by its hash, which a string keeps
(`boxes.vl:areTold`). The tests of a variable read the hash once, before the first of them, where one statement sets it, or
none sets a parameter (`text_keys.vl:textKeys`). Any other test, as of a field, reads it itself. Where a text that is asked
for shares its hash with another, each test reads the length, and the few units where texts of that length differ.

**Lists and maps of several types.** Several types of list in one value are read, counted and walked at each
type in turn where a box tells them apart, and as one `readonly` list of all their elements' types where storage
does not (`lists.vl:asOne`). A string beside them gives its bytes to an index and its code points to a loop
(`lists.vl:isMixed`, `stmts.vl:eitherAt`). `maps.vl:isMaps` does the same for a walk over several types of map,
or of set, and `maps.vl:severalMethod` for their methods, which take one key type. A write goes into each of
the types ([containers](containers.md), "Writes").

A generic function whose parameter is a list, map or set of a type parameter is called for each member in an arm of its own
(`calls.vl:runEach`, `unions.vl:byContainer`, [T9.9](../../spec/functions.md#t9-9)), with the arguments made once, before
the arms. The call is walked once for each arm, and `walks.vl:inCopy` keeps what each walk learns apart. A second such
argument is told inside each arm; a third is refused, and so are members that storage does not tell apart.

**`match`.** The arms are tested in order, each on what the arms before it left (`matches.vl:askArm`), so the last arm of a
full `match` has no test, also where it lists several patterns. A pattern that is a name is a type or a constant. A value of
one type that is no whole number, string or `boolean`, with no union inside, has no patterns (`matches.vl:hasPatterns`), but
for one whose type a call gave. A test for `true` or `false` leaves the other of the two (`joins.vl:split`), so a `match` with
both is full, and a record's `true` or `false` field tells its member of a union (`nulls.vl:tellsByTruth`).

**What a test shows.** A variable is known as `split`'s answer in the arm the test guards, by the facts that a test against
`null` uses ([nulls](nulls.md)). A record known by a test as a type whose fields its place lacks is read at that type, or,
where it may be several, by the fields that each is known to have (`unions.vl:viewOf`). A container keeps its own type
beside what the test showed (`types.vl:provedAs`), and a `readonly` one stays so. Such a read asks nothing again: a record
is stored as itself in every union, so it is the same reference at the new type (`unions.vl:isSameIn`). A part of a nominal
type that passed as what it is made of reads as that (`joins.vl:passedPart`), unless the test is for a literal, and past the
test as before it (`joins.vl:pastTest`, `paths.vl:pastFact`), but for a guard whose other arm leaves. A tested record goes
to a place of the type the test found where its own type takes no more in the fields both name; else it is only read there,
since who holds it by its own type may write to it (`deliver.vl:agrees`). What a test found in its fields or elements ends
at a call and at a write to an element, or to a field of that name whose value does not pass the test there
(`looked.vl:leaves`), whatever object the write went to; which member of its own type the value is stays known
(`nulls.vl:standing`). A field that the value's own type doesn't name is one no write there is seen to reach, so a write of
another type to such a field of any record that comes there is refused (`storage.vl:testedAs`, `brokenBy`). Where a record
of one type fails a test by one field alone, that field is known to have none of what the test asked for there
(`nulls.vl:onlyField`). A test that asks to write a [`readonly`](readonly.md) field can fail by what the field stores, and
says nothing of any field then.

**A test with a nominal type inside** is answered by the types (`fits.vl:unionTest`): a part of a nominal type passes as
what it is made of, and nothing else passes as a nominal type ([T10.2](../../spec/functions.md#t10-2)) but one with
[undecided arguments](tested-empty.md). Nothing in a value says a nominal type, so the program looks at the types
without them (`shapes.vl:nameless`). The same walk also says where such a look takes a value that the types rule out
(`fits.vl:namesTest`, `BY_NAME`). It is asked of each type of value that the program puts in a slot of a tested type or
of a union with one, also of a record with fields that the slot doesn't name. Where all those stored alike pass, or none
does, the types answer, and where a look would mistake one the test is refused (`looks.vl:namesSay`).

**A nominal type over several types**, as `new (i32 | string)`, is stored as each of them is, at any depth, and
`types.vl:opened` lists them for every step that reads, fills or compares one. A test for one of them splits it into them
(`joins.vl:openedFor`), and `Split.at` says the type that the program then looks at, which `testOf` takes. A new list,
record or function at a place of it is made as one of them (`exprs.vl:madeInside`). A test for a literal looks at what a
nominal type over one type is made of, and the value stays of the nominal type.

**Values that meet.** The arms of a choice, the returns of a function and the elements of a new list join in one order: typed
values, then new lists and records, then constants. A constant takes the type that the typed ones give it, and a radix constant
beside an `i64`, a float or several number types is the number it spells (`joints.vl:asSpelled`,
[T3.6](../../spec/types.md#t3-6)). A number whose type widens to another arm's takes that one, unless an arm is a union of both
(`joins.vl:joinSet`). Two new records of the same fields that no literal tells apart are one record of their fields' joins. A
record that exists keeps its type, so beside one that doesn't go to that type it makes a union (`exprs.vl:severalOf`,
[T4.10](../../spec/records.md#t4-10)). A new record goes to its place as the place's type, and to a union as the member whose
fields and literals are the only ones to take it, or the only one of those with all of its fields, or with those alone
(`records.vl:onlyOne`). One that would mix the fields of several members there goes to the first that has all of its own, and
one that the union as a whole doesn't take goes to a member only where exactly one takes it (`made.vl:madeAt`). One that is a
member and not another only by a field that it leaves out, or whose fields go to no one member, is refused
(`deliver.vl:isTorn`). `joints.vl:armValue` reads each radix constant of a join as the union reads it alone
(`unions.vl:readFor`) before anything meets it, and gives one of more than 32 bits the type of its member there. At a number
type, `exprs.vl:chosen` does. A list in a spread has its place's type. A constant goes to a union with several nominal members
that take it as the one made of its own type, else by `deliver.vl:landNew`.

A choice between string literals is a `string` that remembers which ones it is, as is a `const` of it, and goes to a
place of those. Beside a value of a type that has them all, it takes that type (`exprs.vl:wordsOf`, `Value.words`). The
result of a function with no written one remembers in the same way what its returns give (`Instance.words`). A `let`
of a union of literals takes another one stored in it from the next round on (`exprs.vl:addsWord`), up to `WAYS`.

A choice inside another is made first; the arms of a `match` all meet at once. A choice of nothing but constants, texts
and nulls goes to its place arm by arm, however deep it is, and says nothing to the numbers beside it
(`exprs.vl:choice`, `joints.vl:goesByArm`). Only one of unlike numbers, inside another choice, goes to a place with
literals as the one number that it is alone (`joints.vl:goesAsOne`). Arms with code leave the way taken in one variable
for the whole chain (`one_choice.vl`), and the use decides the type; an arm that is a chain or unknown shift adds one.

**Operators.** An operator on a value of several number types works at each of them in an arm of its own, and gives a value
of any type that an arm gives (`unions.vl:byNumber`, [E3.3](../../spec/expressions.md#e3-3)). It is refused where two members
don't mix. Constants, typed values and members ask `joins.vl:works` which operator works at which number type. A whole number
that no `i64` holds works at the float that it goes to in the other operand's type (`landsAs`).

**Loops as values.** `loop_values.vl:loopValue` makes one variable for what each `break` gives: of its place's type, held
(`types.vl:heldAt`) where one may have more fields (`holdsMore`), or of what they are together. One that gives nothing yet
is left out. A loop that can end by itself, or by a bare `break`, adds null, and a labelled block its last expression.

**A `new` type beside its base** ([T10.2](../../spec/functions.md#t10-2)). The two are the same at run time, so a union
of both is refused, at any depth of lists, sets, maps, records and what functions take and give. A declaration and a
value ask the same (`joins.vl:twinsIn`; for a value `values.vl:twinsMeet`), so what a declared type has may always meet.
`Types.apart` keeps each type that has none. A `new` type made of several types is each of them there, and one made of a
literal is of the literal's type (`alike.vl:sharesPastName`): `N | string` is refused where `N` is `new (i32 | string)`,
and so is `N[] | string[]`. Two types share a value where each of their parts does, and two functions where their
signatures are the same without names (`shares`, by `table.vl:solve`, so types that hold each other are judged by what
they hold in the end), and the union is refused where such a `new` type is on the way to one (`hasName`).

- Values that meet: the one function that says what type two values have together asks (`exprs.vl:armType`, which is
  `Run.meet`): list elements, a function's results and what leaves a loop go through it. A choice asks once its arms
  have their place's type.
- A part read from one of several records, lists or maps, and what a method gives for each of them. `exprs.vl:expr` asks
  of every such expression, but not of one that the expression around it only reads a part of: `v.ids.length` is
  right where `v.ids` is an `Id[]` or a `string[]`, and so is a test for null, `v.id == null`. Any other comparison and
  a `match` read the whole, so `v.ids == v.ids` is refused, and so is a function's `self` (`calls.vl:callTo`). An
  operator between them reads the whole too, as in `v.p!.n`. What a loop or a method takes out with no expression of its
  own is asked where it is taken (`lists.vl:checkedAt`, `stmts.vl:eitherAt` and its loop over a map, `unions.vl:ofWays`).

What a list, map or record that the function may write holds is of one type, so what the call writes out beside it goes to
that type where its literals do, a choice being each of its own (`bind.vl:Met.fixed`, `Met.exact`): `ks.includes(1)` for a
`(1 | 2)[]` asks for a `1 | 2`, as does `ks.includes(if c { 1 } else { 2 })`, and `ks.includes(3)` is an error. The call's
result, callbacks and other arguments then have it too. A value with a name or a call in it keeps its say, as does a choice
between lists or records: `xs.includes(v)` for an `AB[]` and an `A` with fewer fields reads the list as an `A[]`. What is
written out is made by its literals (`lists.vl:partExact`). A literal written for `T` comes last and adds nothing to literal
types that a container holds if the result has no `T` (T9.6a), which `calls.vl:unseenAt` asks of an unwritten one.

A generic is refused at the call that makes the union, also where that is the type of a type parameter
(`generics.vl:boundBy`). A constant written out beside a `new` type is of that type (`exprs.vl:takesConstant`), so `[m,
4]` is an `M[]`. One with a name is of its literal type there (`besideNamed`), and a decimal with a name, which has no
literal type, is of its base. The same holds inside new records and lists: the results `{ ok: true, id }` and `{ ok:
false, id: "" }` have an `Id` each. `made.vl:eitherType` gives a literal's part the `new` type beside it whoever wrote it,
and `meetsNew` refuses that for each part that `Made.parts` says comes from elsewhere: a name, a variable, a call, or a
choice or a shift that has one of these in it. A sum of constants (`four + 1`) is written out, and `four` is not
(`values.vl:isWritten`). Code that makes a constant of another one has to say whether a name was in it
(`values.vl:constant`). Whatever makes a type of two new values, or makes one at the type of a place, asks both.

**Type parameters.** A union with a type parameter is one of its own in each instance. In a call, a member without one
takes what it can, and the rest binds the parameter (`bind.vl:addIn`). A value that may pass the test for a narrower
member at some type binds it there (`closest`). At the types bound, its type has to pass the test for one of those
(`goesNear`), so none goes to a wider one; a choice of `{ v }` and `{ v, t }` has the type `{ v }`. None stands for a
function's `void` (`typesFrom`, `usedAt`). For `T | T[]`, a list is a `T` unless another argument decides `T`.

**Equality.** Two values are equal where a member of each has the value (`tests.vl:pair`). Numbers of two types are
never equal, and lists of them only where both are empty. A number written out is of the one member that it would be put
in as, so `==` and `is` agree where no member is a `new` type ([T3.4](../../spec/types.md#t3-4)). A list or a record
written out is made at the member that it would be at as the value of a place of the other side's type: of several
records that have the same types for its fields, the one with just those. Where the types leave several
(`beside.vl:severalAt`), the compare is not built. A variable in it keeps its type, so an `i32` one beside an `i64` is
refused as two such numbers are. A `new` type's value is compared as what the type is made of: `M | null` with `i32 |
null`, or with a constant that has a name (`tests.vl:asBase`). Two declared types that share no value but for that are
refused, as `M` with `i32` or with another `new` type. Two records in unions count as sharing a value whatever their
fields are, but for two that only a `new` type in a part keeps apart: those are refused unless both sides may be null.

## Prevents by construction

- A radix constant read by its neighbours in a join at a union (`joints.vl:readAt`) or a number type (`exprs.vl:chosen`).
- A new record that is one member by the order they are written in, or in a join and not in a place: both refuse by `contenders`.
- A `==` that gives an answer for one member and shows another: both take `tests.vl:landsOn`.
- A mistyped literal that widens the literal types in a list beside it, in a call whose written result has no `T`.
- A value of the base that gets a `new` type inside a new record or list: `meetsNew` asks `Made.parts` where two get a type.
- A union that a meeting or a read makes of a `new` type and its base: `expr`, `armType`, `boundBy`, `asTyped` ask for it.
- A test of a fixed text that walks the text again: it compares a length or the string's hash, unless two of the texts share it.
- A test that says yes where a read of the same value goes to another member: `split` gives both.
- A nominal type that a test finds by the types and not when the program looks, or the reverse: both ask `Split`.
- A part of a nominal type read as `never` past a test at its base: the read and the meeting of records ask
  `joins.vl:passedPart`. A record of the base counted by a test for the type: `joins.vl:passesByBase`. A record that no type
  of a place could name beside one of the base: `joins.vl:keptBeside` keeps it as that where it takes its own, else as its
  own by its bases. One read as its base past a test that guards nothing: `pastTest`.
- Two unions with different numbers for one member: the number comes from the layout alone.
- A value that differs from itself under its type's name: `==`, keys and hashes compare by what a nominal type is made of.
- An answer of `==` that rests on whether a test looked at a side before: both sides are asked by the types that their
  nominal types are made of (`tests.vl:equalSeveral`). Which types mix is asked by the nominal type that each value
  still is of, and where those share nothing, by the types of their places (`exprs.vl:namesApart`, E3.1a). What a test
  leaves of one is also of its member's type, and is compared with that. Where tests alone keep two sides apart, and the types of their places share a value, the answer is a constant with a warning (`exprs.vl:areShownApart`). It is asked after a value written out was made for the other side. A number beside a union takes its member only later, so numbers of two types never count as apart there.
- A test that takes a value for one of a nominal type that it has not: the walk that answers by the types also says where
  a look can't (`fits.vl:namesTest`).
- A variable for each link of a chain of numbers: one has the way taken, and `values.vl:pickOperand` alone reads it.

## How it is checked

`tests/vl/core/linked/unions.vl` and `linked/members.vl` compile programs and compare what they print, or their refusal.
The corpus oracle (`tests/vl-oracle/`) compares every program of `tests/cases/` with its recorded output.

## Casts

`casts.vl` converts between numbers, and `picks.vl` picks a value for what it is: `casts.vl:castOf` sends a cast there
unless its operand is one number type, or a union of numbers that all fit the target. A literal type counts as its
number type. A pick asks what `is` asks, by `split` and `tests.vl:testOf`, so the two can't differ. What a miss does is
the suffix's (E8.2): `as!` stops, `as?` gives null, and `as` has `stmts.vl:missed` return the value as what is left of
its type, or null where the text gives it no union, whatever a call gives a type parameter ([bounds](lent.md)).

A cast that names no member is refused where the type of its operand is written. In a call of a function whose
parameter took its type from the call, it is a miss.

What a test or a cast shows of a record, a list or a map is for reading it alone (N1.2, E8.6). A cast makes no copy: it
gives the object it was given, and a place of the cast's type refuses it with the code of a copy (`words.vl:ofUnnamed`),
as deep as the types differ. A loop or a `map` over a cast rests on what the program writes (`nulls.vl:restsOnWrites`):
where a turn may write another kind of element, the program is refused by name. A place with no type of its own takes the
type that the value was declared with, or that of the member which the test's type is within (`values.vl:asDeclared`,
`unions.vl:atArm`), and a place that asks for the narrower type is refused with the copy to write (`words.vl:ofShown`).

The value after `??` joins the one before it as the arms of an `if` do, so `xs ?? [1]` for a `boolean[]` is a
`boolean[] | i32[]`. A lambda and a list of nothing but nulls there say too little to have a type of their own, and
take the type before them (`exprs.vl:takesType`).

`Value.room` says how many bits hold a whole number by what wrote it (`& 0xFF`, `>>> 24`, `% 200` of one of
those, a choice of them). A cast to a type with that room converts and can't miss.

## Gaps

- A radix constant is read with no place in a record at a union of records, in `[x] == [0xFF]`, left of a `??` and for a
  type parameter; an `f32` reads one with a float literal, and one literal type none ([rows](../../internals/core-open-work.md)).
- A mistyped literal beside literal types is taken where a result that isn't written could hold it, as the index of a `(1 |
  2)[]`, or gives a function made there; beside an argument still open, as `[]`; and beside a list of a union type
  (`calls.vl:unseenAt`).
- A choice with `null` in an arm, a chain of `??`, and a loop with many `break`s of numbers keep variables for each link.
- A choice between a number and null, or beside a function in a new record, keeps its say in a type parameter, as nothing
  says its literals any more: `put(xs, if c { 1 } else { null })` is refused for a `(1 | 2 | null)[]`, and `put(xs, 1)`
  isn't. Nor does a choice of literals go to a list of a `new` type's union, as `(M | null)[]`.
- A record written out whose part is typed as the base of a `new` type is compared as that base where the other side is a
  union: `v == { id: q }` for `v: { id: M } | null` and `q: i64` is true for equal numbers, and refused without the null.
- The arms of a choice, results and elements keep the numbers that they are written with: `f() ?? [1]` for `f(): u8[] |
  null` is an `i32[] | u8[]`, since only a written type makes a list of small integers. With an `i64` beside it, `(g() ?? {
  a: 3, b: [1] }) == { a: 2, b: [1] }` for `g(): { a: i64, b: u8[] } | null` is refused: the last goes to either.
- A record or list with a name in one that is written out beside `==`, as `x` in `[v] == [x]`, is made at the other side's
  type, so its numbers get that type. `v == x` is refused there.
- A test is refused where only a nominal type inside a record, a list or a map decides it for some value that the program
  makes, also where one member of what is asked takes it and another looks alike, and for a field with a nominal type that a
  part's place does not name. One such value counts in every slot of the same type: a `User` and an `Order` pushed to one `{
  name: string }[]` have a test of `User | { name: string }` for `User` refused.
- A record with more fields than the `new` type it was cast to is told from another `new` type at the top of a union, or the
  test is refused. As a part of a value it passes as each type that it has the fields of.
- `let s = "a"` is a `string`, and so is a `let` with no first value whose stores are literals, so neither goes to a place
  of those literals. Nor does a record or a list with a call's literal in it.
- A constant in a choice inside another choice or a list has a type before it meets a `new` type, so `if a { m } else if b {
  null } else { 3 }` is refused unless a type is written.
- A `new` type over one type counts only where all else in the two members is the same. With `M` as `new i32`, `(M |
  string)[] | i32[]` is accepted, and so are `{ a: M | string } | { a: i32 }`, `{ a: M, b: 4 } | { a: i32, b: i32 }` and the
  like for maps. A value whose parts are all `M` passes the test for each of the two, so the first arm of a `match` takes
  it. `alike.vl:isSeveral` leaves such a type out, and one that says yes to every `new` type refuses these unions.
- A union may hold a `new` type beside a literal of its base, `M | 4`, whether it is written or values that meet make it,
  and `is M` is then true for the literal, and `== 4` is false. So it is in a part: `{ k: M } | { k: 4 }`. The same holds
  for an `i32` that a test showed to be `4`, but a new variable, field or element that begins as either is refused (`asTyped`).
- A constant in a record that leaves a loop or a labelled block before the value of the `new` type is of its base there, so
  `break { v: 4 }` and then `break { v: m }` is refused.
- A new record that met null or a record of other fields has a type, so a constant in it is refused beside a `new` type: the
  results `null`, `{ v: 4 }` and `{ v: m }`.
- A list or a record written out with both a value of a `new` type over an `i64` or a float and an `i32` variable or a
  constant that has a name, as `[l, three]`, is made at no type that it is compared with, and refused.
- A field that all records of a nominal type over several records have is read only past a test, and a literal of a nominal
  record type that holds itself is not compared with one (`xs[0] == { a: 5, next: null }`).
- `match` takes no literal pattern for a `new boolean` or a `new f64`, nor beside other members
  ([S7.4](../../spec/statements.md#s7-4)).
- A nominal type made of another nominal type that has several is opened to the end: `else` of `b is string` for a `new (N |
  string)` has the types of `N`, and doesn't go to a place of `N`. A test for a literal that goes to a `new` type of
  several types does so to that type, and reading a union of two such types after it stops the compiler (N2.3 in core-open-work.md).
- A list or a record that is written out goes to no nominal type of several beside a value of it in a new list or among
  several results. In a choice or a loop it does.
- A list or a record that is written out is not compared with a `new (i32[] | null)` or the like.
- Past tests that leave each side one type, `newtypes.vl:atBase` refuses by what is left, also where the places share a
  type: `x == y` where a test left the `N` of `x: N | string`, and `y` is a `string`. So is a literal that only a member ruled out by a test takes, as `x == 3` for `x: i64 | string` past `x is i64`.
- A text or boolean that is computed or held by a `let`, as `"a" + ""` or a choice of two texts, is not compared with a
  nominal type over several, and `includes` takes no record written out for a list of one.
- A list written out is not equal to itself put in a list of a `new` record type that widens a field of it, as `[{ id: 3 }]`
  in an `NB[]` where `NB` is `new { id: i64 }`. So it is in a field. A record written out in a field of a `new` type, as `{
  f: { id: 3 } }` in an `{ f: NB }`, is refused.
- Numbers of two types are refused as the elements of two lists, also where one type is nominal and beside null, and not
  beside another member: a `(M | string)[]` with `M` over an `i64` is compared with an `(i32 | string)[]`.
- A record variable that holds a list, compared with a union where a member has a list of a `new` over an `i64`, is not built.
- `includes` and `indexOf` of a list of a union, and `==` in a generic function, take a literal by its own type, and a
  variable that a place gave one of two records that fit keeps that place's choice, so each may differ from `==`.
- A value that fits two members, one of which is wider or has fewer fields, is compared as the one whose box it has. So `{
  x: 3, y: 3 }` put in a `{ x: i64 | null } | { x: i64, y: i64 }` is equal to another made there, and not to a literal
  beside it or to an `{ x: i64, y: i64 }`.
- A choice or a sum of texts, as `if c { "a" } else { "b" }`, in a record beside a `new` type is refused. One of numbers runs.
- Values meet two at a time: results `"a"`, `"b"`, then `id` are refused, and run with `id` first. A list takes constants last.
- A choice whose value nothing takes is refused like any other, as in a lambda for `(i32) => void`.
- A union of which one member is a union with its own `toString` is refused in a string. So is one written without
  a name that has the members of two declared unions that each have a `toString`.
- A test of a record, list or map that differs from the value's type only in what its functions take is false, and refused
  where the program puts one there whose own functions pass (`looks.vl:holdsNearly`).
- A test for a list is refused where the value may be a `readonly` list of such elements, in the same box (`tests.vl:tellsViews`).
- A cast to `f32` or `f64` is refused where its operand is a choice that holds a radix constant's bits in an `i64`
  (`joints.vl:holdsBits`). Where an `i32` holds them, the next round makes the choice an `i64` (`casts.vl:castOf`).
- An arm that earlier ones cover, or one after `_`, never runs and gives no warning ([S7.7](../../spec/statements.md#s7-7)).
- An entry of several types of map is written where each takes it (`maps.vl:putEach`), but not as a value.
- A list that nothing is put in goes to no place of another list type. In a new record at a union an empty container picks
  a member by itself. So does a lambda that gives a new record, and a new record with a field that no member has.
- The records of a new list join first: `[{ n: 1, a: 2 }, { n: 1 }]` is refused at a union of lists that only `a` tells apart.
- `split` does not ask `fits.vl:inPlace`, so a test of a list of functions can pass where the delivery is refused.
- Lambdas that meet, one with what a test left of a nominal type and one with a computed number: `[() => n, () => n + 1]`.
- A part of a nominal type is its base in the arm of a test at the base and after such a guard, so it is refused where its
  own type is asked for. A guard in both arms of an `if` that test other fields too is forgotten past it.
