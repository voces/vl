# #14016, new core: functions as values and written function types: second review

Head 295e453d against claude/batch-1225e (247b8937). Reviewer on Fable 5.2. Programs and scripts:
`tools/late-reviews/14016/` (`rv.sh N|B|T file` runs the head's core, the base's core, today's).

**Verdict: not yet. One wrong answer, in the place the author named.**

## 1. A captured name that reaches a function through a callee hides the nearer name that it reads itself (blocks)

```vl
function f(n: i32): i32 {
  const b = n * 2
  function g(): i32 { return b }
  function deep(): i32 {
    const b = 7
    function inner(): i32 { return g() * 100 + b }
    return inner()
  }
  return deep()
}
print(f(1))
```

Today's compiler prints 207, the core 202 (`e6.vl`). `inner` needs `f`'s `b` only to hand it to `g`, and reads
`deep`'s `b` itself; in its instance both are `b`, and its own read takes the one brought around. `deep` calling
`g` without `inner` is right (`e7.vl`), and so is `inner` when it reads no `b` of its own (`e1.vl`, `e3.vl`).

- With another type the read changes type: `deep`'s `b` as `"seven"` and `"\{g()} \{b}"` prints `2 2` for
  `2 seven` (`e8.vl`).
- The nearer name as a parameter of `deep` with a lambda inside (`e9.vl`, 202 for 207), and as a `for` variable
  (`e10.vl`, 404 for 415).
- Two levels down: `four` calls `one`, which reads `k`'s `v`, and reads `two`'s `v`; `three`, between them, reads
  it as well and gets `k`'s (`e12.vl`, 5056 for 5034).
- Right where the function that calls `g` declares the name itself, as a parameter, a `const` or a `for`
  variable (`e11.vl`).

## Notes, none blocking

- `===` between two values of a written function type is refused with "`===` compares identity, and `F` has
  none — use `==`" (`g === dbl`, `fs[0] === fs[1]`). T8.4 gives them identity, and the page says so; the words
  are neither true nor a refusal by name.
- A function that doesn't fit is refused with "expected G, got function" (`t3.vl` to `t5.vl`): right to refuse,
  thin words. All five unsound deliveries that I tried are refused: a list result at another number type, a
  shared record at a wider field, a wider record parameter, `f64` parameter at `i32` with an `i32` result, a list
  parameter at another number type.

## Held

- All 14,406 single-file repo programs on the core before and after: none lost. 805 newly print what today's
  compiler prints and 1,141 more what their `@log` or `@want` lines say. Three print something else than today:
  two are today's known faults (D20632, D20633) where the core prints the wanted answer, one is the order of
  named arguments, the same before this PR and in `known.txt`. 16 run where their case expects an error; each
  is in `known.txt` with its rule.
- Written types: functions that reach `F` from lists, maps, record fields, results, a shared `let` written by
  another function, another module's private function through an exported list, a module that pushes into
  another's list at start, lambdas that capture, and one function at three type names (`a1`, `a4`, `a5`, `c2`,
  `c3`, `m1`, `m2`): all as today's compiler.
- Generic exported functions as values at two written types, in a list, and through a generic `ap` (`m3`): as
  today's.
- equals.vl: `i32[]` and `f32[]` read as `readonly f64[]`, `i32[]` as `readonly i64[]` beside a value past 32
  bits, NaN, records (`a6.vl`): as today's.

## Head 25a33c16: OK to merge once CI is green

- **1 fixed.** `e1` to `e12`, `d1` to `d6` and `c1` print what today's compiler prints. A new program, `h1.vl`,
  goes further: two far names handed on through two functions, a nearer parameter, a nearer `const` of another
  type, a lambda whose own parameter has the name, a `for` variable of the name with a nested function, a lambda
  and a `map` callback in the loop, and lambdas stored at a written type in a loop: as today's.
- All 30 earlier programs agree with today's as before.
- All 14,406 repo programs at this head against the first: none lost, 6 more run (from the batch merged in).
- Not read: the `idle` rule in calls.vl beyond its test program running.
