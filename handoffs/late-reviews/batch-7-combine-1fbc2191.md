# Batch 7 (#14047) at 1fbc2191, what was written while combining it: OK

Reviewer on Fable 5.2. Built 3c060bf8 (the last member merged) and 1fbc2191. Programs:
tools/late-reviews/batch-7/ (`b1` to `b55`, `rb.sh`).

**OK to merge. Nothing found.**

- **The value of an assignment of a function** (lists.vl `rightSide`, `assignedValue`, `isBeside`,
  `staysItself`). `const y = (x = half)` at a place of type `(n: f64) => f64`: `y(1)` is 0 and `x(1)` is 0.5,
  as today's; before this commit `y(1)` was 0.5 (`b49`). The same through a field, a map entry, an argument, a
  list literal and a record literal (`b54`, `b55`). A function with no types, read by its name, is called at
  each call's types afterwards (`b1`, `b18`, `b45`); read from a field, a call or an `if` it gives the same
  answers (`b43`, `b44`, `b46`). A lambda that captures, at a typed place, is refused by name where the base
  gave 7 for today's 6.5 (`b50`); a nested function that captures likewise (`b53`).
- **A variable that holds functions and begins as null** (`exprs.vl:store`, `stmts.vl:cellBody`): 14
  programs with `let h = null` or `F | null`, one or two functions, in a function and at the top level, and
  the four mistakes (a call without a test, after `h = null`, after a call that nulls it). All are refused,
  the valid ones by name ("a value whose functions are of other types than its place says"), so nothing of
  this runs yet (`b7`, `b11` to `b16`, `b22`, `b25` to `b34`).
- `functions.vl:calledLocal` with `list: []`: nested functions reading a `const` list (`b17`).
- **All 14,406 single-file repo programs, 3c060bf8 against this head**: none lost, 2 newly right, no other
  difference.

Notes, none of this commit's making:
- `let x = a` (`(n: i32) => i32`), `x = c` (`(n: f64) => f64`) is taken by the new core (T9.14) where
  today's refuses the write; a call of `x` is then refused by name, and `const y = (x = c)`, `y(1)` runs as
  `c` (0.5, `b19`, `b24`, `b38`).
- A typed list or field of functions that is written later is refused by name ("a variable that holds one of
  several functions", `b3`, `b5`, `b47`, `b48`), where today's fails inside for two of them.

Not tested: `-O`, more than one module, #14045's `calls.vl` change beyond the repo run.
