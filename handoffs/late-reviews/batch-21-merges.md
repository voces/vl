# Batch 21 (#14115 at 528c2c91): OK

Built the batch head (r21). Compared with master 42b6cf6e (b17, r18). Programs:
tools/late-reviews/batch-21/.

## 1. #14116's lines after its OK (8bb2446a: `exprs.vl:armAt`, `made.vl:madeAt`)
The other reader's file stops at 828db5f9, so I read and ran these. A choice as an element whose
arms come out of a map, a list or a literal: `e1` parts 1 to 4 (`if`/`else` and `??` in a list of
`W | V`, of `W | null`, as a map's value, as a record's field, with records that hold functions)
and `e2` (records of fewer and more fields in a list and a nested list, then written through the
element and read through the first name) print what today's compiler prints.

## 2. Resolutions made by hand
- `overloads.vl:admits`: #14112's body replaces #14082's. What #14082's body let through still
  goes: a method with `self: f64` on an `i32`, `self: string` on a text of a literal union,
  `self: f64[]` on a list of numbers, a named record, a map (`o1`, as today's), and `i32.twice()`,
  `string[].total()`, `string.getx()` are still refused (`o2e`). #14082's 40 programs and
  #14112's 63 on the batch against master: 98 the same, 5 differ, all in #14112's own programs
  (methods on `A | P` that now run or get the method's own message).
- The rest are import lines; `values` gives `Value` and `givenBy` to both sides' uses, `writes.vl`
  likewise. The split of `linked.test.vl` in two builds keeps every module in exactly one.

## 3. a59f5cf0's side of #14119 (`emit_mono.vl`, `mono_cols.vl`)
`ProgNames` moves to `mono_cols.vl` and loses `deep`; `monoProgNamed` reads `monoProgTopDeep`
itself. Today's compiler, batch against master, plain builds of 2,430 repo programs (every fourth
case): the 1,520 that build are byte for byte the same, the other 910 fail in both.

## Whole run
14,406 repo programs on the new core against master: 19 newly right, nothing lost.

## Older, on master too
`const nums: (i32 | f64 | string)[] = [if c { 1 } else { 2.5 }, if c { "s" } else { 3 }]` stops
the new core with an internal message ("unmapped slot"); today's prints `i1 s` and `f i3`.
Program: tools/late-reviews/batch-21/x5.vl.
