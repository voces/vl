# #14033, chapter 4 part C: a null test shows fields and shared variables: second review

Head 61784185 against master 90dddf83. Reviewer on Fable 5.2. Programs: `tools/late-reviews/14033/`
(`rn.sh N|B|T file`: the head's core, the base's core, today's).

**Verdict: OK to merge once CI is green. No fact outlives what can end it in 45 programs built for that.**

- **Must be refused, and is** (`q01` to `q30`, `x01` to `x15`; each reads a null field or shared variable if the
  fact stands, and today's compiler refuses each too): a call after the test as a statement, inside `print`, inside
  a string's hole, as the right side of `&&` in the same condition (statement and value `if`), as a method, through
  a function value, through `map`, on the right of `+=`, in a list literal and in a record literal between two
  reads; a field written through a list element, through an alias of the inner record, through another parameter
  that is the same object, through a `for` variable; the owner written whole (a local, a shared `let`, inside the
  condition with `(p = e).n`); a list slot or its index written under a fact on `xs[0].k`; writes in a loop after
  the read (`for`, `while`, `while true` with the write behind the read, with `continue` and `break`); a write in
  one arm of an `if` before the read behind both; a shared `let` written by a callee, in an arm, in a loop, in the
  condition; a local of the same name as a module variable.
- **Valid and runs as today's** (`v1`, `v3`, `y1`): fields at two depths in `if`, `else`, `&&` and a value `if`;
  a fact kept across a write to another field, `print` and a hole without a call; a fact kept through loops that
  neither call nor write; a shared `let` tested, written and tested again; `==` and `!=` of records, lists and
  strings that may be null, with null on either side and both; the `v: null` internal error is gone.
- **All 14,406 repo programs on the core before and after:** none lost, none wrong. 15 newly print what today's
  prints and 75 what their `@log` lines say; the two that run where today's refuses are in `known.txt` (E3.1).
- Refused by name, for the next step: `==` of records with a field that may be null, and of lists whose elements
  may be null (`y2`, `y3`).

## Second commit 12641c48: OK to merge once CI is green

My OK at 61784185 missed three faults that the architecture review then found (a renamed import beside an own
`let`, a user function named `print`, a loop inside one arm of an `if`). Programs for this commit:
`tools/late-reviews/14033/second/`.

- **Must be refused, and is** (14 new, `z1` to `z12`, `m/main.vl`, with the first 45 run again: 59 of 59): a user
  `print` that writes the field; `import { s as t }` beside an own `let s`, with the callee and with the loop
  writing either; a loop in one arm with the other arm reading; a `while` in one arm before a write; two locals
  swapped in a loop; a field written with a value `if` in a loop; a loop inside a tested loop; `continue` before
  the write and a second loop after it; an `extern` call between test and read; a built-in `push` whose argument
  calls; an assignment to a name or field in parentheses (refused as not built, in a loop and outside).
- **Valid, as today's:** `v1`, `v3`, `y1` unchanged. `widerOrNull` (`v5.vl`): `i32 | null` into `f64 | null` and
  `i64 | null` fields, a result and a shared `let`, `f32 | null` into `f64 | null`, null and a value each way.
- **Repo programs against the first head:** none lost, 2 more right.
- **For the batch that holds this and #14016:** a call now counts in `calls.vl:callTo` alone. Function values,
  lambdas handed to `map` and `filter`, and nested functions come with #14016 and are refused on this base, so
  whether each of them counts can't be run here. `q13.vl`, `q14.vl` and `q25.vl` of the first 45 are exactly those
  (a lambda that writes the field, called by name, through `map`, and from a loop); each must stay refused or the
  read traps. I run them on the merge when it exists.
