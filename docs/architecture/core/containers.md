# Lists, records, maps and sets in the core (`core-containers`)

[Architecture](../README.md) › [`core`](README.md) › `core-containers`

**Status:** partial. Lists, small-integer lists, records, maps and sets: literals, spreads, `+`, rest parameters, reads,
writes, walks, `==`, `===` and the methods of each. Every other operation is refused by name.

**Invariant.** Every element or field that a program puts a value in is logged with the value's type: a value by
`intoSlot`, and a list copied whole by one write of its element type. The walk never sees how anything is stored, and
no refusal but one under Gaps depends on it. `==` and a key's hash give the answer, or the stop, of calls that take the
parts one after another, in a stack that doesn't depend on the value.

## Interface

- `compiler/core/lists.vl`: `intoSlot` and `intoPart` put a value in a slot. `slotOf`, `readOf`, `elementAt` and
  `inside` answer what is stored and what a read gives. `builtAt` names the type that a literal is built at.
- `compiler/core/build_lists.vl`: `listLiteral`, `partsOf` and `builtOf` make lists;
  `compiler/core/list_methods.vl:listMethod` is a method call on one.
- `compiler/core/records.vl:recordLiteral` makes a record.
- `compiler/core/maps.vl`: `newMap` makes a map or a set, `readEntry` and `writeEntry` are `m[k]`, `mapMethod` is a
  method call on one, and `walked` and `keyAt` are what a walk reads.
- `compiler/core/overlaps.vl`: `overlap` answers whether two types have a value in common.
- `compiler/core/beside.vl`: `besideMade` and `besideAsIs` answer what a value is beside another in a `==`.
- `compiler/core/equals.vl`: `withEquals` adds the functions that a program's compares and its maps' keys call.
- `compiler/core/deep.vl`: the forms of those functions for values that hold others of their own type.
- `compiler/core/map_views.vl`: `viewFunction` reads a `readonly` map or set that is stored as another type's.
- `compiler/core/opens.vl`: `openAt`, `rise` and `toldBy` give an empty list its type.
- `compiler/core/made.vl`: `madeAt` answers the type a new value can be made at.
- `compiler/core/fixed_records.vl`: `fixedSet` decides which variables hold a constant record;
  `compiler/core/unit.vl:globalEntry` writes it in the file and `readFixed` has the code read it.
- `compiler/core/values.vl:Maybe` is a read that may find nothing.

## How it works

**Into a slot.** `compiler/core/lists.vl:intoSlot` takes each value that a literal, an assignment or a `push` puts in
a list or a record. It delivers the value, which is where a mistake is reported, at the value's own node, and logs the
put (`compiler/core/storage.vl:putInto`). What a list stores (`slotOf`) and what reading it gives (`readOf`) are two
questions: a `u8[]` stores a byte and gives an `i32`, and a `K[]` stores a `K` and gives "a `K`, or any narrower value
put there".

**What a place knows, and what a value is.** After `const k: K = w`, `k.x` reads the record `w` itself, whose type may
have more fields than `K`. The view keeps both types: the one its place knows says which fields the text may name, and
its own says where they are. A `let`, a written result or a parameter that is assigned has the one record's type while
it only ever holds that record, and "what a slot of `K` gives" once two meet (`compiler/core/values.vl:oneOf`).

**Writes.** `compiler/core/lists.vl:intoPart` judges a write to a part.

- Where the receiver is known to be one record or list, its own type decides: a part that it stores
  at a narrower type takes only a value of that very type.
- Where the receiver came out of a slot, other values may be in slots of that type. The walk logs the write
  (`Instance.writes`), and `compiler/core/writes.vl:brokenWrites` asks `brokenBy` about each once all logs are closed.
  Each module is judged by its own logs and those of its imports, so an unrelated module changes nothing. The fault is
  at the write, or at the put where an import writes, or at the import where one import writes what another puts.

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
global then holds the object from the start (`compiler/core/unit.vl:putFixed`), so a read of one tests for no
null. The object is the same for the whole run, and its fields can change as any other's. A variable that is set
twice, one that the host sees, and a list of records are set by the start.

**Order.** A literal's fields are computed as written and stored in the type's order, so values that a later field
could change wait in variables. `xs[i] = e` computes `xs`, `i` and `e`, then checks the index and stores. `xs[i] op=
e` computes the place once.

**Small integers.** A `u8`, `i8`, `u16` or `i16` ([T1.3](../../spec/types.md#t1-3)) reads as an `i32`. A list
stores each in one or two bytes, which keep the low bits. A field of a `flat` record has the room of an `i32`,
so what goes into it is cut first (`compiler/core/lists.vl:intoField`). A list literal at a union of such lists is
the one that holds each number written in it, and is refused where none or several do (`build_lists.vl:smallIn`).

**Lists that start empty.** The element type of `[]` is a name of its own that stands for nothing yet
(`compiler/core/opens.vl`), and it goes wherever the list goes. A use gives the name a type
(`compiler/core/opens.vl:rise`), and the function is walked again with it, so every error comes from the last walk
alone. A type only rises. Two names that meet are one from then on. A call tells its caller what it did with the names
in its arguments (`compiler/core/opens.vl:toldBy`). Where a name with a type gets another, what gave each decides:

| has its type from | a `readonly` place | a number written out | another value written | a slot of a settled type | a place the whole list goes to |
|---|---|---|---|---|---|
| a list of zeros that no use types | changes | changes | changes | changes | changes |
| a `readonly` place | stays | changes | changes | changes | changes |
| a number written out | stays | widens, `i64` to `f64` too | widens, or another number type | changes | changes |
| another value written | stays | widens, a number only | widens | changes | changes |
| a slot of a settled type | stays | stays | stays | stays | changes |
| a place the whole list goes to | stays | stays | stays | stays | stays |

A slot counts only where it would refuse the list as it is (`lists.vl:intoSlot`).

A list of zeros that no use gives a type (`compiler/core/floor.vl`) is an `i32[]` until any of these does.

After null alone, the first other value `T` gives the name `T | null`.

A test shows the elements of such a list at the type that it asks for. The name takes that type where the list goes to a
place or is written there (`opens.vl:tell`, `lists.vl:intoPart`), and stays open where it is only read.

A list of three or more of the program's functions takes their union at once, which is what meeting them one by one gives,
unless two of them can't be told apart: those are met one by one, so that the fault names them
(`compiler/core/build_lists.vl:typeOfAll`).

**A type parameter that a call leaves out** is `never` ([T9.6](../../spec/functions.md#t9-6)): `none(null)` for
`function none<T>(t: T | null): T[]` gives a list that takes nothing. It is an open part with a mark
(`OpenType.isLeft`, set by `generics.vl:isLeftOut` where an argument goes whole to a member of the union that is not
the type parameter's, and nothing else says a type), so a spread, a choice and a place with a type treat it as one. What
puts a value in a place by the name of the list (`push`, an index, a field) calls `opens.vl:putsIn`, which notes the
first value that would go in such a part, and `stmts.vl:refusePuts` refuses it at the end of the walk.

Each use notes the test that it stands under (`opens.vl:usedIn`). Where two tests need types of which neither fits the
other, and no use outside a test says which, the second use is refused (T6.1a), or the call where a function has both
(`opens.vl:apartIn`).

"Widens": to a type that takes the one it has. A written value that fits a type a number gave leaves that type and
becomes what gave it.

**Literals at a wider type.** A new value takes the type of the first place that refuses it, everywhere that
holds it, or the program is refused: it is never made at a type that one of its holders does not have. A value
that only the expression at hand holds carries `Made` (`compiler/core/made.vl`): the literals, `Map()`s and
calls that made it, and its type with every number written out still open. Where a place refuses the value as it is, `madeAt` answers the type it can be made at,
and the next walk makes it so. A call whose result is new asks for another instance, which makes it at
the type asked for.

What a value is made of goes where the value goes. An element, or a map's value, names the container it came
out of (`Made.lists`), so a place that gives the element a type gives it to the container
(`compiler/core/values.vl:findMade`). A choice is made of both its arms, and a null arm adds nothing. A call
that gives an argument back is made of that argument, and so is one whose result and one parameter are
written as the same type parameter (`compiler/core/calls.vl:onlyFrom`). One with a name, or in a container,
takes no more fields (`handedBack`, `madeElement`, [T4.4](../../spec/records.md#t4-4)). A container that began
empty takes its type from the place instead ([T6.1a](../../spec/records.md#t6-1a)), and the literals put in it are
written at that type. A map of functions is never made again (`keepsFunctions`): its type names each function put in it, and those keep their own types.

`Made.ty` joins the literals of a list to one type, so `["a", "b"]` is a `string[]`. `Made.exact` keeps up to 32
numbers and texts of one place apart, for a place that takes only some, and `exactly` adds what was put in since (`Walk.within`). A part
whose literal is not known makes the whole not known, and a container that is still empty adds nothing to the rest.
`exact` is asked only where `ty` is refused, since a list that no place gives a type is of the joined one.

A `const` of one text is that text (`Binding.text`), as one of a number is that number (`Binding.tree`). They
are two fields because a tree is arithmetic, which adapts to a number type, and a text has only its literal
type and `string`. A name for a text goes to no nominal type (`Value.called`, [T10.2](../../spec/functions.md#t10-2)).

A variable that functions share is made at a wider type by a use of its own name
(`compiler/core/record.vl:Instance.raised`), and one that a function only reads by a use inside it
(`compiler/core/functions.vl:bringAround`). A new list or record that holds a shared variable's value lists it
(`Made.held`), and is never made at a type which that value does not have. A `const` with no type that begins as another
name's value is made again by way of that name (`compiler/core/stmts.vl:cellBody`), so both hold it at one type.

**Tests of an empty container.** In the arm of a type test, a use of a container that nothing gave a type yet gives it
the tested one ([T6.1a](../../spec/records.md#t6-1a)). `OpenType.arm` says that only arms did, and `OpenType.outside`
that a use elsewhere decides, which drops what the arms gave (`compiler/core/opens.vl:usedOutside`). Code that only
looks into the container gets another one, as empty, of the tested type or else of what the code asks for
(`compiler/core/build_lists.vl:lookedAt`), whose parts go by the parts they stand for (`opens.vl:apartFrom`). One that
holds functions stays the container it is, since what is read of it may be given another function. A std function does
so where its body says no more of its first parameter than `.length`, an index or a `for`
(`compiler/core/bodies.vl:looksIn`), and one whose parameter is a `readonly T[]` does where arms gave the type
(`onlyRead`).

**An empty container that goes to a place with open parts,** as `const m = Map()` after `m["a"] = 1` in a call of
`f<V>(m: Map<string, V>)`. The place's own parts have no type before the next round either, so this round asks nothing
of how the container is made (`compiler/core/values.vl:remade`). The instance's parts are paired with those of the type
that it was asked with, by the slot that `anyOpen` gave each place, two where one part stands at two places
(`compiler/core/opens.vl:askedParts`), and the call joins the argument's to them (`calls.vl:run`). So no part is paired
with another one of the instance. A part inside a declared function's type has no slot and keeps its name. A parameter
whose written type has none of the call's type parameters is not paired so: the function around hears of the argument
where it is delivered. A part of the module that takes a part of a walk, as the `V` of `Map<string, V[]>`, makes that
one a part of the module too, since it outlives the walk (`compiler/core/opens.vl:outliving`).

**An empty container that a function's result captured.** In `function store() { const log = []; return { add: (n: i32) =>
{ log.push(n) } } }` the walk of `add` comes after that of `store` has ended. What it gives `log` is kept in `Run.filled`,
and the next round of the module walks `store` with it (`compiler/core/values.vl:noteRises`). Where that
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
is another empty list (`compiler/core/list_calls.vl:ofNone`). Its element type is what the function's written result says, or else open.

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
then, so the read hands them its test and the code that takes the value (`compiler/core/values.vl:Maybe`), and no value
that may be null is made. `compiler/core/nonempty.vl` holds which lists are known to hold something
([N3.5](../../spec/narrowing.md#n3-5)). Only a test in a condition and a `push` that is a statement of its own show it,
and `compiler/core/code.vl:stmt` counts, for every statement it writes, whether the fact may have ended.

**Maps.** A map keeps its keys as a list of its keys' type is kept, and its values likewise; a set has the keys alone
(`compiler/core/unit.vl:mintedMap`, `compiler/ir_unit_map.vl:unitMap`). Booleans are the exception: a `boolean[]` is on
the type of a `u8[]`, one byte each (`compiler/core/unit.vl:mintedList`), and a map has them as `i32`s, which `keys()`
and `values()` copy into bytes. So what a map stores is answered by the rules of lists, and a value goes into one
through `intoSlot`. The list that `values()` or `keys()` gives of a tested map is shown to hold what the test showed of
the map. A read finds the entry, which is its test, and then takes the value (`compiler/core/maps.vl:readEntry`).

**Equality.** The walk decides only whether two types may be compared (`compiler/core/overlaps.vl:overlap`): two number
types, two types with no value in common, and two that would compare functions or vectors are refused. It leaves the
compare as one operation. Once every storage is known, `withEquals` writes one function for each pair of types that are
met. It compares lists by length and element, records field by field, and maps and sets by looking up each key of one in
the other: as it is where the two store keys alike, a number as the type of the other's keys (`map_views.vl:keyFor`),
and any other key by trying each. Records are equal by their fields, whatever types those have
([T4.3](../../spec/records.md#t4-3)): a side that may have several layouts is first told apart by its layout, and fields
that its place does not name count. Numbers of two types are never equal there (`glance.vl:Mode`), nor in a part of
several types, which is compared member by member (`tests.vl:pair`). Two members with numbers of two types in the same
part are equal only where that part is null or empty in both (`overlaps.vl:clash`). A [`readonly` field](readonly.md) is
compared as its place names it. Where a place has one, the parts of both maps are read at the types of their places
(`equals.vl:seenAt`), and so are those that a hash takes. Two maps that are stored alike, or that hold numbers of one
type at most (`equals.vl:haveOneNumber`), are compared as they are stored. A value written out beside one that has a
type is made at that type first. `beside.vl:besideMade` is one walk over the two, which says for each part the type to
make it at, or why the two can't be compared: numbers of two types, a number that the narrow width does not have, or
several members of a union that it could be. What comes from elsewhere keeps its type (`Made.parts`, `Made.named`).
Where an integer that isn't written out goes beside a small one, the lists get an `i32` for each and the compare is by
value (`byValue` in `overlap`), so that nothing is cut.

**Keys.** The runtime's own helpers hash and compare keys (`compiler/ir_helper.vl:keyHashFnCode`), since a key's floats
follow another rule ([T7.3](../../spec/records.md#t7-3)). They read neither the core's boxes nor a map, so for keys that
are or hold one, a `readonly` list or records of several layouts, or for keys whose type holds itself
(`compiler/core/equals.vl:ownKeyAt`), the program has two functions of its own: `equals.vl:wholeHash`, and the compare
of two values as keys (`Mode.keys`), where a `NaN` is itself. `withEquals` adds both for each map type that the program
names, and `unit.vl:mintedMap` tells the helpers their numbers (`compiler/ir_eq.vl:keyFnsAre`). Two keys that are one
have one hash: a sum over the parts, each mixed with a code of its place (`equals.vl:hashOf`). The code comes from a
field's place in the order of the names, an element's index, or a map's key, so the order in which the parts are done
doesn't matter. Numbers in a list, map or set are hashed as `f64`, since a `readonly` one may hold narrower ones than
its type says.

**Values that hold their own type.** The functions for a chain or a tree call each other for the parts, in rings.
`deep.vl:ringsIn` finds the rings in the calls themselves, once all functions are written, and puts those that lead to
each other in one group. Each function of a group is written again in a form that also takes how many calls are open.
Past `DEEP` of them, `deep.vl:walkOf` takes over: a part's function then puts its values in a list and answers as if
they were equal, or 0 for a hash, and the walk does them one after another, a value's parts before what comes after it.
Only an answer that is joined to those of the other parts can wait so: where a key is tried against each key of another
map, the compare is asked whole (`glance.vl:Mode`). A record first compares the fields that can't hold their own type
(`equals.vl:holdsItself`), and then the others in their order.

The walk also holds one pair that it did above against those below it, and moves on to a deeper one each time the depth
has doubled. Values that are parts of themselves are met again that way, and the program stops, unless a part that
differs came first. It says why where its file asks the host for something (`unit.vl:canTell`), and else only stops.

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
(`unions.vl:memberFor`), and it is then delivered as that member. `unit.vl:viewCall` calls it in place of the read. A
key that such a map can't hold is in no entry. Where the walk knows the set's own type, `compiler/core/maps.vl:hasEach`
asks by each type that the key may have, and a type that the set can't hold gives false. A number of a wider type is one
of the set's where converting it to the set's own loses nothing (`compiler/core/casts.vl:exactly`). Nothing writes
through a `readonly` slot, so only reads need this.

**Two storages with one content.** Two types can come out as one storage, as a list that nothing is put in and an
`i32[]` do. `compiler/core/unit.vl:filled` gives both the first one's representation.

**Fields of several layouts.** `compiler/core/parts.vl:partFunction` writes the function that reads such a field. It is
made before the functions that call it, so that `compiler/ir_inline.vl` copies a small one into them.

## Prevents by construction

- A value that is put in a slot and that the program's layouts don't know of.
- A record type that one module's code tests for and another module's edit makes incomplete.
- An error that comes or goes with how a type is stored.
- A new value that one holder has at one type and another holder at a second.
- An empty list that no use can fill once the new value around it is made again, but for two gaps below: that type names
  the open parts of the function around, not an instance's (`calls.vl:run`), and `fits.vl:asWritten` keeps the names.
- A number read from a map as another type than the one that it is stored as.
- A compare or a hash whose stack grows with the value.
- A part of a value written out in a `==` that is made at another type than the rest was judged by, or is cut.

## How it is checked

`tests/vl/core/linked/containers.vl`, `tests/vl/core/linked/maps.vl` and `tests/vl/core/linked/equals.vl` compile small
programs, load what comes out and compare their output or their refusal, and `tests/vl/core/storage.test.vl` asks
`brokenBy` directly. Random programs with lists and records are compared with today's compiler: programs with more
fields than their slots name are compared with the same program without those fields. Random values of one type are
compared, and used as keys, where the answer is known from how they were made.

## Gaps

- Past `DEEP` calls, a map or set whose keys hold their own type is compared before the fields that wait in the list. If
  a key was changed to contain itself after it was put in, the compare stops, also where such a field differs.
- A map or set in a key asks for the hash and the compare of its own keys whole, which starts at no depth, so the stack
  would grow with keys in keys. No program gets there: a type that holds itself through a key is not built yet.
- A map whose values, or a set whose elements, may be one of two members of a union is refused where the storage doesn't
  say which, as one of them names a literal or a nominal type (`unions.vl:memberFor`). This refusal is of how the
  program stores it.
- Lists, maps and sets that show no `readonly` field are compared as they are stored, so parts of two nominal types over
  one base count as equal.
- Two lists, maps or sets are unequal where the record type of one names a field that the other's does not, though the
  records in them have the same fields: `{ n: i32, z: string }[]` beside `{ n: i32 }[]`.
- A map that begins empty and goes to a place `Map<string, V | null>` takes no null beside a value, so null and 2 are
  refused: a union of a part that is still open with null keeps only null.
- A list whose type a call left out goes to a place with a written list type, which may then put values in it: `const s:
  i32[] = r` for `r = none(null)`. A write through its own name is still refused.
- Such a list also takes a value in a generic function that it is given to, as `insert`, through a function that a call
  returned, and by the name of a choice or a list that it is in.
- An empty `[]` as the argument leaves a type parameter open and not `never`: `g([])` for `g<A>(v: A[]): A[]` takes the
  type of the first value put in.
- Slots are told apart by their type's shape, so a write in one list counts for the records of every list of that shape
  that the module or its imports fill.
- A read of a field of a slot with several layouts costs a test per layout, and a write a call as well.
- A map whose keys are records with lists of two number types in one field (`{ a: i32[] } | { a: f64[] }`) is refused,
  and so is `m[k] += v`.
- The variable of a range is of a literal type only where it goes to a place of one as it is: not through another name,
  in a lambda, or beside another type.
- A call not known to be calm (`compiler/ir_effect.vl:irIsCalm`) ends what is known of a list's length in any case.
- `fixedSet` and `readFixed` each look for what makes a constant record. Where they differ, the build is refused.
- An open part is lost inside a generic type's name (`B<T>`, `L<T> | null`, a generic `new`), and in an element of a list
  that a place makes again (`w: { n: f32 } = v[0]`). A call's new result with one is not made again at another number.
- The first place decides all fields of a new value: `next: null` is null alone after it, a `readonly` field stays so.
- Where a list that starts empty is given records with more and fewer fields, and is also passed to a `K[]` parameter,
  its type can come out as the narrower record, which refuses a later literal with more fields.
- Each step a new value can take carries `Made` by its own code. A step that drops it refuses the value at a wider type
  further on, though the literal itself would fit. One is a record that a second name holds and a lambda of the module's
  own code uses.
- `made.vl` (`eitherType`, `settled`, `ofKind`, `withRest`) and `opens.vl:tell` ask for each form of type by an `if`, so
  a new form is not found missing by the compiler.
- An object literal in an arm of an `if` that is an argument is refused where it sets a field that the parameter's type
  does not have. As the argument itself, it is accepted.
- A write that would break a record names the first place that puts a record of that type in a slot. That is an import's
  where the module and an import both put one.
- `function f(p) { return p.length.nosuch }` is accepted while nothing calls it: no type is known for `p.length`.
- `v == { k: s, x: 1 }` for `{ k: "a", x: i64 } | { k: "b", x: f64 }` is refused as not built.
