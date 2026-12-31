# Comparing values that hold their own type (`core-deep-compares`)

[Architecture](../README.md) › [`core`](README.md) › `core-deep-compares`

**Status:** implemented.

**Invariant.** `==` and a key's hash end for every value, in time that grows with the number of its objects and not of
the ways to them, and in a stack that doesn't grow with it. Two values are equal unless a way through both leads to a
difference, and equal keys have one hash.

- `compiler/core/equals.vl`: the functions for the parts ([containers](containers.md)).
- `compiler/core/deep.vl`: the forms of those functions for values that hold others of their own type.
- `compiler/core/tracks.vl`: the walk that finds pairs that come again.

## The groups

The functions for a chain or a tree call each other for the parts, in rings. `deep.vl:ringsIn` finds the rings in the
calls themselves, once all functions are written. A group has the functions of a ring and all that lead to it, so that
one compare has one count and one list. A type that can't hold itself is in no group and pays nothing.

Each function of a group is written again in a form that also takes how deep it is. The form under the function's own
name is what others call: it begins a count of its own and puts back what it found, as a key is compared while another
compare is being done. A key tried against each key of another map asks for its answer at once (`glance.vl:Mode`).

## A compare

A function takes one call from the variable `LEFT`, and a list, map or set also one for each of its parts, before it
begins with them. Where none is left, or `DEEP` calls are open, the pair goes in a list and counts as equal: its answer
is only joined to those of the others. A value of ordinary size is done before that, by plain calls.

`compiler/core/tracks.vl:trackedWalk` does the pairs in the list. It alternates between two ways:

- **Calls**, a count of them at a time, as before the walk. They keep nothing, so a tree of any size costs little more
  than its calls.
- **Steps**, each of one pair, whose parts go in the list. It keeps the pair, or takes it as equal where its two values
  are already known to be: it joins the values of each pair into one class, so it keeps at most as many pairs as there
  are values, whatever the rings' lengths.

Some steps between the calls are enough to end (Adams and Dybvig, 2008). A list that nothing else waits for gives calls
for each of its parts, for the item that it is alone, or the calls would never end. A value is found again by `ref.eq`
in a bucket, chosen by its plain fields and those of the parts beside it (`equals.vl:glimpse`), as wasm gives an object
no address. One that leads to no other value of the ring's types, as an empty list or a leaf, is never kept.

A record compares the fields that can't hold their own type first (`overlaps.vl:holdsItself`), which finds most
differences without a way through a link.

## A hash

A hash looks into the first `HASHED` lists, records, maps and sets on its way, and no deeper than `DEEP`. The rest adds
nothing, so two keys that differ only there share a hash and `==` tells them apart. What it looks into depends on what
a reader of the value finds, never on how many objects there are or how they are stored:

- Every function that the group's functions ask for counts, also one that leads to no ring, as one part may be stored
  as either type.
- The fields of a record are taken in the order of their names. The entries of a map come in any order, so each gets the
  same share of the count (`deep.vl:inShares`).

## One object

An object and itself are equal without a look inside, also where a function is in it (`equals.vl:isOneWithItself`).
Not so where a float may be in it, as a NaN is not equal to itself, unless it is compared as a key, nor where a vector
may be, which is not compared. The types of its two places have to be the same but for what is `readonly` and which
literals they name, and in a union only one record, list, map or set may differ so, beside members that are the same
(`overlaps.vl:showAlike`). Then each part is read as one type on both sides. Any other two types leave the answer to
the parts, as `showAlike` doesn't foretell what those find.

## Prevents by construction

- A compare or a hash that doesn't end, whose stack grows with the value, or that does shared parts again for each way.
- Two equal keys with two hashes.
- An object that is equal to itself where an equal copy isn't, functions aside: only a proof that both sides read each
  part as one type skips the look inside.

## How it is checked

`tests/vl/core/linked/equals.vl` compares chains, trees, shared parts and rings of many lengths. Random graphs are held
against a model that lowers the answer of each pair of nodes until nothing changes, also with counts so small that every
compare goes through the list and every hash is cut.

## Gaps

- Objects that are linked in rings and whose plain fields are all alike share a bucket, so a compare takes time that
  grows with the square of their number: about 70 ms for 3,000 with three links each, and a second for 10,000.
- Keys that differ only past what a hash looks into are found one after another.
- A function in a field that the type of a place doesn't name is unequal to itself. An object that holds one is equal
  to itself only where the compare gets to the object first, no float may be in it, and the types of the two sides are
  alike (`showAlike`).
