# Values that may be null (`core-nulls`)

[Architecture](../README.md) › [`core`](README.md) › `core-nulls`

**Status:** partial. `T | null` is a value of the core, and a test against `null` shows what a
variable is, or a field, an element or an entry of one at any depth.

**Invariant.** A value that may be null is read by one test, whatever it is stored as, and a read
at what a test showed is void as soon as the variable is written again. A read of a field, an
element, an entry or a variable that functions share has a type that holds what the test showed and what
every write since put there, and is void as soon as something has run that does not say what it put. A list is known to hold something only until a statement that may shorten a list or put another in a place.

## How it works

`compiler/core/nulls.vl` holds what a value that may be null adds. Such a value is stored
another way than what it is when it isn't, so the walk writes a step wherever one becomes the other
(`values.vl:heldAs`): at a delivery, and at a read that a test allows. `unit.vl:restored` writes the
step for the storage at hand. A written type that only `null` fits, also through a name, is the type `null` itself (`annotations.vl:atOnce`), so a
null value is known by its handle. A reference is null itself. A number or a boolean is in an object of
its own, and the reference to that is null. A variable of one function whose number only tests, reads
and other such variables take has no object (`null_numbers.vl:splitNumbers`): it is two variables,
whether there is a value and the value. One that goes to a call, a field, a list, a function's own
variables or a result keeps its object, and so does every variable that takes its value.

A test against `null` or a type shows what a variable is (`shownBy`), through `!`, `&&` and `||`; a test of a
field also shows which types of a union the record that has it can be (`showSplit`), an element or an entry too (`typeOf`). The fact holds
in the arm that the test guards. After an `if`, a variable is known as what both arms know of it
(`knowBoth`), or as what the one arm that comes out knows; an `if` that gives a value joins its
arms the same way (`exprs.vl:ifValue`). It names the variable
and how often it had been written, so the next write ends it, and the write starts another: the
variable holds what was written. A test counts when it reads the variable (`sawTest`), so a write
later in the same condition leaves nothing shown. Each arm of an `if` starts from what held before
it, since the other arm's writes are not on its path. What the right side of `??` or the
links after `?.` come to know ends with them (`exprs.vl:armWith`), since they run only sometimes.
A variable of a module that no function assigns (`Module.set`, the names on the left of an
assignment in a function), that no other module reaches and that is not the host's is ended by
no call (`Binding.still`). Past `a || b`, `a && b` and `a ?? b` two paths meet as after an `if` (`knowPast`): the one that
skipped the right side knows what the left side shows, the other what the right side knew at its
end, and a right side that never comes back (`x != null || panic("x")`) leaves the first alone.
Where a test needs both sides to have run (`if a && b`), its arm also knows what the right side
knew at its end (`Walk.ranAt`). A
loop counts its writes before its first turn (`forgetWritten`), since a later turn comes after
them: a variable that it assigns counts as written. What it writes to fields and what its calls
write is known once the loop is walked: a write that puts into a field, an element or an entry a value of a type that the fact says already ends nothing (`gaveWithin`). Where a turn ends a fact that the turns were walked under
(`turned`), the instance keeps the names, by loop (`Instance.turns`), and its body is walked again
with them counted ahead. Nothing that a turn shows holds after the loop. Where a fact leaves no type at all, the arm it guards has no code (`rulesOut`). Where the
types alone say so, the arm is not walked: an instance is walked at the types of its call, and
`if r != null` has no arm for a call that hands over `null`. Where the part's whole type passes
the test and only what was known before rules the arm out (`Fact.byKnown`: `showSplit` splits the
variable's type, or the type the part was read at, `Walk.raw`), the arm is walked for its mistakes
with nothing reached and its code is dropped (`ruledOut`). The part has no type in it, so nothing
is said of a read of it.

A read under a fact has the fact's type. Where that is a literal which the type of the place read does not name (`n == 0` of an `i32`),
the read also says the type that the literal is of (`Value.typed`, from `typedFrom`): a `let`, a `const`, a list or a record
that takes its type from the value takes that one (`unions.vl:asTyped`), and a variable declared so is known as the literal until it is written (`beginsAs`). The same holds for
what a call hands to a parameter with no type written or with a type parameter (`calls.vl:ran`) and for what a function made as a value, or one declared
inside, takes of a variable around it (`functions.vl:captured`): inside, the value is of the type compared at and nothing says the literal, since an
instance is told apart by its parameters' types. A list or a record made from such a read and named is no place for the literal's type (`const r = { v: n }` is
no `{ v: 0 | 1 }`); written at the place that asks, it is. The value of an `if` that chooses between such reads says the join of what its arms say (`unions.vl:typedAmong`), and `as` to a number type converts
the read as a number of its type (`casts.vl:castOf`).

A chain that gives a value went through each of its `?.`, so its test also shows each receiver as not null
(`receiversOf`); one that gives null shows nothing (N2.6). A test of an assignment is one of the
variable or part that it writes (`testedSpot`). A call whose function gives `p == null` or `p != null`
of a parameter (`guards.vl:guardIn`) is such a test of the argument: `sawCall` notes the parts that
the call is handed before anything of it runs, and `sawCallee` which of them the function
tests. What a caller took from that is a question of its own, `guard`
([core-reuse](reuse.md)), whose answer is `nulls.vl:guardSays`.

`??`, `?.`, `x!`, `== null` and `print` read such a value by one test, `isNull`. A read that may find
nothing, as `xs.pop()` or `m[k]`, gives its test to whichever of them asks; where none does, it gives
the value or null (`orNull`).

A nominal type that is made of a type with null, as `new (i32 | null)`, has that null inside, and null goes there without
a cast. Everything that asks a value for its null asks by `nulls.vl:withInner`, which gives the value the types that its
nominal type is made of. A read that finds nothing and one that finds such a null are both null.

A test splits such a type by those types too, so past `y != null`, `y` is an `i32`. It is still a value of the
nominal type wherever it goes, which `Value.named` says: it goes where only that is taken (`nameFor`). What takes its type
from it, as a `let`, an empty list or a result, takes the nominal type (`asTyped`, `takenType`), and a `let` also begins with
what the test showed. Where it meets others, in a choice, a loop or several results, `namesMeeting` says the name of what
they are together. A function inside takes it at its nominal type, with what the test showed as a
fact beside it (`functions.vl:keepsWhole`). A string takes it as what the test
left, so a `toString` can write its own `self`.

What follows `?.` in one chain, its calls, reads and indexes, runs only where the value before it is
one (T5.2a). `exprs.vl:guardOf` finds the first `?.` of a chain, and `optional` tests its receiver once
and walks the whole chain again with that receiver's value given (`Walk.ready`), so each link has the
one walk that it has without a `?.`.

A fact about a field (`o.k.j`), or about a variable that functions share, holds a count too: the
walk counts each call and each write to a field (`bump`), and remembers the count at the last
write of each field name and at the last call. Such a fact stands while no call and no write to a
field of a name on its way came after it (`stands`), whatever object the write went to: two names
may hold one object. A write that says what it put leaves it, or widens it, below. A call counts where the function is decided (`calls.vl:callTo`), so what the
language does itself, as `print` where no declaration takes the name, ends nothing.

An operand keeps what a test found in it only while no later operand of the same expression writes there: the
count at its read is on the value (`Value.tick`), and calls, indexes, methods and operators ask once the last
operand is walked (`stillKnown`). `map` and `filter` read a tested list between calls of a function that may write
there: the instance notes the list's type, and the program is asked what it writes (`restsOnWrites`, `brokenTrusts`).

The read of the part takes the fact
(`asKnown`). A write to a field starts a fact as a write to a variable does (`partHolds`):
it counts first, so the fact is the one thing known of fields of that name. It starts none where
the value written wrote the variable, something on the way to the part, or anything: the name may
lead to another object then. A write to an element at a written index starts one the same way:
the store is the last thing the write does, so what the value written stored elsewhere is no
matter. In a place of several types that has no null, and in an entry of a map, a write says which one it is only
where something was known of the place before (`beforePart`, [N4.1](../../spec/narrowing.md#n4-1)). What a call ends is on [its own page](calls.md).

An element or an entry at a written number or string (`xs[0]`, `m["k"]`) is a part too, whose
last steps have two names. The first is the place: "[#" and the key by its value (`keyAt`: what
`consts.vl:constAt` gives for a number at f32, the narrowest type a key may have, the decoded text for a string), so every spelling of one
key has one name.
A store at a written key counts under that name alone (`storedAt` for a list's element; `storedKey` for a map's entry, from `maps.vl:writeEntry`, which `m["k"] = v` and `m.set("k", v)` share), whatever list or map it
writes but one that its name alone reaches, so it ends or widens what is known at that key and leaves every other key. The second name,
"[at]", is counted once for all other statements since the last look that may write into a list
or a map (`code.vl:changing`, `taken`): a store at any other index, a statement that takes an
element out or moves elements, or a right-hand side that writes anything, by what the code's own
effect table says of it (`irRhsEffect`). A push is none: it writes no place that the list has
already. Nor is a new list or a `print`. A call is no such statement: it counts as its function's writes, and a store at a written key
in the function is one at that key to its caller (`endsOf`): the key's name is its value, the same in every function. An
element is followed into a loop whose text stores into no list or map, or only at other written indexes (`forgetWritten`); where a statement or a
call of a turn stores into one, `turned` has the function walked again with the element's fact ended before the
loop, as for a field that a call in the loop writes. What a `for` goes over and the bounds of a range are read before the first turn, so
they are read with what is known there, but for a list whose elements a test looked at: its loop reads them at each
turn (`stmts.vl:listWalk`).

Some ends are more than the language asks: the count of storing statements ("[at]"), and a call through
a function type in a walk that is given nothing of them ([calls](calls.md)). A mistake found at a read of a
part whose fact ended at those alone is the core's, and is said by name ("not built yet"), not as
a mistake of the program. Every end that a write makes is one row of `Walk.log` (`ahead`). A call's row has no name, and the names it
ends are in `Walk.wroteBy` (`catchUp`), so a write's `End.prev` that is a call's count leads to no row. A row
says the type of the parts it may reach (`End.reach`),
any type by default; the ends above say none (`NO_PART`), and a write of an element
or an entry with no parts of its own says its own type (`bumpElement`). What a test showed by looking at every element of a list or a map (`v is K[]`) ends at a store into a list or a map that may be that one: one whose elements are of the same kind. A store is counted under "[]", and under a name for the kind of each member of its container's elements where none has parts (`elementNames`: a number type, a string, a boolean, null, a literal as its type), or under one name for all the rest (`ELEMENT`). The fact of a variable whose own type says its elements, all without parts, ends at the names of those kinds and at that one (`stepsOf`); any other, and that of a part, ends at "[]". Both the store and the fact go by the container's own type (`ownOf`) and never by what a test showed of it: two tests of one empty list under two names may show elements of two kinds, and a store through one name is then counted under the kinds that the other name's fact ends at. The row says what the store put, so a store, a push or a `__array_copy__` of numbers, texts or booleans that pass the test leaves the fact (`passedSince`). A store into a `string[]`, here or in a function called, so leaves what is known of an `i32[]`, since a list never holds elements of another type than its own. A method of a list or a map, and `__array_copy__`,
says its elements' type before its statements are counted (`mayWrite`): a map's method says an entry of its own
type, which reads as that or null; a set's says any type. A loop in which only the count of storing statements ended it, and that calls nothing, says none (`takenInto`). A store into a container of the part's own type (`End.into`) that fails the test ends the fact in the language too, so a refusal there is the program's. `asKnown` notes the read (`lapsedAt`,
`Walk.lapsed`) where a test showed the part as more than its type and as other than null, nothing
wrote the variable since, and no end since reaches a part of the read's type. `values.vl:fault` then says the name for a mistake at such a read or at the
expression it is an operand of.

A `const` of a block in a function that a record literal begins is a record that its name alone reaches, where
every identifier of that name in the block is the object of a read or a write of one of the literal's fields,
outside any function made there (`nulls.vl:notesAlone`, `Walk.alone`). A method call, a spread, an argument, a
store and a test of the whole record are other mentions. No other value holds such a record. A part that is one
of its fields says so (`Spot.own`, from `fieldSpot`), and a write to it is counted under a name of its own
(`ownStep`) in place of the field's name: only a write through the name ends a fact about it (`wroteField`),
that write ends nothing else and no caller hears of it, and no call ends it (`Fact.own`, read by `stands`). A
fact one step deeper, `p.a.f`, has the field's name for `f` and ends at any write of an `f`. A `const` that a
list literal begins is a list that its name alone reaches where every identifier of its name is the list of a read or a write at an
index, or of its `length`: a store at a written key of it is counted under a name of its own (`Spot.keyed`, read
by `storedAt`), so it ends what is known at that key of that list alone and no caller hears of it, and a store
at that key of another list ends nothing of it. A store at a key that is not written, and a call of something
unknown, end what is known of its elements as of any list's.

A write to a field, an element or an entry says on its row what it put: the value itself, a literal too, where it has no
parts (`End.gave`, which a test's fact asks), and the members of the place's type that hold it (`End.held`, which a fact about
the place asks). `puts` alone says both, for `wroteField`, `storedAt`, `storedKey` and `bumpElement`, and `givenSince` follows the rows of a name back to the
test by `End.prev`. Whichever record, list or map the write went to, each place of that name holds either what it held or that
value. So a fact stands past writes of what it says already (`gaveWithin`): `q.f = { r: 5 }` leaves `p.f` not null,
and `n["k"] = 5` leaves `m["k"]` there. Past any other such write the part reads as the join of what the fact says and of
what each write put (`widened`): with `f: i32 | string | null` and `p.f is i32`, `q.f = "s"` leaves `p.f` an
`i32 | string`. The join is taken only where it is narrower than what the part could hold when the fact began (`Fact.said`,
from `saidOf`; an entry of a map may be missing, so its type has null), and where the part can hold every type in it. What takes its type
from such a read takes the join: `let y = p.f` is an `i32 | string` too, and refuses a later `y = null`. A call, a store of more than one
statement, and a write to a place above the part put nothing that a row names, so they end the fact. A loop begins each
fact anew as what is left of it (`takenInto`), so a turn that ends that ends it for every turn. A member of the fact's type that a test looked
inside (`p.f is B` shows an `A` with the fields of a `B` too) is said by no write to `f`, whose value is known by its
written type alone: a write of a `B` leaves the fact and a write of an `A` ends it. The fact says which of its
steps are its place's (`Fact.hops`) and what each may hold whatever is written there (`Fact.way`, from `saidAlong`, and from `fieldsBegin` for a new record, two for an element as its two names). A name may be on
that way more than once, and among what the test looked at inside: a write leaves the fact where it does so at each of
them (`sparesRest`). At a step above the place it has to be a value that can't be there: `w[1][0] = null` leaves a fact of
`z[0][1]`, since null is no list, and `q.next = null` ends one of `p.next.next`. Where two arms meet that name the
place by the same steps, the joined fact keeps their count and lists after them what either test looked at (`inEither`); else it says no
count, and any write to a name on it ends it.

What a test of a whole record showed (`a is B`) stands past a write to a field that the test looked at where the
value put passes the test there: past `b.x = 4`, an `a` that is a `{ x: i32 }` still is one, and past `b.x = "s"` it
has its declared type (`passedSince`, by `looked.vl:stillPasses`). `looked.vl:looksOf` lists every place that the test
looked at with the type that holds it, at each member of a union, and `leaves` judges a write at one of them, for the walk
and for what the whole program writes (`writes.vl:brokenTrusts`). An operand that a later one writes to is asked the
same (`stillKnown`). A write that puts what a place can't hold went elsewhere: a string put into some list says
nothing of an entry of a `Map<i32, f64>`. `fits.vl:cantHold` says so of values without parts, by their kinds alone and
with all numbers as one kind. It is asked of the type that the record, list or map around the place says, never of what
a test showed of either, since a write through another name goes by the first (`saidOf`).

A write into a field, an element or an entry, `push` and a map's `set` take what the container's own type says (`asDeclared`), and only the read of
a compound write takes what a test showed of it ([N1.2](../../spec/narrowing.md#n1-2)).

The first store declares a `let` with neither a type nor a value ([walk](walk.md)). A store of null elsewhere, or of a
value after a first null, makes it one that may be null too from the next round on (`exprs.vl:addsNull`).
A `let` that begins as `null` with no type written is `null` alone until something else is stored in it. The first such store
gives the `let` that value's type or null from the next round on (`exprs.vl:fills`), a `let` of the module too
(`stmts.vl:cellBody`). This round still refuses the value, so one that is not walked again leaves no store out. What reads the `let`
after the store takes the next round's type (`fullFrom`), so what is made from it is what that round makes, as are the functions that
places keep. A value of unknown parts, which only a function that nothing calls stores, gives it no type.

A variable with no type written that begins with a new record, or is given a record literal later, may have the wider
type that a use gave it: `const r = { f: 7 }` is a `J` where `r` goes to a place of type `{ f: i32 | null }`
([T4.5](../../spec/records.md#t4-5)). `beginsWith` then notes each field as what the record itself says, as a write
to it does, so `r.f + 1` stands until something may write `f`. A field that is a new record in a union of records is
noted as the member that it goes to (`recordFor`), at the type that reading a slot of that member gives (`heldAt`),
since a later write may put a wider record there. One that goes to its member only by a literal in it is known as the
whole union. A record out of a call counts from before the call: where
the call itself writes a field of that name, nothing is known of it. That holds for the records that literals in the
initializer write out, and for one that a call there always makes (`Instance.isMaker`). A record that had a name or a
place before (`const b = a`, `{ in: a }`, `id(a)`) may have been written since its own literal, so nothing is noted of
its fields. Where no such note stands, in a function
that reads a variable of the module or at an element of a list, `begunAs` puts the read in `Walk.lapsed`, so that a
mistake there is said not to be built.

A number that may be null goes to a wider number that may be null by a test
(`values.vl:widerOrNull`). A record that may be null is read as another record only where the
other's fields lead its own (`values.vl:otherOrNull`); any other pair is refused, since only a
record that is there is made again.

**In a function value.** A function value keeps what a test showed of a constant, or of a variable that nothing
writes again, as its type or as not null (`nulls.vl:handedOn`). A test told by a field ends there, since the
field may change before the call.

**Where paths part and meet.** `Walk.known` keeps the facts in the order that they were learnt, and `known.vl` finds the
newest one of a part at once. `paths.vl:forked` marks the place where paths part. `knownSince` gives what a path knows
otherwise at its end: the parts that it learnt of, those of a variable that it wrote (`Walk.wroteLog`), and those that a
call or a write to a field ended since. `knowBoth`, `knowOnly` and `backAt` go over these alone. Every other fact is as it
was where the paths parted, and stays where it stands with the count that it began at. `Known.whole` has the last count at
which such a place found it with nothing ended (`foundWhole`): `lapsedAt`, which reads every end and not only those of the
fact's own steps, looks at none before that. What a place inside a loop found
holds after the loop too, since it speaks of the writes before it. `nulls.vl:isFresh` says so of a fact: nothing at all ended it, which is more than that
it stands. `countWrite` alone counts a write of a variable, and notes it for the paths. So an `if` costs what its arms change, not
what the function knows, but for the facts that a call can end, each of which is looked at.

## Interface

- Shows a fact: `sawTest` at the read of a test, `shownBy` for the arms, `nowHolds` at a write to a
  variable, `partHolds` at a write to a field or to an element at a written index.
- Ends one: a write to the variable (`exprs.vl:store`, `wroteShared`), `wroteField` at a field write,
  `bumpCall` at a call, `forgetWritten` before a loop. `forget` takes back what a part that runs only
  sometimes came to know.
- Shows that a list holds something: `sawLength` and `showLength` for a test of its length, and `knowFilled` past a `push`, read by `isFilled` alone (`knowFilled` only looks whether one stands). `CUT` ends it, which `taken` counts from `Builder.cuts` (`code.vl:resizing`, `values.vl:replaced`). A loop is walked again for it only where a turn read it (`Walk.used`), so every reader goes through `factOf`.
- Names a store into a list or a map by the kind of its elements: `elementNames` for `bumpElement`, read by `stepsOf` for the steps of a fact that a test of every element showed (`addFact`, `cameKnown`).
- Keeps what is known: `Walk.known`, by `known.vl:learn` and `unlearn` alone, and `newestOf` finds the fact of a part. The two also link the facts of one part, for `isNewest`.
  `Walk.wroteLog` is written by `countWrite`, and `Walk.bySlot`, which name has a slot, by `values.vl:seat` and `unseat`.
  Slot -1 is no name's own, and `writesOf` searches for it. `Known.whole` begins at a fact's own count, is moved
  on by `foundWhole` alone, copied by `declares` and read by `lapsedAt` alone.
- Counts writes into lists and maps: `Builder.changes` by `code.vl:changing`, taken into the count
  of "[at]" by `taken` wherever the count is read or a fact is stamped. `storedAt` counts a store at a
  written key of a list under the key's own name, and `storedKey` one of a map. A `pop`, a `clear` or a map's `delete` is one row that says any value of the container's own element type, and null for a map (`tookOut`), so it ends what is known of the places that such a container may be around (`landing`), and a set's writes end nothing (`addedOne`). A step of the walk over a map only reads, and
  `changing` says so. The code of `==` and `!=` runs nothing of the program, so it is left out of the count
  (`storedSoFar`, `storedNone`).
- Logs every end: `Walk.log`, a row by `ahead`, `mayWrite` and `bumpCall`, with what a write put
  (`puts`), read by `gaveWithin` for `stands`, by `passedSince` also for an operand (`stillKnown`, `restsOnWrites`), by `putSince` for `widened`, and by `lapsedAt` for the words of a refusal.
- Says what a place takes its type as from a read that a test showed to be a literal: `Value.typed`, from `typedFrom` in
  `readKnown` and for a part (`asKnown`) and from `unions.vl:typedAmong` for a choice between such reads (`exprs.vl:chosen`), read by `casts.vl:castOf` for a cast to a number and by `unions.vl:asTyped` where a `let`, a `const`, a list, a record, an open result, a parameter with no type or a captured variable takes its type, and by
  `stmts.vl:declare`, which notes the literal of the new variable (`beginsAs`).
- Says which nominal type a tested value still has: `Value.named`, from `values.vl:nameLeft` for a read, a part and past
  `??`, `?.` and `!`, and from `namesMeeting`. It is read by `asTyped`, by `namedAt` for a place, by `methodOf` for a
  method and by `atBase` for an operator.
- Names a refusal that is the core's: `Walk.lapsed` by `asKnown`, read by `values.vl:fault`.
- Reads one: `knownOf` at a read of a variable, `asKnown` at a read of a field, an element or a
  shared variable, `leftOf` where arms meet and, through `takenInto`, where a loop or a call that runs a function
  again and again begins. Each asks the count of writes and `standing`, the one answer to what is left of a fact.

## Prevents by construction

- A read at a type that a write since the test has made wrong: the fact is void by the count of
  writes, with no list of places that end it.
- A read of a field or a shared variable at a type that a call or a write through another name
  has made wrong: the fact is void by the count of calls and of writes to a field of that name, less the writes of a value of
  the type it says. A field of a record that its name alone reaches has a name that only writes through it are counted under,
  and is told that no call reaches it by `notesAlone` alone.
- A function kept from the round of the first store in a `let` begun as `null`, with the `let` at no type: that round takes the type that `fills` raises.
- A read of an element or an entry at a type that a write into any list or map, or a call that
  makes one, has made wrong: the fact is void by one count of such statements, with no list of
  the methods that write, less the stores that say what they put. A key of a list that its name alone reaches is counted under a name of its own.
- A read of the elements of a list or a map at a type that a store into a container of the same kind of elements has made wrong: a store and a fact name the kinds by the container's own type through `elementNames` alone.
- A variable, a list or a record that can hold nothing but the literal which a comparison of the value it began with showed,
  where that value's own type holds more: what takes its type from a read takes `Value.typed`, by `asTyped` alone.
- A tested value that is of its nominal type in one choice or function inside and not in another: `namesMeeting` names all
  choices, and `keepsWhole` hands a function the whole type.
- A null inside a nominal type that one way to ask for null misses: each asks for it by `withInner`.
- A record read at what a test of the whole showed, past a write that fails the test at a place which it looked at:
  `looksOf` lists each place with its holder's type, and `leaves` alone judges a write against one.
- A fact lost or kept where paths meet because one construct joined them its own way: all go through `forked`,
  `knownSince` and `knowBoth`, `knowOnly` or `knowPast`.
- A list known to hold something past the path, the turn or the call that it is known for: that is a fact as any other (`filledAt`).
- Two ways to ask whether a value is null: every construct calls `isNull`.

## How it is checked

`tests/vl/core/linked/nulls.vl` compiles programs with values that may be null and compares what they
print, or their refusal.

## Gaps

- The kind of a list's elements tells a list of numbers from one of strings, not a list from a map of the same kind, nor two lists of records: a store into any list or map with elements that have parts ends what a test showed of each other one, and so does a store in the text of a loop. What a test showed of the elements of a part (`r.xs is K[]`) ends at any store: `stepsOf` names kinds for a variable alone.
- A record that its name alone reaches is found by the spelling of the name in its block, so the
  mentions of another variable of that name in the block count as its own and may make the answer no. It is a `const` begun by a record literal
  or a list literal only: not a `let` that nothing assigns, what a call or an `if` gives, or the record inside
  `{ a: { f: 4 } }`. A write of a record ends what is known at its name in each place that holds a record, of any type, and so does one of a
  list or a function.
- A store at an index in the text of a loop, a push of a spread and a store in a function that is called end what a test showed of the elements, also where the value fits.
- A refusal past a store that fits, at an index in a loop, of a record, or into a map beside a tested list, is said as the program's.
- A null put at a key of a list or a map of another type (`n["a"] = null`) widens the part, and the refusal is said as the program's. So is one past a method or a copy of elements with parts, a `pop` from a list of lists beside a tested list, an unrelated `pop` or `delete` where the two types share a kind of element, or an unrelated copy in a loop or a called function. What takes its type from a tested read (`let z = xs[0]`, `[xs[0]]`, a type parameter) takes what the test left, for a part as for a variable; `let z: S = xs[0]` takes all of `S`.
- A store or a copy of records or lists ends what a test showed of the elements, also where they pass: the row names the member of the declared type that holds them.
- A refusal is named as the core's for any mistake at the read or the expression around it, also one
  that the test's fact would not have put right (`const s: string = xs[0]`).
- A `let` that begins with a tested value of `new (i32 | null)` has that type, so `n = n + 1` is refused without `as`. With
  `let n: i32 = y` it runs.
- A comparison with a number that is no type (`x == 2.5`) shows nothing. One of a `length` shows no number, only that a list is not empty.
- A list that starts empty and takes its type from its first `push` takes the literal of such a read.
- A test of an element at an index that is not written out shows nothing; an index that is a
  variable needs that variable's count of writes in the fact. A store at a
  written key ends or widens what is known at that key in every list and map that can hold the value, at any depth
  (`xs[0][1]` ends at `ys[0] = zs`). A store that takes more than one
  statement ends what is known of every element, and so does a call of a function that takes one out of any list. A map's `set` starts no fact of what it stored.
- A `readonly` list or map that is another's view at a wider type has another type than the one a method
  writes through, so the refusal after `m.delete("k")` of what a test showed of `v["k"]` is named as the core's.
- A fact that begins at a call's answer or in a `match` says no count of its place's steps and
  ends at every write to a field of a name on its way.
- No test after a loop's end or a `break` shows anything. A store has to call `values.vl:replaced` for `CUT` itself, and every call ends what is known of a length.
- A chain `a ?? b ?? c` whose middle way writes the variable, and a short circuit inside a loop that writes
  what it tests, show nothing afterwards.
- A `return` that nothing reaches counts toward a result that is not written, as one in an arm that
  what is known rules out does, unless a fact that the types of the call give, with no test, stands
  there (`typedOut`): a type test that decides without a fact is not seen that way.
- A mistake in an arm that what is known rules out is not reported where it is in a read of the part
  that rules the arm out, where the arm is one of a `match`, or where the fact is of the record
  that holds the tested field.
- A fact about an element ends at every write into any list or map but a store at another written
  key, one that says what it put, and a push, and at a call of a function that does one of these. The effect table has one class for all writes, so `code.vl:changing` leaves out a push, a new list and a `print` by their kind, and the steps that the core itself
  names (on a value of several types, and of a walk over a map), which only read. A class in the effect table for
  a write into a list or a map that exists would take the place of that list.
- The type of a `let` with none written grows in four places: a wider number (`exprs.vl:store`), the first value beside
  a null that it begins with (`fills`), null beside a first store (`addsNull`) and another literal (`addsWord`). No one rule covers a store
  that is two of these, until one place joins a `let`'s type with each store's and the four give way to it.
- A number stored after a null in a `let` with no type doesn't widen for a later one: null, 3, then 30000000000.
- A `let` that begins as `null` takes the type of the first store only: a second store of another
  type is refused, and so is a store through a list or a map that holds the `let`.
- A read that may find nothing, in a list or a map that nothing is put in, is refused: the value is
  null alone there.
- `x!` on null stops by a test and a stop that the walk writes, the same with and without `-O`; the
  stop does not say that it is a null assertion or where.
- A boolean that may be null is in an object, as a number is, where the storage tables give it a
  third value.
- A set's elements and a map's keys may not be null, and a record that is not new does not
  go to a place that may be null and names fewer fields.
- A list or a map that may be null does not go to a place of another list or map type that may be null.
