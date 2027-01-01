# Comparing two large unions (`core-union-compares`)

[Architecture](../README.md) › [`core`](README.md) › `core-union-compares`

**Status:** partial: see the gaps below.

**Invariant.** `==` of two unions gives one answer, whether its code stands in its place or in a function that all
places share. A stored record is taken as a member only if that member's place can hold its layout and its plain fields
are that member's, and `==`, keys, hashes and map compares all ask the same function.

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
so its layout doesn't say which it is. `unions.vl:hasApart` finds the unions with such members: one reads a number that
another reads as another type or doesn't show, and a field that both have may tell them apart. There a record is taken as
a member (`isOfWay`) only if the member's place can hold its layout (`BOX_MAY`) and its plain fields, those with numbers,
texts and booleans, are the member's (`plainFields`). Everything that a union does by member asks this. A record that
fits two members is taken as the first that the other side has too (`unions.vl:waysFrom`), else as the first one, so the
order of the members is a part of the function's name, as are the own type of each side and, where it differs, the type
that its place knows it as (`glance.vl:equalKey`).

Keys, and parts that no place shows, are compared by the types of their storage, which have no literals
(`glance.vl:Mode.stored`). Two of them are compared as each member that both may be (`unions.vl:someWay`): their literals
are parts like others, and only the right member has those of both. The hash goes by what is stored
(`equals.vl:hashAsStored`), with each number as an `f64`.

These stay in place: a side that its place, its variable or a test knows as another type or in another order, or whose
parts a test told something of (`isAsIs`), one written out, one of a `new` type or of one that is still open, two
members that can't be compared, and a union with two lists, maps or sets that are stored alike (`lists.vl:isOneStored`), as
a compare reads those as one type.

## Prevents by construction

- A `==` of two unions that answers one thing in its place and another as a call: `between` alone decides about two
  members.
- A record read as a member whose literals it doesn't have, or taken as one whose layout it can't have.
- A function that one compare names and that another one, whose sides are read another way, calls.

## How it is checked

`tests/cases/equality` has cases for these rules, and `scripts/oracle` works out the answers. It doesn't know `new`
types in lists, which `tests/vl/core/linked/equals.vl` has. `tests/vl-scaling/scaling_shape.test.vl` holds the work for
many members at many places.

## Gaps

- Where the plain fields fit two members, as `{ k: "a", j: true, n: 3 }` fits `{ k: "a", readonly n: i64 }` and
  `{ j: true, readonly n: f64 }`, or where a field such as `k: string` is the same in both, `==` takes the record as one of
  them and may differ from `==` the other way round. As keys, two are equal where they are as either member.
- The code of a large union with two lists that are stored alike, such as `K[]` and `string[]` or `T[]` and `readonly T[]`,
  grows with each place. The function would have to give such a list the layout for both, as `lists.vl:asOne` does.
- A record that fits two members of a union goes by its box, which names one: `{ x: 3, y: 4 }` that went in as an
  `{ x: i64 | null }` is unequal to itself in a union that has only the other member for it.
