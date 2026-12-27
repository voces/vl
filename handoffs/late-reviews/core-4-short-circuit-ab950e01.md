# CORE-4, what is known past a short circuit, methods of a string known to be one text (035f24a0, head ab950e01): OK to merge

Read: the one commit on batch 17 (`calls.vl`, `exprs.vl`, `nulls.vl`, `overloads.vl`, `values.vl`),
and the two commits after it that touch no compiler file. Today's compiler as the answer.
Programs: `tools/late-reviews/core-4-short-circuit/`.

## Verdict

No mistake accepted and no wrong answer in 60 programs. The older faults it set out to repair are
repaired: `r4` to `r9`, `r12` of #14096's review run with today's answers, `ov1` and `ov3` (a
method on a string known to be one text) print today's. Two valid forms still get a type error
(below); both were type errors before this commit, so nothing is lost.

## What was tried

- **Mistakes that must stay refused, 33 programs** (`a1e` to `a23e`, `c1e` to `c9e`): the left
  side's own call ends what a test showed (`clr(a) || …`, `a.x != null && clr(a)`, `clr(a) ?? 5`);
  the right side writes null and the code after reads (`c || (y = null) == null`,
  `y != null && (y = null) == null`, inside `while`, inside a lambda that the right side calls);
  a test that only one side shows read after `||` (`x != null || z != null`), after `!(c && y == null)`,
  after `(x != null || w != null) && w == null`; `m["a"] ?? m["b"]` and `x ?? nn(-1)` read as not
  null; a void right side. For `ranAt`: the same condition walked again in a loop after the body
  set the variable to null (`c1e`, `c2e`, `c3e`, `c7e`), in a generic function walked at two
  types where one type rules the right side out (`c4e`, `c5e`), in a lambda called twice (`c6e`),
  on a map entry and a list element that the loop or the right side writes (`c8e`, `c9e`). All
  refused, as by today's.
- **Valid programs, 16** (`v1` to `v8`, `d1` to `d4`, `r4` to `r12`): `x != null || panic(…)`,
  `y ?? panic(…)`, `??` chains over map reads and elements, `&&`/`||` in `if`, `while` and lambda
  bodies, a write in the right side counted once (`v7`: 608, 1208), generic functions at several
  types. Today's answers, but for the two below.

## Findings (do not block; both are type errors on valid programs, before and after this commit)

1. **std:str's functions on a string known to be one text or a literal union** (`u2`, `u3`, `u4`,
   `v5`): `slice`, `length`, `indexOf`, `toUpperAscii` now work, but `if w == "q" { return w.repeat(2) }`
   gives "no field 'repeat' on "q" — `repeat` is exported by "std:str" … add `import { repeat }`",
   and `k.padStart(4, "-")` on `type K = "ab" | "cd"` the same. On a plain `string` both work
   with no import (`u1`), and today's runs all four.
2. **A left side that the types decide** (`d2a`, `d2c`): `function g<T>(x: T | null, y: i32 | null): i32 {
   if x == null || y == null { return -1 }; return y }` called as `g(null, 3)` gives "argument 1:
   expected i32, got i32 | null (in `g`, at 3:10)". In that instance `x == null` is always true, the
   right side is ruled out, and the `return y` after it is still checked as if the `if` could be
   passed without `y != null`. As two `if`s it runs (`d2b`). Today's prints `2 -1`.

## Repo programs

The 14,406 in the old spelling, against batch 16's answers (this head holds batch 17, so the
differences are batch 17's and this commit's together): 131 newly right; the one lost
(`closures/for-loop-over-record-held-list-fn-field-runs.vl`) is #14096's, already in batch 17 and
repaired by #14096's next part; no valid program newly renamed to a type error beyond the ones
#14096's verdict lists.

## Follow-up, 185c64a4 (head 7d25f3ad): OK to merge

Both findings above are repaired: `u2`, `u3`, `u4`, `v5` print today's answers; `d2a` prints
2, -1, `d2c` -1, and `d2` runs (3 -1 -1 3 6 -9) where today's stops with an internal error.

12 new programs on the two rules (`g1e` to `g8`, `n1` to `n4e`):
- Tests in a right side that the call's types leave unwalked must not reach code that a value
  can still reach: the `if` whose body does not return (`g1e`), returns only under a condition
  (`g3e`), the variable set to null after the `if` (`g4e`), the test kept in a `const` (`g5e`), a
  `while` (`g6e`), the `&&` form where the left side is false by type (`g2e`), `is null` in place
  of `== null` (`g7e`). All refused, as by today's. Three tests in one `||` and both forms in one
  function run right (`g8`).
- A known text as receiver: an alias of a literal union and a union of a text and a number after
  `is string` run (`n1`); the same union with no test, a result declared as the literal union, and
  a receiver that may be null are refused (`n2e`, `n3e`, `n4e`).

The 57 other programs of the first round answer on 7d25f3ad exactly as on ab950e01.
Programs: tools/late-reviews/core-4-short-circuit/ (`g*`, `n*`).

## 852796ac (head 57f90b31): a module variable that no function assigns. OK to merge

Programs: tools/late-reviews/core-4-still/, with the author's tools/core4/still/.
- Writers the name scan could miss, each reached through the function passed in: a function
  inside a function, a method, a `match` arm, a lambda in a top-level list, in a top-level `if`,
  in a record's field, a function that also reads it (`s1e`, `s3e` to `s8e`): all refused, as by today's.
- Top-level writes between calls and in a top-level loop: `s9` prints today's 5 0 10 18; a write
  later in the loop body is refused (`s10e`).
- Only the variable's own facts are kept: a field's fact, and what `is` found in a list or a record,
  still end at a call that writes through a second name (`s11e` to `s13e`). `s14` (two variables, an
  extern, `push`, a callback) runs as today's.
- Kept build `scn/k6`: an exported function of the module starts to assign the variable, then
  stops; the importer is unchanged. 3 steps equal a build from nothing, refused at step 2.
- An export list with no `from` is refused by the parser, so `export let` is the only way out.

## bff5a7dd (after the merge with batch-1226c): OK to merge

`Facts.set` is written, read and put back beside `held`; same text gives the same names.
- Kept builds (tools/late-reviews/core-4-still/scn/): `k6` again, `k7` (the importer is edited
  alone twice while the library's variable has no writer, the library then gains one, the
  importer is edited alone again, the writer goes) and `k8` (the writer is a private function
  handed to a third module, which is edited alone before and after): 15 steps, check, run and
  bytes equal a build from nothing, refused exactly while a function assigns the variable.
- My 14 still-variable programs answer as on 852796ac.
- A cache folder written by the compiler from just before this commit (10222056), then used by
  this one, with the writer present and the importer edited between: refused each time, in both
  orders of the two compilers. I could not tell whether the records were reused or made again;
  the answer was right either way.

# f62f3feb (returns that nothing reaches) and d1fddb16 (a field tested again): OK

Programs: tools/late-reviews/core-4-dead-returns/ (d1 to d56, each as `…s` with `q = "t"` and `…f` with
`q = 2.5` after `let q = m(…)`, so that the program builds only where the result has that member) and
its fields/ folder. Built: f62f3feb, and 301df9f7 for d1fddb16.

## f62f3feb
- A `return` in code that what is known rules out counts, as today's: after `return`, after an `if`
  with a `return` in both arms, after `panic`, `while true`, a local known not null or known as one
  member (`is`, `match`), short circuits on either side, inside a loop, after a call, in a lambda
  (d2 to d6, d8 to d11, d16 to d18, d22, d24, d28, d29, d51, d52: same as today's).
- One that the call's types rule out says nothing, alone or inside known-dead code, and a known-dead
  one inside it says nothing either (d1, d7, d12 to d15, d19 to d21, d23, d25, d26, d30, d41 to d46,
  d50, d53 to d56). d55 `return 1; if x == null { return "s" }; return 2.5` gives `i32 | f64`: the
  typed-out one is left out and the one after it counts. Today's counts all of these but the `is`
  ones; that is the ruling, not this commit.
- The author's 20 programs print what its note says.

## d1fddb16
- k1, k2, f1 (a union of two records with texts), f3 (a record with a type parameter), f4 (no written
  type), f7, f8 (the field written between the tests), f10, f12: today's answers. f2 (`o.a.b.c`) runs
  right where today's stops with an internal error. f5e, e1 (`is "c"`) and f6e stay as they were.
- Now accepted, as today's does: `if c.b is "a" { if c.b is "b" { … } }` (h6e).

## Older, the same before both commits
- f9: inside a function, `const xs: N[] = [{ b: "b" }]`, `if xs[0].b is "a" { … } else if xs[0].b is "b"`
  is refused with "`is` check type '"a"' can never match a value of type "b"". Today's prints 4, and at
  the top of a module the core does too (h1). The field of an element has no declared type to join.
- f11e: `if v is A { if v.k is "b" { … } }` with `A = { k: "a", … }` runs; today's says the test is
  always false.

The repo run is not done here; the author's both-cores run covers it.

# b6367bc2 (facts past an `if` that gives a value, past `==`, null at the end of a body): OK

Built 7a746297 (b6367bc2 plus three lines of right.txt). Programs: tools/late-reviews/core-4-if-values/.
- An `if` that gives a value: i1, i3, i5, i8, i12, i14 (both arms assign, an arm that returns, breaks or
  panics, nested values, `else if`) print today's answers. Refused as today's: one arm alone assigns (i2e,
  i6e), an arm sets null after a test (i4e), calls a lambda that does (i7e), writes the tested field
  (i9e), gives the variable another member (i10e), an arm that tests and leaves the variable as it was
  (i11e), the arm that goes on is the null one (i12e), the write sits in an `if` value inside a sum or a
  list (i13e).
- `==`: a right side that deletes the entry or sets the element null (e2e, e7e), a call after `&&`
  (e3e), a write inside the arm (e6e): refused. e4 runs right.
- Bodies that end without `return`: b1 (`{ r: f64 } | null`, `R | null` at two types, `i32[] | null`)
  prints today's answers; b2e, b3e, b4e (`i32`, `T` at `i32 | null`, `T[]`) are refused.
- The author's 24 probes: as its note says. Repo against batch 23's core: 33 newly right, nothing lost;
  known_D18966 runs and prints `b a`, which is right.

## Still refused, and the same on batch 23: the entry itself compared with a text after a null test
    function main(m: Map<string, string>, xs: (string | null)[]) {
      if m["k"] != null && m["k"] == "bb" { print(m["k"].length) }
      if xs[0] != null && xs[0] != "zz" && xs[0] == "q" { print(xs[0].length) }
    }
"no field 'length' on null" for both lines, and for `if m["k"] != null { if m["k"] == "bb" { … } }`
(g1, g2, g4). Today's prints 2 and 1. `!=` in that place and `==` as a printed value keep the fact (g3,
g5). The message names `null` where the entry is a string there, so the fact that `==` leaves is the
wrong one, not only a missing one.

## aa94b760, a part that a test showed to be one text (in batch 26, 83c20cc9) — OK

tools/late-reviews/batch-26/one-text/ o1 to o7. Fields, list elements and map entries compared with a text or a number, then used: `r.s == "bb"` then `.length`; `r.n == 5` on `i64 | null` gives an i64; `r.u == 3` on `i32 | f64 | null` is true only for the i32 and reads as i32; a `(i64 | i32)[]` element equal to 3 reads as i32 (o7 shows `==` is false for the i64 3, as today's); type parameters (o3) answer as today's; a text against a field that cannot hold one is a type error (o4e); a write between test and use ends it with the right message (o5e); a call in the other operand and two entries of one map (o6) are right. g1, g2, g4 of core-4-if-values now run.

## 50cf1ffd (a host clock call ends nothing) and 7fc0232f (a part's fact found by its type) — OK

Build of 7fc0232f (on batch-1226h, without #14096's last merge and #14128). Programs: tools/late-reviews/core-4-host-clock/.

- Clock calls: the author's c1, c3, c4 print 3 and c2 is refused. A program's own function named `nowMillis` that writes ends the fact (h1); a callee that writes beside a clock call ends it (h3); a clock function called through a list of functions is refused by name (h4); facts of a field, a module variable and a list element stand past a clock call and its use as a value (h8).
- h7: with the clock call inside a `for` loop the element fact is refused as "may be null again", and with an empty loop (h9) as "not built yet: what a test showed of a part, past this code". Today's refuses h7 too, so it does not block, but the first message blames a call that ends nothing.
- h5: `extern function nowMillis(x: i32): i64` declared by the program counts as the clock by its name; the fact is kept and `vl run` then stops with "declared `(i32) -> (i64)`, but this host provides `() -> (i64)`". Today's ends the fact. S3.2 names the import, so I count it as right.
- Types that `same` calls one (s1, s2): two maps whose entries are one record under two names and under a third with one more field, a `new string` beside a `new i32`, a literal union beside i32, i32 beside i64, records whose field is a brand or its base. All answer as today's.
- Repo against batch 25's core: 4 newly right, nothing lost.
