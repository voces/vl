# Comparing two large unions (`core-union-compares`)

[Architecture](../README.md) › [`core`](README.md) › `core-union-compares`

**Status:** partial: see the gaps below.

**Invariant.** `==` of two unions gives one answer, whether its code stands in its place or in a function that all
places share. A record in a box is taken as a member only if that member holds its layout and, where another member holds
it too, only if the fields that tell the two apart are this member's. Two records are equal if they are as one of the
members that both may be.

- `compiler/core/unions.vl:isOfWay`: which member a stored record is taken as.
- `compiler/core/exprs.vl:pooled`: which compares call the function.
- `compiler/core/overlaps.vl:between`: how two members are compared, in place and in the function.
- `compiler/core/equals.vl`: the function (`bothAre`), with the other compares of [containers](containers.md).

## How it works

A compare of two unions asks for each member of the one beside each of the other. In place that is much code, so where
both sides are in boxes with over nine pairs of what they store, one function for the two types does it. `between` says
for each pair whether a member of both unions takes the two, and whether empty lists are linked
([E3.1b](../../spec/expressions.md#e3-1b)). The code in place and the function ask it with the types of the whole sides,
null included. The function is written once the storage is known, so two members whose stored records all have other
fields need no code (`equals.vl:neverMeet`), nor does an arm that is never equal, unless a record may be of two arms
(`by_layout.vl:sharesLayout`).

A record with an `i32` in `n` is stored alike as a `{ k: "a", readonly n: i64 }` and as a `{ k: "b", readonly n: f64 }`,
so its layout doesn't say which it is. Three steps do (`unions.vl:isOfWay`), written once the storage is known
(`boxes.vl:addBoxes`):

- `BOX_ALONE`: the record has a layout that only this member holds. It is the member.
- `BOX_SHARED`: it has one that another holds too. Where no layout is shared, this is no, and what depends on it has no
  code.
- `BOX_TELLS`, behind `BOX_SHARED`: the fields that differ between the members that may share a layout are this member's.
  They hold numbers, texts, booleans or only null (`plainFields`). It looks at what the record stores and not at the
  member of the box that it is at, since two may hold it (`looks.vl:storedLook`).

`unions.vl:sharedIn` says by the types which members may share a layout, and `by_layout.vl:sharesLayout` by the storage
which do. Everything that a union does by member asks `isOfWay`. A read takes a record as the first member that it may
be. A compare asks each of them on both sides until one says yes (`someWay`), so its answer doesn't depend on which side
is which. Where no field tells, a record with a shared layout is not taken for one of a `new` type, as only its name
says that. Keys and the values of maps are compared by the types of their storage, which have no literals: there the
literals are parts like others, and only the right member has those of both. The hash of such a record goes by what it
stores (`equals.vl:hashAsStored`), with each number as an `f64`.

The order of the members is a part of the function's name, as are the own type of each side and, where it differs, the
type that its place knows it as (`glance.vl:equalKey`).

These stay in place: a side that its place, its variable or a test knows as another type or in another order, or whose
parts a test told something of (`isAsIs`), one written out, one of a `new` type or of one that is still open, two
members that can't be compared, and a union with two lists, maps or sets that are stored alike (`lists.vl:isOneStored`), as
a compare reads those as one type.

## Prevents by construction

- A `==` of two unions that answers one thing in its place and another as a call: `between` alone decides about two
  members.
- A record taken as a member that can't hold its layout, or that differs from it in a field that tells it from another
  member which can: one function asks both.
- A compare of two records of a union that depends on which side is which: both are asked as each member.
- A function that one compare names and that another one, whose sides are read another way, calls.

## How it is checked

`tests/cases/equality` has cases for these rules, and `scripts/oracle` works out the answers. It doesn't know `new`
types in lists, which `tests/vl/core/linked/equals.vl` has. `tests/vl-scaling/scaling_shape.test.vl` holds the work for
many members at many places.

## Gaps

- Nothing says which member a record is where its fields fit two, as `{ k: "a", j: true, n: 3 }` fits
  `{ k: "a", readonly n: i64 }` and `{ j: true, readonly n: f64 }`. A read takes the first. Two such records are equal if
  they are as either member.
- Members that differ only in lists, maps, sets or functions are told apart by their layouts alone.
- The code of a large union with two lists that are stored alike, such as `K[]` and `string[]` or `T[]` and `readonly T[]`,
  grows with each place. The function would have to give such a list the layout for both, as `lists.vl:asOne` does.
- A record that fits two members of a union goes by its box, which names one: `{ x: 3, y: 4 }` that went in as an
  `{ x: i64 | null }` is unequal to itself in a union that has only the other member for it.
