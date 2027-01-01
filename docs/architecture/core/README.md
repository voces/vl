# The core's types and storage (`core`)

[Architecture](../README.md) › `core`

**Status:** partial. `compiler/core/` decides types and storage, and [its walk](walk.md) reads them for programs of
numbers, strings, functions, and [lists and records](containers.md), also [empty ones](empty-lists.md) and [tests of
them](tested-empty.md). A check and a compile use it through `compiler/core_build.vl`, and it answers
[what the editor asks](editor.md) too. The driver reaches it through one list of functions (`compiler/driver.vl:Core`).

**Invariant.** What a type is, what fits where and what a join gives are functions of the types alone; only the
table closed after the last module says how a slot is stored. A module's answers don't change when another
module does. Unless a program is loose, a text at a fixed type is the program's one object for it.

## Prevents by construction

- A program that passes the check and does not build because one of its record types is never made.
- A module whose check changes because an unrelated module stores a record somewhere.
- Two spellings of one type that are told apart, or two answers to "does this fit".
- A top-level function taken for one inside another because of what its name spells.
- A type question on recursive types that never ends.
- A value read where it is stored as another function type than it was stored at.
- Two objects for one text of the program's source, or a compare by reference with another object.
- A layout, or a round of the walk, that changes because a function type did. A layout says how many
  members of a union only function types tell apart, never which types.

## Interface

| File | Question | Answered by |
|---|---|---|
| `table.vl` | the nodes a program's types are made of | `compiler/core/table.vl:newTypes` |
| `types.vl` | one constructor for each kind of type | `compiler/core/types.vl:recordOf` and its siblings |
| `shapes.vl` | same type, union, content, text, what storage can tell | `compiler/core/shapes.vl:same`, `compiler/core/shapes.vl:unionOf`, `compiler/core/shapes.vl:typeKey`, `compiler/core/shapes.vl:showType`, `compiler/core/shapes.vl:erased`, `compiler/core/shapes.vl:armsTell` |
| `fits.vl` | does one type stand in for another, which test may pass, what a slot is to the machine | `compiler/core/fits.vl:heldAlike`, `compiler/core/fits.vl:tests`, `compiler/core/fits.vl:slotKind` |
| `deliver.vl` | how a value gets to a place | `compiler/core/deliver.vl:deliver` |
| `joins.vl` | values that meet, tests, parts, which operator works at which number type | `compiler/core/joins.vl:join`, `compiler/core/joins.vl:works`, `compiler/core/joins.vl:settle`, `compiler/core/joins.vl:split`, `compiler/core/joins.vl:fieldOf` |
| `alike.vl`, `tags.vl` | types that share a value once a `new` type is what it is made of, and which literals tell new records apart ([new-record-tags.md](new-record-tags.md)) | `compiler/core/alike.vl:sharesPastName`, `compiler/core/tags.vl:keepsTags` |
| `consts.vl` | calculations over numbers written in the source ([numbers.md](numbers.md)) | `compiler/core/consts.vl:computedTree`, `compiler/core/consts.vl:readingOf` |
| `number_search.vl` | which whole numbers stay `i32`s where an `i64` makes something wrong ([number-search.md](number-search.md)) | `compiler/core/number_search.vl:asksOwn` |
| `reach.vl` | what the place of a call says of its arguments ([reached-arguments.md](reached-arguments.md)) | `compiler/core/reach.vl:reached`, `compiler/core/reach.vl:reachesMore` |
| `self_made.vl` | a place whose functions are made from what it held ([self-made.md](self-made.md)) | `compiler/core/self_made.vl:rise`, `compiler/core/self_made.vl:closedOver` |
| `self_held.vl` | a result that holds itself ([walk.md](walk.md)) | `compiler/core/self_held.vl:tied`, `compiler/core/self_held.vl:levelsOf` |
| `annotations.vl` | a written type | `compiler/core/annotations.vl:typeOfAnnotation`, `compiler/core/annotations.vl:typeOfResult` |
| `rings.vl`, `result_rings.vl` | whether a type rests on itself through `typeof`, by the declarations and by what functions gave | `compiler/core/rings.vl:ringOf`, `compiler/core/result_rings.vl:refuseRings` |
| `typeofs.vl` | where a `typeof` stands in what a node spells | `compiler/core/typeofs.vl:typeofsAt` |
| `names.vl` | which declaration a name means, and what is wrong with a name | `compiler/core/names.vl:namesOf`, `compiler/core/name_words.vl:nameWords` |
| `syntax.vl` | what is wrong with a number or an empty block whatever its type, and the longest chain of over 500 links | `compiler/core/syntax.vl:miswritten`, `compiler/core/syntax.vl:longestChain` |
| `hosts.vl` | what the program takes from its host, and what is wrong with an `extern` | `compiler/core/hosts.vl:declareHosts`, `compiler/core/hosts.vl:hostCall` |
| `crossing.vl` | how a value of a type goes to the host and back ([js-embed.md](../js-embed.md)) | `compiler/core/crossing.vl:crossingOf`, `compiler/core/crossing.vl:mayCross` |
| `words.vl`, `place_words.vl` | the sentence of a fault, from its facts and from the text around it | `compiler/core/words.vl:words`, `compiler/core/place_words.vl:wordsAt` |
| `advice.vl` | what a sentence adds about how to put a mistake right | `compiler/core/advice.vl:widerNote`, `compiler/core/advice.vl:nullNote` |
| `use_advice.vl` | the same for how a value is used: a name that hides a function, a branch or call that gives nothing, a method that gives nothing used as a value | `compiler/core/use_advice.vl:hidesNote`, `compiler/core/use_advice.vl:nameFirst` |
| `around.vl` | what holds a node, and how a value is written | `compiler/core/around.vl:aroundAll` |
| `literal_flow.vl` | whether texts are compared by reference | `compiler/core/literal_flow.vl:settleFlows`, `compiler/core/literal_flow.vl:isFixedType` |
| `tasks.vl` | a task that nothing keeps, and why ([findings.md](findings.md)) | `compiler/core/tasks.vl:refuseDropped`, `compiler/core/fits.vl:dropsTask` |
| `pieces.vl`, `owned.vl`, `stale.vl` | how a function with an `await` stops and goes on, which tasks end with it, and what may be out of date ([waiting.md](waiting.md)) | `compiler/core/pieces.vl:cut`, `compiler/core/owned.vl:keepTasks`, `compiler/core/stale.vl:refuseStale` |
| `jobs.vl`, `job_constants.vl`, `job_reach.vl`, `job_calls.vl`, `job_copies.vl` | whether a function can run on another thread, and why not, and the calls of `std:thread` that ask ([jobs.md](jobs.md)) | `compiler/core/jobs.vl:findingsOf`, `compiler/core/job_calls.vl:jobAnswers`, `compiler/core/job_constants.vl:whyNotRead` |
| `storage.vl` | how a type is stored, and what its slots hold | `compiler/core/storage.vl:putInto`, `compiler/core/storage.vl:layoutsOf`, `compiler/core/storage.vl:storageOf`, `compiler/core/storage.vl:armAt`, `compiler/core/storage.vl:brokenBy` |

One function answers each question. A caller that combines two of them to decide a third is asking
a question that belongs in one of these files.

The core's one module-level state is `tree.vl:reading`: how the bodies left out of the parse are read. A function takes the table it works on as its first
argument. It imports the syntax tree, `compiler/bind.vl`, `rep_node.vl`, `intern.vl`, `strutil.vl` and
`const_exact.vl`, and nothing of `check_*`, `emit_*`, `elab_*` or `inst_*`. For the names it offers
in an error it also reads `check_suggest.vl`, whose answers depend on spellings alone,
`refusal_text.vl` and `missing_import.vl`.

## How it works

**Types.** A type is a handle into one `Types` table, and a node is made once. A handle is no identity between two
tables; `typeKey` is: the type's own text, its declaring module in it, with the keys of its parts, and its digest where
it is long. The order of keys means nothing. A written name is an alias node, kept for messages. `shapeOf` gives a type
without its names, and two types are the same when their shapes are one handle. A nominal type stands for itself;
`baseOf` is the one way to what it is made of, and storage, reads and tests all ask it.

**Kept answers.** `membersOf`, `stands`, `tests`, `deliver`, `split` and `join` keep their answers in
the `Types` table, by handle. An answer rests on the bodies of the names in it, which are set before it
is asked, and it may rest on `knownFits` or `knownPicks`, which set `leaned`. `begin` and `keep` go
around the work for one answer, and `Kept` holds those that rest on neither apart from those that do.
The second kind is dropped (`table.vl:dropAnswers`) where the walk of a function begins and where it
ends: each function asks `knownFits` itself and is noted as asking, so that an edit of the function
asked about walks it again. The first kind stays for the whole build, and answers that ask no such
question need no `Kept` (`Types.separate`, `typedFrom`, `aging`). `aging` reads a function's name
after its module's key (`bytes_io.vl:isInnerName`): a function declared inside another
(`functions.vl:localFunction`) or made at type arguments (`closures.vl:nameOf`) has a `/` there, so one
without it captured nothing and has no type argument for a use to decide. A declared operator or a getter
may have a `/` in its name too, as `/`, `~/` or in its receiver's type. `record.vl:isInside` tells the two
apart: the module declares no function inside another at its top.
No answer rests on what a slot holds: a slot whose type is still open has another handle once it is
settled. `deliver` also keeps the answer for each record of a union, because each arm of a long `match`
leaves another union of the same records. It doesn't for a record a test showed, whose answer rests on
the other members, or inside a question still open. Members are found by key, so listing or joining a
union costs about one step for each member. In the first delivery of a union of records, a record known
as a member of the place goes to that member, and is asked about only the members it isn't known as.
`brokenBy` keeps the types that a part has in the values of a slot in the closed table, which nothing
changes.

**Recursive types.** A type's nodes form a graph. The nodes that contain each other are taken as
one group and split by what tells them apart until nothing does, which is how a minimal automaton
is found. What is left equal is one type, however far each spelling is unrolled, and each class
that contains itself becomes one `knot`. The work grows with the square of the group at most.

**Views.** Three nodes hold what a value is known to be beside what its place says:

| Node | A value | Made by |
|---|---|---|
| `held(K)` | read from a slot written at `K`: a `K`, or any narrower value put there. For a union, a union of these that has the name and type arguments of `K` in its node (`heldBy`), but for an open argument | `elementOf`, `fieldOf` |
| `seen(own, known)` | of type `own`, that its place knows as `known`: a union where it is several members | `deliver` |
| `proved(own, known)` | of type `own`, that only a test found to be `known` | `split` |

`held(K)` names no layout. The parts of a container are always written types, so a view stays
with the value it describes and never enters a slot's type. A test shows more than a delivery
allows: the value is read as `known`, and `deliver` alone decides where it goes from there. So a
view keeps three things apart at every depth: what the value is, what its place says, and what
tests showed. A part of a view is a view of the part, and one test more meets what is shown. An `i64[]` or an `f64[]`
that is a `K[]` gives whole numbers of `K` ([N2.2b](../../spec/narrowing.md#n2-2b), `joins.vl:shownPart`), and the read
converts them (`unions.vl:asSeen`); a `K` with literals of two number types, or with a number type beside them, keeps
the list's. A value tested by itself keeps its number type ([T3.3](../../spec/types.md#t3-3)).

**What fits.** `deliver` says how a value gets to a place: as it is, converted to a wider number,
member by member, built there from a literal, or refused with a reason. `guarded` marks a place
that may not write a part whose type it widens ([T4.5a](../../spec/records.md#t4-5a)), and a function
is guarded where one of its arguments or its result is. A recursive pair of types asks its question
again inside itself. `solve` starts every pair at the best answer and lowers it until nothing
changes, in sweeps over the pairs met. There are finitely many pairs
of parts, so the question ends with no limit on steps. Tests are answered the same way.

**Several members.** A record that fits several members of a union is each of them
([N2.2](../../spec/narrowing.md#n2-2)). `deliver` judges it against every one: its place knows it
as all of them, and it is `guarded` where a write through one would break what it is as another.
A test then lets it go on as any member the union declares, and nowhere else its type doesn't go. A list or map whose elements are
several members, in different lists or maps of the union, fits none of them ([T3.1a](../../spec/types.md#t3-1a)).

**Hidden fields.** A slot of `{b}` may hold an `{a, b}`, and its type doesn't say so. It can go on into a union that
names `a`, where a test finds it. No type can promise what such an `a` is, so two questions wait:

- `brokenBy`: does this write of `a` break a value? One name writes what another reads at a narrower
  type: the value's own, or a slot's that was given it after a test. The value written decides, so a
  `null` goes wherever the value's own field takes one. It is asked of the closed logs. The layout
  can't answer it: a `1 | 2` is stored as an `i32`, and a brand as its base. It answers with the
  value and the first place that put it there, by module and place, for the message. No type or
  layout depends on it.
- `checked`: can the place read the value's layout? The code looks when it runs, and traps with a
  message where the fields are stored another way.

What the walk owes: `putInto` for every value that goes into a slot, by a cast too, and `testedAs` for the view a test
leaves. Every write then asks `brokenBy` at each type its receiver is read at, with the type of the value, delivered or
not. A test's answer about the value ends at the next write that may reach it, so only a slot that is given the whole
tested value says it for good. A part's type carries no sign of the test, so every part counts as given to such a slot,
and a function inside counts as called with what its new type takes. `putInto` also keeps the place of a `guarded`
delivery, unless one member of the slot takes whatever the value's own type may hold. Slots are known by type, so a
write to another object of that type is refused too. A value of the very type that the part holds breaks nothing,
whatever the slot says of it. A record is filed under a member that takes its own type unguarded where there is one, or
a test looks at the value whatever member it is filed under.

**Function values.** Every function value is one object that holds the number of its declaration, so
its layout never depends on a function type, and a call branches on the number. A slot that nobody
typed holds the set of `known` functions put there. A value of a written function type stays that
type beside them. A known function, or a container of them, stands at a written type `F` as it is,
and reads through that name give an `F`. Where both names may write the container it is `guarded`:
`brokenBy` lets a function of the set be written through that name, and nothing wider. A value of
one written type at another is wrapped.

`erased` drops function types from every layout, in two steps: first nominal types and views, then
function types and literals. Members of a union that are alike once function types, literals and
marks are gone, and that some value can be of, form a group (`shapes.vl:groupsOf`, the one place that
says so), and each layout in it gets a numbered arm, in content order, so the box says which one it
holds. A literal tells two members apart only where no value has both tags (`apart`): at a field
reached through records alone, each type is a set of literals and they share none. `{t: "a", f: F}`
and `{t: "b", f: G}` form no group and are one layout with no box; `{t: "a" | "b", f: F}` and
`{t: "b", f: G}` are two arms, as are tags that are `string`, nullable or lists. Members joined by a
chain of shared values are one group. The
union keeps the order of its arms, and `armAt` reads a member's place from it; it has none for a box
that is a member, or for a type that is stored as no member is. The heap type of a value names the arm
too (`unit.vl:memberKey`), and arms belong to one union: a value that goes to a union with other arms is
put anew in the box it has there (`unions.vl:waysIn`). A test that the arms can't answer is refused
(`tests.vl:untold`).

**Read where it is stored.** A reader knows a value by its layout, its literals and its arm, and by nothing else. So
where a value stays stored as it is (`fits.vl:inPlace`, for each pair of members of which one holds a function):

- an arm takes only its own type, from a box whose group has the same members, so a number means
  one type on both sides: `(F | G)[]` is a `readonly (F | G | string)[]` as it is, and never a
  `readonly (F | G | H)[]`;
- and if a look at the value would take it for a member that it is not, nothing reads it there. The
  look is `stands` of both with every function one type, written or known (`shapes.vl:blind`). So
  `{f: F, x: i32}[]` is no `readonly ({f: F} | {f: G})[]`, and no `readonly ({x: i32} | {f: k, x: i32})[]`
  for a known `k` that is another function.

A known function is the same object at any written type it fits, at any depth. The rule rests on the
types alone, which costs two things: it refuses a value that no put ever gives to the other member,
and a record whose field is a union of function types groups with one whose field is one function,
though their layouts differ, so neither is read as their union in place.

A module's writes are judged by its own log and the logs of what it imports, at any depth
([M7.1](../../spec/modules.md#m7-1)). A module it can't reach never refuses it. Where only an
importer brings a write and a value together, the importer reports it and names both places.

A literal is delivered part by part: `fresh` is true for the parts that are literals themselves, and
false for a value that existed before, which can't be built again. Where a union of records takes a
literal, the types alone choose what each field is built at: a type that takes the field as a value, else one
it can be built at.

**Several tests.** What tests showed is met: a record that is an `x` and a `y` has the fields of
both, each at what both say. A type made so stands for the types it was made of, so more tests add
to a set of the program's own types, and a recursive type is never unrolled by them.

**Fits in place.** A list or a map is shared, never copied, so it goes to a `readonly` place of a
wider element only where a slot of the one can be read as a slot of the other
([T6.2](../../spec/records.md#t6-2)). `slotKind` answers that from the type: one machine number, a
reference that may be null, or a box. A record of no `new` type that may be null is read as it is
in any union that has it, and a list or map only where the union has a `readonly` one that takes it
(`fits.vl:readsInPlace`). What the program puts in a slot never changes its kind. A `readonly` field takes more, since it
is read by the record's layout ([its own page](readonly.md)). A function in a type argument is called as its bound says
([its own page](bounds.md)).

**Joins.** `join` keeps the members of its arms, merges records of one field set
([T4.10](../../spec/records.md#t4-10)), and leaves number literals open until `settle` gives them a type
([T3.6](../../spec/types.md#t3-6)). A join on recursive records meets its own arms again, so each set of arms has a
name before its type is built, and a queue builds each set once. Of two arms that could each be built as the other, the
one that can be shared as the other gives way; if neither can, they meet part by part.

**Written types.** A declaration's node exists before its body is read, so a body can name it. A
step that needs a body not read yet waits, and a check that needs a finished type waits until no
declaration is open. A generic declaration whose instances grow without end is found by following
its type parameters from declaration to declaration. `typeOfDecl` reads a declaration for its own
sake and reports its problems at its own place, so a problem doesn't move with the first use.

**Storage.** A value at its own type is stored as that type says. A slot written at one type `K`
that is given several layouts is one plain reference, told apart by heap type (`RLayouts`). A
written union is told apart the same way, its members that are no record or text in boxes, and each member has the layouts it is given. Two
members may share a rep, so an arm is found by its place and not by its rep. `putInto` logs, per
module, that a value of one type goes into a slot written at another, and `testedAs` what a test
leaves a value known as. `readAs` logs a layout that a read past a test may find, for `layoutsOf` alone. `layoutsOf` closes the logs of all modules: what a slot is given, every
slot its values are read into is given too, and a record brings the slots inside it. A slot is given a
record's layout only where the program makes a record with those fields (`storage.vl:isMade`), since a
test shows a record of two types' fields that mostly no value has. Code that hands on a record which the program
never makes never runs with one, so `unit.vl:castTo` casts it to the layout of its new place. A rep is a
`RepNode`, the vocabulary of the [IR](../ir-unit.md) ([`rep`](../rep/README.md)).

**Fixed texts.** A text of the program is one global, which code, constant lists and constant records all read. It is a
string with a backing of its own size, since a string is appended to in place where its backing has room. A short one
lists its bytes there. The others start as zeros, and the start function fills them from one data segment before it runs
any module (`text_data.vl:textData`).

**Texts compared by reference.** A type is *fixed* where it names literal texts and no `string`, as `"a" | "b"`, and its
texts are compared by reference (`boxes.vl:isText`). `literal_flow.vl` reads every statement that hands a value on. One
fits, or hands on a text by itself that the program may have made, as `return s` past `s is K`, and a function looks up
the program's own object (`fixed_texts.vl:addLookups`, `host_entries.vl` for the host's). Any other makes the program
*loose*: it compares by content. So does a container of texts that goes on as another type's, or that an export takes. A
record that goes to a type without one of its fields hides it (`Hidden`), and a type with it may find it again, unless
both name literals in one field and none in common. What goes where any value may hides all. A function that compares or
hashes may take a fixed text as a `string`: `record.vl:newReader` marks it as one that writes nothing into a value,
which nothing checks. The compares of a ring hand objects on as values of any type and read their texts as `string`.
Writes that a slot doesn't take are refused (`writes.vl:brokenWrites`). Not read is a map's own code: what it calls
takes any text (`asStored`).

**Appended text.** `p = p + x`, `p = x + p`, `p += x` and a template that starts or ends with `p` write into a buffer
with room for more, where `p` is a variable (`strings.vl:growsIn`) or a field, an element or an entry (`growsPart`).
The appends of one function to one field, element or entry share it, and each append to a variable has its own. The
code checks each time that `p` ends where the buffer was last written, and copies it where it doesn't, so whether two
texts name one place decides the cost alone, never the result. A variable whose every write is a literal or its own
append skips that check (`code.vl:ownBuffers`).

## One module or the whole program

| A module settles it | Needs every module |
|---|---|
| every answer of `types.vl`, `shapes.vl`, `fits.vl`, `joins.vl` and `annotations.vl` | `layoutsOf` |
| its own log of puts | `storageOf` and `slotStorageOf` where `dependsOnProgram` is true |
| `dependsOnProgram`, and `storageOf` where it is false | |
| `brokenBy`, with the logs of what it imports | |

- **A log holds types.** An edited module changes the layouts only if its log changes. Where the
  closed table comes out equal, every other module's storage stands.
- **An importer can be refused without need.** Slots are known by the shape of their type, so two
  lists of one shape count as one, also where they never meet.
- **The order of modules shows nowhere.** Arms and layouts are in the order of their content.
- **Checking can't reach the layouts.** Only `storage.vl` reads the closed table. The walk uses it for
  its log alone, and the table is closed when the walk is over.
- **The key of a kept answer** is `typeKey`, which is equal for equal types in any program and
  whatever order the files are read in.

## How it is checked

- The corpus oracle (`tests/vl-oracle/`) runs every program of `tests/cases/` and grades it by what the program declares.
- `scripts/other-builds.vl` builds programs a second time, with `-O` and from the cache folder, and compares what they do.
- `scripts/refresh-compiler.sh --prove-fixpoint` has the compiler build itself to the same bytes.
- `tests/vl/core/` has a test for each rule, with the spec's own examples.
- A test that compiles a program links nearly the whole compiler, which takes minutes, so those tests are
  modules of two files and share their builds: `tests/vl/core/linked_values.test.vl` for values and their types,
  `tests/vl/core/linked.test.vl` for the rest. Put a new one in `tests/vl/core/linked/` as `<name>.vl`, import it in
  one of the two, and it costs seconds. A test that asks about types alone compiles in
  seconds and is a `.test.vl` of its own.
- `tests/vl/core/laws.test.vl` holds these laws on random types, recursive ones included: one type
  spelled two ways has one key in two tables; what goes in two steps goes in one; a join takes each
  arm, in any order; a record from a slot joins as the record the slot is written at; a test leaves
  each member on a side; a value delivered in place keeps its storage, with random layouts put in
  the table; no answer depends on what was asked or put in a slot before it; a literal's field is
  built at a type that takes it as a value, if one does; `slotKind` agrees with the rep, whatever
  the table holds; a record is each member of a union it fits, in any order; tests of one value add
  up, in any order; `brokenBy` finds every write that breaks a value a test found, by either name,
  and in the records, containers and functions inside; storage that doesn't depend on the
  program is the same with any table; a part of a container and a value read from a slot are stored
  as the slot is; `erased` twice is `erased` once; and every member of a box has an arm in it.
- `scripts/lint-self.sh` lints the folder, and `scripts/dead-exports.vl` counts a test as a user of
  an export.

## Gaps

Programs that are refused, faults and slow code are listed in [core-open-work.md](../../internals/core-open-work.md).

- What has only a name (`bytes_io.vl:isInnerName`), and the saved files, take an operator with a `/` in its
  name for a function inside another, so it is worked out again. A mark on the instance removes that.
- `storedApart` refuses the shared records that a program stores in two ways, which
  [T4.5a](../../spec/records.md#t4-5a) allows.
- The sets of arms a join of large recursive families meets are finite, but nothing bounds their
  number closely.
- `twinsIn` finds the members of one union that are one type at run time, a nominal type beside its
  base at any depth ([T10.2](../../spec/functions.md#t10-2)). A written union is checked; a join
  has to be by the code that asks for it.
- A join of a join can keep a member that one join of all the arms merges, as `1` beside `i64`. The
  code that asks gathers the arms first.
- `checked` needs code for the look at the layout, which no walk emits.
- Two records that differ only in the type of a function field have one layout, so the look that
  `checked` asks for can't tell a hidden `f: F` from a hidden `f: G`. The code for it has to ask
  whether the function's number stands at the type, or the closed logs have to refuse the delivery.
- `tests` and `split` don't ask `inPlace`, so a test of a container can pass where the delivery is refused.
- Two members of a union that differ only by a `readonly` mark share one arm, and so do a nominal
  type and a type stored as its base is: a `{f: G, x: i32}[]` is read as a
  `readonly ({x: i32} | N)[]` where `N` is a nominal type over that record.
- No law on random types covers reading in place yet, only the examples in `storage.test.vl`.
- `inPlace` walks a group for each pair of members: a union of 800 function types takes seconds to deliver in place.
- Reading in place is refused by types alone where the closed logs could show that no value of the
  other function type reaches the place. `null` alone is read as a nullable function, and as no other
  nullable reference that is stored another way.
- `Types.knownFits` says whether a declared function fits a function type. Its answer has to be final at the first
  question, also for a function that asks about itself, since every answer is kept.
- To compile, a callback given to std's `some` or `every` costs several times what a `for` loop with a test does.
- `orderBy` and `orderedBy` stand in for std's `sort` and `sorted`.
- The types can't tell a literal from a value that existed before. In a literal for a union of
  records, a field that no choice takes as a value counts as a literal. A field can also land at a
  type that takes it `guarded` where another takes it whole.
- Each test of a recursive record multiplies the types made by the members of its union: five tests
  of unions of four make about 8,000 nodes.
- A declared function has no type of its own here, so the logs can't see what it is called with. The
  walk of its body owes the puts of its arguments and its result, for each function type the closed
  logs give the slots it is in, a tested record's fields included.
- An `i32[]` read through a `readonly f64[]` is tested by its own elements where the type still
  names them, and as an `f64[]` once a slot gives it back. The same holds for a field `a: i32` read
  through a `readonly a: f64`.
