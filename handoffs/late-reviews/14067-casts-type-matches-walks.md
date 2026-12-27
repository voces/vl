# #14067 (CORE-4c: casts, texts, `match T`, field walks, numbers of several types, loops with a value) at e4c3724e

Base: master d6226a47 (batch 10). Tools: `tools/late-reviews/14067/`.

**Verdict: no wrong answer, no invalid module, no internal error, nothing lost, no mistake newly accepted. One
finding for its author before it merges (1), one question for the integrator (2), notes (3 to 6).**

## What was run

- 46 hand programs (`c1.vl` to `c46.vl`), new core plain, new core `-O`, today's compiler. 34 give the same output
  three ways. The other twelve are refused by today's compiler or by the core, each read by hand: where the core
  runs, the output is right (c9, c11, c13, c37, c38, c44, c45); where the core refuses, it is by name (c26, c28,
  c30, c31), or it is question 2 (c25). They cover: `Value.room` (`& 0xFF`, `>>> n`, `% n`, a choice, at `i32` and `i64`, 15 forms that must
  still miss, among them `(w >>> 32) as i32`, `(x & 0xFF) % 2.5`, a variable written again, a closure that writes
  it); number casts with all three suffixes; casts from unions of records, numbers, lists and null; a bare `as`
  inside an argument list, a loop, a lambda and a condition (what ran before the miss, and what the caller gets);
  `match T` and `T is X` with every pattern kind, `infer`, `refuse`, two type parameters; field walks (order,
  nested walks, per-copy literals, open lists, choices); operators on `i32 | f64`, `i32 | i64`, three members,
  with calls on both sides (order of effects), `+=` on a variable and on an element; loops and labelled blocks
  with a value, nested, in a generic; unions in strings; `T | T[]`; `is` and `match` on records that hold
  functions.
- 4 edit sequences in two or three modules (`scn/k1` to `k4`, 22 steps: a `match T` function gains and loses arms,
  a record type under a walk and a union under a cast change, a number union becomes one number and back, a
  record with a function field changes): check result and output from a kept cache equal a build from nothing at
  every step.
- The repo's 14,406 single-file programs against batch 10: none lost, 431 newly right (289 by their `@log`
  lines, 142 by today's output), 12 newly running with nothing to compare (7 that today's compiler stops at
  for its own limits, six `known/` cases and `types/error-record-join-lambda-to-generic.vl`, whose output is
  plausible; 4 that `known.txt` lists as accepted with a rule; `modules/reexport-std-kept-import_mid`),
  4 that differ from `@want` or today's and are in `known.txt` or `right.txt` (D20898, D21105, D21120,
  `types/flat-brand-reads-as-plain-record`), 153 refused in other words.

## 1. Finding: a cast to a twin type gives a value that its own type refuses (valid programs, false type error)

Master said "not built yet: a cast to this type". Now the cast is built, and its result is not the type it names.

```vl
type K = 1 | 2
const q: i32[] | K[] = [5, 2]
const a = q as! i32[]
const b: i32[] = a
print(b[0])
function len(xs: i32[]): i32 { return xs.length }
print(len(q as! i32[]))
```

Today's compiler prints 5 and 2. The core: "`b`: expected i32[], got i32[]" and "argument 1: expected i32[], got
i32[]" (`findings/v11.vl`).

```vl
type A = { x: i32 }
type B = { x: 1 | 2 }
type C = { z: string }
function twice(r: A | C): i32 {
  let v = r as! B
  v = r as! B
  return v.x + 40
}
print(twice({ x: 1 }))
```

Today's compiler prints 41. The core: "`v`: expected {x: 1 | 2}, got {x: 1 | 2}" (`findings/v12.vl`; the `const`
form beside it is refused by name, which is fine).

Repo cases that show it: `narrowing/as-cast-twin-list-union-tests-elements.vl`,
`narrowing/as-cast-one-list-union-in-each-position.vl`, `narrowing/cast-and-test-residue-runs.vl`. By the ruling
of 11:45Z a valid program is refused by name or runs; either repair is enough.

## 2. Question: `let z = 0; z = z + x.[f]` in a field walk, on a decimal field

```vl
function tot<T>(x: T): f64 {
  let s = 0.0
  for field f: F in T {
    let z = 0
    z = z + x.[f]
    s += z as f64
  }
  return s
}
print(tot({ a: 1, b: 2.5 }))
```

Today's compiler prints 3.5: in the copy for `b`, `z` is a decimal. The core refuses with the error both
compilers give outside a walk ("expected i32, got f64", `x/y1.vl`; `x/y2.vl` is the same body on a plain type
parameter, refused by both). With an `i64` field both run. The core is the consistent one; if today's answer is
meant, the refusal should be by name.

## 3. Note: a function that looks at its type, imported from another module, is refused by name

`modules/b.vl` exports `kind<T>` with a `match T`; `modules/main.vl` calls `kind(1)`. Today's compiler prints
"int other"; the core says "not built yet: a choice by a type that nothing has given yet". In one file it runs.
`kinds.md` lists no such gap.

## 4. Note: 14 valid repo programs moved from a named refusal to a type error; three are finding 1, the rest are older

They got past the part this PR builds and stop at a fault that master has too (checked on batch 10 with the
reduced programs in `findings/`):

| reduced | today's | master's and this core | repo case |
|---|---|---|---|
| `v3.vl`: `get(false) ?? [4]` where `get` gives `boolean[] \| null` | 4 | "expected boolean, got 4" | `unions/bool-list-beside-i32-list-tags-apart.vl` |
| `v6.vl`: an untyped parameter given to `const r: K = u`, `K` a union of texts | k a | "argument 1: expected K, got string" | `lint/redundant-annotation-load-bearing.vl` |
| `v8.vl`: a fact kept across `xs.map(...)` while another closure writes the variable | 3 3 | "operator '*' is not defined for boolean \| f64 and f64" | `soundness/call-ends-narrowing-recheck-runs.vl` |
| `v10.vl`: a function of result `f64[] \| null` that ends without `return` | false true | "not all code paths return a value" | `conditionals/tail-if-assignment-value.vl` |
| `v2.vl`: `.length` of a call's `i32[] \| K[]` | 2 3 | "no field 'length' on i32[]" | the first case of finding 1 |

Not reduced: `literal-unions/is-literal-set-overlap-narrows-to-meet.vl` ("expected "debug", got "debug" | "x""),
`closures/continue-guard-narrowing-reaches-interpolated-lambda-at-module-scope.vl`,
`types/record-join-same-field-names.vl`, `generics/return-only-type-param-bound-by-destination-runs.vl`,
`unions/arm-site-hoisted-index-positions.vl`, `simd/vector-nullable-and-union.vl` (prints a function's key:
"…#pick(03:i32();: a vector in a value of several types").

## 5. Note: mistakes in a string's hole are named "not built yet"

`"\{v}"` with `v: P | i32` (`P` a record with no `toString`), `string | null`, a record alone, a `toString` with
two parameters: today's compiler gives the rule (L7.3a); the core says "not built yet: a value of this type in a
string" (`holes/z1.vl`, `z2.vl`, `z5.vl`, `z9.vl`). Master does the same. `Tag | i32` with `Tag = "a" | "b"` runs
on the core and is refused by today's compiler; L7.3a's "a union with no renderer of its own renders by the
member the value is" reads as the core has it.

## 6. Note: field order

A walk gives fields in the order of their names (`{ b, B, a }` gives `B a b`), as today's compiler does;
`kinds.md` says "in declaration order".

# Second head: 13039cc7 (on master ef5004ec, batch 11 merged in)

**Verdict: OK to merge.** Finding 1 is repaired, nothing is lost, and the new part (`r.[f] = v` on a record under
construction in a field walk) gave no wrong answer.

- Finding 1: `findings/v11.vl` and `v12.vl` are refused by name ("a value that only a test shows to be of the type
  its place asks for"), and `.length` of a call's `i32[] | K[]` too (`v2.vl`). The three repo cases are named
  refusals again. Real mistakes beside them keep their errors (`head2/e1.vl` to `e4.vl`: `i32[]` into `K[]`, the
  cast's result into `string[]`, `A` into `B`, an `i32` pushed into `K[]`).
- The 46 programs of the first review give on this head what they gave on the first.
- Writes to fields in a walk (`head2/w1.vl` to `w8.vl`): a copy of a record with lists, a nullable record and an
  `i64` (the copy shares the lists and not the fields); a walk that leaves one field out (`finish` gives null);
  a field written twice; a default per field type by `match F`; a merge of two records by field index; a new
  value per field type by `F is`; a read of the field just written; two records built in a loop. Where today's
  compiler runs the program the core prints the same (w2, w3, w8); where it can't build it the core's output is
  right by hand (w1, w4). A read before the write, a value of the wrong type and a field given from another
  field's type are refused with the error today's compiler gives (w5, w6, w7). Plain and `-O` agree.
- Kept builds: the four sequences of the first review (22 steps) and one for a walk that builds a record
  (`head2/scn/k5`, 5 steps): a kept cache gives what a build from nothing gives.
- The repo's 14,406 programs against master ef5004ec: none lost, 435 newly right (291 by `@log`, 144 by today's
  output), the same 12 newly running and 4 listed differences as on the first head. The valid programs that end
  in a type error are those of note 4, which the integrator has given to their owners.

Notes, none blocking:

- `head2/scn/k5`: a function that builds a record in a walk, imported from another module, is refused by name as
  in note 3, and beside that says "`finish` takes a record under construction, and `r` is not one", which is not
  true of the program.
- `head2/e5.vl`, `e6.vl`: a value that `is` has shown, handed to a function that asks for the shown type
  (`if a is B { return g(a) }` with `a: A`). Today's compiler refuses it with its rule ("narrowed by `is` only for
  reading its fields"); the core says "not built yet: a value that only a test shows…". If the rule stays, this is
  a mistake under a name.

# Third head: 0d9bd21e (batch 12 merged in by hand, on c9acfdea)

**Verdict: OK for batch 13.** Nothing lost, no wrong answer, and the hand merge reads right.

- The merge (`git show --remerge-diff 924c14ed`, 14 files): `calls.vl:run` and `functions.vl:calledLocal` take
  the batch's `within` for the names of types around an inner function, `looks.vl` keeps only the batch's test
  of records that hold functions, `generics.vl` keeps both `hasParam` and `asideFor`. To see the two sides
  meet I ran the programs of both reviews on this head: the 83 of #14067 against its second head (3 changed:
  `c26`, `c30`, `c31` now run and print what today's compiler prints) and the 51 of #14071 against batch 12
  (3 changed: `f3`, an inner generic function with `match U` called at four types under four outer types, now
  runs and its 16 answers are right by hand; `findings/v1` and `v7`, my finding on #14071, run with today's
  output).
- A function that nothing calls and that looks at its type (`kinds.vl:lookedAt`, `build_records.vl:finished`),
  `head3/u1.vl` to `v15.vl`, 25 programs: a mistake before or after the look, in an arm of `match T` or in the
  next function, keeps its error (`v1` to `v4`, `u3`, `u8`); a function that looks at `T`, called through two
  other generic functions, with a result that only the place types, as a callback and as a field, prints what
  today's compiler prints (`v5`, `v6`, `v11` to `v13`). The walk ends only for the uncalled copy: where the
  function is called, the code after the look runs ("after i", "after o").
- Kept builds: the four sequences of the first review and `head2/scn/k5` (27 steps), a kept cache gives what a
  build from nothing gives. `k5` (a function that builds a record in a walk, imported from another module) now
  runs with the right output at every step; the note on it under the second head is closed.
- The repo's 14,406 programs against batch 12 at c9acfdea: none lost, 442 newly right (294 by `@log`, 148 by
  today's output), 16 newly running without an expectation, the same 4 listed differences as before, and the
  same 25 valid programs that end in a type error on both (note 4, with their owners).

Note, not blocking: a function that looks at its type, used as a value (`const fs = [f]`, `const g = f`,
`pick(true)(1)`, `head3/v9.vl`, `v10`, `v14`, `v15`), runs in the core with the right output. Today's compiler
refuses these ("shape functions are not built yet: one used as a value"), so they belong on C133's page. This
was so on the second head too.
