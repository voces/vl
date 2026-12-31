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
- `free_names.vl:lookedAtBy`: the expression that a node only looks at. The walk and `usesWhole` both ask it.
- `opens.vl:usedIn`: notes a use, with the arm that it stands in or as one outside every arm.
- `opens.vl:untold`: what a test on one of two paths leaves known where they meet.
- `build_lists.vl:lookedAt`: another container, as empty, for code that only looks into one.

## The problem

`if xs is i32[] { xs } else { y }`, where `xs` is `[]` and `y` a `string[]`, joins a list shown to be an `i32[]` with
one of another type. If the test's answer stays a note on the value, the join gives the open list the type of `y`. The
next round then finds that `xs` is no `i32[]`, takes the other arm, and the program gets the length of `y`.

## How it works

1. **What a test shows.** A value that passed a test has a type of form `proved` or `seen`: its own, with the open
   parts, and the tested one. For a record that already has a type, `joins.vl:filledAs` adds the tested type of each
   field that holds an open container, by each member of a field of several types.
2. **A use.** `exprs.vl:expr` calls `goesOn` for the value of every expression but one named in `Walk.looks` or
   `Walk.passed`. The default is a use, so a new kind of expression counts without being named anywhere. What a new
   function captures is no expression, and neither is what a call hands a local function: `functions.vl:takesAlong` says
   so for both. There a function uses a container that it names whole for more than a look (`free_names.vl:usesWhole`),
   in the arm that the function is written in, wherever it is called or read. One that takes the container along only for
   another function uses nothing.
3. **Looks,** a closed list: the object of `.length`, an index or a method (`Walk.passed`), the list of a `for`, the
   subject of `is`, `match` and `== null`, a spread and a hole in a text. What a function does with its argument is not
   asked: passing it is a use, as T6.1a says, and so is the receiver of one of the program's own functions
   (`calls.vl:callTo`). A built-in method that writes is a use as well, and a new one has to call `goesOn`
   (`maps.vl:mapMethod`, `list_methods.vl:listMethod`). For `push` the value that goes in decides. To stand beside null
   or a value made of another kind is no use (`values.vl:used`): they say no type.
   The receiver of a std method is a look. Where the method's body only reads it (`bodies.vl:looksIn`), or takes it as a
   `readonly` list, map or set (`calls.vl:onlyRead`), it gets another container. Else what the call's types meet decides.
4. **What a look gets.** Another container, as empty, of the tested type or else of what the code asks for (`lookedAt`),
   whose parts go by the parts they stand for (`opens.vl:apartFrom`). One that holds functions stays the container it
   is, since what is read of it may be given another function.
5. **Uses elsewhere come first.** `OpenType.arm` says that only arms decided, and `OpenType.outside` that a use
   elsewhere does, which drops what the arms gave (`opens.vl:usedOutside`). A write by a key, `m[k] = e` or `m.set(k, e)`,
   notes itself before `e` is read at the type of the entries (`values.vl:fills`).
6. **Which part a test is about.** `opens.vl:saidOf` walks the value's type and the tested type side by side. A test of
   one field of a record says nothing of the others, and neither does a use that meets nothing at a part.
7. **Past the arm.** Where two paths meet, what a test on one of them showed stays, as far as both know it, but for the
   open parts: each is open again (`opens.vl:untold`). So an arm without a use says nothing to the tests after it, and a
   field beside the container that both paths tested is still of the tested type.
8. **Arms that disagree.** Where two tests need types of which neither fits the other, and no use outside a test says
   which, the second use is refused, or the call where a function has both (`opens.vl:apartIn`).
9. **A generic nominal type.** `mk()` for `type N<T> = new { v: T[] }` and `mk<T>(): N<T>` gives an `N` whose argument
   nothing decided. It passes a test for an `N` with another argument there if all that it is made of passes
   (`fits.vl:isUndecidedOf`), and in the arm it is of the tested type, also as a field of a record
   (`joins.vl:filledAs`). It passes none for another declaration or another decided argument. An argument that is in the
   name alone, as in `type Id<T> = new i32`, is told by no use, so there `mk() is Id<string>` is false, as a place for
   an `Id<string>` refuses it.
10. **What `==` makes of it.** An empty list passes every test of its elements, so such a test says nothing of how it was
    made, and `exprs.vl:asMade` leaves it out. Two sides that only tests tell apart (`areTold`) are compared as members of
    the types of their places ([containers](containers.md)), and are never equal only where no two such members are
    (`areNeverLinked`). A `[]` beside several list types (`beside.vl:undecided`), or in a variable that no other use gave
    a type (`exprs.vl:isOpenBeside`), has none, and equals every empty one.

## Prevents by construction

- An expression in an arm, but for the looks above, that carries an empty container out at a type other than the tested one.
- A test of one field that is taken for one of another field.
- A test without a use that decides a type for the code past its arm.
- An argument whose open parts go by what the body of the function does and not by the written type of the parameter
  (`calls.vl:run`). What may be a type parameter itself, as in `{ v: X }` and `X | string[]`, says nothing
  (`opens.vl:saidByText`).
- A test and its arm that disagree about an undecided nominal type: both ask `isUndecidedOf`.

## How it is checked

`tests/vl/core/linked/containers.vl` runs each way out of an arm. Random programs with lists, maps and sets, alone and
in records, are compared with outputs worked out from the rule.

## Gaps

- In a union of two records an arm that only looks gives the type too: after `if b is N<boolean> { print(b.v.length) }`
  for a `b` of type `N<T> | { z: string }`, it is an `N<boolean>`, since a value of the other record may have a `v` of its
  own and the read joins the two (`unions.vl:viewed`). The step that removes it: the open one of the two is read as
  another container, as empty (`lookedAt`).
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
- The bound of a type parameter, `g<T: string[]>(x: T)`, tells an argument nothing. A bound accepts more than it says, a
  list of records with more fields for `T: { k: string }[]`, so it can't be told as a written type is. The step that
  removes it: only a bound that accepts one type is told, and only where no other use decides.
- Of two records that differ in one field, an open container in one and null or a text in the other, a test decides
  nothing: `if b is { v: i32[] } { b.v }` for `const b = if q { { v: [] } } else { { v: null } }` is "not built yet: a list
  that nothing was put in, at another type". The step that removes it: the two join to one record with a field of both
  types, as `{ v: if q { [] } else { null } }` is.
- Of two records in one field, `{ u: [], n: 1 }` or `{ u: [], s: "s" }`, a use after a test for the first gives the list of
  the second the same type, so a later test for `{ u: string[], s: string }` is refused. The step that removes it: what a
  test shows is told to the tested member alone.
- A record with none of the open fields counts as a use of the one beside it: with `{ v: [] }` or `{ k: "s" }`,
  `if b is { v: i32[] } { b.v }` isn't reached. So does a text or a number beside an open nominal type, `mk()` or `"s"` for
  `mk<T>(): N<T>`. The step that removes it: a use names the open parts that it meets, and one that meets none is no use.
- A nominal type in a field, `{ m: mk() }`, takes the type of what its list joins and not the tested one:
  `if b is { m: N<i32> } { b.m.v } else { y }` for a `y: string[]` is refused.
- An arm whose use makes an earlier test false may no longer be reached itself: `if b is N<i32> { } else { b = null }`
  and then `if b is N<string> { b.v.push("s") }` leaves a null. An arm further on that needs an `N<i32>` isn't refused.
- A nominal type at a union with an open member, as `mk<T>(): N<T | null>` or `N<T | string>` gives, fails the test for
  `N<i32 | null>` in a list, a field or a union, since its shape is that of `N<null>` (`shapes.vl:unionFresh`). So does a
  `Map<T, T | null>` for `Map<string, string>`. The step that removes it: the shape of a nominal type
  keeps the open members of its arguments.
- Not a use of the tested container: one by another name for it that was given before the test, one under a test whose
  answer a name holds (`const c = xs is i32[]`), a whole record after a test of one of its fields (`r.v is i32[]`), and
  a module's container in a lambda.
- What a use in a module's lambda gives a container of the module stays, also where a use outside every arm disagrees.
- A map that passed a test for whole numbers is still made again at `f64` for a place that wants it.
- Records with an open container in a field follow lists in what is refused: another empty one that joins such a value
  is of the tested type too, and a record with more fields can't be put in after an arm said fewer.
- A record written out under a key of a map that is tested for another type elsewhere may be refused as no value of that
  type.
- A use outside every arm through a type parameter, as `xs.insert(0, v)`, `xs.fill(v)` or `xs.extend(ys)`, doesn't
  come before what an arm said.
- A write to a list in a field, in a function that is declared outside the arm (`r.v.push(7)`), doesn't come before what
  the arm said of `r.v`.
- A function in an arm uses nothing there where it is called above its declaration, or only by another function of the
  arm, or takes no more than a part or a method of the container (`xs.pop()`, `r.v`).
- A nominal type that holds another with the open argument in its name alone, `new { rows: T[], next: Id<T> }`, fails the
  test, though a place takes it. The step that removes it: the test of what it is made of takes each open argument at
  what the tested type says for it.
- One open part that a single test shows at two types, `P<i32, string>` for a `P<A, A>`, takes that of the first use.
  With `new` types too.
- A type parameter that a function in the record takes, `{ f: (x: T) => i32 }`, fits no test while nothing says it. In a
  `new` type that is so for a function that may be missing too, `f: ((x: T) => i32) | null`, though it is null. The step
  that removes it: a look at a nominal type asks its functions as one at its base does (`looks.vl:functionsSay`).
- Refused, though they are right: after `if u is { a: N<i32> }`, `u.a.v.push(3)` where `u` is one of two records and the
  list in it is open, and in a function whose parameter has no type, `b.g().push(3)` after `if b is N<i32>` for
  `type N<T> = new { g: () => T[] }`. The first is refused for a plain type too.
- A test of one field says nothing of another whose type names the same type parameter: `if b.kids is R<i32>[] { b.v }`.
- For a std function that only reads, `xs.includes(3)` is a look and `includes(xs, 3)` a use.
- A pattern counts as a use of the whole record, also where it takes other fields: `const { n } = r`.
