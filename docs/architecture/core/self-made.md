# Functions made from what a place held (`core-self-made`)

[Architecture](../README.md) › [`core`](README.md) › `core-self-made`

**Status:** partial. Variables, and parts of new lists, maps and records are covered.

**Invariant.** A place whose functions are made from all that it had, three times one after the other, has the one written
type of its functions from there on, or is refused by name after six.

## Interface

- `self_made.vl:closedOver`: the type for a place that uses give another function. Variables ask it in `self_made.vl:rise`,
  open parts of new lists, maps and records in `opens.vl:rise`, through `Types.knownEnds`.
- `values.vl:noteFrom`: says what a function or a shared variable was made from. `closures.vl:newFunction` and
  `common_records.vl:commonName` call it, the only two that make such names.

## The problem

The type of a function value names the function and what it captured. In `h = counted(h)` the new function captures the old
one, so `h` holds one more type after each round, and the next round makes one from that. The names of shared
variables grow in the same way, since a shared variable is named after the types that the function around it is called at.
Neither the number of rounds nor the length of a name tells this from a valid program: a chain of 34 states makes a name in
each round too, and ends.

## How it works

1. **Where a function comes from.** Its type has what it captured. A shared variable is known by a name alone, so the
   instance that makes one notes the types that it was called at under that name (`values.vl:noteFrom`, `Run.madeFrom`), and
   the maker of a function notes its type arguments and facts. `self_made.vl:timesMade` follows both back to what the place
   had. An argument that the function doesn't capture says nothing of it.
2. **What a place had.** Each variable and each open part keeps the types that it had and its functions (`Remade`). A new
   function counts once more than the last made of the functions that were at hand where it was made, if the value there could
   be any of several, or of a part that has no type yet. One made from a single function of the place counts as that one. So a
   chain that the program makes by itself, `b = w(a)`, `c = w(b)`, counts once however long it is and wherever it is written
   from, and a function that comes back in each round counts when it is new. Where no such type was at hand, the rounds that
   brought new ones count (`Remade.rounds`): one ends when an instance that wrote such a function is walked again.
3. **The end.** From a count of three on (`REMADE`) the place has the one written type of its functions. A function made
   from it then captures that type, so the next round finds nothing new. A call of the place goes through the written type, as
   at any place that the program writes one at. Functions with no one written type are refused after six (`MOST`).

What a place had outlives a walk of its instance from the beginning (`Instance.remade`, `remadeOpen`), and the instance
itself where a round of the module lets go of it and the next makes it anew (`Instances.remade`), where its type
doesn't: such walks are what the functions bring about, and a count that began again would never end.

**A function that captures itself in a loop**, as in `const prev = act; act = () => prev() + m()`, needs no call to grow.
From the fourth inside each other on it knows what it captures by the written type of those functions alone
(`closures.vl:newFunction`, `NAMED_NESTED`). That is a count of its own, since no place is written there. One that still
holds sixteen of its own declaration is refused (`MOST_NESTED`): a place that gets four or more in a row holds twelve
before its count is three.

**Open parts that meet.** Two parts of new lists that uses bring together are one from there on. `opens.vl:gives` never gives a
part a type that leads back to the part itself.

## Prevents by construction

- A walk that goes on because a place's functions are made from its own.
- An open part whose type holds itself.

## How it is checked

`tests/vl/core/linked/remade.vl` runs programs that wrap a function in a variable, list, map, record and loop.

## Gaps

- Refused: functions with several written types or none, as a generic `counted` gives, and an untyped `Map()` that gets them.
  The message names the place, or says "a variable that holds one of several functions" of a list and "a function written
  through its type where others know the functions by name" of a record.
- Refused so as well, though it ends: six functions with no written type that each may wrap any of those before it, in a
  variable, a list or a record, as `if a { h = w1(h) }` or `const b = if c { w(a) } else { a }` give.
- Refused with an untrue message, "called value is not a function": a list and a record field that take functions made from
  each other's, `r.f = counted(l[0])` and `l.push(counted(r.f))`.
- Refused with a type error: such functions in a variable that may also be null, `let h = if c { () => 1 } else { null }`.
- Refused by name: a function that wraps the one before it in a loop, where a parameter has no written type.
