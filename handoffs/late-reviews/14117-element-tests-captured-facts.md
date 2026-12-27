# #14117 at 38b6971b (unions, sixth part): OK to merge

Built b8a91b4c (38b6971b adds tests only) and its base, master 42b6cf6e. Programs:
tools/late-reviews/14117/.

- My finding l1e (a `map` callback writes the tested list) is repaired: it is refused ("not built
  yet: what a test showed of a part, past this code") where the base stops with a null reference.
  The same for `filter` with a write through a second name (`q10e`) and a write inside a function
  that the callback calls (`q13e`); the base stops both with a cast failure.
- `closures.vl:newFunction` (facts a function value takes along): a function made behind a test
  keeps the fact only of a variable that nothing writes afterwards. Still refused: a `let` set
  later in the same function, by a lambda, by a sibling of a nested function, in a later turn of a
  loop, at module level, through a record's function field (`c1e` to `c8e`, and the 18 `n*`/`k*`
  programs of #14096's and #14111's reviews). A fact that rests on what is in a list, map or
  record (`xs is i32[]`, `r is N`, `h.v is i32`) is never taken along (`q1e` to `q8e`). Newly right:
  `c7`, `n4` (parameters behind `is` and null tests in lists of functions and a function that
  returns one).
- Tests of elements and entries: `u3` (elements, entries, a write then a second test) and `u7`
  (one key read from `Map<string, i32> | Map<string, string>`) run as today's; a call, a write
  through a second map or a second name of the list between test and read is refused
  (`u4e`, `u5e`, `u6e`). `u2`: `is` between records that differ in what their function takes, right.
- `writes.vl:brokenTrusts` over kept builds: `scn/k4` (the function that a `map` callback calls
  starts to write the list in another module, stops, then a module two imports away does) and
  `scn/k5`: 8 steps, check, run and bytes equal a build from nothing, refused exactly at the
  steps that write.
- 14,406 repo programs against the base: 35 newly right, nothing lost.

Small: `u5e` is a mistake by N1.1 (a write to a map ends the fact), and the head calls it
"not built yet"; today's and the base give the type error.

# At 009d43c2 (after the merge's regression, which the other reader found): OK

Programs: tools/late-reviews/14117-merge/ (the other reader's 47) and tools/late-reviews/14117/second/.
- The 47: c01 to c03, c06, c07, c18 to c20, d01 to d07 answer as today's. c17 and d08 are refused, as on
  master's core (bea03f26). Nothing else differs from today's but c08, m08, m16, which run right where
  today's refuses.
- What is known where the function is declared, against later change (e1e to e4e, e9e): a `let` set to
  null after the declaration, after the block of the test, in a later turn of a loop, by a second
  lambda, by a top-level function: all refused as today's. e7e (a field) is refused by name.
- e5 (a second test after the declaration: only what was known at the declaration is captured, and the
  function tests again itself), e6 (a parameter beside a field that is written later), e8 (read above
  its declaration and twice below), e10 (a function declared behind a test inside one declared behind
  a test, both read twice): today's answers.
