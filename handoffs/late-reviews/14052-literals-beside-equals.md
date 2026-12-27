# #14052 (47 more repo programs right: literals beside `==`, `T | null`, null lists, omitted fields, `__array_copy__`) at 39697ac7: OK

Reviewer on Fable 5.2. Base master b71df4d0. Programs: tools/late-reviews/14052/.

**OK to merge. Nothing found.**

- **A literal beside `==`**: `[p] == [{ a: 1 }]`, both ways round, nested in a list and in a record, at
  `f64[]`, `i64[]` and `(i32 | null)[]`: true where the values are equal, false where not (`h1`, `h2`).
  `[p] == [q]` of two record types is false (`h3`); two number types are refused as on master (`h4`, `h5`).
- **A field that may be null, left out**: in a declaration, a list, an argument, nested, two at once
  (`h6`, `h10`). Through a name it is refused (`h7`, `h9`), and so is a call that returns a record held
  elsewhere: a global, a list's element, its own argument (`h34` to `h36`). A call that returns a new record
  is taken (`h8`, `h38`; today's refuses these), and a later write to the left-out field reads back.
- **`T | null`**: `first(null, 3)`, `first(x, 9)` with `x: i32 | null`, a result at an `f64` place,
  `pick(null)` at two places, a walk over a recursive type, two types that hold each other (`h11` to
  `h15`): as today's.
- **After null alone**: `let s = null` then a value, then null again; a second type is refused (`h16`, `h19`).
- **`__array_copy__`**: overlapping both ways, into `f64[]`, `i64[]` and `(i32 | null)[]` from `i32[]`,
  out of range three ways (all stop), a `readonly` target refused where today's writes it (`h28`), element
  types that don't fit refused (`h29`, `h31`, `h32`). Where an argument grows the target (`h24`) the new core
  copies into the grown list (233, then 78); today's leaves the list as it was (123, 12), so the new core is
  the right one of the two.
- **All 14,406 single-file repo programs against master**: none lost, 46 newly right, the three new known.txt
  rows and nothing else that runs where an error is expected.

On the three "accepted" rows: I agree with T6.1 there. The callee's write is the first write: with
`r.push(1)` in the callee a later `a.push("s")` is refused, `a.push(2)` runs, and `r.push(2.5)` then
`a.push(1)` gives an `f64` list (`n1` to `n4`). It is a change users can see, since today's refuses the call.

Not tested: `-O`, more than one module.
