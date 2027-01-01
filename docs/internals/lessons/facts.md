# Lessons: what tests, writes and loops show

Read before changing narrowing, what ends a fact, first values, loops, start order or casts. Pages: [`nulls.md`](../../architecture/core/nulls.md), [`calls.md`](../../architecture/core/calls.md), [`walk.md`](../../architecture/core/walk.md), [`start-order.md`](../../architecture/core/start-order.md).

## Facts and what ends them (`nulls.vl`)

- A row of `Walk.log` that says what it put asks `endedAt` first, as `nulls.vl:puts` does. Otherwise a call before the store is skipped and a broken test still counts.
- `End.gave` answers a test that looked inside; `End.held` answers a fact about the place itself.
- A fact about a field that does not come from a test needs the type that reading the slot gives, `types.vl:heldAt`. A bare member type traps once a wider record is written there through another name.
- A failed test that asks to write a `readonly` field says nothing of any field (`nulls.vl:onlyField`).
- After a test the value's type is a union of proved types. Call `asDeclared` before a write, or valid values are refused.
- New writers go through `intoPart` or `keyIn`, which ask `lists.vl:intoEach`. Several types of list stored as one have no list node, and `intoSlot` at `NEVER` takes anything without a word.
- A `pop`, `clear` or `delete` is one row (`nulls.vl:tookOut`) with the container's type in `End.into`.
- `exprs.vl:areShownApart` gives constants, so a mistake there is a silent wrong answer. Compare on literals too: they take their type late.
- "The list holds something" is a fact with one step of its own, `CUT`. A new store of a list calls `values.vl:replaced`; a statement that shortens a list is named in `code.vl:shortens`.
- A new kind of fact is skipped in `nulls.vl:turned` where no turn read it. Otherwise its end widens the variable in loops. An extra fact per test costs compile time, so note it only where something can read it.
- What a test leaves of a `new` value carries its name in `Value.named`. Every function that builds a `Value` from another copies it, and `read` and `reads` too, except for the result of a store.

## Walks that are thrown away

- `UNKNOWN` and `NEVER` in a walk mean "nothing known" as well as "never returns" and "not yet". `says.vl:unsaid` and `Walk.early` keep them apart. Never narrow an unknown value in a walk whose mistakes are told.
- Evidence of a discarded walk survives in many places. Keep the note on the run, never on an instance, and let one function both answer and note.
- When a type is "not known yet" in one round, ask first whether the next round's type is known already (`exprs.vl:fullFrom`, `common_vars.vl:commonFrom`). Telling afterwards which unknown belongs to which round refuses valid programs.
- Walking a function again from its old answers fits only a walk that took too much. One that used something untrue needs a walk of everything from nothing.
- A probe for calls through function types: a generic function that stores a writer only for one type, and the same with an empty body. Verdict and output agree.

## Loops, blocks and records built by field

- `Walk.unset` holds "no value yet" and "a path may have done this" (`Building.made`, `Building.full`). Every join keeps the second kind: use `values.vl:meetUnset`.
- What one turn adds holds after the loop, at an earlier `break`, and at `break @outer` from inside. `stmts.vl:afterLoop` does all of it. Test with labelled nested loops.
- A variable made at a place's exact type refuses a record that a slot gave; one made at `types.vl:heldAt` takes it, but always doing that refuses `s.f = lambda` beside an unrelated wider record. Hold only where a value needs it (`loop_values.vl:holdsMore`).
- Code after a loop over a list stays live even if the callback never returns (`build_lists.vl:forEach`).
- A record is made in three places (`recordLiteral`, `walkedRecord`, `newOf`). Each field is delivered at the stored type.
- A branch that leaves is marked with `Tree.chosen`. Ask `consts.vl:isFixed` whether something is written as a constant, not `!isRun`.

## First values

- A part that heard only null is null beside an open part of its own (`OpenType.isRest`). Treating every open name so refuses hundreds of valid programs.
- `adopted` parts keep their keys. Counted by position again, they take another part's type.
- What a remade record gave to open parts is dropped at the start of the next walk (`Opens.remakes`), not in the middle.
- A separate stage that decides types before code saves no compile time: writing statements is 0.6% of fuel. A choice keeps the `let`s its arms read (`Value.reads`); any other new value starts with none. Across functions, an inner function has to say where it is made which type it needs.

## Names, start order, casts

- The parser renames a type declared in a body, so read its name from its token (`declNameTokOf`). `extern` functions and re-exports have no node.
- `early.vl` finds early reads at the top level; in blocks and functions the walk refuses them.
- A failed plain `as` gives null for a type parameter and the value for a union. `says.vl` decides from `saidOf`; where the text leaves it open the cast is refused as not built. Each fact keeps the tests that showed it (`Fact.told`), which are taken off the text, never off the types of the call.
- A kept cast of a function's own value (E8.6a) would need an escape analysis. `[...(xs as! K[])]` works.
