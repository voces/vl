# #14082 at c852ca65 (CORE-4: arms that a fact rules out, calls of known function values, results that may be null)

Verdict: **OK to merge**. No wrong answer, no fact kept that a callee broke, nothing lost.
Base: batch 13 at f8fcb683 (the same tree as master d465e8f9). Reviewer on Fable 5.2, first round.

## What was tried

Each program ran three ways: today's compiler, the base's core, the head's core
(tools/late-reviews/14082/, `rb10.sh N|T file` with `STD=<tree>/std CWB=<wasm>`).

- **Ruled-out arms, 36 programs (`p1` to `p25`, `s1` to `s8`).** What the walk of a dead arm could
  leave behind: a `return` of another type into an inferred result, locals of the same name as later
  ones, stores to a variable and to a tested one, calls and lambdas that write a tested field, a
  shared variable or an element, reads of the part that has no type (`print`, a copy, a generic
  call, a list, `??`, a string hole), `while`, `break`/`continue`, `&&`/`||`, `if` as a value, `match`,
  an inner function of the same name, a call of a function that reads a later `const`, generic
  functions whose arm the types alone rule out. 34 give the same as the base. The two that change
  (`p18`, `p19`: a dead arm that pushes a string to a list with no type, or stores one to a `let`
  that began as null) are now refused in the words today's compiler uses, so they follow today's.
- **Calls of function values, 29 programs (`q1` to `q16`, `r1` to `r13`).** A tested field or variable
  read after a call through a lambda, a copy of it, a lambda that calls it, a field, a list element,
  a returned closure, an untyped parameter, a declared function held in a `const`, a `let` set in a
  branch or by another lambda, a callback handed to a known function, writes through an alias, a
  list, a map and a getter, and a call inside a string hole or an operand. Every one that could
  break the fact is refused, as today's refuses it; the three where the callee writes something
  else run and print today's answer (`q12`, `r1`, `r8`, and the author's `v8`).
- **A body with no `return`, 17 programs (`n1` to `n10`, `n5b` to `n5h`).** `i32 | null`, `T | null`,
  an alias `M<T>`, a lambda with a written result, an inner function of a generic one, a list or
  null, a function or null: all right now. A result that cannot be null (`n3`, `n8`, also `T` at
  `i32 | null`) is still refused, as it should be.
- **Kept builds, 18 steps in two folders (`scn/k1`, `scn/k2`):** the module below changes what a
  function called in a dead arm writes, what a function value's helper writes, and whether the
  tested value can be null at all. Each step equals a fresh build.
- **Repo programs.** The 14,406 in the old map spelling: none lost, 5 newly right, 2 refused in other
  words, the rest identical (2,029 of them are refused for the braces by both, so they say nothing).
  The 2,240 files of this tree that write `Map<`: 2,239 identical, 1 newly right.

## Notes, none of them from this PR

1. **A record or null is still refused with no `return`.** Today's prints 2 and true. Base and head:
   "not all code paths return a value in 'c2'". The author's own probe `k/k01.vl` is this program.
   ```vl
   type R = { n: i32 }
   function c2(k: i32): R | null { if k != 0 { return { n: k } } }
   print(c2(2)?.n)
   print(c2(0) == null)
   ```
   (`n5e.vl`; a list or null and a function or null are right, so it is the record.) A body that
   ends in an `if` or `match` statement with no `return` in it is refused too (`n10.vl`: "a block
   body returns a value only through `return`"), where today's gives null.
2. **Today's refuses, the core runs** (base and head alike): a `return "s"` in a dead arm does not
   widen an inferred result (`p1b.vl`, today's: i32 | string), the dead arm of an `if` value gives no
   type (`p10.vl`), and a call in a dead arm that writes a tested field or shared variable ends
   nothing (`p4.vl`, `p4b.vl`, `p21.vl`). All safe, since the arm cannot run; they belong on C133's
   list of changes at the switch. The dead walk is not even about it: `p18` counts the dead push for
   the list's type while `p4` does not count the dead call for the field's fact.
3. **An older false type error:** a loop whose test is already known false and whose body stores to
   the tested variable (`s2a.vl`, today's prints 3; base and head: "return: expected i32, got
   i32 | null"). The page names it ("no test after a loop's end shows anything").
   ```vl
   function f(a: i32 | null): i32 {
     let x = a
     if x == null { return 0 }
     while x == null { x = 5 }
     return x
   }
   print(f(3))
   ```
