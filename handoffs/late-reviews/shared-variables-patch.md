# CORE-4b part 3 (a variable that a lambda or a nested function changes), the patch on batch 7 at 3c060bf8

Reviewer on Fable 5.2. Built 3c060bf8 with and without handoffs/patches/shared-variables.patch.
Programs: tools/late-reviews/shared-variables/ (`s1` to `s134`, `mm/`, `pairs/`).

**No wrong answer, no accepted mistake, no invalid module, no internal error. Three kinds of valid program are
refused with a type error instead of by name; the first is a fault between modules.**

## 1. Between modules, a shared variable doesn't take the type that an imported function gives it

```vl
// a.vl
export function f(v) { return 1 }
// b.vl
import { f } from "./a"
export function g(v) {
  let s = null
  const set = () => { s = f(v) }
  set()
  return s
}
// main.vl
import { g } from "./b"
print(g(1) ?? 0)
```

New core: ``` `s`: expected null, got i32 ```. Today's prints 1, and so does the new core with the three texts in one
file (`mm/m1`). The same with `{ x: 1 }`, `"t"`, `[v]` and with `f(v: i32): i32` (`mm/m8`). It runs when `f` returns
`v` (`mm/m5`), when `g`'s parameter has a type, and when nothing shares `s` (`mm/m6`).
With a number: `let n = 0`, `const add = () => { n = f(v) }` where `f(v): i64` gives
``` `n`: expected i32, got i64 ``` in two files and 5000000000 in one (`mm/n3`, `mm/n4`).
My guess: `g`'s instance is made by a call in main, the write raises the variable while main settles, and
nothing walks that instance again.

## 2. A variable written only before the lambda is made loses what the write showed

```vl
function f(): i32 {
  let v: i32 | null = null
  v = 1
  const h = () => v
  return h() + 1
}
print(f())
```

New core: `operator '+' is not defined for i32 | null and i32`. Today's prints 2. Also after a test
(`if v == null { return -1 }`, `const h = () => v + 1`, `s134`). The repo has it:
soundness/capture-assignment-narrowing-reads-declared.vl (`localBefore`) expects 2 and is refused with these
words; without the patch it was refused by name.

## 3. A call of a function that writes another variable ends a test

```vl
function f(): i32 {
  let s: i32 | null = 5
  let n = 0
  const clr = () => { s = null }
  const inc = () => { n += 1 }
  if s != null {
    inc()
    return s + n
  }
  clr()
  return 0
}
print(f())
```

New core: `operator '+' is not defined for i32 | null and i32`. Today's prints 6 (`s117`). The page says that a
call ends what a test showed; if that stays, the refusal should say so.

## Notes
- `let s = null`, `const rd = () => s`, `const set = () => { s = 4 }`, `rd()` before `set()`: the new core runs
  it and is right (-96 in `s41`); today's refuses it.
- A loop variable `i` captured by lambdas that go into a list, beside a `let i` that a lambda changes, is
  refused by name; with another name it runs (`s75`). It was refused before the patch too.
- known.txt's new row for expressions/assign-value-keeps-evaluation-order.vl: the new core runs named
  arguments in the order they are written (`two(y: c = h(), x: g())` prints h, g), today's in the order of
  the parameters, and the case expects today's. E10.1 says written order. That is a change users can see.

## What held
- 134 programs against today's: counters, two makers, loops, three levels, recursion, generic makers at
  three types, parameters, `+=`, `++` and `--` in lambdas, strings, `i64`, `f32`, lists, records, functions
  in a shared variable, two variables of one name (blocks, loops, a lambda's parameter, patterns, a module
  `let`), a `let` with no value. Every mistake is refused: a float or a string into an `i32` variable, a
  record with an extra field, a read before the first write.
- Null facts: 40 programs where a call, a method, a list callback, a loop, a stored function, a function
  three calls away or a condition's own call nulls the variable after a test. All refused.
- `x++` as a value at `i32`, `i64`, `f32`, a field, an element, an element of an element with a side
  effect in the index; the value of assigning `if` and `match` over literals at `f64`, `i64` and strings;
  arguments that assign (`f(x, x = 5, x)`); a declared function at a typed place. As today's.
- 18 edits with a build kept from before (tools/core4b/pair.vl): an imported function's result changes
  type, a caller starts or stops handing a setter another type, a call is added or removed. Each equals a
  fresh build, bytes too.
- All 14,406 single-file repo programs, before and after: none lost, 137 newly right, 2 in known.txt (both
  rows read), 3 without an expectation checked by hand.

Not tested: fz9.vl's random edits on this head, `-O`, three or more modules.
