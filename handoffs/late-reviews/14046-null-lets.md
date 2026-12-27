# #14046 (a `let` that starts as null takes its first value's type; numbers at a nominal type or null) at 27cbcc99: OK

Reviewer on Fable 5.2. Base claude/batch-1225h (674d48af). Programs: `tools/late-reviews/14046/`.

**OK to merge. No wrong answer, no mistake let through.**

- **All 14,406 single-file repo programs against the batch's core**: none lost, 27 newly run and print
  their expected lines; one runs where an error is expected
  (inference/function-param-stored-in-a-list-compared-whole, the known.txt row that waits for `string[] == [1]`).
- **Who stores first** (`n1` to `n19`, `m1/`): a function that fills a module `let`, two functions with two types
  (refused), two instances `f(2.5)` then `f(1)` (prints 1) and `f(1)` then `f(2.5)` (refused), two arms, a
  loop that fills and then adds (13), a copy and a `??` before the fill, a record, a list, a swap of two
  such `let`s, `s = s ?? 5`, a `while` on it, an importer and the module itself filling (`true 1 2.5`):
  today's answers, or right where today's refuses or fails inside.
- **Numbers at a type over a number or null** (`n20` to `n23`): the Meters programs run; a named constant
  and another nominal type are refused.
- **An arm that every path leaves** (`n24` to `n26`): `return`, `break` and `continue` in both inner arms;
  the other arm is reached and right.
- **`Sub | null` read as `In | null`** (`n27` to `n38`): names that lead, a name that doesn't, a name in the
  middle; field types that differ (`f64`, `i64`, `i32 | null`, a wider list) are refused; a record field
  of a smaller record is read (1) and a write through it is refused.

## Notes (valid programs refused with a type error, not by name)

- `let s = null`, `function set(v: i64) { s = v }`, `set(5000000000)`, then `s = 3` at the top level:
  "`s`: expected i32 | null, got i64" (`n13`); today's prints 5000000000 3. The literal's store wins over
  the function's.
- A `let s = null` that two other modules fill and none in its own (`m2/`): "`s`: expected null, got "main"".
- Internal error, on the batch too: `const l: (In | null)[] = [s, null, { a: 5 }]` with `s: Sub | null`
  (`n39`, verifier rule 2).
