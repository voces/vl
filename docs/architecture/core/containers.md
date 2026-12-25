# Lists, records, maps and sets in the core (`core-containers`)

[Architecture](../README.md) › [`core`](README.md) › `core-containers`

**Status:** partial. Lists, small-integer lists, records, maps and sets: literals, spreads, `+`, rest
parameters, reads, writes, walks, `==`, `===` and the methods of each. Every other operation is
refused by name.

**Invariant.** Every element or field that a program puts a value in is logged with the value's type:
a value by `intoSlot`, and a list copied whole by one write of its element type. The walk never sees
how anything is stored, and no refusal depends on it.

## Interface

- `compiler/core/lists.vl`: `intoSlot` and `intoPart` put a value in a slot. `slotOf`, `readOf`,
  `elementAt` and `inside` answer what is stored and what a read gives. `builtAt` names the type that a
  literal is built at.
- `compiler/core/build_lists.vl`: `listLiteral`, `partsOf` and `builtOf` make lists;
  `compiler/core/list_methods.vl:listMethod` is a method call on one.
- `compiler/core/records.vl:recordLiteral` makes a record.
- `compiler/core/maps.vl`: `newMap` makes a map or a set, `readEntry` and `writeEntry` are `m[k]`,
  `mapMethod` is a method call on one, and `walked` and `keyAt` are what a walk reads.
- `compiler/core/equals.vl`: `overlap` answers whether two types have a value in common, and `withEquals`
  adds the functions that a program's compares call.
- `compiler/core/opens.vl`: `openAt`, `rise` and `toldBy` give an empty list its type.
- `compiler/core/made.vl`: `madeAt` answers the type a new value can be made at.
- `compiler/core/values.vl:Maybe` is a read that may find nothing.

## How it works

**Into a slot.** `compiler/core/lists.vl:intoSlot` takes each value that a literal, an assignment or
a `push` puts in a list or a record. It delivers the value, which is where a mistake is reported, at
the value's own node, and logs the put (`compiler/core/storage.vl:putInto`). What a list stores
(`slotOf`) and what reading it gives (`readOf`) are two questions: a `u8[]` stores a byte and gives
an `i32`, and a `K[]` stores a `K` and gives "a `K`, or any narrower value put there".

**What a place knows, and what a value is.** After `const k: K = w`, `k.x` reads the record `w`
itself, whose type may have more fields than `K`. The view keeps both types: the one its place knows
says which fields the text may name, and its own says where they are. A `let`, a written result or a
parameter that is assigned has the one record's type while it only ever holds that record, and "what
a slot of `K` gives" once two meet (`compiler/core/values.vl:oneOf`).

**Writes.** `compiler/core/lists.vl:intoPart` judges a write to a part.

- Where the receiver is known to be one record or list, its own type decides: a part that it stores
  at a narrower type takes only a value of that very type.
- Where the receiver came out of a slot, other values may be in slots of that type. The walk logs the
  write (`Instance.writes`), and `compiler/core/writes.vl:brokenWrites` asks `brokenBy` about each once
  all logs are closed. Each module is judged by its own logs and those of its imports, so an unrelated
  module changes nothing. The fault is at the write, or at the put where an import writes, or at the
  import where one import writes what another puts.

**Several layouts.** A slot that is given records of several types is one plain reference. After the
walk, `compiler/core/unit.vl` finds every read, write, index, length and `push` on such a value and
turns it into a call of a function made for that type and that part (`compiler/core/parts.vl`). The
function tests which layout it was given. A new layout changes these functions, and the code that
calls them stays as it is. Where a record goes from its own storage to such a slot, the same
reference changes its rep, and `compiler/core/retag.vl` writes that step out.

**Order.** A literal's fields are computed as written and stored in the type's order, so values that a
later field could change wait in variables. `xs[i] = e` computes `xs`, `i` and `e`, then checks the
index and stores. `xs[i] op= e` computes the place once.

**Lists that start empty.** The element type of `[]` is a name of its own that stands for nothing yet
(`compiler/core/opens.vl`), and it goes wherever the list goes. A use gives the name a type
(`compiler/core/opens.vl:rise`), and the function is walked again with it, so every error comes from the
last walk alone. A type only rises, in this order: what a `readonly` place says, a number written out,
another value written to it, a place that the whole list goes to. Two names that meet are one from
then on. A call tells its caller what it did with the names in its arguments
(`compiler/core/opens.vl:toldBy`).

**Literals at a wider type.** A value that only the expression at hand holds carries `Made`
(`compiler/core/made.vl`): the literals and calls that made it, and its type with every number written
out still open. Where a place refuses the value as it is, `madeAt` answers the type it can be made at,
and the next walk makes it so. A call whose result is new asks for another instance, which makes it at
the type asked for.

**Lists out of lists.** `compiler/core/build_lists.vl` evaluates every part first and puts the list
together after. A list stored as the new one is copied whole; any other is read element by element, and
each element goes into its slot like any value. So is a list that came out of a slot, whose layout only
the running program knows.

**Reads that may find nothing.** `xs.pop() ?? d`, `xs.get(i) == null` and a `pop()` as a statement say
what happens then, so the read hands them its test and the code that takes the value
(`compiler/core/values.vl:Maybe`), and no value that may be null is made. `compiler/core/nonempty.vl` holds
which lists are known to hold something ([N3.5](../../spec/narrowing.md#n3-5)). Only a test in a condition
and a `push` that is a statement of its own show it, and `compiler/core/code.vl:stmt` counts, for every
statement it writes, whether the fact may have ended.

**Maps.** A map keeps its keys as a list of its keys' type is kept, and its values likewise; a set has the
keys alone (`compiler/core/unit.vl:mintedMap`, `compiler/ir_unit_map.vl:unitMap`). So what a map stores is
answered by the rules of lists, and a value goes into one through `intoSlot`. A read finds the entry, which
is its test, and then takes the value (`compiler/core/maps.vl:readEntry`).

**Equality.** The walk decides only whether two types may be compared (`compiler/core/equals.vl:overlap`):
two number types and two types with no value in common are refused. It leaves the compare as one
operation. Once every storage is known, `withEquals` writes one function for each pair of types that are
met. It compares lists by length and element, records field by field, and maps and sets by looking up each
key of one in the other. Records are equal only at one type
([T4.3](../../spec/records.md#t4-3)), so a side that may have several layouts is first told apart by its
layout, and fields that its place does not name count.

**Keys.** The runtime's own helpers hash and compare keys (`compiler/ir_helper.vl:keyHashFnCode`), since a
key's floats follow another rule ([T7.3](../../spec/records.md#t7-3)). They read a key of several layouts
as a union whose member is told by its heap type (`compiler/ir_eq.vl:eqUnionSide`).

**Walks over a map.** A walk (`compiler/core/stmts.vl:mapLoop`) asks at each entry whether it is live, and
after its body whether the entries have moved. The questions are written by name, and
`compiler/core/map_steps.vl:addReads` turns them into code once the whole program is known: where nothing is
ever deleted or cleared, they are left out.

**Two storages with one content.** Two types can come out as one storage, as a list that nothing is put in and
an `i32[]` do. `compiler/core/unit.vl:filled` gives both the first one's representation.

**Fields of several layouts.** `compiler/core/parts.vl:partFunction` writes the function that reads such a
field. It is made before the functions that call it, so that `compiler/ir_inline.vl` copies a small one
into them.

## Prevents by construction

- A value that is put in a slot and that the program's layouts don't know of.
- A record type that one module's code tests for and another module's edit makes incomplete.
- An error that comes or goes with how a type is stored.

## How it is checked

`tests/vl/core/linked/containers.vl`, `tests/vl/core/linked/maps.vl` and
`tests/vl/core/linked/equals.vl` compile small programs, load what comes out and compare their output or
their refusal, and `tests/vl/core/storage.test.vl` asks `brokenBy` about each once
  all logs are closed. Each module is judged by its own logs and those of its imports, so an unrelated
  module changes nothing. The fault is at the write, or at the put where an import writes, or at the
  import where one import writes what another puts.

**Several layouts.** A slot that is given records of several types is one plain reference. After the
walk, `compiler/core/unit.vl` finds every read, write, index, length and `push` on such a value and
turns it into a call of a function made for that type and that part (`compiler/core/parts.vl`). The
function tests which layout it was given. A new layout changes these functions, and the code that
calls them stays as it is. Where a record goes from its own storage to such a slot, the same
reference changes its rep, and `compiler/core/retag.vl` writes that step out.

**Order.** A literal's fields are computed as written and stored in the type's order, so values that a
later field could change wait in variables. `xs[i] = e` computes `xs`, `i` and `e`, then checks the
index and stores. `xs[i] op= e` computes the place once.

**Lists that start empty.** The element type of `[]` is a name of its own that stands for nothing yet
(`compiler/core/opens.vl`), and it goes wherever the list goes. A use gives the name a type
(`compiler/core/opens.vl:rise`), and the function is walked again with it, so every error comes from the
last walk alone. A type only rises, in this order: what a `readonly` place says, a number written out,
another value written to it, a place that the whole list goes to. Two names that meet are one from
then on. A call tells its caller what it did with the names in its arguments
(`compiler/core/opens.vl:toldBy`).

**Literals at a wider type.** A value that only the expression at hand holds carries `Made`
(`compiler/core/made.vl`): the literals and calls that made it, and its type with every number written
out still open. Where a place refuses the value as it is, `madeAt` answers the type it can be made at,
and the next walk makes it so. A call whose result is new asks for another instance, which makes it at
the type asked for.

**Lists out of lists.** `compiler/core/build_lists.vl` evaluates every part first and puts the list
together after. A list stored as the new one is copied whole; any other is read element by element, and
each element goes into its slot like any value. So is a list that came out of a slot, whose layout only
the running program knows.

**Reads that may find nothing.** `xs.pop() ?? d`, `xs.get(i) == null` and a `pop()` as a statement say
what happens then, so the read hands them its test and the code that takes the value
(`compiler/core/values.vl:Maybe`), and no value that may be null is made. `compiler/core/nonempty.vl` holds
which lists are known to hold something ([N3.5](../../spec/narrowing.md#n3-5)). Only a test in a condition
and a `push` that is a statement of its own show it, and `compiler/core/code.vl:stmt` counts, for every
statement it writes, whether the fact may have ended.

**Maps.** A map keeps its keys as a list of its keys' type is kept, and its values likewise; a set has the
keys alone (`compiler/core/unit.vl:mintedMap`, `compiler/ir_unit_map.vl:unitMap`). So what a map stores is
answered by the rules of lists, and a value goes into one through `intoSlot`. A read finds the entry, which
is its test, and then takes the value (`compiler/core/maps.vl:readEntry`).

**Equality.** The walk decides only whether two types may be compared (`compiler/core/equals.vl:overlap`):
two number types and two types with no value in common are refused. It leaves the compare as one
operation. Once every storage is known, `withEquals` writes one function for each pair of types that are
met. It compares lists by length and element, records field by field, and maps and sets by looking up each
key of one in the other. Records are equal only at one type
([T4.3](../../spec/records.md#t4-3)), so a side that may have several layouts is first told apart by its
layout, and fields that its place does not name count.

**Keys.** The runtime's own helpers hash and compare keys (`compiler/ir_helper.vl:keyHashFnCode`), since a
key's floats follow another rule ([T7.3](../../spec/records.md#t7-3)). They read a key of several layouts
as a union whose member is told by its heap type (`compiler/ir_eq.vl:eqUnionSide`).

**Walks over a map.** A walk (`compiler/core/stmts.vl:mapLoop`) asks at each entry whether it is live, and
after its body whether the entries have moved. The questions are written by name, and
`compiler/core/map_steps.vl:addReads` turns them into code once the whole program is known: where nothing is
ever deleted or cleared, they are left out.

**Two storages with one content.** Two types can come out as one storage, as a list that nothing is put in and
an `i32[]` do. `compiler/core/unit.vl:filled` gives both the first one's representation.

**Fields of several layouts.** `compiler/core/parts.vl:partFunction` writes the function that reads such a
field. It is made before the functions that call it, so that `compiler/ir_inline.vl` copies a small one
into them.

## Prevents by construction

- A value that is put in a slot and that the program's layouts don't know of.
- A record type that one module's code tests for and another module's edit makes incomplete.
- An error that comes or goes with how a type is stored.

## How it is checked

<<<<<<< HEAD
`tests/vl/core/linked/containers.vl` and `tests/vl/core/linked/maps.vl` compile small programs, load what comes
=======
`tests/vl/core/linked/containers.vl`, `tests/vl/core/linked/maps.vl` and `tests/vl/core/linked/equals.vl` compile small programs, load what comes
>>>>>>> origin/master
out and compare their output or their refusal, and
`tests/vl/core/storage.test.vl` asks `brokenBy` directly. Random programs with lists and records are
compared with today's compiler: programs with more fields than their slots name are compared with
the same program without those fields. Random values of one type are compared, and used as keys, where the
answer is known from how they were made.

## Gaps

- Slots are told apart by their type's shape, so a write in one list counts for the records of every list of
  that shape that the module or its imports fill.
- A read of a field of a slot with several layouts costs a test per layout, and a write a call as well.
- A map whose keys are maps or sets is refused, and so is `m[k] += v`.
- Lists of several types and a value that may be null are refused.
- Any call ends what is known of a list's length, also one that can't shorten it.
- `typeof` in a declared type is refused, and so is `typeof` of anything but a variable or a field.
- Where a list that starts empty is given records with more and fewer fields, and is also passed to a `K[]`
  parameter, its type can come out as the narrower record, which refuses a later literal with more fields.
- `made.vl` (`eitherType`, `settled`, `ofKind`, `withRest`) and `opens.vl:tell` ask for each form of type by an
  `if`, so a new form is not found missing by the compiler.
- An object literal in an arm of an `if` that is an argument is refused where it sets a field that the
  parameter's type does not have. As the argument itself, it is accepted.
