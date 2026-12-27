# #14093 at 07f09ed6 (CORE-4c part 4: which union member a new record is, a record that fails a test by one field, what a variable takes after a test or a cast, a `const` of one string)

Verdict: **OK to merge**, with one finding to repair after (valid programs whose refusal went from
"not built yet" to a type error) and three notes on `onlyOne`.
Base: master at 865fbc71 (same tree as f76c6cbc). Reviewer on Fable 5.2, first round.
Programs: tools/late-reviews/14093/ (o* which member, f* one field, s* and t*
after a test or cast, y* and z* string constants, scn/ kept builds).

No program prints another answer than on the base, none that ran is lost, and nothing that could
read a wrong value is accepted.

## Finding (does not block): valid programs renamed from "not built yet" to a type error

Today's compiler runs each; the base said "not built yet: a value with more fields than its place
says"; the head gives a type error.

- `t4a.vl`, smallest:
  ```
  type A = { x: i32 }
  type B = { x: 1 | 2 }
  type C = { z: string }
  function f(r: A | C): i32 {
    if r is B {
      let c = r
      c.x = 5
      return c.x
    }
    return -1
  }
  print(f({ x: 2 }))
  ```
  Today's: 5. Head: "no field 'x' on C" and "no field 'x' on A | C". The variable takes the whole
  declared `A | C` where `unions.vl:atArm` should give it the member `A` that the test's type is
  within (`t4d.vl` the same with `const c = r`; `t4c.vl`, a new record assigned to `c`, now runs).
- Repo: `distilled/d19003_captured_face` ("argument 1: no field 'n' on C | A"),
  `unions/is-nested-record-pattern-keeps-its-member` ("no field 'name' on {role: "admin"} | {name:
  string, role: string}"), `null/if-join-of-let-null-read-before-its-fill` ("expected {a: f64} |
  null, got {a: i32} | null"). List: tools/late-reviews/14093/nbte93.txt (its
  other lines are `@want refused` cases that are now rightly refused: D20905, D20892, D20910, and two
  that today's compiler refuses too).

## Notes on `onlyOne` (each the same on the base, so not from this PR)

- One level down the empty list still decides wrongly (`o5.vl`): with `A = { p: { xs: i32[] } }` and
  `B = { p: { xs: string[] }, n: i32 }`, `const v: A | B = { p: { xs: [] }, n: 1 }` is made as `A`
  (`v is B` false) where today's makes `B` and prints "q1". The same record inside `{ inner: … }`
  at `{ inner: A | B }`.
- Through a `const` (`o13.vl`): `const lit = { xs: [], n: 1 }` then `const v: A | B = lit` is `A` on
  the core and `B` on today's (2 against -1).
- Two members that both have every field (`o1.vl`): `{ xs: [] }` at `{ xs: i32[] } | { xs: string[] }`
  is the second member on the core ("false true 1") and the first on today's ("true false 4"). N2.2
  can't make an empty list both, so one of the two orders has to be the rule.
- `o10.vl`: `{ xs: [1], ys: [] }` at `{ xs: i32[], ys: string[] } | { xs: string[], ys: i32[] }` is
  a type error on base and head ("expected B | A, got {xs: i32[], ys: i32[]}"); today's runs it.
- Lists: `const ys = if xs is K[] { xs } else { return -1 }` then `ys.push(9)` is "push: expected K,
  got 9" on base and head (`t3.vl`); today's runs it (129), as `asDeclared` does for records.

## What was tried

- **Which member, 21 programs**: empty lists, maps and sets in a field, at the top, one and two
  levels down, in a list, a map, a field of another record, a `let`, the arms of `if` and `match`,
  after `??`, as an argument, as a result, through a generic function; members told by a literal
  field written as a `const` of one string; three members of which two have every field; number
  literal fields. Each record is then written through the member it tested as (push a string,
  `m["k"] = "s"`, `s.add`) and read back, which traps if the storage is the other member's.
  7 are newly right against the base (`o3`, `o6`, `o9`, `o12`, `o14`, `o16`, `o17`); the rest as on the base.
- **One field, 15 programs**: the fact is taken only where one field alone can fail: not with two
  fields in the test (`f1`, `f5`), not behind `&&` or `||` (`f3`, `f3b`), not where the record may
  be null or another member (`f2`, `f6`), and it ends at a write of the field, directly, by a
  callee, through a second name, through the list it came from (`f4`–`f4c`, `f9`). `f4d`, `f6`,
  `f7` run and are right by hand (today's compiler has no such fact).
- **After a test or a cast, 31 programs**: every way I found to get the narrowed record into a place
  of the narrower type and then write through the wider one is refused: `const b: B = a`, an
  argument, a result, `as? B` into `B | null`, a record or list literal, a map entry, a generic
  identity, a `let` assigned in the arm, a closure, `as!`, a field of a holder (`s4a`–`s4n`), and a
  `match` on the field after a write through the variable, a copy, a callee or a holder (`s1`–`s3b`,
  `t1`, `t2`, `t7`, `t9`). `s6`, `t5`, `t10` newly run and print today's answers.
- **String constants, 20 programs**: the literal type is for places that ask for it only; `let s =
  Z`, `[Z]`, a map, a record field, a result and a generic result stay `string` and take another
  string after (`z1`). A parameter, loop variable, inner `const`, destructured name or lambda
  parameter of the same name hides it (`y4e`–`y10e`, `z2g`), and a `const` with `: string` written,
  a `let`, a concatenation and a string with a hole are no literal (`z2e`, `z2h`, `z2i`, `y12e`).
  Empty string, quotes and escapes agree (`y11`, which today's refuses for `"\u{e9}"`).
- **Kept builds, 25 steps in three folders** (`k1`: the other module rewrites the constant's text,
  its written type, makes it a `let`, a concatenation, another constant; `k2`: the other module
  rewrites the fields of the two members; `k3`: it rewrites the tested field's type): each step
  equals a fresh build.
- **Repo programs** against the base. Old spelling (14,406): nothing lost, 20 newly right by `@log`
  and 4 by today's compiler; `inference/error-result-reads-parts-of-its-own-calls-result` ended in
  no answer on the base and is refused in 0.03 s now. Files that write `Map<` (2,241): 2,189
  identical, 2 newly run and right, 50 refused in other words, of which 48 were internal dumps of
  type numbers and are named refusals now.
