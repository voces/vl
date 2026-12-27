# Batch 5 (#14039), the combining commit 9be7a4ae and the getter part: OK

Read at the branch's tip 5bf3b34a (built from it). Reviewer on Fable 5.2. Programs:
`tools/late-reviews/batch-5/combine/` (`rb.sh N|T file`: the batch's core, today's compiler).

**OK. 79 programs that read a field after a call may have set it to null are all refused. No wrong answer.**

Each program tests `y.v != null`, lets some call set `y.v = null`, and reads `y.v` as a number.

- **Declared operators in a loop** (`o2` to `o22`, `p2`, `p14`): nested loops with the operator in the inner or
  the outer one, an operator reached only in the second turn, a test inside the outer loop, a test that
  returns early, `<` and `[]`, the operator in a `while` condition, in a range's end, in a string hole, in
  `print`, as a statement, behind `||`, on a list element, on a shared `let`. All refused, most as "a declared
  operator in a loop below a test against null".
- **Declared operators in a line** (`o8`, `o10`, `p9` to `p13`, `c16`): in a condition beside the test, in an
  `if` value, a list, a record and an argument before the read. Refused.
- **Getters** (`g1` to `g4`): a getter that writes, or calls what writes, is refused where it is declared, so
  none can end a fact.
- **Function values** (`c3` to `c7`, `c12`, `c14`, `p5`): in a record's field, a list, a function's result, a
  lambda called at once, one of two by `if`, a `const`, a parameter. Refused (one of two by name).
- **Callbacks of list calls** (`m1` to `m12`, and the same in a loop): `map`, `filter`, `some`, `every`, `find`,
  `findIndex`, `reduce`, `sort` with a named function or a lambda that clears. Refused. A lambda's own body
  does not see the test at all (`c1`), as with today's compiler.
- **Defaults and string holes** (`c8` to `c10`): a default that calls is refused where it is declared; a nominal
  value in a string is not built.

## Note (a valid program refused by name, nothing to block)

```vl
function f(x: V, y: V): i32 {
  let n = 0
  if y.v != null { n = n + y.v }
  for i in 0 until 3 { n = n + (x + y) }
  return n
}
```

"not built yet: a declared operator in a loop below a test against null", though the test's block closed
before the loop (`r1.vl`; today's prints 92). With a call or an operator between the test and the loop it
builds (`r4`, `r6`), and so does the test inside the loop (`r2`). So a fact whose block has closed still counts
as standing in `forgetWritten`. `v1.vl` is a valid mix of the three PRs that stops there.
