# Lessons: calls, generic functions and functions as values

Read before changing how arguments bind type parameters, bounds, methods on unions, lambdas at a place, functions kept in lists or records, or functions that wrap functions. Pages: [`calls.md`](../../architecture/core/calls.md), [`bounds.md`](../../architecture/core/bounds.md), [`lent.md`](../../architecture/core/lent.md), [`functions.md`](../../architecture/core/functions.md), [`reached-arguments.md`](../../architecture/core/reached-arguments.md), [`self-made.md`](../../architecture/core/self-made.md).

## Binding type parameters

- Judge the result of a generic call as a whole, through `signatureAt(...).result`, which can be -1. Binding parameters one at a time, or a second derivation of `T` beside the call's own, fails.
- A question about what a call binds belongs in `calls.vl:run` after `settle`: a literal can still become an `i64`, and a later use can still bind `T`.
- Only what the call itself writes out follows a list that stands beside it (`Met.exact`).
- Pair a call's open parts by the slot that `anyOpen` gave (`opens.vl:askedParts`), not by order: a union sorts its members, and records may have more fields than the parameter names.
- Tell an open part once, and only a type with nothing unknown in it. Telling it something built from its own last type grows without end.
- One question decides which member of `P | D<T>` a record takes: `tests(...) == FITS`, what the body's `is` asks. A value that only may pass is refused. An open part counts as `NOTHING`, not `NEVER`.
- An argument that says two types for `T` is judged by ranked members (`bind.vl:sayings`): members that name all fields, then the others, then those that can't take it. A bare `T` comes last, so `toList([1, 2])` for `T | T[]` gives 2. `T` has to fit the whole call.
- Beside a bare `T` in a union, a function without a written result says `T` by what it gives (`bind.vl:addWritten`). The other arguments decide first. While no walk knows what the function gives, the bare `T` waits too (`Near.waits`).
- `null` for `T | null` says nothing and leaves `T` open, as `[]` does. No exception for it is needed.
- Where a place tells a call its type, note the call only once all types of the module stand, and only in instances that the program reaches. A number variable passed by itself keeps its type.
- Comparing calls with master finds what the corpus does not: the same call in several orders of its arguments, and with explicit type arguments.
- A question about a callee that is asked in every walk doubles with each call of a chain. Time a chain of 20 calls.

## Type parameters, bounds and what the text says

- Tell a type parameter by the function that declares it and its place there, never by its name. `kinds.vl:namedParts` keeps where a name holds.
- Which type parameter a value is of is known only from the text: `says.vl`, with `?` where the text is silent and `-` for none. These are two answers. One for both either refuses valid programs or answers wrong. Compare with `same()`, and guard it against -1.
- A lent method is found by the parameter that the text declares the value with. Ask what was lent before the body's own module.
- Anything that is not known to be the language's own read is a use. A name is the language's method only if no module below exports it (`tops.vl:isBelow`).
- A walk reads no function body of another module ([`reuse.md`](../../architecture/core/reuse.md)).
- `Instance.args` also holds lent functions, in front, and the types of `typeof x`. Count type arguments from the end.
- A known function in a type argument keeps its own type only if every parameter and the result are the bound's types. "It can be delivered there" is not "it is that type".
- Written type arguments and inferred ones take two paths, which both end in `generics.vl:atBounds`. A union bound goes through `listed_bounds.vl:unlisted`.
- A part of a bound that is a union names no member (`bound_funcs.vl:fieldsAt`). Settle all members or refuse.
- Probe two type parameters of one type in both orders, bounds `A & B` with one method twice, one method at two types, and the same programs with fresh names.

## Methods on unions

- Ask each member alone (`overloads.vl:takersOf`, `heldPast`, `besideFound`). Direct calls, operators and bounds share it.
- Methods on several lists stored as one go through `calls.vl:methodOf` with `isAlikeLists`; lists stored apart have no method.

## Lambdas and defaults

- `functions.vl:lambdaHere` pads a lambda that leaves out parameters as if `_` were written, and `countAt` alone decides how many, by number and not by type. `knownCount` decides for places that may hold null.
- `map` and `filter` are built in and give their lambda a place through `besideHoles` with unknown types.
- A call that leaves an argument out means the default written in the call. Test pairs: both forms are accepted alike and print the same. Use `calls.vl:textAt`, not the node, to read the text of an argument.
- A note about a literal is kept per function called, not per call, since one call may run several functions.
- A passed module constant gets a new `Binding` at each question: compare by key (`values.vl:constantOf`).
- A fact handed to a function that doesn't name the variable needs a slot there (`bringUnnamed`).

## Functions as values

- What a function value does is in the name of its type, since the type is all that goes with it everywhere (`lent.vl:namedIn`). Never guess from the text of a name: use `bytes_io.vl:isInnerName`.
- Function types of one shape are one type. A number says which function it is, not as which type it came.
- Written function types that meet are never merged (`joins.vl:meets`, `into_places.vl:oneOf`). Every caller goes through one type, `into_places.vl:calledAs`. To add null use `nullable`, never `join([t, NULL])`.
- A plain type at a place claims to be the value's own, so its writes aren't asked of the program. Use `held` types (`into_places.vl:isAt`, `heldWithWritten`).
- A function type taken from calls is not a written one; the mark is in the type (`types.vl:isByCalls`).
- A place takes the functions of all callers. Test makers at `i32` and `f64` with `/ 2`, in both orders, with callers of one type plus a callback, and with one caller: each repair tends to break one of the three. Test the maker in an imported module too.
- A variable that takes a function which uses it is found by its type, not by a list of spellings.
- `void` binds no parameter, in any position. Try named, generic, defaulted and longer functions, each with and without a written result.

## Checks that never end

- Limits on rounds, walks or name length refuse valid programs. Count how often a function was made from all that its place had (`self_made.vl`). `Instance.remade` outlives the resets.
- Of two open parts that meet (`opens.vl:rise`), the one of the surrounding call keeps the type.
- To find the cause, build a copy that logs `noteRise`, `fillAs` and each walk's key and stops after 500 lines. The first key that grows shows the wrong meet.
- Bound the asks of one call (`calls.vl:asksOn`), and refuse only where both limits are passed.

## Guesses

- Guess only as the last try: `module.vl:tellsIn` walks a refused module once more with `Run.takes.on`. A program without a mistake is walked as before, so nothing that runs can be lost. Guessing in the normal walk loses about one in a thousand running programs, each time others.
- In the same way, a program refused on a fast path is asked once more the plain way (`program.vl:compileCore`).
- A new flag in an instance's key is also in `Place`, `reuse.vl`, `editor.vl` and `saved.vl`. Build each program twice with a kept cache.
