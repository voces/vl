# Comparing two large unions (`core-union-compares`)

[Architecture](../README.md) › [`core`](README.md) › `core-union-compares`

**Status:** partial: see the gaps below.

**Invariant.** `==` of two unions gives one answer, whether its code stands in its place or in a function that all
places share. Where two members of a union may store a record alike, a compare takes one for each member that it can be
read as: every field of the member is stored, and holds something that the field's type has. Two records are equal if they
are as one of the members that both may be.

- `compiler/core/unions.vl:someWay`, `isOfWay`: which members a compare takes a stored record as.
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
- `BOX_TELLS`, behind `BOX_SHARED`: what the record stores can be read as this member (`looks.vl:readLook`). Each field of
  the member is stored, with null, a number, a literal or a record that the field's type has, or a list, map, set or
  function that its storage may hold. It doesn't ask for which member the box names, since the record may have come in as
  another. What is in a list, map or set, or behind a field that leads to its own type or to a record that hides one
  which does, isn't looked at. It is asked about by the types alone (`opens`): each value that the record's own type may
  hold there can be read as the member's, whatever its literals are.

Where that gives no member at all, the record is the first for which `BOX_IS` says yes (`tellWays`).

`unions.vl:sharedIn` says by the types which members may share a layout, and `by_layout.vl:sharesLayout` by the storage
which do. A compare asks each member on both sides until one says yes (`someWay`), so its answer doesn't depend on
which side is which. Only its name says that a record is of a `new` type, and the storage doesn't keep that, so a
compare takes one with a shared layout for that only if it can't be read as another member. Everything else that asks for
a member, such as a read of a field, goes by the layout alone (`BOX_IS`) and takes the first that holds it.

Keys and the values of maps are compared by the types of their storage, which have no literals and no names: there the
literals are parts like others, and only the right member has those of both. The hash of such a record goes by what it
stores (`equals.vl:hashAsStored`), with each number as an `f64`, and a field that some record stores in another way is read
as its member says. It is written in place, so a field that may be another union has a function of its own, and the code
doesn't grow with the nesting.

The order of the members is a part of the function's name, as are the own type of each side and, where it differs, the
type that its place knows it as (`glance.vl:equalKey`).

These stay in place: a side that its place, its variable or a test knows as another type or in another order, or whose
parts a test told something of (`isAsIs`), one written out, one of a `new` type or of one that is still open, two
members that can't be compared, and a union with two lists, maps or sets that are stored alike (`lists.vl:isOneStored`), as
a compare reads those as one type.

## Prevents by construction

- A `==` of two unions that answers one thing in its place and another as a call: `between` alone decides about two
  members.
- In a compare, a record with a shared layout taken as a member whose fields it doesn't have: one function, `isOfWay`, asks
  for a member. The exception is a record that can't be told to fit any member (see the gaps).
- A compare of two records of a union that depends on which side is which: both are asked as each member.
- A function that one compare names and that another one, whose sides are read another way, calls.

## How it is checked

`tests/cases/equality` has cases for these rules, and `scripts/oracle` works out the answers. It doesn't know `new`
types in lists, which `tests/vl/core/linked/equals.vl` has. `tests/vl-scaling/scaling_shape.test.vl` holds the work for
many members at many places.

## Gaps

- A record may be read as two members, as `{ k: "a", j: true, n: 3 }` can as a `{ k: "a", readonly n: i64 }` and a
  `{ j: true, readonly n: f64 }`. Two such records are equal if they are as either member, so one may be equal to two
  others that are not equal, and how many of the three a set keeps depends on which comes first.
- A set or a map may take two records for one key whose hidden fields hold one number at two types, as it compares them by
  another member's fields (D21181).
- A set or a map doesn't know the names of `new` types. With `type M = new { readonly k: f64 }` beside `{ k: i32 }` it
  takes the two records that hold 3 for one, and `==` doesn't.
- Literals in the elements of a list, a map or a set, or behind a field that leads to its own type, also by one that
  only the record has, don't tell two members apart, nor do two function types.
- The hash leaves out a field that some record stores in another way, if two members say different types for it. So a large
  set or map of records that differ only in such fields is slow: they all have one hash.
- Where a record can't be told to fit any member, as the types behind a link may hold more than each of them, nothing
  asks whether it can be read as the one that its layout gives.
- `anyWay`, which has code only for the ways that may be equal, asks by the layout alone. It is used where no two
  members share one (`equals.vl:bothAre`).
- The code of a large union with two lists that are stored alike, such as `K[]` and `string[]` or `T[]` and `readonly T[]`,
  grows with each place. The function would have to give such a list the layout for both, as `lists.vl:asOne` does.
- A record that fits two members of a union goes by its box, which names one: `{ x: 3, y: 4 }` that went in as an
  `{ x: i64 | null }` is unequal to itself in a union that has only the other member for it.
