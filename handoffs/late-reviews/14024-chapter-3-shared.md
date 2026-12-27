# #14024, chapter 3: loops over strings, shared `const` records and lists that widen, numbers beside an `f32` type parameter: second review

Head c1903a14 against master 9472360b. Reviewer on Fable 5.2. Programs: `tools/late-reviews/14024/`.

**Verdict: OK to merge once CI is green. Nothing wrong found; one note.**

- **A shared record or list reached through something that contains it** (`Made.held`, `lists.vl:heldIn`,
  `values.vl:isShared`): 19 programs with `const P = { x: 1 }` or `const L = [1, 2]` read by two functions, one of
  which sends it to a `{ x: f64 }` or `f64[]` place through a local name, a call that returns it, a call that wraps
  it (`wrap(P)`, `mk()` returning `{ w: P }` or `[P]`), an `if` of it and a literal, a record in a list, another
  shared record or list that holds it (`Q = { inner: P }`, `LS = [P]`), a list of lists, a map entry, an
  un-annotated parameter. Each time the core either makes `P` an f64 record for every reader (the other function's
  `P.x / 2` prints 0.5, and a write through the wide place is read back through `P`, `Q.inner` and `LS[0]`: 3.5
  four times in `b4.vl`), or refuses by name ("expected {x: f64}, got {x: i32}"). No program reads one storage as
  another.
- The repo's 14,406 programs on the core before and after: none lost or changed, 9 newly run and print their `@log`
  lines; 8 are refused in other words.
- `for c, i in "héy"` gives 104, 233, 121 with 0, 1, 2 as on today's compiler (`a12.vl`).
- Note 1 of #14013 is fixed: `a == b` of two named literals with numbers of two types is refused as on today's
  compiler (`c5`, `d3`, `d9`, `d11` of that review).
- The T9.6 fault I reported on master today is fixed here: `pair(y, { v: 0.1 }) / 3.0` and `pairs(y, [0.1]) / 3.0`
  with `y: f32` print 0.033333335.

Note: four valid programs that today's compiler runs are refused by name, where the shared value sits one step
inside a new record or comes out of a call: `const ws: W[] = [{ p: P, n: 1 }]` with `W = { p: { x: f64 }, n: i32 }`
(`a4.vl`), `const s: { w: { x: f64 } } = mk()` with `mk() { return { w: P } }` (`b2.vl`), a `let P` (`a11.vl`) and
`both(true)` returning `[P, q]` (`b6.vl`, where today's compiler prints 1.5 and then 0 for `P.x / 2`, so its own
answer is doubtful). `m["k"] = P`, `xs.push(P)`, `[P]` and `[Q]` do widen `P`, so the line between the two groups
is "its own name at the place", as containers.md says.
