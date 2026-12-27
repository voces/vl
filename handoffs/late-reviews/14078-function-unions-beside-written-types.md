# #14078 at 063b0976 (CORE-4b: unions that only function types tell apart, known functions beside a written type)

Verdict: **not yet**. One program that runs with today's compiler traps at run time (finding 1).
Base for every comparison: master 65ffadb0. Reviewer on Fable 5.2, first round.

## Finding 1 (blocks): a call after a test traps where one member of the union fits the other

Today's compiler prints 5. The base refuses by name ("not built yet: a test between two function
types"). The head builds it and the program stops at `unreachable`, plain and from the first call.

```vl
type F1 = (x: i32 | string) => i32
type F2 = (x: i32) => i32
function g(x: i32 | string): i32 { return if x is string { 1 } else { 5 } }
function tell(v: F1 | F2): i32 { return if v is F1 { v(4) } else { 7 } }
print(tell(g))
```

It needs both: `F1` fits `F2` (the page: "a function put at `F` is a `G` too where `F` fits `G`") and
a call of the tested value. `f1.vl` (the other member takes a boolean) and `d4.vl` (the test without
the call) are right. The same trap: `d5.vl`, `f4.vl` (a lambda), `f5.vl` (here `tell(h)` with `h` put
at `F2` traps in the `else` call), `t27.vl`. With the members the other way round, or with
`i32 | null`, `f64`/`i32` or a record and a wider record as the parameters, the head says "not built
yet: a call of a value" (`d6`, `d7`, `f7`, `f8`, `f9`), which is fine.

## Finding 2: a lambda whose parameters are all written is refused as fitting several

Today's compiler prints f. The spec refuses only a function "with an un-annotated parameter"
(T8.3, T3.1); this one has none, and its own type is `F`. The declared `id` with the same types is
taken (`c4.vl`). The base said "not built yet"; the head's message is not a "not built yet" one.

```vl
type F = (x: i32) => i32
type N = (x: i32) => i32 | null
function near(v: F | N): string { return if v is F { "f" } else { "n" } }
print(near((x: i32) => x))
```
`c2.vl`. Head: "this function fits more than one member of the union F | N; its parameters need a
type so one is chosen".

## Finding 3 (internal error, does not block): a returned lambda beside a written type and a known function

Today's prints 373. Base: "not built yet". Head: `entry#run(…): non-stack temp: used twice`.

```vl
type F = (x: i32) => i32
function mk(k: i32) { return (x: i32) => x + k }
function inc(x) { return x + 1 }
function run(g: F): i32 {
  const fs = [mk(1), g, inc]
  let s = 0
  for f in fs { s = s * 10 + f(2) }
  return s
}
print(run(mk(5)))
```
`e7.vl`. Any two of the three in the list run right (`e1`, `e2`, `e8`).

## For a ruling, not a fault of this PR: `is` on a function put at a narrower member

```vl
type F = (x: i32) => i32
type N = (x: i32) => i32 | null
function id(x: i32): i32 { return x }
function far(v: N | F): string { return if v is N { "n" } else { "f" } }
print(far(id))
```
Today's compiler prints f, the head prints n (`c1.vl`; `t28.vl` the same with `i32 | string`). The page
says so on purpose, and it matches the rule for records that fit several members (N2.2). It is a
change of answer at the switch, so it belongs on C133's list.

## What held

- 38 programs on the three places the author named (`t1` to `t42`): numbers of members after a value
  moves to a union in another order, to a narrowed one, into lists, maps, record fields, generic
  functions, `match`, `filter`/`map`, `??`; known functions beside `F` in variables, lists, maps,
  fields and results; exact fits. All that run print what today's compiler prints, or are right by
  hand where today's cannot build (`t3`, `t9`, `t15`, `t28`, `d9`). 28 of them at `-O`: the same.
- One list of known functions taken at two function types (`t16`, `t17`) runs right as on the base,
  and every write through either type is refused by name (`a1` to `a6`).
- Kept builds: 16 steps in two folders (`scn/k1`: the union's members reordered, a member added, a
  member's type changed in the module below; `scn/k2`: known functions of another module beside `F`),
  each the same as a fresh build and right by hand.
- Repo programs: see the end of this file.

Programs and runners: tools/late-reviews/14078/ (`rb10.sh N|T file` with
`STD=<tree>/std CWB=<wasm>`, `fl3.sh` for `-O`, `seq77.sh` for the folders).

## Repo programs (all 14,406, head against master 65ffadb0)

None lost, none with another output than today's. 235 newly right (76 against today's output, 159
against their `@log` lines), 72 refused in other words, 13 run with no expectation (9 of them are
the `accepted` lines the PR adds to known.txt).

## Finding 4: 44 valid repo programs now get a type error where the base said "not built yet"

By the ruling of 11:45Z a program that today's compiler runs is refused as "not built yet" unless the
spec ends the fact. The list, with both messages, is
tools/late-reviews/14078/valid-now-type-error.txt.

- 35 of them: "operator '+' (or '/', '>') is not defined for i32 | f64 and …" where the base said
  "not built yet: a call that gives numbers of several types". The call's join is right by T9.14
  and T3.6; what is missing is arithmetic on `i32 | f64`, which master's core refuses too, without
  any function in the program:
  ```vl
  function pick(k: i32): i32 | f64 { return if k > 0 { 1 } else { 2.5 } }
  print(pick(0) + pick(1))
  ```
  Today's prints 3.5 (`u1.vl`; `u2.vl` is the smallest with functions, today's prints 5.5). So the
  older gap is not this PR's, but until it is closed the refusal of these 35 should keep a
  "not built yet" name.
- 2 are internal errors ("a vector in a value of several types": simd_v128-boxed-by-generic,
  simd_vector-generic-nullable-runs).
- 7 are other type errors on valid programs, one each:
  generics_callback-parameter-union-binds-type-parameter ("argument 2: expected
  ((i32 | nothing)[]) => void, got function"), known_D19894-generic-call-list-hand-back-delivered
  ("`xs`: expected F[], got ((i32) => string)[]"), maps_nullable-closure-value-map ("`t0`: expected
  K0, got string"), closures_fn-list-of-lists-named-smaller-set ("cannot index (function)[]"),
  known_D20704-record-shared-through-a-local-alias-is-rewritten ("constant 2.5 is a float, so i32
  cannot hold it"), lists_records-spread-into-a-union-of-records-told-apart-by-type ("field `v`:
  expected () => "b", got function"), closures_hole-fn-list-literal-results-differ-called-in-callback
  (the `>` form of the first group).

## Second round: the repair at 2461356f (on batch 1225q): OK to merge

Reviewer on Fable 5.2. Base for the comparison: batch 1225q at 06263322, which holds the first
version.

- Findings 1, 2 and 3 are gone. `d5`, `f3`, `f4`, `f5`, `t27` (the trap) print what today's prints;
  `c2` (the lambda with every parameter written) is taken at `F`; `e7`, `t23` (the internal error)
  print 373 and today's line.
- The other 68 programs of the first round answer as before, the five the author's first
  `memberFor` broke included (`e4`, `e8`, `t22`, `t24`, `t25`).
- Six new programs at `memberFor` and `pickedBy` (`m1` to `m6`): a declared function, a lambda and a
  returned lambda put at `F | N | G` through an argument, a result, a list element and `push`, a
  record field, a later store to the field, a map value and a variable stored three times; three
  members that differ only in the result, told by what the lambda returns (`m5`); a value handed
  from one union to a wider and a reordered one. Every `is` and every call after it is right by
  hand (`m1`: F3 N2 Nnull F7 N2 Nnull g!). Two are refused by name ("a function at another function
  type than the one it has": `m4`, `m6`), as on the base.
- Kept builds: the 16 steps of `scn/k1` and `scn/k2` equal a fresh build.
- Repo programs: all 14,406 in the old spelling and the 2,241 files of the batch that write `Map<`
  give exactly what the batch gives.
- Finding 4 (valid programs at a type error instead of "not built yet") is not touched by this
  commit; whether #14083's arithmetic on results of several number types closes the 35 is still to
  rerun once both are in one tree.
- The answer of `far(id)` (`c1.vl`, today's f, the core n) stays as the page describes; it is on
  the list for a ruling above.
