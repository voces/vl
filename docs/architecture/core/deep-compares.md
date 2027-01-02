# Comparing and testing values that hold their own type (`core-deep-compares`)

[Architecture](../README.md) › [`core`](README.md) › `core-deep-compares`

**Status:** partial: the gaps name what is done without taking from the count.

**Invariant.** Each compare, hash and type test of a value that can hold its own type has one count or memory, which says
when it begins to keep what it meets, or when a hash stops. One that runs inside it puts back all that it wrote, and takes
at most `KEY_TAKES` calls from a compare's count.

So all end for every value, in a stack that doesn't grow with it, and equal keys have one hash.

- `compiler/core/equals.vl`: the functions for the parts ([containers](containers.md)).
- `compiler/core/deep.vl`: the forms of those functions for values that hold others of their own type.
- `compiler/core/tracks.vl`: the walk that finds pairs that come again.
- `compiler/core/tested_rings.vl`: the same for type tests.

## The groups

The functions for a chain or a tree call each other for the parts, in rings. `deep.vl:ringsIn` finds the rings in the
calls themselves, once all functions are written. The compares of all rings of a program, with all that lead to them,
are one group. The hashes of a ring, with all that lead to it or that it asks for, are a group too. A type that can't
hold itself is in no group and pays nothing.

Each function of a group is written again in a form that also takes how deep it is. The form under the function's own
name is what others call: it begins a count of its own. A key is compared while another compare is being done, so a
compare puts back the other's list and takes its calls from the other's count too, at most `KEY_TAKES`. A key tried
against each key of another map asks for its answer at once (`glance.vl:Mode`).

What does not depend on a type is there once for the whole program: the list, the walk, the count of a compare from its
beginning (`deep.vl:compareAll`), and what puts a pair in the list. A pair is a number for its kind, which is the
compare that it waits for, and two objects of any type, in slots that hold a plain reference. Two functions lead from
the number to the types: `deep.vl:byKind` calls the compare of the kind, and `codeByKind` the glimpse of its type. So a
type adds only what reads its own parts. Two compares of the same layouts in the same way are one function
(`equals.vl:byLayout`), whatever their types are called.

## A compare

A function takes one call from the variable `LEFT`, and a list, map or set also one for each of its parts, before it
begins with them. Where none is left, or `DEEP` calls are open, the pair goes in a list and counts as equal: its answer
is only joined to those of the others. A value of ordinary size is done before that, by plain calls.

`compiler/core/tracks.vl:trackedWalk` does the pairs in the list. It alternates between two ways:

- **Calls**, a count of them at a time, as before the walk. They keep nothing, so a tree of any size costs little more
  than its calls.
- **Steps**, each of one pair. The parts of a record go in the list. It keeps the pair, or takes it as equal where its
  two values are already known to be: it joins the values of each pair into one class, so it keeps at most as many pairs
  as there are values, whatever the rings' lengths. An object that is compared as two kinds is two values here, as a
  NaN is equal to itself only in a key.

Classes need a `==` that is transitive. In a field that a place doesn't name it may not be: an empty `(i32 | string)[]`
equals an empty `i32[]` and an empty `string[]`, and those two differ. Maps and sets do the same. Where the program's
rings can hold three such types in one such field (`equals.vl:mayLink`), the walk joins nothing and takes a pair as
equal only where it has kept that very pair (`Ring.linked`).

Some steps between the calls are enough to end (Adams and Dybvig, 2008). A list that nothing else waits for gives calls
for each of its parts, for the item that it is alone, and takes some for its length (`deep.vl:takesItem`), or the
calls would not end, or only after thousands of looks at a long list. A value is found again by `ref.eq`
in a bucket, chosen by its plain fields and those of the parts beside it (`equals.vl:glimpse`), as wasm gives an object
no address. One that leads to no other value of the ring's types, as an empty list or a leaf, is never kept.

A record compares the fields that can't hold their own type first (`overlaps.vl:holdsItself`), which finds most
differences without a way through a link.

## A hash

A hash looks at the first `HASHED` parts on its way, and no deeper than `DEEP`. The rest adds nothing, so two keys that
differ only there share a hash and `==` tells them apart. Every list, record, map and set takes one from the count, and
so does each element and entry. The count is one for the whole key, with all keys in it. What a hash looks at depends
on what a reader of the value finds, never on how many objects there are, in which order a map was filled, or how they
are stored:

- Every function that the group's functions ask for counts, also one that leads to no ring, as one part may be stored
  as either type.
- The fields of a record are taken in the order of their names. The entries of a map come in any order, so each gets the
  same share of the count for its key and its value, and a map with more entries than are left is not looked into
  (`deep.vl:inShares`).

## A type test

A test by `is` asks the parts of a value with tests of their own, which can lead back to it (`tested_rings.vl:testsInRings`).
It is a compare of a value with itself: a kind is a test, and a pair counts as passed while it waits. A test never
comes here where a literal tells all records that the union may hold apart, as `kind` does: `looks.vl:tellingParts` asks
that alone. A member with fewer fields may have been given a record with more of them, and then each field is asked.

A test may wait in the list of the compares only where its answer is that of all its parts together (`looks.vl:areApart`).
In a union where one part may pass in several ways, a no to one way isn't the answer. If a ring has such a test, all of
its tests call each other and keep what they know: one met again passes, a no is final, and those that passed since one
failed are forgotten (Pierce, 2002, 21.9). Past `DEEP` open calls a test waits in a list of its own and counts as passed.
The last of these is asked first (`tested_rings.vl:waitedFunction`). Where it fails, the one that it came from is asked
again, with all that passed since that one began forgotten.

They keep nothing before some thousands of tests or `OPEN` calls. Each test pays for a few steps of a search, and each
object that is found for many more, so a tree of objects that look alike costs little more than its calls, and shared
parts are still found. A test of another ring that is asked on the way puts all of this back (`asAlone`).

## One object

An object and itself are equal without a look inside, also where a function is in it (`equals.vl:isOneWithItself`).
Not so where a float may be in it, as a NaN is not equal to itself, unless it is compared as a key, nor where a vector
may be, which is not compared. The types of its two places have to be the same but for what is `readonly` and which
literals they name, and in a union only one record, list, map or set may differ so, beside members that are the same
(`overlaps.vl:showAlike`). Then each part is read as one type on both sides. Any other two types leave the answer to
the parts, as `showAlike` doesn't foretell what those find.

## Prevents by construction

- Sets whose elements hold empty lists that only their place links (`equals.vl:linkEmpty`) are compared element by element,
  both ways where a lookup fails, so the time grows with the square of their size.
- A compare or a hash that doesn't end, whose stack grows with the value, or that does shared parts again for each way.
- A type test that doesn't end, or that loses what it knows to a test asked inside it.
- Two equal keys with two hashes.
- An object that is equal to itself where an equal copy isn't, functions aside: only a proof that both sides read each
  part as one type skips the look inside.

## How it is checked

`tests/vl/core/linked/tested_rings.vl` tests rings, chains and shared parts. Tests of random graphs are held against such
a model as well, also with limits so small that every test is kept and waits.
`tests/vl/core/linked/equals.vl` compares chains, trees, shared parts and rings of many lengths. Random graphs are held
against a model that lowers the answer of each pair of nodes until nothing changes, also with counts so small that every
compare goes through the list and every hash is cut.

## Gaps

- Where a part may pass in several ways, objects that look alike share a bucket too: a test takes two seconds for 3,000
  with two links each, and over half a minute for 10,000.
- Each such part that fails has the parts that passed since asked again, so a graph with many of them takes more than the
  square of its size: 4 seconds for 4,000 records, 16 for 6,000.
- Objects whose plain fields and sizes are all alike share a bucket, in a ring or not, so a compare takes time that
  grows with the number of links times the number of such objects: about 70 ms for 3,000 with three links each, a second
  for 10,000, and half a minute for 1,000 lists of 1,000 links each.
- A list, map or set whose parts lead no further is in no group and takes nothing from the count of a compare. One that
  many records of a ring share is read again some thousands of times: seconds for a list of 100,000, and about 20
  seconds for such a set.
- Deleted entries that a map still stores are passed one by one and not counted. They can't count in a hash, as an equal
  map may have none.
- A text takes one from the count of a hash, whatever its length.
- A type that is a key of its own map, as in `type K = { s: Set<K> }`, has no functions here and is refused. Its keys
  would be compared inside one another, each with a new depth.
- In a linked ring, two equal rings of n and n + 1 values have about n² pairs, and each object that looks like others is
  searched for among them. With one link each, 10,000 and 10,001 take about 20 seconds. With two, 300 and 301 take a
  second, and 1,000 and 1,001 over a minute. Two rings of one length may have only as many pairs as values.
- Keys that differ only past what a hash looks into are found one after another.
- A function in a field that the type of a place doesn't name is unequal to itself. An object that holds one is equal to
  itself only where the compare gets to the object first, no float may be in it, and the types of the two sides are
  alike (`showAlike`).
