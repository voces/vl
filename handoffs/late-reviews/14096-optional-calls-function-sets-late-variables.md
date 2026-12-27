# PR #14096 (CORE-4b: optional calls, functions in a call's record or list, variables typed by a type parameter for a function, shared variables with no value) at 03f13027: OK by the rule, with one lost program to settle

Head read: 03f13027 (the PR's head; the author's note named 81bf64c9, which is one commit, "drop an
unused import", below it). Base: batch 16 at e7fae49b. New core on both, today's compiler as the answer.
Programs: `tools/late-reviews/14096/`.

## Verdict

No wrong answer, nothing unsound accepted, no invalid module, no internal error in 125 hand
programs, 12 kept-build steps and 16,648 repo programs. One repo program that ran right on batch 16
is refused on this head, which the PR's text ("Nothing that was right is lost") does not say; the
commit takes it out of `scripts/both-cores/right.txt`. By the rule (a refusal by name is fine) this
does not block; the integrator may want it repaired or named in the PR first.

## Finding: a program that ran is refused, and a second error beside the name is not a name

`tests/cases/closures/for-loop-over-record-held-list-fn-field-runs.vl`, reduced (`x2.vl`):

```
function inc0(a) { return a + 1 }
function half(a) { return a / 2.0 }
function mk() { return { a: [{ f: inc0 }, { f: half }] } }
const fs = []
for e in mk().a { fs.push(() => e.f(5)) }
for g in fs { print(g()) }
```

Today's and batch 16: `6 2.5`. This head: "not built yet: a variable that holds one of several
functions" and then "called value is not a function (nothing)". The second message is a type error
on a valid program. With the list as a plain `const xs = [{ f: inc0 }, { f: half }]` (`x6.vl`)
batch 16 refused it too, and there the second message changed from "not built yet: a call of a
value" to the same "called value is not a function (nothing)". `x1`, `x3`, `x4`, `x5`, `x7`, `x8`
(the same without the lambda that captures `e`, or without the record) run right on both.

## What was tried

- **The author's three places.**
  - A chain after `?.` whose receiver changes while the arguments run (`o1` to `o8`, `q1` to `q16`,
    kept build `scn/k2`): a module variable set to null or to another record by the argument, a
    field of the receiver emptied, a map filled, a list replaced, a three-step chain cut by the
    argument, string methods. The receiver is read once, before the arguments, as today's does;
    every answer equals today's.
  - A set that grows in one of two calls of the same maker (`s1` to `s11`, `m1` to `m9`, `t1`,
    kept build `scn/k1`): a field or a list of the one result written with a function of another
    result type, through a function, through a wrapper record, in a list of results, by a second
    name, after an edit of the other module. The other result keeps its own set; answers equal
    today's, or are right where today's refuses (`m2`, `m8`, `s11`: checked by hand).
  - A shared variable that some path leaves without a value (`c1` to `c12e`, `l1e` to `l18e`,
    `e1e` to `e21e`): one arm of an `if`, `match` with an empty arm, a loop that may not run, a
    `break`, a short circuit, a lambda that sets it under a condition, the reader handed to a
    function, a list, a record, a module variable, a string hole, a recursive inner function,
    returned from the function. Every one is refused ("is used before it is assigned"), also for
    `T | null` types, where the record's empty state would read as a plain null. `l7e` traps at
    run time on today's compiler and is refused here. Valid ones (`l8`, the linked test's forms)
    run right; `l5`, `l14` (a lambda gives the first value) are refused by name on both.
- **T9.10** (`g1` to `g7`, `t1`, `t2e`, kept build `scn/k3`): a variable typed `F` that changes
  between two functions in a loop, two type parameters, the callee's result type edited in the
  module below. Right, or refused by name (`g3`, `g4`, `g7`).
- **Kept builds**, 12 steps in three folders: each equals a fresh build.
- **Repo programs**: 14,406 in the old spelling: 115 newly right, 1 lost (above). The 2,242 `Map<`
  files: 11 newly run right, the rest the same or refused by another name.

## Notes: older faults that this PR uncovers (same on batch 16, not from this PR)

Six valid repo programs went from "not built yet: a call of a value" to type errors, because the
optional call was what named them. Each reduced one gives the same type error on batch 16:

- A test in a short circuit does not hold after it (`r4` to `r9`, `r12`): `x != null || panic("x")`,
  `x == null && panic("x")`, `y ?? panic("y")`, `y != null || (y = 3) == 3`, `y ?? (y = 7)`,
  `if t() && (c = 5) > 0 { c + 1 }` all give "operator '+' is not defined for i32 | null and i32"
  or "no field 'length' on null". Cases: `soundness/branch-write-join.vl`,
  `soundness/short-circuit-write-may-not-run.vl`.
- `function o<T>(p: { f: () => T } | null)` called with `{ f: () => 3 }` (`r1`, `r2`): "expected
  {f: () => nothing} | null, got {f: function}". Without `| null` it runs (`r3`). Cases:
  `generics/optional-call-result-per-instance.vl`, `…-never-result-per-instance.vl`, `known/D18201-…`.
- A string known to be one text has no methods (`tools/late-reviews/older-faults-1225/v1.vl`,
  `v3.vl`): after `if w == "ab!"`, `w.slice(0, 1)` gives "no field 'slice' on "ab!""; the same for
  `k.padStart` on `type K = "ab" | "cd"` (`methods/home-module-reexport.vl`).
- `r.v = [7 as u8]` where `r.v: boolean[] | u8[]` (`older-faults-1225/v2.vl`): "expected
  boolean[] | u8[], got i32[]".

By the ruling these should say "not built yet" until they are built.

## Second part, beec952d on batch 17 (records and lists whose own functions use the variable, `===` of functions made inside another): OK to merge

Programs: `tools/late-reviews/14096/part2/`. Today's compiler as the answer; repo programs against
batch 16 and batch 17.

- The finding of the first part is repaired: `closures/for-loop-over-record-held-list-fn-field-runs.vl`
  runs right again (`x2`: 6 2.5). `r1`, `r2` (a generic `{ f: () => T } | null` parameter) run.
  `x6` (the same loop over a plain `const xs = [{ f: inc0 }, { f: half }]`) is still refused by
  name with "called value is not a function (nothing)" beside it, as on batch 16.
- **A record or list whose own functions use the variable** (`a1` to `a14`): a function of the
  record that calls itself through the variable and grows the record's list, three instances of
  one maker at `i32`, `f64` and `string` with hole parameters, records made in a loop and kept
  in a list, a list of lambdas that read the list and are pushed to later, a record inside the
  record, two records that name each other. Right answers, also where today's cannot build
  (`a2`, `a11`, `a12`: checked by hand). An early use inside the literal is refused every way I
  wrote it: a field that reads the variable, a call of a lambda or of a hoisted function that
  reads it, through another name, in one arm of an `if`, across two records (`a4e`, `a5e`, `a6e`,
  `a9e`, `a10e`, `a13e`).
- **`===`** (`e1` to `e6`): the same function by two names and through a branch, kept in a module
  list across two runs, made in each round of a loop and compared with the round before, in a
  recursion compared with the caller's, first read inside a branch, a lambda, a function that
  captures nothing returned twice. Every answer is today's.
- **Kept builds**, 8 steps in two folders (the callee of the record's own lambda edited; the inner
  function edited to capture or not, to a module function, to a lambda): each equals a fresh
  build and is right.
- **Repo programs**, 14,406 in the old spelling: nothing lost against batch 16 or batch 17. Two
  known cases that say "refused" run (`known/D20894…`, `known/D20895…`): the PR lists them in
  `known.txt` as T4.5's reading, and the reading holds together: the un-annotated record becomes
  `{x: i32 | f64}` everywhere, and handing it to a `{ x: i32 }` parameter is refused (`t1`, `t2`).

### Finding (does not block): one valid program goes from a name to a type error

`unions/union-closure-arm-equality.vl` (`@run`, today's prints true, false, true): batch 17 says
"not built yet: `===` of functions made inside another"; this head says "`===` compares identity,
and `(() => i32) | CS` has none — use `==`".

## Third part, afa48ba7: NOT YET (one fault, wrong answers)

Programs: tools/late-reviews/14096/part3/ (`m*` declarations that run above their line, `k*` facts
a stored function keeps, `w*` new containers behind a `readonly` view, `t*` module level).
Three columns were compared: today's compiler, the second part (beec952d) and this head.

### Finding 1 (blocks): a declaration in a nested function moves past a write its outer function makes

`moves` asks `assignsIn`, `functionsWrite` and `isOnlyRead` about `rootOf(w)`, which is the
function being walked. A variable of an enclosing function is written outside that root, so the
question is answered "never written". Today's compiler refuses each of these ("cannot move above
here"), the second part refused them too, and the head runs them with the value from before
the write:

```
function main(n: i32) {
  let t = n
  function poke() { t = 50 }
  function inner(): i32 {
    print(f())
    poke()
    const c = t * 2          // 100 at its line
    function f(): i32 { return c }
    return c
  }
  print(inner())
}
main(2)                       // head prints 4 4
```

- `m23b` the program above; `m23` the same with a record's field (`o.a = 50` in `poke`).
- `m23c` an outer list, the inner function a lambda (`xs[0] = 50`): 4 4.
- `m23e` the write in the same statement as the early call (`const k = f() + poke()`): 5004,
  where `c` is 100 at its line.
- `m23f` the outer record handed to the inner function as a parameter and written through it
  (`inner(o)`, `p.a = 50`): 4 4. Here no other function writes at all: inside `inner`, `o` is only
  read, and `p` is another name of it.

The same programs with everything in one function are refused (`m20` to `m22b`, `m27`, `m28`,
`m30` to `m35`, `m23g`, `m23h`: `+=`, `++`, a write in a loop, `{ o }` shorthand, a list of
functions, a string hole, an assignment inside the early statement, an alias).

### What holds

- Moves that are right: `m1` (own list, 6), `m9` (shadowing in a block, 10 10 1), `m29` (in a loop
  body, once per turn: 0 2 4), `m23d` (the outer write before the inner call: 100 100).
- Stored functions (N5.3): `k4` and `k10` run (a module constant and a local `const` behind a
  test, kept by a function in a list or a result); `k1e`, `k2e`, `k5e`, `k7e`, `k8e`, `k11e` (a `let`
  that a later line or another function sets to null) are refused; `k3e`, `k6e`, `k9e` (a field,
  an element) say "not built yet".
- `readonly` views: `w1`, `w3`, `w6` run right; the new list is stored with the wider element
  from its start, so `const z: i32 = ys[0]` and a call that wants `i32[]` are type errors
  afterwards (`w2e`, `w4`, `w8`, `w9`), and a list that is not new at the call is refused
  (`w5`, `w7`). No view read a narrower store.

### Smaller

- `m12`, `m18` run on today's compiler (a chain of constants, `c = b + a`; a constant through a
  function that reads another one) and the head says "`c` is used before it is assigned", as the
  second part did. By the naming rule these want "not built yet".
- For batch 21: `late.vl` takes `nodeAt` and `nodeChildren` from `../ast`. After #14103 the
  core's readers come from `./tree`, so a body left out of the parse is read whole there.

Not run on this head: the repo and kept builds (waiting for the repair).

# Fourth look, at 9590496d (base 528c2c91): NOT YET, two kinds of wrong answer

Programs: tools/late-reviews/14096/part4/ (`tn.sh <compiler> <std> files` prints today's answer and the
new core's). The base's core refuses every program below.

## 1. A declaration moves above a write to a record or list that an operator gave (`late.vl:isPlainValue`)
`isPlainValue` takes every `BinExpr` but `=`, `??`, `||`, `&&` as a number, string or boolean, and `+`
where one side is plain. A declared operator gives a record or a list, so `whole` is true with no
`isOnlyRead`, and `c` moves above the write. Smallest (y7):

    type V = { a: i32 }
    function -(self: V, o: V): V { return self }
    function main(n: i32) {
      const p: V = { a: n }
      const v = p - p
      print(f())
      v.a = 50
      const c = v.a * 2
      function f(): i32 { return c }
      print(c)
    }
    main(2)

Prints `4 4`; `c` is 100 when it is read after the write, and today's compiler refuses ("cannot move above
here"). The same with `p + 0` and `function +(self: V, k: i32): V` (y11), with an operator that gives a
list and `xs.push(7)` (y13, prints `4 4`, right is 6), and from a nested function (y6).

## 2. A choice between a function through another type and the function itself (routes)
    function g(): i32 { return 1 }
    function main(c: boolean) {
      const a: () => f64 = g
      const b: () => i32 | f64 = if c { a } else { g }
      print(b() is i32)
    }
    main(true)
    main(false)

q1: today's prints `false true`, the core `true true`: the arm `a` loses its way through `() => f64`.
The same as a function's result (q3: `return if c { a } else { g }`), with the choice in a variable
of no written type first (q5), in the middle of three types (r13), and on a parameter (q6:
`a: (x: f64) => string = g`, `b: (x: i32) => string = if c { a } else { g }`, `b(1)` prints `i` on the
`a` arm, today's `f`). With two different functions in the arms the answers are right (q7), and
`let b = g; if c { b = a }` and a list `[a, g]` are refused by name (q2, q4).

## What held
- The repair: y1 to y5 and y8 to y10 are refused (a lambda of the outer function that writes, a callback
  handed in, a list of lambdas, a module's variable written by a sibling, with and without an outer
  function, `xs + [4]` written by a sibling, a write inside a `map` callback, a ring through a lambda).
- Two ways that convert differently are refused by name: i32 to `i32 | f64` at once and by `f64` (r1),
  parameters (r3, r4), three types (r5), fields and map values (r10), a generic function (r11).
  One way runs right: r7 (records), r8 (i64), r12 (std:math's `sqrt` two ways: same answer both ways,
  runs), r14, r15.
- r9: `let b = a; b = h` with `h` giving a value runs (T9.15) where today's refuses.

Not run yet at this head: the earlier 60 programs, the repo, kept builds. They follow the repair.

# Fifth look, at 8da74bac (base b12ba71a, batch 23): OK

Programs: tools/late-reviews/14096/part4/ and part5/.
- Both faults of the fourth look are repaired: y1 to y11, y13, y14 are refused, q1 to q6 and r13 are refused
  by name, q7, r7, r8, r12, r14, r15 run right. `isPlainOperand` reads right: an operator can only be
  declared for an object on the left.
- The rule of `stands.vl:staysKnown`: tools/core4b/jv.vl with another seed (77001, 300 programs): 237
  right, 47 refused by name, none wrong. 16 are type errors where the generator assigns a function of a
  wider result to a `let` of a narrower one; today's refuses those too.
- A function that gives an outer variable its first value: 31 programs (s*, t*, u*). The variable still
  counts as unassigned for every read: a read after a call on one path only, after a loop that may not run,
  through a callback, a list of lambdas, a getter in a record, a short circuit, a sibling function, all
  refused as today's refuses them. u5 runs right.
- The earlier 69 programs of part3: m23* refused; nothing that ran right before is wrong. m17 runs today
  and is refused with "used before it is assigned", as at 9590496d.
- Repo, 14,406 programs against the base's core: 63 newly right, nothing lost. One program that the base
  ran though it expects an error is now refused. known_D21020 runs (`a 1 1`), and the moved `n` keeps the
  type from before the test (n1 to n4 are refused as today's).
- Kept builds: a new scenario of seven steps on functions at function types across two modules (scn/f1),
  and k2, a2, a3: equal to fresh at every step.

## Older, on master's core too: `??` inside a list literal or another `??` takes the wider member
`numerics/coalesce-union-destination-delivers-per-arm.vl` now gets past its last function and prints
other answers than its `@log`, so both-cores will name it. The fault is not this PR's: the base gives the
same answers for the first 14 lines once the last function is cut off. Smallest
(tools/late-reviews/older-faults-1226/coalesce-in-a-list.vl):

    function elem(r: i32 | null) {
      const xs: (i32 | f64)[] = [r ?? 2.5]
      print(xs[0] is f64)
    }
    function nested(q: i32 | null, r: i32 | null): i32 | f64 { return q ?? (r ?? 2.5) }
    elem(1)
    print(nested(null, 1) is f64)

Today's prints `false false`, the core `true true`, at batch 21, batch 23 and #14128 alike.

## Sixth look: the merge with batch 25 at 0fe43d95 (as it sits in batch 26, claude/batch-1226i 83c20cc9) — OK

Read: the resolutions of merges 8cbe9ff90 and 05db98882 (`nulls.vl:sinceDeclared`, `closures.vl:newFunction`, `exprs.vl:readName`, `functions.vl:calledLocal`, `stmts.vl`). `capturedKnown` of #14117 is gone; a function that is not alone reads what was known where it was declared.

Run on the merged head (build r96f) and again on batch 26 (build r26):
- 160 earlier programs (tools/late-reviews/14117, 14117-merge, 14117/second, 14096/part4 and part5): no wrong answer, 73 as today's, the rest refused by name. c17 and d08, refused on #14117's head, now run right.
- One program runs on #14117's head and batch 25 and is refused after the merge: tools/late-reviews/14117-merge/c08.vl (`let x` set before, `if x != null { return () => x + 1 }`) printed `4 -1`, now "operator '+' is not defined for i32 | null and i32". Today's compiler refuses it with the same error, so nothing is lost against today's. It is a type error and not "not built yet", which is right only if N5.3 ends the fact for a captured `let`; I read it so. Not blocking.
- Repo, 14,406 programs, batch 25's own core (0733e8b75) against batch 26: 66 newly right, nothing wrong. The one "lost" (closures/error-generic-unbound-result-to-generic-fn-param) is an `@error-at` case that batch 25 ran and printed 0; it is now refused by name. 21 refusals moved from "not built yet" to a type error: all are `@error` or `@known` cases, with the messages #14096 gave at 8da74bac. known/D21020 runs (`a 1 1`), as at 8da74bac.
- The 48 answers that differ from #14096's earlier head are batch 25's rule for numbers that meet (T3.6), listed in known.txt by #14121.
- Kept builds f1, k2, k4, k5: every step equal to a fresh build, plain and `-O` bytes.

Beside the merge: inference/result-holds-its-own-calls-result.vl gives "not built yet: a result that holds itself" on batch 25 and 26; on batch 23 it printed nothing. It is in neither list.

## Seventh look: functions an importer writes into a slot of an export (1cdb97ac, 966d324f, ecd77d8a; head a782f0ca on batch 26) — OK

Read: `export_slots.vl`, `opens.vl:withPart`, the calls in `module.vl` and `values.vl`, the message in `words.vl`. The spec text T9.14a (f26cced1) is in docs/spec, which goes to Robert.

Programs in tools/late-reviews/14096/part6/ (folders of `name.vl.N`, run with seq96.sh): 13 scenarios, 23 steps, none wrong.
- A fact about a module variable or a field of the exporter, past a call through the slot, where the importer's function ends it (a1, a2, b1 through a function's result and a list in a list): refused in the exporter, a1 and b1 with "may be null again", a2 by name.
- The importer's function reads a variable of the importer that starts later (a4): refused, "may be read before its initializer runs".
- A slot behind an exported function's result (a3), in an inferred record with a list of records (a5), in a map, a list and a field at once with closures that count (a7), per-call records and a written type that contains itself (b2), a field replaced by a function that calls the old one (b3): right answers, worked out by hand.
- What fits: a function with a wider number parameter is taken and converted (a8 step 3: i64 and f64 parameters give the right answers); another result type, an `i32[]` against `f64[]` or `(i32 | null)[]` parameter are refused with "expected …" (a8, b4); functions with no annotated parameter give the "closed slot" message (a9 step 5); a function with a default parameter is refused by name.
- Three modules, with a re-export and a helper that pushes (a9), and six edits of exporter and importer: every step, check, run and bytes, equals a fresh build.

Repo: the 14,406 flat programs answer exactly as on batch 26. The 93 programs that import `_aux` modules and the 291 folders, run in place (part6/auxrun.sh): 7 differ, the four new cases, D20701 and D20702, and modules/err-import-writes-a-function-into-a-captured-list.vl, all from "not built yet" to the expected answer or message.

Notes, not blocking:
- An exporter that tests a variable and then calls through such a slot is refused where it ran before, also when nobody writes into the slot. That is T9.14a as written; the repo has no such program.
- Older, the same on batch 26: in part6/a4s.vl the message says the initializer of `"!".repeat(2)` "calls the host function `print`".
