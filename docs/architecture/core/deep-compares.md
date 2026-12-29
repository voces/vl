# Comparing values that hold their own type (`core-deep-compares`)

[Architecture](../README.md) › [`core`](README.md) › `core-deep-compares`

**Status:** implemented, when `VL_CORE=new` asks for it.

**Invariant.** `==` and a key's hash give the answer, or the stop, of calls that take the parts one after another, in a
stack that doesn't grow with the value. `__deep_equal__` gives the same answer and, instead of a stop, one for values
that contain themselves.

- `compiler/core/equals.vl`: the functions for the parts ([containers](containers.md)).
- `compiler/core/deep.vl`: the forms of those functions for values that hold others of their own type.
- `compiler/core/tracks.vl`: the walk that also answers for values that contain themselves.

## `==` and hashes

The functions for a chain or a tree call each other for the parts, in rings.
`deep.vl:ringsIn` finds the rings in the calls themselves, once all functions are written, and puts those that
lead to each other in one group. Each function of a group is written again in a form that also takes how many
calls are open. Past `DEEP` of them, `deep.vl:walkOf` takes over: a part's function then puts its values in a
list and answers as if they were equal, or 0 for a hash, and the walk does them one after another, a value's
parts before what comes after it. Only an answer that is joined to those of the other parts can wait so: where a
key is tried against each key of another map, the compare is asked whole (`glance.vl:Mode`). A record first
compares the fields that can't hold their own type (`overlaps.vl:holdsItself`), and then the others in their order.

An object and itself are equal without a look inside, also where a function is in it (`equals.vl:isOneWithItself`).
Not so where a float may be in it, as a NaN is not equal to itself, unless it is compared as a key, nor where a vector
may be, which is not compared. The types of its two places have to be the same but for what is `readonly` and which
literals they name, and in a union only one record, list, map or set may differ so, beside members that are the same
(`overlaps.vl:showAlike`). Then each part is read as one type on both sides. Any other two types leave the answer to
the parts, as `showAlike` doesn't foretell what those find.

The walk also holds one pair that it did above against those below it, and moves on to a deeper one each time the
depth has doubled. Values that are parts of themselves are met again that way, and the program stops, unless a
part that differs came first. It says why where its file asks the host for something anyway (`unit.vl:canTell`),
and else only stops.

## Values that contain themselves

`__deep_equal__(a, b)`, which `std:compare` wraps, is read as an `==` marked `TRACKS` (`compiler/ast.vl:deepEqualOf`)
and compares by the same functions, in a mode of their own (`glance.vl:Mode`). All functions that lead to a ring are
in its group, so one compare has one list, except that a key tried against each key of another map has its own. Each
puts the pairs of its parts there at once, and `compiler/core/tracks.vl:trackedWalk` does them. It takes a pair as
equal when its two values are already known to be: it joins the values of each pair that it keeps into one class, so
it keeps at most as many pairs as there are values, whatever the rings' lengths. It keeps only some of the pairs,
which is enough to end. A value is found again by `ref.eq` in a bucket, chosen by its plain fields and those of the
parts beside it (`equals.vl:glimpse`), as wasm gives an object no address. One that leads to no other value of the
ring's types, as an empty list or a leaf, is never kept.

## Prevents by construction

- A compare or a hash whose stack grows with the value.
- A `__deep_equal__` that doesn't end, or that starts again for a part of what it compares.
- An object that is equal to itself where an equal copy isn't, functions aside: only a proof that both sides read each
  part as one type skips the look inside.

## How it is checked

`tests/vl/core/linked/equals.vl` compares chains, trees and rings of many lengths. Random graphs are held against a model
that lowers the answer of each pair of nodes until nothing changes.

## Gaps

- `__deep_equal__` takes time that grows with the square of the number of objects that are linked in rings and whose plain
  fields are all alike, as they share a bucket: a few seconds for graphs of 10,000 such nodes with three links each.
- Past `DEEP` calls, a map or set whose keys hold their own type is compared before the fields that wait in the
  list. If a key was changed to contain itself after it was put in, the compare stops, also where such a field differs.
- A function in a field that the type of a place doesn't name is unequal to itself. An object that holds one is equal
  to itself only where the compare gets to the object first, no float may be in it, and the types of the two sides are
  alike (`showAlike`).
- `a == a` stops at an `a` that contains itself where a slot of its type also takes records with a float among more
  fields: from its links on, its own layout doesn't say whether such a record follows.
- `a == b` stops at one object that contains itself where the types of `a` and `b` differ in more than `showAlike` allows
  and no part tells them apart, such as a `next: N | null` seen as `readonly next: N | string | null`, or a union
  of two records seen as one of two `readonly` ones.
- A map or set in a key asks for the hash and the compare of its own keys whole, which starts at no depth, so the
  stack would grow with keys in keys. No program gets there: a type that holds itself through a key of a map or set
  is refused as not built yet.
- `__deep_equal__` looks keys up as `==` does. If a key contains itself, by a change after it was put in, both stop.
