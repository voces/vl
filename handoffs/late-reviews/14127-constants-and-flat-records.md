# PR #14127 at 047aed96: one fault, one false refusal (Opus 5.6)
Programs: tools/late-reviews/14127/. Base: master bea03f26.

## 1. Wrong answer: a literal beside a flat record with small fields keeps its own type
```vl
flat type P = { a: u8, e: i32 }
function k(n: i32): i32 { return n }
const p: P = { a: 1, e: 1 }
const t = [p, { a: 2, e: 2 }]
print(t[1] is P) // today true, here false
t[1].a = k(300)
print(t[1].a) // today 44, here 300
```
With `a: i32` this core makes the list a `P[]`, as today's does. The same in an `if` (t3u8). The same cause refuses
`g(t)` for a `P[]` parameter (t2u8), `const x = { a: 5, e: 6 }` then `const p: P = x` (c1, b6, t7u8) and `{ q: s }`
with a named inner literal (v2). Today's compiler runs all of these, and so does this core with `i32` fields.
Such a literal out of range (`{ a: 300 }`, b5) is refused at the literal by today's compiler.

## 2. False errors: a record built field by field
`let r: P`, `r.a = k(30)`, `r.e = 7` (t4u8, t5u8, t6u8, c3 to c7): "`r.e`: expected i32, got 7", "expected i32, got u8",
and "print expects ... got u8" on reading `r.a`. The variable of each field is made at the field's own type
(`build_records.vl`, `heldAt(w.ts, r.kids[k])`), which is `u8` where a value is `i32`. All run with `i32` fields.

## Notes, not blocking (master's core refuses them too)
- Two text constants for one nominal text: `const z: S = if c { "a" } else { "b" }` is refused (e8a), today's runs it.
- `S | i32` from a block that leaves with `break @l "a"` and ends in `1` is refused; `if` and `match` run.
- `xs[0] = if c { 299 } else { 1 }` into a `u8` is refused, today's keeps the low bits (a6, u1).

## Held
`==` beside several types (e1, e4), 386 of 400 random pairs of arms (the other 14 are the first two notes), 60 random
flat pairs plain and with `-O`, records in records, lists, maps, closures, unions and nullable places.

Rebuilds: 720 edits of a library's field width, nominal base, function or caller, each compared with a fresh build
(reuse-flat-fields.test.vl): none refused, none differ.
