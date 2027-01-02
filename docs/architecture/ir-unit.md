# Units with no checker types (`ir-unit`)

[Architecture](README.md) › `ir-unit`

**Status:** partial

**Invariant.** A unit's code is a function of its `IrFn`, the units offered before it that it calls, the
content of its reps, the heap types noted for them and whether the build is `-O`: it reads no checker
type and no syntax tree. What was compiled or lowered before it changes only the indexes in it, each of
which the caller is told, and the size at its start. Where `unitKept` answers a kept unit, lowering that function afresh in this
module gives the same code with the same names. Under `-O` a unit's code depends on every unit of the
module, and none is kept.

## How it works

`compiler/ir_unit.vl` is the one door. A producer imports it, `ir.vl`, `rep_node.vl` and
`ir_rep_store.vl`. For one module:

1. `unitsOpen` starts it, and gives the `Module` (`compiler/gen_state.vl`) that every function writing a part of
   it takes. It holds all that the code generator keeps: no file has a state of its own, save caches of operands and of numbers' texts by what they hold. `unitsOpen` takes the names of the functions, globals and
   table slots the producer gives out itself, in index order, what the host reaches (`umExports`,
   `umHostGlobals`; the table must not be exported), which globals code sets before it reads them (`umCells`),
   and whether the build is `-O`. A name is made from content (the
   module and the declaration), so an edit elsewhere leaves it alone.
2. `repMint` gives a rep's id from its content. A rep that holds itself is asked for first
   (`repReserve`) and filled later (`repSet`), which fails where the content already has an id. Its
   content names its own id, so the producer keeps one reservation per such type.
3. `unitType` and `unitTypeSet` add a heap type (`compiler/heap_types.vl:HeapType`: its fields, what it extends, what can change), under a name of the same kind. `repStoreNote` says which heap type a rep is held
   on and, for a list, its backing array type; a string's is noted too, on `runtimeType("string")`. Every reader that goes from a rep to a heap asks this table.
4. `unitNew` makes an empty `IrFn`; the producer adds variables and nodes. A temp is read or dropped once, and the temps waiting to be read are read in
   the order they were made. It is read in the loop that makes it, not in one inside or around that. A unit
   that breaks this is invalid, and `unitCode` refuses it. A unit that may read a local before setting it reads zero there. It is
   never copied, and neither is one whose first write of a local does not come before every read.
   A local of a reference is read with no null check where an
   assignment comes before every read, in the read's own body or one around it
   (`compiler/ir_defuse.vl:irDuHeld`).
5. `unitCode` refuses a unit with an operation that no unit can use
   (`rhsNotBare`, `nodeNotBare`). It then writes the loops as any function's are
   (`compiler/ir_loops.vl:irUnitLoops`), copies in the offered functions it calls, and runs the passes
   every function gets (`compiler/ir_passes.vl:irUnitPasses`). In a plain build, variables of one rep
   that are never alive at once then share a local (`compiler/ir_share.vl:irShareLocals`), since each
   local of a function costs stack at every call. Only the code has them so: the `IrFn` has its own variables
   back when `unitCode` is done, since a copy of a function is of the same body whether its code was made or kept.
   It runs the verifier
   ([`ir-verify`](ir-verify.md)) and the lowering last, and answers the code entry and the indexes in it, or
   why the unit is broken.
6. `compiler/ir_unit_store.vl:unitOffer` offers a unit to the ones kept or made after it, and forgets an
   earlier offer of it. Where it answers true, the unit's body may be copied where it is
   called (`compiler/ir_inline.vl:irInlineCalls`). A unit that still calls anything is never copied, so
   units that call each other in a ring stay calls. The offer takes the `IrFn` and the needs, also of a
   unit whose code was kept, right after `unitKept` or `unitMake` has answered for it. It answers false
   where the body is not the one its key is of: a function the unit calls was offered in between, or the
   `IrFn` was finished under another key. An `IrFn` from an earlier module is refused.
7. `ir_unit_store.vl` keeps the code and puts the module together from it (below). The
   producer writes the sections, the imports, the table, the exports and the start code.

**Names of things in a unit.** `RCall.caCallee` is a wasm function index, and `RGlobalGet.ggSym` and
`SGlobalSet.gsSym` are `-2 - i` for global `i`. A test of a value's heap and a cast to it are
`RRawOp` `ref.test` and `ref.cast` on the target rep's heap. A function value is a struct holding a
table slot, an `RRel` with `rlSlot`. No operation calls through it: the producer compares the slot and calls the
function it stands for (`compiler/core/dispatch.vl`).

**Strings.** A literal is an operand with its text (`OStr.osText`), read from a global of its own.
`RStrOp` `concat` joins any number of parts into one object; a part marked in `soHoles` is an `i64`
whose digits are written in place by `std:fmt`'s `toStringI64Into`, which the producer includes
(`umIntText`). A float in a template is a string part the producer makes by calling `toString`. An
append is a `site` operation, which says how the string grows (`StrGrow`). Each place has a name of its
own; two that share one share a buffer and copy more often. Where the producer knows that nothing else
goes on in the string's buffer (`StrGrow` 3; `compiler/core/code.vl:ownBuffers`), the append asks only
for room. A loop over a string takes a slice of the whole string before it: the slice is held as three
locals, and no object is made.

**Lists of small integers.** A `u8[]`, `i8[]`, `i16[]` or `u16[]` is on the runtime's own types
(`runtimeType`), and its element's rep is `RPrim` `u8` with the width's row in `rpPacked` (`PK_U8` to
`PK_I16`). Its elements are plain `i32`s in a variable: a store keeps the low bits, a read
extends them.

**List operations.** Each takes its lists as variables and has -1 for its row. `RListElem` reads an element, whose
index the producer knows is in the list; under `elTake` the index is the last one, and the list is cut to it. `RListLen` is the
length. `RListCut` drops the tail, to a length no greater than the list's. `RListSlice` and
`RListJoin` make a fresh list and `RListPushMany` appends one, by a helper of the list's shape
(`compiler/ir_helper.vl:irListSliceFnCode`, `irListJoinFnCode`, `irListAppendFnCode`). The first two helpers give the
backing alone, and the list is made of it at the call, so binaryen can drop the object of a list that stays in its
function. `RListNew` takes a length and its fill, or
none for zeros and nulls. A store or a push reads the backing after its value has run, since a call in the value can replace it.

**Choices by number.** `compiler/ir_switch.vl` takes the chains of `if`s that compare one integer with constants. Where a
chain only picks a constant by a local that constants alone are written to, each of those writes writes the picked
constant (`irPicks`) and the chain goes: a choice between numbers whose type its place decides comes as two such chains.
It does so only where every read of the local is a test of that chain, an assignment, or a statement that sets it on every
way, comes before the chain (`irDuSetAt`), each write is a constant, or a copy of a variable read once that only constants
are written to and that is set before the copy in the same way, and the next statement alone reads the choice. An `if`
that gave the number then gives the choice.
A chain of 16 values or more that lie close together is one jump over a table (`irSwitches`). A link of a chain that is
too sparse is not asked again, so the time grows with the length of the chain.

**Constant objects.** A raw `struct.new` with no operand or one immediate reads an object that the module holds once
(`ir_lower.vl:rawConstBox`). A producer may write one only of a type whose field is never written and whose
objects are never compared, as a number's box is; nothing checks that. In a function of more than 2,000
statements, such as one that fills a table, each is made where it is used.

**Constant lists.** `RMakeList` with `mlIter` reads a list that the module holds once per type and the constants that build it.
Its elements are immediates and string literals. The producer promises that nothing writes the list or keeps
it, and `unitReady` refuses the unit where a variable that holds it does more than give an element or the length, have an index checked, be
dropped, or be assigned to a variable of which the same is true (`listLeak`). An empty list, one of over
10,000 elements and one with a text of over 10,000 bytes are made at each read. The global is named by what
the list holds (`compiler/ir_unit_store.vl:constName`), with its types by name,
so the name means the same list in any module, and a text's global comes before the list's.

**First values.** What a module holds before its code runs is data (`compiler/first_value.vl`). `ProgramStart` has what
each of the producer's variables holds first and the functions that start the module, in order. The core starts a list, a text
or a record of such values as an empty one (`compiler/core/unit.vl:emptyOf`), so that its global has a type without null and no
read tests it. The program's own code never sees that object: a read before the variable is set is refused
(`compiler/core/early.vl`), and a job sent to a helper reads no such variable (`compiler/core/job_copies.vl:canBeSent`). The loader
refuses an export before the start has ended or after it failed ([`js-embed`](js-embed.md)). A host that makes the instance by hand
and calls one then finds the empty object, as it finds zero in a number. A text, constant list,
box or other global that code asks for is a `Variable` too, which `unitLinkRest` gives with its entry. The data names
numbers by their bits, strings by their text and heap types by number. `compiler/first_wasm.vl:variableEntry` is the one writer of a global's entry from it.

**Maps.** `compiler/ir_unit_map.vl:unitMap` makes a map rep hold the elements of one list rep as keys
and of another as values, and answers its shape. What a map stores its keys and values as is read from
the lists' array types (`elemStored`), never from the reps that read them, so maps over
the same lists are one shape in whatever order they are made. A map on `Sub[]`'s lists may be read at a
type that `Sub` extends, and `rhsNotBare` refuses a write its lists can't hold. Where the values hold
the map itself, `unitMapType` notes the map's heap type before those are set, and `unitMap`
comes after. The operations name the shape:
`RMapNew` (an empty map, of its destination's rep, whose key is wrapped where `===` compares it), `RMapSet` (a write, a set's of a
value it ignores), `RMapEntryRead` (the value at an entry), `RMapOp` and `RMapHelperOp` (size, find, delete,
clear, the keys and values as lists). A find answers the entry counted from 1, or 0;
a walk counts from 0, and `meFrom` says which an entry read takes. Maps
stored alike share a shape, so a rep has to name the key and the value both, a set's
value being void. String, `i32` and
boolean keys are on the runtime's own lists; other keys are numbers, lists and records of such, and
references to these that may be null (`compiler/ir_eq.vl:keyCompares`), with `NaN` equal to itself. For keys that the helpers can't read, `compiler/ir_eq.vl:keyFnsAre` says which of the producer's
functions hash one and compare two. `umMapDeletes` says whether the program deletes from a map: only then does each
map number its entries and mark the live ones. A walk reads the fields `MF_*` of
`compiler/ir_rep_store.vl` with raw operations; in a module that deletes it skips an entry
that a raw `call` of `unitMapLive()` says is not live and, where the entry at its place has another number
(`unitMapSeq()`) after the body, goes on from the answer of `unitMapResync()`.

**Equality.** Two numbers or booleans are an `RPrimOp` and two strings an `RStrOp`. Every other `==` is a
call of a function that the producer writes: a unit with an `RValEq` is refused.

**Loops.** A counting loop is an `SBlock` of one `SLoop` whose body is the let of its test, `if test
{} else { br out }`, the source body, and last `t = v + k`, `v = t` and the branch back. `v` is a
local, set right before the block, and a bound that is not a constant is a local or a parameter. A
`continue` leaves a block around the source body. An `i32` immediate is read modulo 2^32. Only that
shape has its known turns written out or runs several turns a test; any other loop stays as written.
For a walk over a list of constants the producer hands the body and the constants to `unitWalk`, and
writes the loop where that declines. The passes that drop a proven bounds check read that shape too, and
take a bound that is a list's length read in the test, where nothing in the loop can change it. The
header of a list or string a loop indexes is read once, before it, on the same condition
([`held-headers`](held-headers.md)).

**Prints and failures.** `RPrint` calls the shared helper `print_text`, which hands the host a string byte by
byte, then the import that ends it. The host's print family is imported first and in one order (`PRINTS`). A
failing list or string index leaves the index and the length in the two globals named `__vl_trap_index__` and
`__vl_trap_length__`, which the producer exports. A cast whose number does not fit calls the shared helper
`int_fail` for a whole number or `num_fail` for any, with the text that says where. The helper prints that
text, the number and why, then calls the import `TRAP_FLUSH` (`compiler/trap_flush.vl`), which a module that
uses either must import.

**Text of code points.** `RStrOp` `fromcps` encodes a list whose backing array holds mutable `i32`s.

**Indexes in the code.** `compiler/wasm_refs.vl:wasmRefsOf` reads them back from the finished bytes:
types, functions, globals, data segments and table slots. A slot is an `i32.const` under 2^27 padded
to five bytes, where the writer gives such a number at most four. A type where any heap type may stand
is a signed number (kind `heap`), so index 64 takes two bytes there and one elsewhere.

**Kept code.** `unitMake` runs `unitCode` and keeps the bytes without their indexes; each index is a
hole with a kind and a name. `nameOf` names an index by asking for each thing there is by name until one
has that index, so a name that a unit holds can always be asked for in a later module. A global that code asked for is
named by its text, by what a constant list or box holds, by its append's place and end, by the type of an empty block, or as the digits' scratch
or one of a failing index's two. A map's heap type is named by its kind of key and its lists,
and a map's helper by that type. A helper that compares or hashes is named by the content of the rep it works on,
with heap types by name: reps of one content are stored alike, and one's helper serves the other. A text helper is
named by its shape (`gen_state.vl:textFn`), which is all that its code follows from. The module's
`toStringI64Into` is named by that part (`i`), so kept code calls the one this module has, and a module with none stops; where a unit also calls that function itself,
the key says so. An index with no name refuses the unit.

**The key.** `unitKey` turns a `UnitNeeds` into one text; `unitKept` answers kept code only where the
text is the same. `UnitNeeds` has no optional field, so a producer states each:

| Field | What it stands for |
|---|---|
| `unDigest` | the function as the producer wrote it down (under `-O`, its name alone), before any storage was chosen, with every number the program gives it that isn't an index (a union's tag, a literal's atom) |
| `unParams`, `unRet` | its own signature |
| `unStorage` | the rep of each type its code is written at; the one for no value needs no row |
| `unGlobals` | the storage of each global it uses |
| `unTypes` | the heap types its code names that no listed storage is held on, such as a box's |
| `unCallees` | each called function's parameter and result storage, whether it never returns, and whether it is calm (`ulCalm`): it changes nothing that another function can see |
| `unMapDeletes` | whether the program deletes from a map, for a unit that walks one: a map's own operations have the answer in its heap type's entry |

For each listed rep the key holds its storage graph: all it reaches, with its heap types by name and each of the
producer's heap types' entries (a name comes from a declaration, so it stays when the type's shape changes). Those that
hold one another are written once, as one group, numbered from one that no other of the group is like by its own text, and
what holds a part of the group names it by the group's digest and that number (`compiler/ir_unit_store.vl:graphIn`). So a
graph costs what it has of its own. Two graphs have one text where they
are the same, whichever part of them a pass reads or compares and in whatever order the reps were made. The
key holds a digest of each graph's text, and is itself a digest, so it means the same in every process: the quick one
(`compiler/core/digest.vl:quickDigest`), as it is held only against the key kept for the same function. The price is that an edit to a
type also gives up the code of each function that lists a type reaching it. The compiler itself is not in
the key: who keeps units beyond one process names the compiler
([`core-reuse`](core/reuse.md#what-the-cache-folder-keeps)).

Copies need no row. For each listed callee offered by then, the key holds that callee's
own key, which stands for its body, its storage and what it copied in turn. It is read off the `IrFn` the
inliner would copy (`IrFn.irUnder`), and the storage under it is one part, however many ways lead to it. A unit that calls a function another store offered is
neither kept, made nor offered. The producer links a module through the store that answered for its units:
`unitLinkRest` looks for changed notes in that one alone.

`unitMake` refuses a unit whose signature, variables, nodes, operands, globals, calls or named heap types the
needs don't cover, and `unitCode` one that calls a function of the module by a raw operation, which states no
signature. The prints that the lowering and its helpers call by themselves are not listed: `unitsOpen` stops a
module that imports them anywhere but first and in order. Two reps with one graph are refused too, also where
a listed one reaches both from outside their group. `unitLinkRest` stops the module where a rep's notes
changed after a key was made from them. The needs are held against storage, and the `IrFn` holds no type name:
see the gap below.

**Under `-O`.** `unitsPlan` takes every function of the module with its needs, once, before any `unitMake`
and when each heap type is set. It decides which records cross calls as their fields
([`record-fields`](record-fields.md)) and rewrites the units; `unitSig` answers the signature a function
then has, for its entry in the type and function sections. Then it decides which lists are flat
([`flat-lists`](flat-lists.md)); `unitLinkRest` gives their arrays the type that holds numbers. `unitMake` refuses a unit the plan has not
seen, or one whose needs changed since. `unitKept` answers nothing, since an edit to any function may
change what another hands over. A key then only shows that the needs are the same in both calls, so the producer gives
no digest of a body. A build of machine code keeps no unit, so `unitsPlan` makes no key. It
therefore doesn't refuse two reps with one graph, or a heap type with no name or readable entry; its objects are laid out
by heap type, and the verifier still reads each function.

**What the lowering reads beside the unit.** Each setting is in the key, has a name that is looked up in
each module, or is fixed:

| Setting | How kept code answers for it |
|---|---|
| what the producer says of the module (`UnitModule`) | said beside each field; a test refuses a field that says nothing |
| what a unit asks for: reps, heap types, helpers, asked globals (`Module.helpRows`, `synths`, `typeNames`, `heaps`, the heap types and storage notes in `reps`) | names; a rep and its notes through the key's graphs |
| the rest of the `Module` | fixed: `moduleNew` gives each its start value |
| what a function is lowered and written with (`Lowering`, `Build`, `Verify`, `Writer.fc`) | fixed: made anew by each `irLower` |
| the byte writers' state (`Writer`, in the `Module`) | `peepholes` is off only under `-O`, which keeps no code; `why`, the first refusal, is emptied after each unit and else ends the build (`unitLinkRest`); the rest is fixed: written before it is read in each unit, or put back after use |
| the host's choices beside `-O`: function names, source positions, the memory's kind | fixed: they shape other sections, and no code of the `Module` can read them |

The rows cover what `unitCode` and the helpers' and entries' writers can read: they are handed all of it.

**The module.** `unitLinkOpen`, `unitLink` for each function in index order, then `unitLinkRest`. Heap
types, shared helpers and the globals the code asks for are numbered as the kept code first names them (a
type after its supertypes), the globals after the producer's own, so the bytes don't show which units were lowered and which were kept.
A global's entry may read only what stands before it, so the texts that the producer's own globals hold (`ukTexts`) stand between
its imported ones and the others. Two functions, globals, slots or
heap types of one name stop the module (`ukWhy`), as do a name the module doesn't have, a function's code
given at another's index, a function with none, and kept code that `unitKept` or `unitMake` has not
answered for this module.

## Prevents by construction

A function's code depending on a checker type, a syntax node, an earlier compile, or on which of the
module's functions were kept from an earlier module; a global whose type, mutability and first value come from
different writers.

## Interface

- **Heap types:** set by `compiler/ir_unit.vl:unitTypeSet` for a producer's own and by `compiler/gen_state.vl:sharedType`
  for the shared ones, read through `compiler/ir_rep_store.vl:repHeapType`, or all in turn by `compiler/ir_unit_store.vl:unitFacts`. `compiler/gen_types.vl:heapTypeEntry` alone
  writes one's entry.
- **Producer of the notes:** the caller, through `compiler/ir_rep_store.vl:repStoreNote` and
  `compiler/ir_unit_map.vl:unitMap`.
- **Readers:** `compiler/ir_reps.vl:recHeapOf`, `compiler/ir_eq.vl` (`eqRepKind`, `listRepHeaps`), the
  map tables (`compiler/ir_helper.vl:mapCompactTysOf`, `compiler/emit_bytes.vl:mapTypeIdxOf`), the
  lowering's local types and field, element and record writers (`compiler/ir_lower.vl:entryRead`, and
  `compiler/emit_bytes.vl:listBackOfWrap` through `repStoreBackOf`), and the verifier's `rawAt` and
  `storedRetagFits`.
- **Producer of a unit's needs:** the caller. `compiler/ir_unit_store.vl:unitKey` is their one reader for the
  key, and `notListed` holds them against the `IrFn`.
- **Names of asked-for globals:** `compiler/ir_unit_store.vl:globalName` is their one producer; `globalAsk`
  and `linkIndex` read them.
- **First values:** `compiler/core/unit.vl:emptyOf` says what a rep begins as, for its readers `variableOf`, `rhsOf` (whether a
  read tests for null) and `needsOf` (what a kept function depends on). `variableOf` makes those of the producer's variables, and
  `compiler/gen_open.vl:synthVariable` those of asked-for globals. `compiler/first_wasm.vl:variableEntry` and
  `compiler/core/text_data.vl:textData` read them.
- **State:** the offers (`Module.leaves`, `compiler/ir_inline.vl`). `IrFn.irReady` says a unit's loops, copies and passes are done.
- **`IrFn.irUnit`** marks a unit. Its module's helpers and globals are given where first asked for.
- **Facts on the operation**, which the producer gives:
  `RMakeList.mlIter` (nothing writes or keeps the list; `unitReady` holds the unit to it),
  `OStr.osText` (a literal's text) and `RStrOp.soGrow` (how an append grows its string).

## How it is checked

`tests/vl/ir_unit/unit.vl` builds a module by hand and runs it: loops, records, lists, strings
joined, grown and compared, small integers, maps walked, searched and deleted from, `==`, numbers,
prints, failing indexes, a record that holds itself, tests and casts, a million tail calls, calls through a
function value, each loop shape and copied calls. It compares that module's bytes with those of the same
module with some or all of its functions kept, and with an edit to a copied function and to a called one. It
runs `support/ir_unit_reset.vl`, which compiles programs first, compares the unit after them with a fresh
one, and checks that no earlier offer reaches it.

`tests/vl/ir_unit/const.vl` builds random pairs of modules whose functions share constant lists, in two
orders, compares kept code with fresh code, and runs each module on Node against a model.

`tests/vl/ir_unit/store.vl` lowers random functions, each in two programs. The second has one thing
changed that the function depends on, and everything its key is meant to leave out: other type, function
and global numbers, another order of types and functions, other storage for what it doesn't use, another
function lowered before it, other prints, another function in the part of `toStringI64Into`. Three functions are
offered to it, one of which copies another. Wherever the key is the same, kept code is compared with fresh code; where only
the second kind changed, the key must be the same. For each row of the key and the offers, a key blind to it
must be caught using old code.

`tests/vl/ir_unit/plan.vl` runs modules that pass records on Node, fixed and random ones, each as a
plain build writes it and as the `-O` plan leaves it, and compares what they print.

## Status and gaps

- Parts of a heap type are said twice: a list type's backing is noted in `Reps.backOf` and worked out by
  `compiler/emit_bytes.vl:listBackOfWrap`, which could read the type's first part. The field numbers of lists, and of maps
  (`compiler/ir_rep_store.vl:MF_KEYS`), match `compiler/heap_types.vl:heapList` and
  `compiler/ir_unit_map.vl:mapType` by hand.
- `rhsNotBare` refuses the operations that make a closure, and `==` on a map, a function or a union. A
  producer writes them as raw operations, or widens the list with a test.
- No map holds an atom or `boolean | null`, as no list a unit uses does.
- A write to a list isn't checked against its array type, as one to a map is: a producer
  that reads `Sub[]`'s lists at a wider type must not write through it.
- One join takes at most 32 integers.
- Two first values still follow wasm's layout: the digits' scratch is a record of its array, length and capacity, and
  not a `FirstList`, and `FirstList` names its array's heap type.
- The lowering writes zeros for a text over 10,000 bytes, and the producer fills it from a data segment as the
  program starts (`compiler/core/text_data.vl`).
- `unitCode` refuses a function with a variable that is a list of atoms or `boolean | null`.
- A record field is read and written at its full width: a producer's record type must not pack one.
- What a function's `IrFn` holds because of another declaration (a value known not to be null after a call,
  say) is not checked, save the callee's row: the digest must hold each such decision of the producer.
- `unitCode` refuses a call that hands over or takes back captures.
- `unitMake` doesn't notice a type missing from `unStorage` where another listed type has the same rep; the
  kept code would then outlive a change of the missing one. The producer lists every type it asks a rep
  for, the fields it reads through a raw reference among them.
- A data segment has no name, so a unit that uses one is refused.
- A store is in memory. `compiler/core/kept.vl` makes the one a compile uses.
- Only a unit of the same module is offered.
