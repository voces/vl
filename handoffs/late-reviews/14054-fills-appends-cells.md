# #14054 (new core: faster list fills, string appends, records in module variables) at 448fdea6: OK

Reviewer on Fable 5.2. Base master b71df4d0. Programs: tools/late-reviews/14054/ (`p1` to
`p65`, `coreO.sh`).

**OK to merge. Nothing found.**

Each hand program ran three ways: the new core plain, the new core at `-O` (through wasm-opt), today's. All
49 agree.

- **Appends** (`p1` to `p20`): a second name on the string that appends first (`let t = s`, `t += "y"`,
  `s += "x"`: "ay", "ax"), at the top level and in a function; copies taken between appends, in a list, a
  record field, a lambda, a callee that appends to its own copy; the string handed through a call, an `if`,
  a list element, `slice`, a string hole, `s + ""`; `s += s`; a literal put back and appended to; two runs
  of a function that appends to a literal (the literal stays); a module variable appended to from a
  function; a record's field; a loop that keeps the string from the turn before.
- **Fills** (`p30` to `p52`): the length read in the loop before and after each push, through a second name
  and through a lambda; `break`, `continue`, `return` from the loop; two pushes a turn, a push under an
  `if`, a `pop`, a push in a callee, nested loops, a bound changed in the loop, a `while` with a step of 2
  and one with `while true`, a loop over the list it pushes to, the list replaced in the loop, an element
  written in the loop, two loops into one list, an `i64` counter, empty and backward ranges, a range that
  ends at the last `i32`, an index out of range in the pushed value.
- **Module variables at `-O`** (`p60` to `p65`): a record replaced while a second name holds the old one, a
  record or null, a function swapped by another function, lambdas in a list that write and replace it, a
  list that holds it before and after, a record inside a record written in a loop.
- **All 14,406 single-file repo programs, plain, against master's core**: every output and every refusal
  is the same. **All 5,038 of tests/cases at `-O`**: the 1,991 that run print what they print plain.

Not tested: the generators of tools/core7c against today's compiler beyond what the author ran, more than
one module at `-O`, the times.
