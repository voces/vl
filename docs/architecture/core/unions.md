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
| what a part of a nominal type is for a test that doesn't name it | `compiler/core/joins.vl:passedPart` | a read past the test (`shownPart`), what stays of it past the test (`pastTest`, `ownAgain`), a second test (`askedOf`), two records that meet (`passedAs`) |
| what a part that a test took at a base is by its name, which a read, a choice, `!`, `??` and a new list or record of it carry | `compiler/core/overlaps.vl`, in `Value.named`, or in `Value.also` where the records differ: `partsBehind` of a field, an element or an entry, `passNames` of what a test, `!` or `??` leaves | deliveries (`nameFor`), `namesMeeting`, new lists and records (`Part.also`), `==` (`byName`, `equalPair` with `hasName`, `clashOf`) |
| what to look at in the value | `compiler/core/looks.vl:lookOf`, by what each arm of a box may hold, asked once a type (`compiler/core/looks.vl:boxedAt`) | `unit.vl`, which has `boxes.vl` write it |
| whether a test can be written at all | `compiler/core/tests.vl:mayPass` | `is` and `match` |
| whether a literal is a member beside a `new` type | `compiler/core/fits.vl:isLiteralMember`, `literalsOf` | `split`, looks, `==`, casts |
| whether a test before left a `new` type in parts | `compiler/core/joins.vl:inParts` | `is`, `match`, casts |
| how a value is held at another type | `compiler/core/unions.vl:restored` | every delivery and every read at what a test showed |
| the member a number written out goes to | `compiler/core/unions.vl:landsAs`; beside `==` `tests.vl:landsOn`, which asks it before a `new` type is opened | deliveries; `toldBy` and `pair` for what `==` gives, `equalTells` for what it shows |
| what an arm of a choice in a new list or record gives: written out, read, or either | `compiler/core/lists.vl:eachOrigin`, in `Part.comes` | `beside.vl:one`, `equality.vl:clashOf` |
| which types `==` has each arm of a choice of new values made at | `compiler/core/into_places.vl:madeInstead`, in `Instance.compared` | `isTold`, by which two arms stay apart (`choices.vl:metNow`) |
| which records of a union a new one may be | `compiler/core/deliver.vl:contenders`, `tornBetween` where several are left; for a value made elsewhere, which is of no nominal type, `usualIn` | `landRecord`, `isBetween` for values that meet (after `records.vl:onlyOne`), the message of `into_places.vl:tornAt` |
| whether two types can hold one value | `compiler/core/tests.vl:haveCommon`, by what a place knows each as | `equalSeveral`, `equality.vl:namesApart`, `areShownApart` |
| whether two members are one type when the program runs | `compiler/core/joins.vl:twinsIn` | written unions, `walk_state.vl:twinsMeet` for values |
| whether a write can undo what a test found | `compiler/core/looked.vl:looksOf`, and `leaves` for one write | the facts of `is` and `match`, `writes.vl:brokenTrusts` |
| whether a length or a hash tells one of a few fixed texts | `compiler/core/text_keys.vl:needsMore`, `isApart` | `textKeys` for the tests of a variable, `boxes.vl:areTold` for any other |
| the members of a parameter's union that may say its type parameters | `compiler/core/bind.vl:closest`; whether one says another type than the call has, `saysOther` | `addIn`, `generics.vl:goesNear` |
| the types that numbers meet at | `compiler/core/joints.vl` | choices, `match` and new lists |
| how the types asked for read a radix constant ([T2.3](../../spec/types.md#t2-3)) | `compiler/core/unions.vl:readNumber` | `literalInto`, `byNumber`, `tests.vl:readBeside`, `matches.vl:numberFor`, `joints.vl:armValue` and `readAmong`, `choices.vl:chosen` |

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
of more fields (`types.vl:heldBy`). One without a name takes the `toString` of a union with its members, if one has (`inspect` asks the union's own first, then `rendererWithin`: one with its members or inside it, from any module, the first by key, so another module can change that text), and a name for another declared type takes that one's.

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

**Lists and maps of several types.** Several types of list in one value are read, counted and walked at each type in turn where
a box tells them apart, and as one `readonly` list of all their elements' types where storage does not (`lists.vl:asOne`). A
string beside them gives its bytes to an index and its code points to a loop (`lists.vl:isMixed`, `stmts.vl:eitherAt`).
`maps.vl:isMaps` does the same for a walk over several types of map, or of set, and `maps.vl:severalMethod` for their methods,
which take one key type. A write goes into each of the types ([containers](containers.md), "Writes").

A generic function whose parameter is a list, map or set of a type parameter is called for each member in an arm of its own
(`calls.vl:runEach`, `unions.vl:byContainer`, [T9.9](../../spec/functions.md#t9-9)), with the arguments made once, before
the arms. The call is walked once for each arm, and `walks.vl:inCopy` keeps what each walk learns apart. A second such
argument is told inside each arm; a third is refused, and so are members that storage does not tell apart.

**`match`.** The arms are tested in order, each on what the arms before it left (`matches.vl:askArm`), so the last arm of a
full `match` has no test, also where it lists several patterns. A pattern that is a name is a type or a constant. A value of
one type that is no whole number, string or `boolean`, with no union inside, has no patterns (`matches.vl:hasPatterns`), but
for one whose type a call gave. A test for `true` or `false` leaves the other of the two (`joins.vl:split`), so a `match` with
both is full, and a record's `true` or `false` field tells its member of a union (`nulls.vl:tellsByTruth`).

**What a test shows.** A variable is known as `split`'s answer in the arm the test guards, by [facts](nulls.md). A
record found to be a type whose fields its place lacks is read at that, or as each that it may be (`unions.vl:viewOf`).
A container keeps its type beside what was shown (`types.vl:provedAs`), and a `readonly` one stays so. Such a read asks
nothing again (`unions.vl:isSameIn`). A part of a nominal type that passed as what it is made of reads as that
(`joins.vl:passedPart`), unless the test is for a literal, and past the test as before it (`joins.vl:pastTest`,
`paths.vl:pastFact`), but for a guard whose other arm leaves. A tested record goes to a place of the type found where
its own takes no more in the fields both name; else it is only read there (`deliver.vl:agrees`). What a test found in
its parts ends at a call and at a write to an element, or to a field of that name whose value doesn't pass there
(`looked.vl:leaves`); which member of its type the value is stays known (`nulls.vl:standing`). A field that its own type
doesn't name isn't seen written, so a write of another type to it in a record that comes there is refused
(`storage.vl:testedAs`, `brokenBy`). One that it names keeps its type where others may write more than the test found
(`unions.vl:foundAs`), but not in a new list or record, nor beside a member with other values there: a box may hold one
that fits both as either (`by_layout.vl:sharesLayout`). A record of one type that fails a test by one field alone has
nothing it asked for (`nulls.vl:onlyField`). A test that would write a [`readonly`](readonly.md) field tells nothing.

**A test with a nominal type inside** is answered by the types (`fits.vl:unionTest`): a part of a nominal type passes as
what it is made of, and nothing else passes as a nominal type ([T10.2](../../spec/functions.md#t10-2)) but one with
[undecided arguments](tested-empty.md). Nothing in a value says a nominal type, so the program looks at the types without
them (`shapes.vl:nameless`). Beside literals of its base, a value equal to one of them is that member and any other is of
the nominal type: `split` gives a literal to its own member alone, and the look asks for none of them
(`looks.vl:literalsBeside`), or for them alone where the base is asked for (`hasNamedBeside`). The same walk also says where
such a look takes a value that the types rule out (`fits.vl:namesTest`, `BY_NAME`). It is asked of each type of value that
the program puts in a slot of a tested type or of a union with one, also of a record with fields that the slot doesn't name.
Where all stored alike pass, or none does, the types answer; where a look would mistake one it is refused (`namesSay`).

**A nominal type over several types**, as `new (i32 | string)`, is stored as each of them is, at any depth, and
`types.vl:opened` lists them for every step that reads, fills or compares one. A test for one of them splits it into them
(`joins.vl:openedFor`), and `Split.at` says the type that the program then looks at, which `testOf` takes. One that the
test names stays whole, however deep it is (`types.vl:openedBut`), also in a part of the value (`fits.vl:namedParts`). A
new list, record or function at a place of it is made as one of them (`exprs.vl:madeInside`). A test for a literal looks
at what a nominal type over one type is made of, and the value stays of the nominal type.

**Values that meet.** The arms of a choice, the returns of a function and the elements of a new list join in one order: typed
values, then new lists and records, then constants. A constant takes the type that the typed ones give it, and a radix constant
beside an `i64`, a float or several number types is the number it spells (`joints.vl:asSpelled`,
[T3.6](../../spec/types.md#t3-6)). A number whose type widens to another arm's takes that one, unless an arm is a union of both
(`joins.vl:joinSet`). Two new records of the same fields that no literal tells apart ([new-record-tags.md](new-record-tags.md))
are one record of their fields' joins, unless `==` has each made at a type of its other side (`into_places.vl:isTold`). A record
that exists keeps its type: beside one that doesn't go to it, it makes a union (`severalOf`,
[T4.10](../../spec/records.md#t4-10)). A new record goes to its place as the place's type, and to a union as the one member
that takes its fields and literals, or the only such with all of its fields, or with those alone (`records.vl:onlyOne`); those
that take the lists and records written out in it come first. One that would mix the fields of several members there goes to
the first that has all of its own, and one that the union as a whole doesn't take goes to a member only where exactly one takes
it (`made.vl:madeAt`). One that is a member and not another only by a field that it leaves out, or whose fields go to no one
member, is refused (`deliver.vl:isTorn`). `joints.vl:armValue` reads each radix constant of a join as the union reads it alone
(`unions.vl:readFor`) before anything meets it, and gives one of more than 32 bits the type of its member there. At a number
type, `choices.vl:chosen` does. A list in a spread has its place's type. A constant goes to a union with several nominal members
that take it as the one made of its own type, else by `deliver.vl:landNew`.

A choice between string literals is a `string` that remembers which ones it is, as is a `const` of it, and goes to a
place of those. Beside a value of a type that has them all, it takes that type (`choices.vl:wordsOf`, `Value.words`). The
result of a function with no written one remembers in the same way what its returns give (`Instance.words`). A `let`
of a union of literals takes another one stored in it from the next round on (`choices.vl:addsWord`), up to `WAYS`.

A choice inside another is made first; the arms of a `match` all meet at once. A choice of nothing but constants, texts
and nulls goes to its place arm by arm, however deep it is, and says nothing to the numbers beside it
(`choices.vl:choice`, `joints.vl:goesByArm`). Only one of unlike numbers, inside another choice, goes to a place with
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
value ask the same (`joins.vl:twinsIn`; for a value `walk_state.vl:twinsMeet`), so what a declared type has may always meet.
`Types.apart` keeps each type that has none. A `new` type made of several types is each of them there, and one made of a
literal is of the literal's type (`alike.vl:sharesPastName`): `N | string` is refused where `N` is `new (i32 | string)`,
and so is `N[] | string[]`. Two types share a value where each of their parts does, and two functions where their
signatures are the same without names (`shares`, by `table.vl:solve`, so types that hold each other are judged by what
they hold in the end), and the union is refused where such a `new` type is on the way to one (`hasName`).

- Values that meet: all ask `choices.vl:armType` (`Run.meet`), a choice once its arms have their place's type.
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
written out is made by its literals (`lists.vl:partExact`). A literal for `T`, or a constant (`values.vl:isConstant`), comes
last and adds nothing to literal types that a container holds if the result has no `T` (T9.6a; `calls.vl:unseenAt`).

A generic is refused at the call that makes the union, also where that is the type of a type parameter
(`generics.vl:boundBy`). A constant written out beside a `new` type is of that type (`choices.vl:takesConstant`), so `[m,
4]` is an `M[]`. One with a name is of its literal type there (`besideNamed`), and a decimal with a name, which has no
literal type, is of its base. The same holds inside new records and lists: the results `{ ok: true, id }` and `{ ok:
false, id: "" }` have an `Id` each. `made.vl:eitherType` gives a literal's part the `new` type beside it whoever wrote it,
and `meetsNew` refuses that for each part that `Made.parts` says comes from elsewhere: a name, a variable, a call, or a
choice or a shift that has one of these in it. A sum of constants (`four + 1`) is written out, and `four` is not
(`values.vl:isWritten`). Code that makes a constant of another one has to say whether a name was in it
(`values.vl:constant`). Whatever makes a type of two new values, or makes one at the type of a place, asks both.

**Type parameters.** In a call, a member without one takes what it can, and the rest binds the parameter (`bind.vl:addIn`): a
member that names all of a record before one that names a part (`sayings`), the parameter by itself last. A value that may pass
the test for a narrower member at some type binds it there, alone (`closest`), and has to pass it at the types bound (`goesNear`).
Where these don't fit, each type said in a member is tried (`pickedFor`, `MOST_WAYS`). Where an argument is refused at them, the
type of the one that takes all is used, in any order (`takingAll`), and the place's last. No union is made.

**Equality.** Two values are equal where a member of each has the value (`tests.vl:pair`). Two records that may be of one
member of both sides are compared by what they hold (`overlaps.vl:membersOfBoth`), unless a `new` type keeps some values of a
field apart (`nameApart`). Numbers of two types are never equal, nor are lists of them ([containers.md](containers.md)). A
number written out is of the one member that it would be put in as, so `==` and `is` agree where no member is a `new` type
([T3.4](../../spec/types.md#t3-4)). A list or a record written out is made at the member that it would be at as the value of a
place of the other side's type: of several records that have the same types for its fields, the one with just those. Where the
types leave several (`beside.vl:severalAt`), the compare is not built. A variable in it keeps its type, so an `i32` one beside
an `i64` is refused as two such numbers are. No value of a `new` type is of its base or of another `new` type
(`overlaps.vl:namesPart`), so an `M | null` and an `i32 | null` are equal only where both are null, and `M` with `i32` is
refused. A constant (`isOfConstants`) is compared as the `new` type beside it (`nominalFor`). What another arm of its choice
reads is not: where the two may be stored alike (`lists.vl:eachOrigin`, by `Value.constants`), the compare is not built. If an
arm may give a number, a text or a `boolean` of no `new` type, all of the choice is compared at the type that it has.

## Prevents by construction

- A radix constant read by its neighbours in a join at a union (`joints.vl:readAt`) or a number type (`choices.vl:chosen`).
- A new record that is one member by the order they are written in, or in a join and not in a place: both refuse by `contenders`.
- A `==` that gives an answer for one member and shows another: both take `tests.vl:landsOn`.
- A choice that is two types for `==` and one for a join, where `==` names no literal type: `isTold` reads what `==` noted.
- A mistyped literal, or constant of one, that widens the literal types in a list beside it, if the result has no `T`.
- A value of the base that gets a `new` type in a new record or list: `meetsNew` asks `Made.parts` where two get a type.
- A call that is refused only because two values swap places: `takingAll` asks which type takes all (but see Gaps).
- A union that a meeting or a read makes of a `new` type and its base: `expr`, `armType`, `boundBy`, `asTyped` ask for it.
- A test of a fixed text that walks the text again: it compares a length or the string's hash, unless two of the texts share it.
- A test that says yes where a read of the same value goes to another member: `split` gives both.
- A nominal type that a test finds by the types and not when the program looks, or the reverse: both ask `Split`.
- A part of a nominal type read as `never` past a test at its base: the read asks `joins.vl:passedPart`, and the meeting of
  records keeps what passed by its base (`passedAs`). One read as its base past a test that guards nothing: `pastTest`. One
  read so after or in a test that names the type: `ownAgain` and `askedOf`, by `namedAgain`; else `inParts` refuses.
- A literal taken for the `new` type beside it, or the reverse: all ask `fits.vl:isLiteralMember` or `literalsOf`.
- A tested part read as less than others may write there: `foundAs` and a delivery ask one question, `deliver.vl:agrees`.
- Two unions with different numbers for one member: the number comes from the layout alone.
- A value that differs from itself: two parts of one member of both places are compared by content (`overlaps.vl:areOfOne`).
- A `==` that is always false as a place knows one member as several types: `haveCommon` and `equals.vl:oneOf` ask each.
- A `==` that is false only as a test took a part at its base, alone or in a new list or record, or that differs from its swapped
  one: `hasName` finds the record before the other side runs, for a hidden field by the name there (without one it is the base).
  Chosen, in `typeBeside`: a part may equal one of its base, as may what is made of it; one of `new (A | B)` only alone, tested to an A.
- A test that takes a value for one of another nominal type: `fits.vl:namesTest` says where a look can't tell.
- A variable for each link of a chain of numbers: one has the way taken, and `values.vl:pickOperand` alone reads it.

## How it is checked

`tests/vl/core/linked/` (`unions.vl`, `members.vl`, `new_beside.vl`) and the corpus oracle (`tests/vl-oracle/`).

## Casts

`casts.vl` converts between numbers, and `picks.vl` picks a value for what it is: `casts.vl:castOf` sends a cast there unless
its operand is one number type, or a union of numbers that all fit the target. A literal type counts as its number type. A pick
asks what `is` asks, by `split` and `tests.vl:testOf`, so the two can't differ. What a miss does is the suffix's (E8.2): `as!`
stops, `as?` gives null, and `as` has `stmts.vl:missed` return the value as what is left of its type, or null where the text
gives it no union, whatever a call gives a type parameter ([bounds](lent.md)). A cast that names no member is refused where the
type of its operand is written. In a call of a function whose parameter took its type from the call, it is a miss. `Value.room`
says how many bits hold a whole number by what wrote it (`& 0xFF`, `>>> 24`, `% 200`): a cast to such a type can't miss.

What a test or a cast shows of a record, a list or a map is for reading it alone (N1.2, E8.6). A cast makes no copy: it gives
the object it was given, and a place of the cast's type refuses it with the code of a copy (`words.vl:ofUnnamed`), as deep as
the types differ. A loop or a `map` over a cast rests on what the program writes (`nulls.vl:restsOnWrites`): where a turn may
write another kind of element, the program is refused by name. A place with no type of its own takes the type that the value was
declared with, or that of the member which the test's type is within (`values.vl:asDeclared`, `unions.vl:atArm`), and a place
that asks for the narrower type is refused with the copy to write (`words.vl:ofShown`).

The value after `??` joins the one before it as the arms of an `if` do: `xs ?? [1]` for a `boolean[]` is a `boolean[] | i32[]`.
A lambda and a list of nothing but nulls there say too little, and take the type before them (`choices.vl:takesType`).

## Gaps

What gives a wrong answer without a message is in [core-open-work.md](../../internals/core-open-work.md). `M` is `new i32`, `m` one.

**Numbers and constants**

- What a function takes makes a type parameter wider if it comes first, or is a wider number or record. See T9.6 for lambdas.
- A radix constant is read with no place in a record at a union of records, in `[x] == [0xFF]`, left of a `??` and for a
  type parameter ([rows](../../internals/core-open-work.md)).
- A mistyped literal beside literal types is taken where a result that isn't written could hold it, as the index of a `(1 |
  2)[]`, or gives a function made there; beside an open argument, as `[]`; and a list of a union type (`calls.vl:unseenAt`).
- A choice with `null` in an arm, a chain of `??`, and a loop with many `break`s of numbers keep variables for each link.
- A choice of a number and null, or one beside a function in a new record, says the type of its literals to a type parameter:
  `put(xs, if c { 1 } else { null })` is refused for a `(1 | 2 | null)[]`, and `put(xs, 1)` isn't.
- A list of numbers that do not all fit beside a list of small integers keeps its own type: `f() ?? [1000]` for `f():
  u8[] | null` is an `i32[] | u8[]`, and `f() ?? [1]` a `u8[]`. In `if a { b } else if c { 1 } else { null }` 1 is an `i32`.
- `let s = "a"` is a `string`, and goes to no place of `"a" | "b"`. So is a `let` whose stores are literals.
- A cast to `f32` or `f64` is refused where its operand is a choice that holds a radix constant's bits in an `i64`
  (`joints.vl:holdsBits`). Where an `i32` holds them, the next round makes the choice an `i64` (`casts.vl:castOf`).

**A constant before a value of a `new` type.** Values meet two at a time, so a constant that met something else first has the
type of the base, and is then refused beside `m`. A value of the type before it, or a written type, runs.

- Results `"a"`, `"b"` and then `id`; `null`, `{ v: 4 }` and `{ v: m }`, also in a list; `break { v: 4 }`, then `break { v: m }`.
- `if a { m } else if b { null } else { 3 }`, and a choice of texts in a record beside a `new string`. One of numbers runs.
- `[l, three]` for an `l` of a `new i64` and `three` a constant or an `i32` variable, compared with a list.

**Comparisons that are refused**

- A list or a record that is written out beside a value of a nominal type over several types, as `new (i32[] | null)`, also
  in a new list, a choice, results and `includes`. A written type or a test for null before it helps.
- A text or boolean that is computed, as `"a" + ""`, with a value of a nominal type over several.
- A record written out in a field of a `new` type: `{ f: { id: 3 } }` in an `{ f: NB }` for `NB` a `new { id: i64 }`.
- `[v] == [x]` for an `i32` beside an `i64`, as `v == x` is, and an `(i32 | null)[]` with an `(i64 | null)[]`. So is `==`
  where a call gives a function's variables numbers of two types, as an `i64 | string` and a `3`.
- Beside an arm that has a type, a named constant or a choice or sum of texts: `if b { k } else { c }`.
- A new list or record with a choice in it that tells neither arm: `[w ?? { a: 2 }]` beside a `new { a: i32 }`.
- `x == y` or `x == 3` where a test left a member that shares nothing with the other side (`newtypes.vl:atBase`). Where the
  places share a type E3.1a asks for a warning.
- A record in a variable that holds an `i32[]`, with a union of which a member has an `i64[]` there, is not built.
- A field that all records of a nominal type over several have is read only past a test: `s.k == "a"`.
- A literal of a nominal record type that holds itself, in a list: `xs[0] == { a: 5, next: null }`.

**Tests and members**

- A test, pattern or cast for a `new` type is refused where a test before left only what it is made of, also in a part
  (`joins.vl:inParts`): `x is N` past `if x is i32 { … }` for `N` a `new (i32 | f64)`, and `r.b is M` past `r is { b: i32 }`.
- A test that only a nominal type inside a record, a list or a map decides is refused where some value that the program
  makes asks for that. One such value counts in every slot of its type: a `User` and an `Order` pushed to one `{ name:
  string }[]` have a test of `User | { name: string }` for `User` refused.
- A record with more fields than the `new` type it was cast to is told from another `new` type at the top of a union, or the
  test is refused. As a part it passes as each type that it has the fields of.
- A `new` type over one type counts only where all else in two members is the same: `(M | string)[] | i32[]` is accepted,
  and a value whose parts are all `M` passes the test for each (`alike.vl:isSeveral`). So with records and maps.
- Past a test at the base of a nominal part, a variable made of the part, one that another member may hide, or a list made of a
  tested one (`[...xs]`, `slice`) is of the base. A guard in both arms of an `if` that test other fields too is forgotten.
- A kept `o` or `o.n` is of its declared type again past such a test, so its `a` is an `M`. Where another member of `o` has an
  `n: { a: i32 }` or hides a nested one, that `a` may be either and is refused. So is a choice of two such, one of three types
  two records deep, and `w.t` of a `const w = o` past `o is { a: i32 | null, t: i32 }` where another member has no `t`.
- Past `o is { a: "d" | null }`, `o is R` doesn't make `o` an `R` where `R` has an `a: K | null` for `K` a `new string` and another
  member of `o` has one too. Nor is a link `o.next`, past two tests, of its own type where another member may hide it.
- `if r.b is N { n(r.b) }` is refused for a field `b` of a `new (N | string)`, and so are `if b is N { b } else { null }`
  and the other fields of `r` past `r is { b: N }` or `r is { b: i32 }`.
- A `match` with arms for `true` and `false` on a `new boolean` is refused as missing it.
- A test of a record, list or map that differs from the value's type only in what its functions take is false, and refused
  where the program puts one there whose own functions pass (`looks.vl:holdsNearly`). For a new record any function that
  comes to a place of that type counts, so a callback added elsewhere can make a test refused, also one that a literal field
  decides, until `Layouts.values` has each new record's own functions.
- A test for a list is refused where the value may be a `readonly` list of such elements, in the same box (`tests.vl:tellsViews`).
- `split` does not ask `fits.vl:inPlace`, so a test of a list of functions can pass where the delivery is refused.

**The rest**

- A type parameter that is both `M` and `i32` is refused also where the function never looks at the value.
- A union of which one member is a union with its own `toString` is refused in a string.
- An entry of several types of map is written where each takes it (`maps.vl:putEach`), but not as a value.
- Lambdas that meet, one giving what a test left of a `new (i32 | string)`, one a computed number: `[() => n, () => n + 1]`.
- A choice whose value nothing takes is refused like any other, as in a lambda for `(i32) => void`.
- An arm that earlier ones cover, or one after `_`, never runs and gives no warning ([S7.7](../../spec/statements.md#s7-7)).
- A list that nothing is put in goes to no place of another list type. In a new record at a union an empty container picks
  a member by itself. So does a lambda that gives a new record, and a new record with a field that no member has.
- The records of a new list join first: `[{ n: 1, a: 2 }, { n: 1 }]` is refused at a union of lists that only `a` tells apart.
