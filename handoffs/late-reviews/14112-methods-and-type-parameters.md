# PR #14112 (C164 part C) at cfb30a9e: one fault first
Reviewer: Opus 5.6. Read whole, against #14107's text at 348ff4ae. My own builds of the PR and of master (17fdb033). Tools: tools/late-reviews/14112/.

## Fault: a generic call as a range bound is newly refused (g2.vl)

    function big(n: i64): i64 { return n * 3 }
    function f<T>(p: T) { big(p)
      return p }
    for i in 0 until f(2) { print(i) }   // "for-range end: expected i32, got i64"

Master's core and today's compiler print 0 and 1. The same for the start, the `step`, through `const x = f(2)`, and for `f<T>(p: T, q: T)` called `f(n, 2)`. T9.5a names a range bound as a use that needs the `i32`. `stmts.vl:bound` reports the `i64` before asking `narrowed`. Without `<T>`, `f(2)` is refused there on master already; the same line should repair it. ctx.py puts such calls in 32 places: only the four with ranges differ.

## What held
- `x.f(a)` against `f(x, a)`, one `f` in reach (mt.py, 330 pairs): alike, but for h2.vl below.
- `<T>` against no annotation (tp.py 300, tq.py 150, tr.py 170 pairs; tq has `T[]`, `{ v: T }`, two parameters of one `T`): alike, or refused only where the arguments must agree. Nothing that ran on master is lost but the range bounds.
- 300 programs with one to three functions of one name, in scope or in the type's module, plain, through an element, a field, a parameter with and without a type (mm.py): the answer is what E11.4, E11.6 and M5.1 give, but for m113 below.
- 57 exported functions that nothing calls (ex.py): refused or built with the same types as without `<T>`.
- 384 rebuilds, 112 of them of programs that build: messages and bytes equal a fresh build's.

## Not blocking
- h2.vl: with `v: A | P` and `function go<T>(self: { x: T })`, `go(v)` runs and `v.go()` says "no method 'go' for P | A — the function `go` takes `self: {x: T}`". Refused on master too. By E11.6 it should run.
- m113.vl, older: two `-` operators for overlapping receivers (`self: P2` and `self: { x: i32 }`) are not refused as redeclared, as two functions are and as today's compiler does. Which one runs changed with this PR (X before, P2 now).

## Repair at cb066cb4: OK
Range bounds (g2, k6 to k9) and `v.go()` on several records (h2, k1 to k5) hold on my own build.
