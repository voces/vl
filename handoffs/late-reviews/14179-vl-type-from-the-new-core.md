# PR 14179 (C169, first part): `vl type` answers from the new core

Read at 862f921e31 by the second reviewer, Fable 5.2, 2026-12-26. (The head is 54c52577 since, a merge of master with
batch 33; a build of it is running and the findings are rerun on it below when it is done.)

**Verdict: OK to merge at c02cce413e** (third head, read 18:53Z; see the last section). The first two heads were NOT YET for the five findings below, all repaired since.

Programs: tools/late-reviews/14179/

## 1. The command traps on a generic function whose inner function or lambda reads its variable

```
function g<T>(r: T): T { const f = () => r
 return f() }
print(g(1))
```

`VL_CORE=new vl type t7.vl`: "the compiler itself trapped … out of bounds array access", also with `--at` at any
name. `VL_CORE=new vl check` and `vl run` of the same file are right, and today's `vl type` lists three rows. t8.vl
has a named inner function (`function h() { return r }`), t6.vl returns the lambda. Not generic (`g(r: i32)`), or a
lambda that reads nothing of `g`: no trap.

In the repo: 222 of the first 3,922 programs of tests/cases trap this way where today's `vl type` lists them, all
with the same message (the smallest: distilled/b1nest_fn_called_inside.vl, generics/error-outer-type-parameter-
compared-with-nested-one.vl, distilled/d15110_captured_add_neighbour.vl). The PR's comparison on 1,540 programs says
"no row is missing"; these list nothing.

Whole repo (14,464 programs, each listed by today's core and by the new one on this build): 280 trap this way
(10 of them trap today as well), which is finding 1's whole count.

## The rows, compared with today's on all 14,464 programs

188,019 rows from the new core; every one stands on its own name in the text. 132,012 are today's rows word for
word. Where they differ, the new core is right or better in most (33,135 a type where today prints a bare letter,
3,434 a union's members in another order, the names of types kept, `const { dx: a, dy: b } = next()` with paths
`a`, `b` where today prints `).a.b`). Four kinds of row are lost or wrong; the PR text says no row is missing.

### 2. A type declared in a function body: wrong field paths, and no value of the file has a type (e3.vl)

```
function f(): i32 {
  type P = { x: i32, y: i32 }
  const p: P = { x: 1, y: 2 }
  return p.x + p.y
}
const top = f()
print(top)
```

today: `2:14 field f.P.x: i32`, `3:9 local f.p: P`, `6:7 binding top: i32`.
new: `2:14 field x: i32` (the path loses `f.P`), `3:9 local f.p: (no type)`, `6:7 binding top: (no type)`. The
program runs (3). In the repo: 60 field paths in 10 files (types/body-scope-type-decl-positions.vl and its
neighbours), where the row of the body's type itself (`29:8 type P`) is missing too.

### 3. Names that a match arm's pattern binds have no row (e2.vl)

`Move{x, y: b} => x + b` in `function mixed`: today lists `5:10 local mixed.x: i32`, `5:16 local mixed.b: i32`,
`6:10 local mixed.z: i32`; the new core lists none, and `--at 5:22` (the use of `x`) answers
`binding x: i32`, with a top level's kind and path for a local of `mixed`. 122 rows in 22 repo files.

### 4. A field whose name is a keyword has no row and no answer (e4.vl)

`type B = { is: i32, match: string, type: i32, plain: i32 }`: rows for `B.plain` only; `--at` on `b.is` says
"no name" where today answers `member is: i32`. 11 rows in 3 repo files (records/keyword-field-names.vl).

### 5. A generic function with an unwritten result lists the join of its calls' results (c1.vl)

`function h2<T>(x: T) { return x }` called with a record `A` and a string: `function h2: <T>(x: T) => string | A`
where today says `=> T`. No call of `h2` gives `string | A`. Also seen: a parameter of a generic function called
once listed with that call's type (`h.x: A` for `function h<T>(x: T)`, generics/generic-record-application-field-
beside-row-sharing-field-name.vl 14:15).

## Notes, not blocking

- Rows without a type beyond the two gaps the author names: a generic type and its fields (`type Box<T>`: 313
  types and 390 fields in the repo, which today does not list at all), the parameters of a second lambda in one
  chain (`xs.map((e) => …).filter((e, i) => …)`), names in a function nothing calls (also `--at` on a use there).
- A function type inside another type reads `function`: `mkInc: () => function` where today says
  `() => (i32) => i32` (454 rows of the first 2,800 files). `typeof a` in a parameter and an alias of `void` read
  `unknown` (types/typeof-function-and-param.vl `pick`, functions/bare-return-pins-void.vl `aliased`).
- `type Id = new i32` lists as `Id: Id`, `type Cell = new { c: i32 }` as `Cell: new {c: i32}`.
- A getter read (`cell.dbl`) answers at `--at` with the getter's function type, where today says `member dbl: i32`.

## What held

Imports (also under another name beside a local of that name, generic imports at two types), a parameter or local
named like a builtin (`print`, `Map`, `Set`, `string`) at its declaration and its uses, a record key or field of
such a name (today calls those `builtin`), shadowed names in a block, a loop and a lambda, inner functions three
deep, both loop variables, destructuring, name filters, several `--at`, positions outside the file, `--json`, and a
second cached run: the same as today's or better.

## The head after the merge of batch 33 (54c52577, built 18:01Z)

t7.vl still traps, and e2, e3, e4 and c1 list the same rows as above: findings 1 to 5 stand on this head.

## The repaired head, c02cce413e: OK

- t6, t7, t8 list their rows; e2 lists `local mixed.x`, `mixed.b`, `mixed.z` and `--at` on the use says
  `local mixed.x: i32`; e3 lists `f.P.x`, `f.p: P`, `top: i32`, and the row `2:8 type P` that today's lacks; e4 lists
  the three keyword-named fields and answers at `b.is` and `b.type`; c1 says `h2: <T>(x: T) => T`.
- All 14,464 repo programs listed again: two files trap, both with today's core as well; no row of today's is
  missing but two rows named `null` that today's invents (unions/deep-is-json-shape-walk.vl); no row has another
  kind or path but the record patterns where today's paths are wrong (`).a.b`). New rows: operator functions
  (`"+"`, `"[]"`), types and patterns inside functions.
- Rows without a type where today has one: 910. 458 are in programs the new core refuses. The 452 in programs
  that run are names no walk meets: functions and lambdas that nothing calls (today prints bare letters there, 347
  parameters), a function only read as a value (`const a = inner`, closures/capturing-nested-function-read-twice-
  equality.vl: `outer.inner: (no type)` where today says `(x: i32) => i32`), loops over a list that is always empty.
  Worth a row in the next PR's notes with `function` and `unknown`, which the author keeps for it.
- The diff from the second head touches the walk in one line (`stmts.vl:walkRounds` tells a listener the result's
  type), so programs' answers were not run again.
