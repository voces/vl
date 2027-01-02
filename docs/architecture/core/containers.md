# Lists, records, maps and sets in the core (`core-containers`)

[Architecture](../README.md) › [`core`](README.md) › `core-containers`

**Status:** partial. Lists, small-integer lists, records, maps and sets: literals, spreads, `+`, rest parameters, reads,
writes, walks, `==`, `===` and the methods of each. Every other operation is refused by name.

**Invariant.** Every element or field that a program puts a value in is logged with the value's type: a value by
`intoSlot`, and a list copied whole by one write of its element type. The walk never sees how anything is stored, and
no refusal but one under Gaps depends on it. A place of a small integer type holds only numbers of that type, and a
place without a written type that may be written later never has one. `==` tells empty ones of one union apart alike for
places, tests and keys. A key is hashed, compared and looked up as what its type is made of, each `new` union in it opened.
A record literal is made at a member of its place that declares every field it gives, or is refused.

## Interface

- `compiler/core/lists.vl`: `intoSlot` and `intoPart` put a value in a slot. `slotOf`, `readOf`, `elementAt` and
  `inside` answer what is stored and what a read gives. `builtAt` names the type that a literal is built at.
- `compiler/core/build_lists.vl`: `listLiteral`, `partsOf` and `builtOf` make lists;
  `compiler/core/list_methods.vl:listMethod` is a method call on one, or on one of several stored as one.
- `compiler/core/records.vl:recordLiteral` makes a record, `walks.vl:walkedRecord` one that walks a type's fields, and
  `build_records.vl:newOf` one built field by field. `declaring` leaves out the members of a literal's place that lack
  a field that it, or a literal inside it, gives. Where all do, those that lack one deepest stay. `checkFields` tells it.
- `compiler/core/maps.vl`: `newMap` makes a map or a set, `readEntry` and `writeEntry` are `m[k]`, `mapMethod` is a
  method call on one, and `walked` and `keyAt` are what a walk reads.
- `compiler/core/overlaps.vl`: `overlap` answers whether two types have a value in common. For two places, `haveOtherNames`
  says whether their names keep values apart, `namesPart` whether a `new` type itself does, and `areOfOne` whether one
  member of both takes the two values. For empty lists, maps and sets, `joining` answers it for two members of a union
  and `shareNullAlone` for two fields; `fits.vl:madeAs` gives the type that one was made with.
- `compiler/core/beside.vl`: `besideMade` and `besideAsIs` answer what a value is beside another in a `==`.
- `compiler/core/equals.vl`: `withEquals` adds the functions that a program's compares and its maps' keys call.
- `compiler/core/map_views.vl`: `viewFunction` reads a `readonly` map or set that is stored as another type's.
- `compiler/core/made.vl`: `madeAt` answers the type a new value can be made at.
- `compiler/core/fixed_records.vl`: `fixedSet` decides which variables hold a constant record;
  `compiler/core/unit.vl:objectOf` makes it the variable's first value and `readFixed` has the code read it.
- `compiler/core/walk_state.vl:Maybe` is a read that may find nothing.

## How it works

**Into a slot.** `compiler/core/lists.vl:intoSlot` takes each value that a literal, an assignment or a `push` puts in a list or
a record. It delivers the value, which is where a mistake is reported, at the value's own node, and logs the put
(`compiler/core/storage.vl:putInto`). What a list stores (`slotOf`) and what reading it gives (`readOf`) are two questions: a
`K[]` stores a `K` and gives "a `K`, or any narrower value put there".

**What a place knows, and what a value is.** After `const k: K = w`, `k.x` reads the record `w` itself, whose type may
have more fields than `K`. The view keeps both types: the one its place knows says which fields the text may name, and
its own says where they are. A `let`, a written result or a parameter that is assigned has the one record's type while
it only ever holds that record, and "what a slot of `K` gives" once two meet (`compiler/core/into_places.vl:oneOf`).

**Writes.** `compiler/core/lists.vl:intoPart` judges a write to a part.

- Where the receiver is known to be one record or list, its own type decides: a part that it stores
  at a narrower type takes only a value of that very type.
- Where the receiver came out of a slot, other values may be in slots of that type. The walk logs the write
  (`Instance.writes`), and `compiler/core/writes.vl:brokenWrites` asks `brokenBy` about each once all logs are closed.
  Each module is judged by its own logs and those of its imports, so an unrelated module changes nothing. The fault is
  at the write, or at the put where an import writes, or at the import where one import writes what another puts.
- Where the receiver may be of several types that are stored as one, as `string[] | K[]`, a test for `string[]` shows what
  it holds and not which it is, since a `K[]` passes too. A value, an entry or a key that is stored there has to go into every
  one of the types (`lists.vl:intoEach`), and the fault names one that doesn't take it. A `readonly` one refuses all.

**Several layouts.** A slot that is given records of several types is one plain reference. After the walk,
`compiler/core/unit.vl` finds every read, write, index, length and `push` on such a value and turns it into a call of a
function made for that type and that part (`compiler/core/parts.vl`). The function tests which layout it was given. A
new layout changes these functions, and the code that calls them stays as it is. Where a record goes from its own
storage to such a slot, the same reference changes its rep, and `compiler/core/retag.vl` writes that step out.

**A loop over constants.** `compiler/core/fixed_lists.vl` knows a list of numbers that nothing can change: a literal
that only its loop names, or a short one that a module's variable holds for good. For a variable the question is put
when the file is built, of the whole program's code: one statement sets it, and from each place that reads it the list
is followed through variables and calls, where any use but a read of an element or of the length counts as a change.
Such a loop reads one list that the program holds once, and `compiler/ir_loops.vl` writes a short one out, turn by turn,
with the numbers in place (`compiler/ir_const_list.vl`).

**A constant record.** `compiler/core/fixed_records.vl` finds each variable that one statement at a module's top level
sets, to a record or a list written out of numbers, short ASCII texts and further records or lists. The file's
global then holds the object from the start (`compiler/core/unit.vl:objectOf`), so a read of one tests for no
null. Its texts are the globals of the program's [fixed texts](README.md#how-it-works), which stand before it in the file. The object is the same for the whole run, and its fields can change as any other's. A variable that is set
twice, one that the host sees, and a list of records are set by the start.

**Order.** A literal's fields are computed as written and stored in the type's order, so values that a later field
could change wait in variables. `xs[i] = e` computes `xs`, `i` and `e`, then checks the index and stores. `xs[i] op=
e` computes the place once.

**Small integers.** A list stores each [small integer](numbers.md) in one or two bytes, and is stored apart from every
other list (`fits.vl:isPackedApart`). A list literal at a union of such lists is the one that holds each number written
in it, and is refused where none or several do (`build_lists.vl:smallIn`).

**Literals at a wider type.** A new value takes the type of the first place that refuses it, everywhere that holds it, or the
program is refused: it is never made at a type that one of its holders does not have. A value that only the expression at hand
holds carries `Made` (`compiler/core/made.vl`): the literals, `Map()`s and calls that made it, and its type with every number
written out still open. Where a place refuses the value as it is, `madeAt` answers the type it can be made at, and the next
walk makes it so. A call whose result is new asks for another instance, which makes it at the type asked for.

What a value is made of goes where the value goes. An element, or a map's value, names the container it came out of
(`Made.lists`), so a place that gives the element a type gives it to the container (`compiler/core/into_places.vl:findMade`). A
choice is made of both its arms, and a null arm adds nothing. A call that gives an argument back is made of that argument, and
so is one whose result and one parameter are written as the same type (`compiler/core/calls.vl:onlyFrom`), `T[]` and `readonly
T[]` counting as one: what the place asks of the result it asks of the argument. The result of a list that began empty is not
made of it: a place that the call goes to gives the parameter its type, and a value beside the call gives none, but where both
are in lists of their own. One with a name, or in a container, takes no more fields (`handedBack`, `madeElement`,
[T4.4](../../spec/records.md#t4-4)). A container that began empty takes its type from the place instead
([T6.1a](../../spec/records.md#t6-1a)), and the literals put in it are written at that type. A map of functions is never made
again (`keepsFunctions`): its type names each function put in it, and those keep their own types.

`Made.ty` joins the literals of a list to one type, so `["a", "b"]` is a `string[]`. `Made.exact` keeps up to 32
numbers and texts of one place apart, for a place that takes only some, and `exactly` adds what was put in since (`Walk.within`). A part
whose literal is not known makes the whole not known, and a container that is still empty adds nothing to the rest.
`exact` is asked only where `ty` is refused, since a list that no place gives a type is of the joined one.

A `const` of one text is that text (`Binding.text`), as one of a number is that number (`Binding.tree`). They
are two fields because a tree is arithmetic, which adapts to a number type, and a text has only its literal
type and `string`. A name for a text goes to no nominal type (`Value.called`, [T10.2](../../spec/functions.md#t10-2)).

A variable that functions share is made at a wider type by a use of its own name (`compiler/core/record.vl:Instance.raised`),
and one that a function only reads by a use inside it (`compiler/core/functions.vl:bringAround`). A new list or record that
holds a shared variable's value lists it (`Made.held`), and is never made at a type which that value does not have. A `const`
with no type that begins as another name's value is made again by way of that name (`compiler/core/stmts.vl:cellBody`), so both
hold it at one type. A place that only reads a list, map or set in a record leaves it writable (`made.vl:writableFor`) where
its elements keep their type, or are functions whose type is written there. So `const c: { fs: readonly i32[] } = r` takes nothing
from `r`, and `c.fs = x` is refused for a `readonly` `x`.

**Containers that start empty** have [a page of their own](empty-lists.md), and so have [tests of them](tested-empty.md).

**An empty container that goes to a place with open parts,** as `const m = Map()` after `m["a"] = 1` in a call of
`f<V>(m: Map<string, V>)`. The place's own parts have no type before the next round either, so this round asks nothing
of how the container is made (`compiler/core/into_places.vl:remade`). The instance's parts are paired with those of the type
that it was asked with, by the slot that `anyOpen` gave each place, two where one part stands at two places
(`compiler/core/opens.vl:askedParts`), and the call joins the argument's to them (`calls.vl:run`). So no part is paired
with another one of the instance. A part inside a declared function's type has no slot and keeps its name. A parameter
whose written type has none of the call's type parameters is not paired so: the function around hears of the argument
where it is delivered. A part of the module that takes a part of a walk, as the `V` of `Map<string, V[]>`, makes that
one a part of the module too, since it outlives the walk (`compiler/core/opens.vl:outliving`).

**An empty container that a function's result captured.** In `function store() { const log = []; return { add: (n: i32) =>
{ log.push(n) } } }` the walk of `add` comes after that of `store` has ended. What it gives `log` is kept in `Run.filled`,
and the next round of the module walks `store` with it (`compiler/core/into_places.vl:noteRises`). Where that
holds another open part, as after `log.push([])`, a round more puts in what uses gave this one
(`compiler/core/opens.vl:fillInside`). A variable that functions share keeps the functions it was given from round to round,
so the lists that those captured begin with their types too (`compiler/core/values.vl:raise`). Where `add` is an
argument of a call, the function around it is still being walked, and is walked again. The type of a function names the open
parts that it captured (`compiler/core/closures.vl:nameOf`), so each instance of `store` has an `add` of its own. A module above can't say
what an export's `log` holds ([M7.1](../../spec/modules.md#m7-1)). So where nothing in the module calls such a function, it
is walked at the types it is written with (`compiler/core/export_slots.vl:fillShown`). What a module makes by calling a
function of one below is its own to settle (`OpenType.home`).

**`map` and `filter` of a list that stays empty.** Where nothing gives a list an element type, no element ever reaches
the function, so it is walked with an element that may be anything, for what is wrong in it at any type, and the result
is another empty list (`compiler/core/list_calls.vl:ofNone`). Its element type is what the function's written result says, or else open. The same list
(`emptyList`) is the result of `map` with a function that never comes back, and the code after either call is reached.

**Loops over strings.** `for c, i in s` gives each code point and its number
(`compiler/core/stmts.vl:textLoop`). It reads one that is a single byte as it is, and has any other decoded.

**Lists out of lists.** `compiler/core/build_lists.vl` evaluates every part first and puts the list together after. A
list stored as the new one is copied whole; any other is read element by element, and each element goes into its slot
like any value. A list that came out of a slot may be stored either way, and the walk cannot know. `likeNew` writes
both, behind a read of a variable that says whether that slot's lists are stored as a new one is (`ALIKE`).
`compiler/core/unit.vl:factOf` answers it from the program's layouts and keeps one of the two.

**Filling a list.** An empty list inside a function, with a range loop as the next statement, is made with room for what
that loop pushes (`compiler/core/stmts.vl:pushesOf`). Where all of it is sure to come and nothing else in the loop names
the list, the list has its length from the start: each `push` stores at a counter that no turn takes past that length,
so with no bounds check (`countStored`), and no one can see the elements that are still missing. A `break`, a write to a
loop's variable, or a function of the block that names the list leaves plain pushes.

**Reads that may find nothing.** `xs.pop() ?? d`, `xs.get(i) == null` and a `pop()` as a statement say what happens
then, so the read hands them its test and the code that takes the value (`compiler/core/walk_state.vl:Maybe`), and no value
that may be null is made. That a list holds something ([N3.5](../../spec/narrowing.md#n3-5)) is a fact about a part of
it (`compiler/core/nulls.vl:filledAt`), so conditions, paths, loops and functions treat it as they treat any other. A
test of its length (`compiler/core/nonempty.vl:givesEmpty`) and a `push` that is a statement of its own show it.
`compiler/core/code.vl:stmt` counts, for every statement it writes, whether a list may have got shorter, and
`nulls.vl:taken` ends the fact by that count.

**Maps.** A map keeps its keys as a list of its keys' type is kept, and its values likewise; a set has the keys alone
(`compiler/core/unit.vl:mintedMap`, `compiler/ir_unit_map.vl:unitMap`). Booleans and small integers are the exception: a list packs them
(`compiler/core/unit.vl:mintedList`), and a map has them as `i32`s, which `keys()` and `values()` copy into the list. So what a map stores is answered by the rules of lists, and a value goes into one
through `intoSlot`. The list that `values()` or `keys()` gives of a tested map is shown to hold what the test showed of
the map; where that is small integers, it is a new packed one. A read finds the entry, which is its test, and then takes the value (`compiler/core/maps.vl:readEntry`). What a container of a nominal type is made of is what its base is: the walk
asks `fits.vl:madeKind`, and a search through all parts of a type goes on into the base (`glance.vl:mapsIn`,
`equals.vl:readsApart`).

**Equality.** The walk decides only whether two types may be compared (`compiler/core/overlaps.vl:overlap`): two number
types, two types with no value in common, and two that would compare functions or vectors are refused. It leaves the
compare as one operation. Once every storage is known, `withEquals` writes one function for each pair of types that are
met. It compares lists by length and element, records field by field, and maps and sets by looking up each key of one in
the other: as it is where the two store keys alike, a number as the type of the other's keys (`map_views.vl:keyFor`),
and any other key by trying each. Records are equal by their fields, whatever types those have
([T4.3](../../spec/records.md#t4-3)): a side that may have several layouts is first told apart by its layout, and fields
that its place does not name count. So the type of a slot rules out only what no layout there can equal
(`overlaps.vl:canBeEqual`). Where the two types that the program compares name other fields in the records at one place,
or a `new` type there beside another type, those are unequal ([E3.1a](../../spec/expressions.md#e3-1a)), which nothing
stored says: such a compare reads both sides at the types of their places (`Mode.placed`). Two parts that one member of
both types takes are compared by what they hold (`overlaps.vl:areOfOne`), asked again at each union on the way down. A
field that no place shows is unequal to one with numbers of another type (`Mode.strict`), as its two stored types say.
So are numbers in a part of several types, which is compared member by member (`tests.vl:pair`). Only its place or the
box of a union says of what type an empty list is. `overlaps.vl:areOthers` says it of two places, and `joining` of two
members of one union, also for keys (`equals.vl:bothAre`), by the types of the places whatever a test showed. Members
that share a value link others, as `==` has to be transitive for keys. Where only their parts together do, any two empty
ones in them are equal (`Mode.alike`). A field that no place shows is compared by its own two types
(`overlaps.vl:shareNullAlone`). `joining` takes a literal or nominal type as its base and leaves out field names, as
storage does, else `a == b` and `[a] == [b]` would differ; also for a value beside a member's own type (`areInOne`).
[What tests showed](tested-empty.md) changes none of this. A list beside a union in which no list shares a value with it
is refused (`tests.vl:haveCommon`). Two members with numbers of two types in the same part are equal only where that
part is null in both (`equals.vl:bothAre`). A [`readonly` field](readonly.md) is compared as its place names it. Two
maps that are stored alike, or that hold numbers of one type at most (`equals.vl:areAsStored`), are compared as they are
stored, unless their places link empty ones (`linkEmpty`). A value written out beside one that has a type is made at
that type first. `beside.vl:besideMade` is one walk over the two, which says for each part the type to make it at, or
why the two can't be compared: numbers of two types, a number that the narrow width does not have, or several members of
a union that it could be. What comes from elsewhere keeps its type (`Made.named`), in its own arm or element alone (`Made.parts`, a tree). A constant with a name
or in a choice is made at the base, and compared as the `new` type that is beside it (`Beside.told`): only that member
becomes its base, and the others are as the place has them (`beside.vl:placed`). Beside a `new` type and another number
type, a number is of the other type, as when it is stored. The round that makes the value notes what it is compared at
(`Walked.compared`), and where the two are stored differently the program is refused. Beside a small integer, one that
isn't written out makes the compare go by value (`byValue` in `overlap`).

**Keys.** The runtime's own helpers hash and compare keys (`compiler/ir_helper.vl:keyHashFnCode`; [identity maps](identity-keys.md)), since a key's floats
follow another rule ([T7.3](../../spec/records.md#t7-3)). They read neither the core's boxes nor a map, so for keys that
are or hold one, a `readonly` list or records of several layouts, or for keys whose type holds itself
(`compiler/core/equals.vl:ownKeyAt`), the program has two functions of its own: `equals.vl:wholeHash`, and the compare
of two values as keys (`Mode.keys`), where a `NaN` is itself. `withEquals` adds both for each map type that the program
names, and `unit.vl:mintedMap` tells the helpers their numbers (`compiler/ir_eq.vl:keyFnsAre`). Two keys that are one
have one hash: a sum over the parts, each mixed with a code of its place (`equals.vl:hashOf`). The code comes from a
field's place in the order of the names, an element's index, or a map's key, so the order in which the parts are done
doesn't matter. Numbers in a list, map or set are hashed as `f64`, as a `readonly` one may hold narrower ones.

**Values that hold their own type**, as a chain or a tree does, have [their own page](deep-compares.md): what `==` and a
key's hash do there. So has [the function for `==` of two large unions](union-compares.md).

**Walks over a map.** A walk (`compiler/core/stmts.vl:mapLoop`) asks at each entry whether it is live, and after its
body whether the entries have moved. The questions are written by name, and `compiler/core/map_steps.vl:addReads` turns
them into code once the whole program is known: where nothing is ever deleted or cleared, they are left out.

**Maps read as another type.** A slot of type `readonly Map<K, V | null>` also takes a `Map<K, V>`, which may be stored
another way. The walk writes each read of such a slot as it writes any other. Once every storage is known,
`map_views.vl:viewOf` finds the reads whose map may have several layouts, and `viewFunction` writes one function for
each kind of read and type of slot: it tests which layout the map has (`by_layout.vl:asEach`), reads it at its own type,
and gives the result at the slot's. A part goes there by how the two are stored, as an element of such a list does
(`unions.vl:inSlotOf`, `boxes.vl:crossed`): a storage's type doesn't say which text a field is. Which member of a union
it goes to is asked of the types, without the literals and nominal types that a storage doesn't keep
(`unions.vl:memberFor`), and it is delivered as that. `unit.vl:viewCall` calls it in place of the read. A record stored
as none of the keys is may still equal one: `equals.vl:entryOf` tries each. Where the walk knows the set's own type,
`compiler/core/maps.vl:hasEach` asks by each type that the key may have, and a type that the set can't hold gives false.
A key is walked at the view's type, and a number is one of those (`maps.vl:typeOfKey`), and where the stored set would
take it as another (`isPastKeys`), `hasEach` answers or refuses it. A number of a wider type is in the set if it
converts to the set's own exactly (`compiler/core/casts.vl:exactly`). No write goes through a `readonly` slot.

**Containers in a slot of a union.** A list, map or set put there is logged at the members of its own layout alone
(`storage.vl:pairsFresh`), since a test keeps a container's own type (`types.vl:provedAs`). So where the slot's type has
no nominal type, a write to a container that is itself a member finds one layout. Where a nominal type is anywhere in it
(`fits.vl:holdsName`), or no member has the container's layout, the container is logged at every member that it may pass
as: a test of what holds a nominal type doesn't see the name. A read past a test of a record, list or map gives a part at the type
that the test showed, so the slot is told the layout of each container that the part's type has. That is no put, and no
write is judged by it (`storage.vl:readAs`).

**Two storages with one content.** Two types can come out as one storage, as a list that nothing is put in and an
`i32[]` do. `compiler/core/unit.vl:filled` gives both the first one's representation.

**Fields of several layouts.** `compiler/core/parts.vl:partFunction` writes the read, ahead of the callers it is copied
into. A layout whose part the field's storage can't hold or convert is another member's: it traps (`unit.vl:partOf`).

## Prevents by construction

- A value that is put in a slot and that the program's layouts don't know of.
- A small integer that holds a number outside its type, whichever way it was stored.
- A record type that one module's code tests for and another module's edit makes incomplete.
- An error that comes or goes with how a type is stored, but for a method of one of several lists (Gaps).
- A value in a list, map or set that its own type doesn't take, written past a test for another type stored as one with it.
- A new value that one holder has at one type and another holder at a second.
- A record literal at a member of its place that lacks one of its fields ([T4.4](../../spec/records.md#t4-4); two Gaps).
- A number read from a map, or asked of a set through a view, as another type than it is stored as, or than the view gives it.
- A map or set of a nominal type whose keys are stored, hashed or compared in another way than its base's.
- A part of a value written out in a `==` that is made at another type than the rest was judged by, or is cut.
- Two values that `==` finds equal though no type of one place's is the other's, or unequal though one type has both:
  `haveOtherNames` alone says that the places of parts count, and `areOfOne` alone where they stop to.
- Numbers of two types that a `==` finds equal in one part of two unions: `haveOtherNumbers` makes that compare strict,
  and `overlaps.vl:areNeverOne` says for two members (`equality.vl:unlike`) whether they are never equal.
- Two empty lists, maps or sets of one union that a `==` finds equal and a `==` of parts or keys doesn't: `joining` alone
  answers for all of them.

## How it is checked

`tests/vl/core/linked/containers.vl`, `tests/vl/core/linked/maps.vl` and `tests/vl/core/linked/equals.vl` compile small
programs, load what comes out and compare their output or their refusal, and `tests/vl/core/storage.test.vl` asks `brokenBy`
directly. Random values of one type are compared, and used as keys, where the answer is known from how they were made.

## Gaps

- What functions share takes `readonly` from a place that only reads it inside a list, map or set, or as a wider type: with
  `const c: readonly (readonly i32[])[] = r`, `r[0][0] = 2` is refused, and with `const c: { fs: readonly (string | null)[] }
  = r` for `{ fs: ["a"] }` or `{ fs: [] }`, `r.fs.push("b")` is, and `r.fs = ys` for a `string[]` is taken. A list of
  functions that the place reads as functions of a written type is the other way round, unless the place adds null to them.
- A method of one of several lists that are stored apart is "no method": `xs.push(2)` for `xs: i32[] | (i32 | string)[]`,
  though `xs[0] = 2` is taken.
- A new list, map or set, or a record with one or with a field that may be null, written out where one of several types
  stored as one takes it, as `xs.push(["a"])` for `string[][] | K[][]` or `xs.push(...["a"])` for `string[] | K[]`, is
  made at one of the types and refused.
- `has`, `add` and `delete` on one of several sets of records are refused as not built.
- A record literal for a parameter with type parameters is made before its place is known, and keeps a field that its member
  lacks where `checkFields` can't see it: at a field left out, or at what a variable or a call gives. Making it later ends this.
- So does a literal inside one that several members can be, where their types for the field differ, or in a lambda there.
- A test of a record or a list that holds a container of a nominal type, as `{ m: N | B }` for `{ m: B }`, takes it for a
  `B`. A read of it can then trap, and a write put in what `N` does not hold.
- A write to or `delete` on `Map<string, C> | Map<string, C | null>` out of a slot is refused, as not built or for a null
  that it can't hold, where `C` or one of the maps has a nominal type.
- An empty container goes to the one member that isn't nominal though a nominal one takes it too: `Map()` or `Set()` at
  `N | Map<string, boolean>`, a variable that holds an empty list, `[[]]`, and `[]` beside a nominal type made of a
  union. Only an `[]` beside nominal lists is refused as one of several.
- A record that holds one of two containers, as `({ b: i32[] } | { b: (i32 | null)[] })[]` or a list of either, is given the layouts of both
  in its field. A read of `b` stops the compiler, and a write to such a container that only one type takes is refused.
- A map whose values, or a set whose elements, may be one of two members of a union is refused where the storage doesn't
  say which, as one of them names a literal or a nominal type (`unions.vl:memberFor`).
- A list whose type a call left out goes to a place with a written list type, which may then put values in it: `const s:
  i32[] = r` for `r = none(null)`. A write through its own name is still refused.
- Such a list also takes a value in a generic function that it is given to, as `insert`, through a function that a call
  returned, and by the name of a choice or a list that it is in.
- An empty `[]` as the argument leaves a type parameter open and not `never`: `g([])` for `g<A>(v: A[]): A[]` takes the
  type of the first value put in.
- A read of a field of a slot with several layouts costs a test per layout, and a write a call as well.
- Refused: a key with a `readonly` number that a view reads as another type, or a `new` union with a number beside a literal one.
- The variable of a range is of a literal type only where it goes to one as it is: not by another name, in a lambda or beside another type.
- A call not known to be calm (`compiler/ir_effect.vl:irIsCalm`) ends what is known of a list's length in any case.
- `fixedSet` and `readFixed` each look for what makes a constant record. Where they differ, the build is refused.
- The first place decides all fields of a new value: `next: null` is null alone after it, a `readonly` field stays so.
- `made.vl` (`eitherType`, `settled`, `ofKind`, `withRest`) and `opens.vl:tell` ask for each form of type by an `if`, so
  a new form is not found missing by the compiler.
- A write that would break a record names the first place that puts one of that type in a slot, an import's before others.
- `function f(p) { return p.length.nosuch }` is accepted while nothing calls it: no type is known for `p.length`.
- `x == y` is false where nothing stored says which member of its union a value is, and only the first of them is kept
  apart from the other side by a `new` type: for one `{ z: A }` as an `{ readonly z: i32 } | { z: A }` and as an
  `{ readonly z: A } | { z: A }`, `type A = new i32`.
- An `i32[]` seen as a `readonly f64[]` is unequal to the same numbers in a list with elements of several types, as an
  `(f64 | string)[]`: its elements are told apart from an `f64` as they are stored.
- Refused as not built: a constant in a list or a record written out beside a union of which several members could take it,
  one of them with a `new` type, as `p == [four]` for `M[] | u8[]`, `X | f64[]` or `M[] | (M | null)[]`; a text beside
  `{ a: S | null } | { a: string | f64 }`; a null and a number for `(M[][] | N[] | f64)[]` with `N` as `new (M | null)`.
- So is a choice of two records written out beside a `new` type where a part is a constant in one arm and a variable of the
  base in the other, as `u == if c { { id: 1 } } else { { id: i } }` for a `u: { id: Id }`. Two lists of such records are refused
  too; two lists of plain values have the type of the variable and are unequal.
- So are some choices whose arms are made as one type, beside a union with a `new` type in it (`type Id = new i32`), where
  the parts of each arm are not told apart. Examples of `x == if c { … } else { … }`:
  - the same fields, a whole number in one: `{ k: 1 }` and `{ k: 2.5 }`, `x: { k: Id } | { k: f64 }`;
  - two lists: `[1]` and `["a"]`, `x: Id[] | (string | f64)[]`.
- So are two lists written out where one has an element from elsewhere and another with the same fields that is written there,
  if the elements are a union or a part of theirs may be null: `[{ name: "o", id: 1 }, { name: "p", id: 2 }] == [op, { name:
  "p", id: 2 }]` for an `op: { name: string, id: Id | null }`. Most other lists of this form are compared.
- So is a choice between two records with different fields and a null arm, with `!` or `??` after it, in a list or a record
  written out, beside a union with a `new` type in it: `[(if a { { id: 1, name: "n" } } else if b { { size: 1 } } else { null
  })!] == [x]` for an `x: { id: Id, name: string } | { size: i32 }`. The message is mostly that another type was expected.
  Outside a list or a record it is compared.
