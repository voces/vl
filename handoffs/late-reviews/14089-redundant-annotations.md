# PR 14089 at 77e9a020: one fault to fix, then OK to merge
Reviewer: "Review new core PRs before merge" (Opus 5.6). First round; only the one commit on batch 15 was read.

## Finding 1 (fix before merging): a false hint where the first value is a constant that isn't a bare literal
`vl check --fix` changes what this prints from -2147483648 to 2147483648. Today's compiler gives no hint.

```vl
const k = 1
function big(n: i64) { return n }
function f() {
  let b: i32 = k
  print(big(b))
  b = 2147483647
  print(b + 1)
}
f()
```
Without the annotation, `big(b)` widens `b` to i64. `values.vl:notesNeeded` keeps the annotation only where the initializer is a number literal, or one with a sign. The same happens with `k + 4` and `7 * 1` (`d5.vl`: `f`, `h`, `h3`). A literal, `-(7)`, `if`, a call and `.length` are right. Asking whether the value is a constant (it has a `tree`), instead of looking at the syntax, should cover all.

## Finding 2 (today's compiler has it too, does not block)
`const b: i32 = 2147483647`, then `print(b + 1)`: hinted in both, and without the annotation it prints 2147483648 instead of -2147483648 (`d3.vl`). The sum of constants is worked out without a width.

## What held
- 900 random programs full of annotations (761 build, 1,154 hints), each hint removed alone and then all together: 2 programs changed, which are findings 1 and 2. (an.py)
- 1,000 repo programs: 271 hints that only the new core gives. 269 removed one by one, no output changed; 2 my script could not remove. (repo.py)
- 27 three-module programs, 729 rebuilds and back, 162 of them to a program with a type error: hints, messages and bytes as a fresh build. (reuse-hints.test.vl)
- Not run: all repo programs through both-cores on this head.

# Second round, at 6223bdf6
Finding 1's programs are right, and so are constants from another module, constants declared later, `~K` and a shared variable. 200 new random programs (250 hints): none changes an output.

## Finding 3 (the same fault at another place, fix before merging)
A use at `i64 | null` widens the variable too, but doesn't keep its annotation, also with a plain literal. Today's compiler gives no hint. `e6.vl`; `--fix` changes -2147483648 to 2147483648:
```vl
function big(n: i64 | null) { return n }
function f() {
  let c: i32 = 3
  print(big(c) ?? 0)
  c = 2147483647
  print(c + 1)
}
f()
```
It is false for an argument, a record field, a list element, `push` and an assignment, each at `i64 | null`; and right for a result. `values.vl:asked` calls `notesNeeded` only where `isNum(to)`. I tried 20 kinds of use; the other places hold (`i64 | string` and `f64 | null` widen nothing).

## Finding 4 (today's compiler has it too, does not block)
`const p: i32 = k`, `let c: i32 = p`, `big(c)`: both annotations are hinted, and removing both changes the number; removing either alone doesn't. (`e1.vl`)

# Third round, at 9a2a896f: OK to merge
Finding 3 is repaired. 23 kinds of use, each with a literal and a named constant (46 programs, tools/late-reviews/14089/uses.py): no hint whose removal changes the output. 90 new random programs, 104 hints: none changes an output. The author's run over all repo programs on this head: nothing lost. Finding 4 stays, as in today's compiler.
