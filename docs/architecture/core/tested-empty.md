# Tests of empty lists, maps and sets (`core-tested-empty`)

[Architecture](../README.md) › [`core`](README.md) › `core-tested-empty`

**Status:** partial. Lists, maps and sets, also in fields of records. Gaps lists the ways to a container that don't
count.

**Invariant.** In the arm of a test that shows an empty container to be of a type, every use of it but a look gives it
that type, for all of the program, unless a use outside every arm decides ([T6.1a](../../spec/records.md#t6-1a)). A
test whose arm has no use decides nothing.

## Interface

- `values.vl:goesOn`: the value of an expression is used here, so what a test shows its containers to be is their type.
- `Walk.looks`: the expression that the code around it only looks at. That code names it before it asks for the value.
- `Walk.looked`: the innermost of those, while its own value is made.
- `Walk.drawn`, `Walk.drawnAt`: the expression that the code around it takes values out of, and the way to each that it
  uses. `Walk.waysOut` is the same for what is walked.
- `Walk.lent`: the last expression whose value is good for a look alone.
- `free_names.vl:lookedAtBy`: the expression that a node only looks at.
- `values.vl:goesAlong`: the same as `goesOn` for what is at one such way. Nothing beside it is told.
- `receivers.vl:ASKED`: the way to the subject of `is` and `match`.
- `calls.vl:usesByMethod`: what a call of a built-in method uses of its receiver. `calls.vl:usesByReader` is the same for a
  function of std that only reads.
- `Instance.usedOf`: the ways to what a function uses of its parameters and of what it gets from around it.
  `receivers.vl:usesTurn` notes each as the walk of the body meets it.
- `receivers.vl:handsPart`, `receivers.vl:handsAround`: what a call gives such a function of a container that is good for a
  look alone. `usesHanded` asks `usedOf` of it at the end of the walk, and has that be used.
- `closures.vl:keptType`, `opens.vl:anyShown`: what a function holds of a variable around it, or a call hands it, with what
  a test showed of the open parts. Its walk begins with that.
- `opens.vl:apartIn`: tells the open parts of what a call hands over what the walk of the function found used, and in which
  arm.
- `opens.vl:saidAs`: what arms said of a part, for the next round of the module, which begins with the type that one gave.
- `opens.vl:isTaken`, `Opens.hearsMore`: what the walk of a function kept as a value says after the arm that gave the type.
- `Local.before`: the variables around a function of which only a test past its declaration showed something.
- `opens.vl:usesOpen`: whether such a way leads to something with an open part, or that had one before a use gave it a type.
- `opens.vl:usedIn`: notes a use, with the arm that it stands in or as one outside every arm.
- `opens.vl:untold`: what a test on one of two paths leaves known where they meet.
- `receivers.vl:receiverAt`, `receivers.vl:usesOut`: the walk of what a method is called on, a loop goes over or a field is
  written in, before the code around it knows whether it uses the value. Where it does, the walk is given up:
  `Instance.takenOut` keeps what was used, by node, and the function is walked again from its start
  (`stmts.vl:walkRounds`). Nothing else of such a walk stays: not its code, what it knew of variables and writes, what it
  told open parts (`opens.vl:untell`), or what else one walk leaves for the next (`record.vl:putBack`).
- `Walk.lends`: what a loop goes over, or a `?.` guards, where that is good for a look alone. A use of the loop's variable
  (`receivers.vl:usesTurn`) or of a step after the `?.` (`exprs.vl:lendsOn`) is then one of that.
- `build_lists.vl:lookedAt`: another container, as empty, for code that only looks into one. One that an arm gave a type is
  read as it is, at that type with what the test showed of it, so a method that takes one layout gets one.
- `tested_fields.vl:twinOf`: the same for a container of undecided ones in a field: another with as many empty ones, of the
  tested type.
- `tested_fields.vl:fieldRead`: every read of a field. `lookedField` reads one of a tested record, or of one of several,
  and a use of it is one of what the code uses of that field alone (`lookOf`). `asUsed` makes the whole record ready for any other read.
- `tested_fields.vl:besideOpen`: the record for a write to a field, which says nothing of what is open beside it. Of a
  record whose own type lacks the field, the test's word for that field alone is kept.
- `values.vl:yieldOf`: what a built-in method hands out of its container. One without an entry uses all.
- `values.vl:isWriter`: whether a built-in method of a list, a map or a set writes. The methods themselves, `methodOf` and
  the checks of a write through a type parameter ask it.
- `calls.vl:methodOf`: which function a method call means, and with it whether the receiver is used (`isReader`, `isWriter`).
- `generics.vl:toldByBounds`: what the bounds of a function say of the open parts of its arguments.

## The problem

`if xs is i32[] { xs } else { y }`, where `xs` is `[]` and `y` a `string[]`, joins a list shown to be an `i32[]` with
one of another type. If the test's answer stays a note on the value, the join gives the open list the type of `y`. The
next round then finds that `xs` is no `i32[]`, takes the other arm, and the program gets the length of `y`.

## How it works

1. **What a test shows.** A value that passed a test has a type of form `proved` or `seen`: its own, with the open
   parts, and the tested one. For a record that already has a type, `joins.vl:filledAs` adds the tested type of each
   field that holds an open container, by each member of a field of several types. A test of a part, `s.v is i32[]` or
   `s[0] is i32[]`, also says of each value around it that this passes the test for one with such a part
   (`nulls.vl:showsAround`), by the same `split` as a test written for the whole. Of a nominal value that is its own
   type, with the arguments that the part says (`opens.vl:asSaid`). An element says it of its list or map only where all
   the others are of the same undecided type: `s[0] is i32[]` for `[[], "x"]` says nothing of `s`. So `take(s)` and
   `const t = s` use the part, in the arm as in a function there.
2. **A use.** `exprs.vl:expr` calls `goesOn` for the value of every expression but one named in `Walk.looks` or
   `Walk.passed`. The default is a use, so a new kind of expression counts without being named anywhere. What a new
   function captures is no expression, and neither is what a call hands a local function: both are looks
   (`functions.vl:lookedAlong`). The function gets the value with what the test showed of it, so the walk of its body
   meets its uses as it meets any others, and where the call ends the parts of the variable hear of them (`apartIn`), in
   the arm of that test. A function that is kept as a value has the same in its type, and one that nothing calls is
   walked by itself (`uncalled.vl:walkAlone`). One that goes to a place with a written function type is asked there, where it
   is made, as that type calls it (`stands.vl:stood`). Where the function is declared before the test, its uses stand outside
   the arm (`functions.vl:isBefore`).
3. **Looks,** a closed list: the object of `.length`, an index or a method (`Walk.passed`), the list of a `for`, the
   subject of `is`, `match` and `== null`, a spread and a hole in a text. What `!` is written after is looked at
   where the whole is (`free_names.vl:assertedIn`). What a function does with its argument is not
   asked: passing it is a use, as T6.1a says, and so is the receiver of one of the program's own functions
   (`calls.vl:callTo`). A built-in method that writes (`isWriter`) is a use as well. For `push` the value that goes in
   decides. To stand beside null or a value made of another kind is no use (`values.vl:used`): they say no type. The
   object of a field that is itself only looked at is a look too, at any depth: `b.p.v.length` uses neither `b` nor
   `b.p`. The receiver of a method is walked as a look (`receiverAt`). Each way in which `methodOf` finds what the call
   means then says whether that is one. A record is used by every method. What a built-in method hands out of a receiver
   that is good for a look alone is good for no more (`values.vl:yieldOf`), so `b.p.filter(f)[0].push(1)` uses `b.p`, and
   `b.p.slice(0).push(1)` doesn't. What a function does with its parameter or with what it captured goes by the same table
   (`receivers.vl:rootOf`, which finds in `Walk.yields` what each call gave).
   `x.f()` for a field `f` that holds a function is no method: it reads the field, as `(x.f)()` does
   (`tested_fields.vl:fieldRead`). A use of a field is one of what that field holds, and so is a write to it: neither says
   anything of the fields beside it (`tested_fields.vl:fieldRead`, `besideOpen`). A method of std is a use, unless
   `isReader` finds that it only reads. Where the method's body only reads its receiver (`bodies.vl:looksIn`), or takes
   it as a `readonly` list, map or set (`calls.vl:onlyRead`), it gets another container. Else what the call's types meet
   decides.
4. **What a look gets.** Another container, as empty, of the tested type or else of what the code asks for (`lookedAt`),
   whose parts go by the parts they stand for (`opens.vl:apartFrom`). In a record that stands beside another with the
   field, `lookedField` asks the test again: what passes as the open one gives that other container, and the rest gives
   its own, or the same again where another of them is open. `lookOf` says before, for all of them, what the read gives.
   A container of others that are open may hand one out. Where the code only looks at those too, it gets a container of
   others (`twinOf`). What the code does with it decides (`usesOpen`):
   `b.v[0].length` and `for r in b.v { print(r.length) }` only look, and `b.v[0].push(1)` and `const c = b.v[0]` use it.
   Where such a part is a container of no type yet or one of the tested type, a method takes it as one of the tested type
   (`build_lists.vl:oneContainer`).
   An element of a container that nothing is ever put in has no value, whatever the test says of it: no read gets past
   the bounds check (`lists.vl:elementAt`).
   The subject of a test is the container itself: one that holds nothing is of every type that the next test may ask for,
   and the answer and what it leaves known come from one value. A field that is asked is read at its own open type.
   The record itself keeps its type (`unions.vl:seenAsKnown`). One that holds functions stays the container it is, since
   what is read of it may be given another function.
5. **Uses elsewhere come first.** `OpenType.arm` says that only arms decided, and `OpenType.outside` that a use
   elsewhere does, which drops what the arms gave (`opens.vl:usedOutside`). A write by a key, `m[k] = e` or `m.set(k, e)`,
   notes itself before `e` is read at the type of the entries (`values.vl:fills`).
6. **Which part a test is about.** `opens.vl:saidOf` walks the value's type and the tested type side by side. A test of
   one field of a record says nothing of the others, and neither does a use that meets nothing at a part: a record
   without the field, or a text or a number beside an open nominal type. A bound is such a use of an argument where
   every type that meets it has the part alike: `T: string[]` says it of an empty list, and `T: { k: string }[]`
   doesn't, since the records may have more fields. One that lists several types, `T: i32 | f64`, says none of them
   (T9.13), unless a single one of them is of the argument's kind, as in `T: i32[] | null`.
7. **Past the arm.** Where two paths meet, what a test on one of them showed stays, as far as both know it, but for the
   open parts: each is open again (`opens.vl:untold`). So an arm without a use says nothing to the tests after it, and a
   field beside the container that both paths tested is still of the tested type. Within the arm no write elsewhere ends
   what a test showed of an undecided container: nothing is put in it anywhere, so the test looked at no element, and at
   none of a list of such ones, nor of records with them (`looked.vl:isUnsaidOf`).
8. **Arms that disagree.** What two arms need is compared as the type that each test says the open part is, whatever holds
   the part: `b is N<string>` and `b.v is string[]` agree. Where the two aren't one type, what holds them in neither test
   fits the other, and no use outside a test says which, the second use is refused, or the call where a function has both
   (`opens.vl:apartIn`). A function that is kept as a value may be called, or come into a variable, after the walk went
   past the arms. The arms are then walked again with the part open (`Opens.hearsMore`, `opens.vl:walksSkipped`). One made
   after another arm gave the part a type is walked by itself (`exprs.vl:lambda`), since the next round makes it at that
   type. What arms said outlives the round that ends with them (`opens.vl:saidAs`), and what
   a function said in an arm outlives a round of its caller that is given up (`opens.vl:untell`). An element read in the
   second arm is used at the type of that arm's test, though the first gave the container its type in the same round
   (`joins.vl:atOdds`).
9. **A generic nominal type.** `mk()` for `type N<T> = new { v: T[] }` and `mk<T>(): N<T>` gives an `N` whose argument
   nothing decided. Its tests ask what it is stored as, which has no names in it (`shapes.vl:nameless`): it passes one
   for an `N` with another argument there if some value of that does (`fits.vl:isUndecidedOf`), and in the arm it is of
   the tested type, also as a field of a record (`joins.vl:filledAs`). An argument at a union, `N<T | null>`, also
   through another `new` type, keeps its open member in the shape (`shapes.vl:partShape`), so once a use decides `T` it
   is no `N<null>`. It passes none for another declaration or another decided argument. An argument that the stored form
   lacks, as in `type Id<T> = new i32`, is told by no use, so there `mk() is Id<string>` is false, as a place for an
   `Id<string>` refuses it. Where another part says it, as in `new { v: T[], next: Id<T> }`, it goes by that part.
10. **What `==` makes of it.** An empty list passes every test of its elements, so such a test says nothing of how it was
    made, and `exprs.vl:asMade` leaves it out. Two sides that only tests tell apart (`areTold`) are compared as members of
    the types of their places ([containers](containers.md)), and are never equal only where no two such members are
    (`areNeverLinked`). A `[]` beside several list types (`beside.vl:undecided`), or in a variable that no other use gave
    a type (`exprs.vl:isOpenBeside`), has none, and equals every empty one.

## Prevents by construction

- An expression in an arm, but for the looks above, that carries an empty container out at a type other than the tested one.
  Gaps names the parts of lists of lists and records for which this doesn't hold.
- A test of one field that is taken for one of another field.
- A test without a use that decides a type for the code past its arm.
- An argument whose open parts go by what the body of the function does and not by the written type of the parameter
  (`calls.vl:run`). What may be a type parameter itself, as in `{ v: X }` and `X | string[]`, says nothing
  (`opens.vl:saidByText`).
- A test and its arm that disagree about an undecided nominal type: the arm asks `isUndecidedOf`, which asks the test
  (`fits.vl:tests`).
- A use that meets none of a record's open fields, and decides one of them: what is told is what `saidOf` finds at the part.
- A call of a built-in method that counts otherwise in a loop or in what another method takes: one table says what it uses
  (`values.vl:yieldOf`, `isWriter`, `calls.vl:usesByMethod`).
- A use that counts in the arm and not in a function there, or the other way round: nothing but the walk of the code that
  runs says what is used.
- A walk that goes by what a dropped one learnt: what a receiver is used for is known before the walk that counts begins.
- Two arms that disagree and aren't refused, also where the value is one of several or an arm is in a function that is
  called, or kept as a value there: `usedIn` and `apartIn` both compare by `usedInArm`. Gaps
  names the ways for which this doesn't hold.
- An arm that hides a use outside the arms for another part: a use fills in only the parts that its own test shows
  (`opens.vl:givenShown`).
- A use past the arms that counts as one and gives no type: once no test shows a part, what decides it outside is told to it
  (`opens.vl:tellIn`), and a value beside several records counts for one only where `tellIn` tells that one
  (`opens.vl:isToldOf`).
- An open part that loses its name where its record meets others: a join goes by shapes, and `exprs.vl:severalOf` takes each
  member that it keeps from the types that met.
- Two arms that agree and are refused, since their tests name the part through different holders.

## How it is checked

`tests/vl/core/linked/containers.vl` runs each way out of an arm, and `open_tests.vl` there the tests of values of several
types. Random programs with lists, maps and sets, alone and in records, are compared with outputs worked out from the rule.

## Gaps

- A record with an open list that met one without that field, `if q { { v: [], n: 2, k: true } } else { { n: 3, k: true } }`,
  has the type of the other, so nothing names its list. Beside a third record with the field, `{ v: [], n: 1 }` before
  them, a test finds the list and no use in the arm gives it a type, so a later test for another type passes. The step that
  removes it: `exprs.vl:severalOf` keeps the record beside the other.
- Past an arm that returns, or in its `else`, a value is one of the other types alone, so a use there says nothing of the
  list: `if b is { v: i32[] } { print(7); return }` and then `take(b)`, for a parameter `{ v: string[] } | { k: string }`
  and a `b` that is `{ v: [] }` or `{ k: "s" }`, prints 7. The step that removes it: a place tells the members that a test
  took out of a value, too.
- A method that takes the record of a field decides its undecided parts only where the test shows each. Past
  `if b is { r: { w: string[] } } { const a = b.r.w }` and in `if b is { r: { v: string[] } } { b.r.up() }`, for a `b`
  that is `{ r: { v: [], w: [] } }` and an `up(self: { v: string[], w: i32[] })`, the call is refused. The step that
  removes it: `opens.vl:tellIn` asks of each part whether a use outside every arm decides it.
- For a union in a field, `r.w` of type `{ v: T[], n: i32 } | { v: string[], z: string } | null`, a test that a record
  with an open list and one without may both pass shows nothing. Past
  `if r is { w: { v: i32[], n: i32 } } { } else if r is { w: { v: string[], z: string } } { } else { return }`, where
  each arm names a field of its own record, `r.w` may be null, since an `{ v: T[], n: i32 }` may have a `z` too. Where
  two paths meet, a test that a member without an open part may pass still says a type, also of the open one
  (`opens.vl:stillOpen`). The step that removes both: a test takes each member of the union by itself.
- In a type that holds itself, what two different tests showed stays for the outermost record only: past `if r is A` on
  one path and `if r is B` on the other, for `kids: A[]` and `kids: B[]`, `r.kids[0].n` may be null again. The step that
  removes it: `opens.vl:stillOpen` gives a type that holds itself.
- A later test of the list alone forgets what two arms before it both showed of its elements: past
  `if r is { l: { v: i32[], n: i32 }[] } { } else if r is { l: { n: i32 }[] } { } else { return }` and then
  `if r is { l: { v: string[] }[] } { }`, `r.l[0].n` may be null again. The step that removes it: `joins.vl:filledAs`
  goes into the elements of a container.
- A type parameter alone in a field tells an argument nothing, though the call says what it stands for: after `g(c, [1])`
  for `g<X>(x: { w: X }, z: X)` and `const c = { w: [] }`, `c is { w: string[] }`. In a list, `{ w: X }[]`, it does. The
  step that removes it: the open part is told once the call has bound `X`, unless its own list is what bound it.
- The bound of a type parameter refuses a map, a set, a `new` type or a list of lists that nothing said the type of:
  `const m = Map()`, `g(m)` for `g<T: Map<string, i32>>(x: T)`, and `h(mk())` for `h<T: N<string>>(x: T)`, also in a
  field. The step that removes it: `listed_bounds.vl:staysAs` takes each as it takes an open list.
- A function of std called on a list of lists that stands alone uses what it holds, also where it only looks: past `if c is
  i32[][] { c.some((x) => x.length == 0) }` or `c.filter((x) => true)[0].length` for `const c = [[]]`, `c is string[][]` is
  false. So does a spread, `[...c]`, and so do `map`, `filter`,
  `slice`, `some` and `reduce` on a list of records with open lists in one of several records, which take a list of one
  layout, and a method on an element that the same code asks the type of: `for x in b.v { x.slice(0); x is i32[] }`. The step
  that removes it: `tested_fields.vl:twinOf` makes records too, and those that the code writes to stay the ones they are.
- A write to a list in one of several records isn't built where another of them holds a typed list in that field and a
  third has none: `b.v.push("q")` in an arm for `{ v: string[] }`, for a `b` that is `{ v: [], n: 1 }`,
  `{ v: ["p"], s: "s" }` or `{ z: "z" }`. Neither is a read of an undecided map or set in a record in a list, in one of
  several records, nor are `slice`, `get`, `indexOf` and `concat` on a list in a field of several records:
  `b.r.v.slice(0)` past `b is { r: { v: i32[] } }` for a `b` that is `{ r: { v: [], s: 1 } }` or `{ r: { z: 1 } }`. Some
  programs of the first kind stop the compiler: "a retag is not between a value and the same one held on its heap type".
  The step that removes all: `unions.vl:eachWay` takes each such part by its own type for every method.
- Of two nominal values in one function, each written in an arm and then outside it, the first may take the type of its
  arm. The step that removes it: `opens.vl:usedOutside` of one part keeps what it found of the others.
- Of two records that differ in one field, an open container in one and null or a text in the other, a test decides
  nothing: `if b is { v: i32[] } { b.v }` for `const b = if q { { v: [] } } else { { v: null } }` is "not built yet: a list
  that nothing was put in, at another type". The step that removes it: the two join to one record with a field of both
  types, as `{ v: if q { [] } else { null } }` is. With another record or list in the other, `{ v: { w: [] } }` beside
  `{ v: { u: 1 } }`, a use in an arm gives the container no type, so a test for another one still passes after it.
- Two arms that disagree aren't refused where one of the uses is of an element of a list or map that stands alone, in the
  function that `map` runs or through `values()`: the second arm isn't entered. In a field they are refused. The step that
  removes it: `listCall` and `mapMethod` hand out the elements of the container itself, as an index does.
- Of two records in one field, `{ u: [], n: 1 }` or `{ u: [], s: "s" }`, a use after a test for the first gives the list of
  the second the same type, so a later test for `{ u: string[], s: string }` is refused. The step that removes it: what a
  test shows is told to the tested member alone.
- An arm whose use makes an earlier test false may no longer be reached itself: `if b is N<i32> { } else { b = null }`
  and then `if b is N<string> { b.v.push("s") }` leaves a null. An arm further on that needs an `N<i32>` isn't refused.
- A `Map<T, T | null>` fails the test for a `Map<string, string>` in a list, since its shape leaves out the open member
  (`shapes.vl:partShape`). So does a `new` type whose argument holds such a union in a list or a record: for
  `xs = [mk()]` and `mk<T>(): N<(T | null)[]>`, `xs[0] is N<(i32 | null)[]>` is false. The step that removes both: the
  shape of every container and record keeps the open members of its parts.
- Not a use of the tested container: one by another name for it that was given before the test, one under a test whose
  answer a name holds (`const c = xs is i32[]`), and a module's container in a lambda.
- Two arms that disagree aren't refused where one hands on a function in a record or a list, `{ k: () => { s[0].v.push(1) } }`, for an
  element of a list that comes by a parameter or a field of several types, nor where both hand on a function that uses a `new` value by one name, `h`.
  The step that removes both: `opens.vl:untell` keeps what each function said by where it is made.
- Two arms that each write a function into one `let` aren't refused where the functions need the list at two types:
  `if s is i32[] { hold = () => ints(s); hold() }` and then `if s is string[] { hold = () => texts(s); hold() }`. The step
  that removes it: a `let` keeps the functions of all its writes in one round.
- A function with an arm that decides a list, called where a function that captured the list goes into a `let`, doesn't
  settle: `const f = () => { if s is i32[] { s.push(1) }; hold = () => s.length }`. The step that removes it: each round
  calls `f` with the type that its arm gave in the round before.
- What a use in a module's lambda gives a container of the module stays, also where a use outside every arm disagrees.
  Neither is an arm in a function of the module compared with one outside it: the second isn't entered.
- A map that passed a test for whole numbers is still made again at `f64` for a place that wants it.
- Records with an open container in a field follow lists in what is refused: another empty one that joins such a value
  is of the tested type too, and a record with more fields can't be put in after an arm said fewer.
- A record written out under a key of a map that is tested for another type elsewhere may be refused as no value of that
  type.
- A use outside every arm through a type parameter, as `xs.insert(0, v)`, `xs.fill(v)` or `xs.extend(ys)`, doesn't
  come before what an arm said.
- A write to a list in a field, in a function that is declared outside the arm (`r.v.push(7)`), doesn't come before what
  the arm said of `r.v`.
- An open container of another module takes no write in an arm: past `if other is { l: string[] }` for an imported
  `const other = { l: [] }`, `other.l.push("t")` is refused. The step that removes it: a use in a module that imports the
  container tells the open part of the module that declares it.
- An alias that holds a nominal type with the open argument in its name alone, `type N<T> = { v: T[], next: Id<T> }`, fails
  the test, though a place takes it. The step that removes it: a field's test takes each open argument at what the tested
  type says for it.
- One open part that a single test shows at two types, `P<i32, string>` for a `P<A, A>`, takes that of the first use.
  With `new` types too.
- A type parameter that a function in the record takes, `{ f: (x: T) => i32 }`, fits no test while nothing says it.
- A test of one field says nothing of another whose type names the same type parameter: `if b.kids is R<i32>[] { b.v }`.
- In one of several records a list that holds null and an open type takes no write: `b.v.push("s")` past
  `b is { v: (string | null)[] }` for a `v: (T | null)[]` that holds a null. The step that removes it: `asUsed` reads the
  two lists as the tested one.
- A list of open lists or of records with open lists, which stands alone, hands them out through `filter`, `slice`, `map` and `values` at no type:
  `if c is i32[][] { c.filter((e) => true)[0] } else { y }` for `const c = [[]]` and a `y: string[]` of two gives 2. So
  do `c.slice(0)[0].v` for `const c = [{ v: [] }]` and `d.kids[0].v` for a `new { kids: { v: T[] }[], v: T[] }`. The step that removes it: `lookedAt` counts code that
  takes elements of such a list as a use, as `lookedField` does.
- Past two tests of other arms, the read of a neighbouring field that one of them narrowed uses the record: for a
  `b: { v: T[], k: i32 | string } | B`, `b.k` in the arm of `b is { v: boolean[], k: i32 | string }` after
  `if b is { v: string[] } { }` and `if b is { k: i32 } { }`. The step that removes it: `lookOf` reads the field as the
  record's own type says and then as the test does.
- For a std function that only reads, `xs.includes(3)` is a look and `includes(xs, 3)` a use.
- A pattern counts as a use of the whole record, also where it takes other fields: `const { n } = r`.
- In one of several records, a use of a field that holds functions gives every open field that the test named its type:
  `const c = b.f` past `b is { v: i32[], f: N<i32> }` decides `b.v`. The step that removes it: `lookOf` tells records with
  functions apart.
- Of records that meet where one of them is open and two others have the field, one of them typed, the join counts as a
  use outside every arm and gives no type, so what an arm says is lost: for
  `b = if k == 0 { { v: [], n: 1 } } else { x }` and an `x: { v: i32[], t: boolean } | { z: string }`,
  `if b is { v: i32[], n: i32 } { b.v } else { ["p", "q"] }` gives the second list, and `b.v.push(1)` there is "not built
  yet: a method of one of several lists". The step that removes it: `opens.vl:usedIn` counts a use as one outside where
  `opens.vl:tellIn` gives the part a type.
