# Core chapter 6, errors: the design study's review

Of `chapter-6-errors.md` as of 2026-12-24 04:08Z. Programs: `tools/c111/review/`, run on the throwaway
build (`r.mjs`; it prints the line for each place, also in imported files).

**Verdict: the shape is right (questions with facts, one `words` file, placing after the walk). The rule
in part 2 needs three changes before a brief rests on it, part 5 lacks four things, and the estimate's
range is a guess until one group of rules is built.**

## 1. The rule for whose error it is

### a. "If the same place is wrong there too, no call can make it right" is false (`g.vl`, `n/`)

```vl
function f(a) { const x = if a is string { 1 } else { "s" }
  return x * 2 }
print(f("q")) // right
print(f(3))   // the mistake
```

With `a` unknown, `x` is `i32 | "s"`, so `x * 2` is wrong there too, and the build reports it in `f`. Across
modules it is worse: put `f` and `f("q")` in `lib.vl` and `f(3)` in `main.vl`, and `lib.vl` is accepted alone
but gets the error once `main.vl` exists. That breaks "a call's error belongs to the module of the call".

Fix: **it is the function's own error only if every walked instance is wrong there, and the unknown walk too.**
Tried on the build (four lines): `g.vl` is then reported at `f(3)`, and of 1,759 test files only
one changes. The module case needs the instances in the other module's record; the build keeps only
the last module's.

Today refuses `f` in every case, called or not. So accepting `f("q")` also needs a yes in "Drops".

### b. A good call hides a function's own error (`h.vl`, `a/`)

```vl
export function show(a) { if a is string { return a.nothere }
  return "x" }
print(show(1))
```

Every walk is at `i32`, so nothing looks into the branch. The build accepts this, and today refuses it.
The first importer that calls `show("s")` brings the error out. If it is then called the function's own,
`lib.vl` has an error or not depending on who imports it, which M7.1 rules out. "Correct programs pay
nothing" is the cause.

Fix: **after a module settles, walk with unknown parameters each function that has a part no instance
reached, not only those nobody calls,** and keep the result in that module's record. The cost falls on
functions with such a part only. An importer's call never adds an error to another module: if the
record doesn't have it, it is reported at the call.

It needs one more thing: `a is string` on an unknown has to leave a `string`. The build leaves an unknown, so
even with no call at all it accepts `show` (`h0.vl`), where today finds the error. "Functions nobody calls
lose nothing" is not true until then.

### c. What a closure captured has no way back to the call (`j.vl`, `e.vl`)

```vl
function make(a) { return () => a.length }
print(make("abc")())
print(make(3)())
print(make(true)())
```

Today reports `make(3)` and `make(true)`. The build reports once, at `a.length` in the body, by rule 3. But the
function isn't what is wrong, and one of two mistakes is lost. Fix: rule 3 holds for the function's own
parameters. What it captured is decided by the instance that made it, so go on from there with rule 2.

### Smaller

- After an error in one module the build doesn't walk its importers (`b/`: the second mistake, in
  `main.vl`, is missing). The real one must, or a kept record can't hold a module's errors.
- For a method call the build counts the receiver: `p.add("s")` says "argument 2", today "argument 1".
- Placing walks more instances: 40 functions in a chain called with 40 types is about 1,600 instances
  when right, and passes the build's limit when wrong. An editor checks wrong programs all day, so the
  "Done when" needs a time for them too, for example at most twice the time without the errors.

## 2. The files with imports

I ran the 63 with a pinned error outside `known/`: 19 stop at parse or import today, 5 aren't supported, 10 are accepted and 29
report. Nearly all are about names and overloads. Only one (ufcs-type-bound-no-reroute-unannotated-error)
has a body error reached from another module, so running them doesn't test the rule. It needs its own
tests; `a/`, `b/`, `c/` and `n/` are a start.

## 3. Part 5: add these

11. **Why a fact ended, and where.** 60 test files pin or quote "`r.v` is no longer narrowed to i32: the call to `g`
    on line 3 may reassign it". The walk knows it only while it walks, and the build has lost it (`l.vl`).
    Chapters 2 to 4 have to keep it with the fact: the node of the write or the call.
12. **Which instance made a closure,** and at which node (1c).
13. **Which parts of a body no instance reached** (1b).
14. **What an unknown is after a test** (1b): the tested type, not an unknown.

Two that exist in chapter 1 or 2 and should be named: errors come from the last round only, never from a
half-settled one, and `brokenBy` gives two places in up to two modules, so an error can need two.
Item 10 should also say that a second location is a declaration and an offset in it. Else an edit
above `f` in `lib.vl` leaves `main.vl`'s kept error pointing at the wrong line.

## 4. The estimate

- The sums are right, and the words part (262 lines for 362 of 1,178 forms) is believable.
- The 2,600 for missing rules rests on nothing measured, and it is almost half. Today's files for a few of
  them: match 3,762 lines in three files, getters 2,318, operators 5,464, top level and start order 1,523 in two.
  Much of that is today's design, so this doesn't refute 200 or 250. It does mean a factor of two is
  not a safe upper bound.
- The 18 warnings at 50 each: `redundant-type` alone is 668 lines today.
- Cheap way to know: build match (guess: 200, 24 programs) in the throwaway build. At 300 or less, keep the range.
  Above that, scale the 2,600 by the same factor before Robert sees a number.
- Say that tests aren't counted, and count rules that chapters 3 to 5 build in one place only.

## 5. The two worse cases

Agreed: check a function against the written type where it is delivered, in chapter 4. Item 6 in part 5 has it.

# Second look, 2026-12-24, part 2 as revised at 04:35Z

**Verdict: the rule holds, with two repairs (A and B). The time on wrong programs is solved but for
functions with many parameters, where a limit will do (C).** Programs and the change to the throwaway build:
`tools/c111/review/` (`placing-time.diff`, on the 04:35Z `core.vl`).

## A. The blame of one call is reused for another (`q.vl`, `q2.vl`)

```vl
function pick(a, b) {
  const x = if a is boolean { a } else { b }
  return x * 2
}
print(pick(1, "s"))   // argument 2 is wrong
print(pick(true, 1))  // argument 1 is wrong
```

`guilty` keeps one answer per function, so the second call also gets "argument 2". With the calls the other way
round, both get argument 1. The table is shared by all modules too, so a call in one module could
move the blame in another. Which argument is to blame depends on the types: keep the answer per instance.

## B. An unreached part is only half looked at (`r1.vl` to `r3.vl`)

```vl
function len0(x) { return x.length }
function show(a) { if a is string { return len0(3) }
  return 0 }
print(show(1))
```

Accepted by the build, refused today. The unknown walk of `show` does find it, but in the instance of `len0`, and only
errors in the walked body itself are read. The same goes for a function written inside the unreached part. Fix:
treat the unknown walk as one more caller. Errors in what its unreached parts call are placed by rule 4, here at
`len0(3)`, and errors in functions written there are the function's own.

## C. Time on wrong programs

The time was not in the extra walks but in `callersOf`, which goes through every instance for each step up. I turned
the calls round once per module record (caller by callee) and dropped the shared blame of A:

| Program (ms, best of 3 or 4) | right | wrong, before | wrong, now |
|---|---:|---:|---:|
| 40 functions, 40 types, 2 parameters | 110 | 755 | 157 |
| the same, 4 parameters | 193 | 872 | 394 |
| the same, 8 parameters | 338 | 1,015 | 1,107 |
| 400 functions, each called wrongly | 62 | 122 | 104 |
| 800 functions, each called wrongly | 169 | crash | 335 |
| one function, 800 wrong callers | 146 | not run | 217 |

No verdict or place changed in the 1,759 test files. (I also raised the limit on instances from 3,000 to 30,000.)

What is left grows with the number of parameters, since each is tried alone. Give each module's record a budget of
as many placing walks as it has instances. When it is spent, report at the call without naming the
argument. That bounds the time by the program's own size, and since the budget is the module's, an
unrelated module can't move an error.

## Rule 2's cost and its record

- **Cost on right programs: 2.7%** in total over 2,288 run tests, first build against this one, match rules
  included. It walks each such function once, so it can't grow with the number of calls. The fix in B adds what
  those parts call.
- **The record holds.** It rests on the module's own instances and its imports, and the `xmod` programs come out
  right.
- One thing to say in "Drops": rule 2 refuses a function nobody calls that is right for some types, as `f` in
  drop 5 is. So `f` is refused with no call and accepted once `f("q")` is added. Today refuses both, so nothing
  that runs today is lost, but it will look odd.

## The estimate

7,000 to 13,000, built from one measured group, is fair as a range to plan with. I would still give it to
Robert only with the words "one group measured".
