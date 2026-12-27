# PR 14170 (CORE-4b): variables of several functions, and an inner function read by name across modules

Read at 14e0975027 (on master b6741fb3) by the second reviewer, Fable 5.2, 2026-12-26 17:38Z.

**Verdict: OK to merge.** No wrong answer, no accepted mistake, no invalid module, no internal error.

Programs: tools/late-reviews/14170/ (hand-written; the random ones are the author's generators at
new seeds).

- **A variable typed with a type parameter (`closed_params.vl`), t01 to t26, tv1, tv2.** A function with written
  types in `const c: F = b` or `c = b`, then: a result of another type than the generic one gives (t01 to t03: the
  call gives both results joined, and the misuse is refused), a call at another type in a lambda, through another
  generic function, after returning `c`, through a copy with and without the type, before the write, in a loop, in a
  list, under a shadowing name in both orders, with a union or a type parameter as argument, a decimal literal, a
  default parameter, two parameters with one call off, a nullable parameter, an empty list, three functions, a write
  in an inner function, a call of `a` itself at another type, one type parameter for both. All refused, 12 of them
  with "not built yet: a variable that holds one of several functions". tv1 and tv2 run and print today's answers.
- **A function that gives nothing in a variable of functions (`sets.vl:refuseVoid`), s01 to s14, sv1.** The write is
  refused where the variable began with one that gives a value, also through a list, a second variable, a callee,
  a lambda and a loop; a list or a field of both refuses the use. sv1 runs as today's.
- **Inner functions read by name, a shared variable (`formObjects`, `asKept`), m1 to m6.** Two modules, one module
  and today's compiler print the same in m1 to m5 (a function that returns a list of another, functions that push
  each other, one that stores itself, three that share two variables, three modules). m6, a generic maker, is
  refused by name in two modules and right in one.
- **Random programs, the author's generators at seeds 9200 on:** lw.vl, 500 programs of two modules against one
  module on the interpreter: 500 same. av.vl, 300 programs in both writings: 600 same.
- **Repo, 16,557 programs** against #14168's head (no build of b6741fb3 here): the three programs that #14168 made
  right are the only ones "lost", four are newly right (three of the PR's right.txt rows), 13 refusals have other
  words: ten error cases now name the mistake where they said "not built yet", two say "cannot assign … it returns
  nothing", one adds "and 1 more there". Nothing else differs.
- **Folders and `_aux` programs:** 383 of 384 the same, the other in a trap's addresses.
- **Kept builds (check, run, bytes, -O bytes; cached against fresh):** scn/n1 to n3 (edits to the maker's module and
  to its user, functions with a shared variable; the type-parameter variable across modules), and 46 steps of the
  closure sequences written for #14163 and #14161: 64 steps equal.

Not checked against the PR's own base: no build of master b6741fb3, so "nothing lost" is read from the differences
to a later master, each of which is another PR's.
