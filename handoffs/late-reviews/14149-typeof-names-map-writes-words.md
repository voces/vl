# PR 14149 (CORE-4c part twelve) at 3b9221bf: NOT YET

Second review, Fable 5.2, 2026-12-26. Build of the head alone (base master 7322ee9c). Programs: tools/late-reviews/14149/rest/ (mine) and tools/late-reviews/14149/ (the other reviewer's 46, run here too).

## Blocks: a write into one of several map types stores what one of them can't hold (`maps.vl:putEach`)

Where the map types differ only in a literal type, the value (or the key) goes in unchecked. Master's core refuses each program by name ("not built yet: a write into several types of map"); the head runs them and a `match` over the literals takes an arm for a text that is none of them.

Smallest (rest/f1.vl), prints `2` then `zz`:

```
type S = Map<string, string>
type L = Map<string, "a" | "b">
function put(m: S | L, v: string) { m["k"] = v }
const l: L = Map()
put(l, "zz")
const got = l["k"] ?? "a"
print(match got { "a" => 1, "b" => 2 })
print(got)
```

The same fault in other places:
- f3: `Map<string, i32> | Map<string, 1 | 2>`, `m["k"] = v` with `v: i32`; `const got: 1 | 2 = l["k"] ?? 1` prints 77.
- f12: `Map<string, E> | Map<string, "a" | "b" | "c">` with a value `"c"`.
- f11: `string | null` into `Map<string, E | null>`.
- f6: a `string[]` into `Map<string, E[]>`; f10: `{ k: s }` into `Map<string, { k: E }>`.
- f7, f13: the key. `Map<string, string> | Map<E, string>` with `m[k]`, `k: string`; `Map<i32, string> | Map<1 | 2, string>` with `k: i32`.

With one map type the same write is refused (f2: `expected "a" | "b", got string`). Values of another storage are refused as they should be (m2e, m3e, m9e, m10e, f9, the other reviewer's n01).

## Internal errors (reported, don't block)

- m6e: `Map<string, i32> | readonly Map<string, i32>`, `m["k"] = 1`: "node 1 has a value of another rep than its map's". It should be the refusal for a write to a readonly map.
- f5: `Map<string, string> | Map<string, string | null> | Map<string, "a" | null>`, `m["k"] = v ?? "dflt"`: the same internal error (node 15).

## Held

- Words of a choice (`Value.words`): w1 prints the four right sums (closure, list, record field, `E | null`, a choice inside a choice at a wider literal type). 24 programs that must be refused are refused: a `let` written after, `s + ""`, a text with a hole, string methods, a third arm of another text, a parameter as one arm, a function's result, a module `let` written by another function, `??` with another text, 17 literals (16 run). v1 (lists, records, maps, `let`s that take the string and are written another text after) prints what today's compiler prints. The other reviewer's w02, w04, w09 still run.
- Map writes: key and value are worked out once (m4, n03: `kvkvkvkv`), three map types and record values (m1), a fact about `m["a"]` ends at the write (n06), words into `Map<string, "a" | "b">` (m12).
- Tests between functions: n1, f01 to f03 right. `wide is (x: i32) => i32` is true for `wide(x: i64)`, as in today's compiler (n2).
- `typeof` names: t01, t04 to t07, t09, t10 and the hidden-name case (y5 reads the module's `x`) right; open lists, forward use, `typeof` inside another declared type and cycles are refused by name (t2, t4 to t8), none hangs.
- p03 now answers as today's (122; master's core said 112).

## Notes

- n4: `a is (x: i32) => f64` is true for `a(x: i32): i32` on the head (a result that widens), where today's compiler answers false for all three functions, also for the one that returns f64. The head's reading matches what both do for parameters; today's looks wrong. Worth one line in the handoff.
- Older, not this PR's: `const x = "a"` then `typeof x` is `string` in the core (`const y: typeof x = "s"` runs on master too), "a" in today's compiler. It is T2.7 (planned).
- w24, w14: `n ?? "a"` and a module `const` of a choice don't keep their words; today's refuses those too.

## Still owed

Repo run against batch 27's answers, `_aux` and folder programs, kept builds (an exporter's choice edited to another text), `-O`. The integrator saw tests/cases/closures/fn-arm-an-is-picks-beside-an-exported-list.vl answer differently from the cache on batch 1226n; I check it on this head alone.

## Run on 3b9221bf after the first report (the repair at 74676bb6 is read by the other reviewer)

- Repo, 14,406 flat programs against batch 27's answers: nothing lost, no answer differs from today's or from `@log`; 32 newly right, 8 refusals reworded. Of those, known/D19663-cast-union-every-member-fits-target is now refused as its case says it should be; the two that stop in the code generator are the ones the handoff lists as open.
- 93 `_aux` programs and 291 folders: 383 the same, modules/match-const-type-shadow now runs with its `@log`.
- Kept builds, each step cached against fresh, check, run, bytes and `-O` bytes (rest/scn, seq49.sh): k2 (an imported map type edited: string, f64, `i32 | null`, `1 | 2`, back), k3 (an imported `pick` gains and changes function types), k4 (a choice's arm edited to another text, the literal type edited): all steps equal. k1 (`typeof` of a constant made by an imported call) is refused by name at every step.
- Not blocking, older: `x === null` where `x: P | ((i: i32) => i32) | null` is a type error ("`M` has none — use `==`") on operators/identity-union-positions.vl, which today's compiler runs. Master's core refuses it with the same words, so it is not this PR's; it should be "not built yet" or run.
- Still not run on either head: `-O` against plain over the repo.

# At 74676bb665, second reader (Opus 5.6): NOT YET
Programs: tools/late-reviews/14149/second/ (s/ choices, m/ map writes, fch.py random choices, cmp.sh one program on head, master and today's).

## Blocks: choices of numbers that master's core and today's compiler run are refused
In 260 random choices 17 are newly refused. Smallest, each on master (7322ee9c3), on master with batch 28 (#14150's build) and in today's compiler right:
- At a place with a literal type and `f32` (s/51, 50, 17): `function f(c: i32): 1 | 2 | f32 { return if c == 0 { 2 } else if c == 1 { 2 } else { 0.5 } }`: "expected f32 | 1 | 2, got f64".
- The same with whole numbers and code in an arm (s/48): `if c == 0 { 2 } else { if c == 1 { k(1); 1 } else { 2 } }`: "got i32".
- At a plain `f32` (s/07, 42, 45): `if c < 2 { if c == 0 { x } else { 1 } } else { if c == 2 { 2 } else { 2.5 } }` with `x: f32`: "expected f32, got i32 | f32".
A choice whose every value is written goes to a place as each of those values does (expressions.md, "A join whose every value is such an expression is one too").

## Held
- `putEach`: 24 new programs and the first reader's f and m programs. Refused where one type doesn't take the key or value, also through a closure, a record's field and a variable that holds one of two maps.
- Kept builds: k2 with all six steps (step 5 included), z1 (the imported literal types of a map write edited), z2 (a choice's imported place edited): cached as fresh, check, run, bytes, and `-O` bytes for z1 and z2.
## Owed
`-O` against plain, on the next head.

# Second look, at e5d5a6ac — OK

Tools: tools/late-reviews/14149/third/ (fnr.py, fnt.py write programs with known answers; opt.sh compares `-O`; z3, z4 are kept builds).
- Choices of numbers: all 17 of fch.py's programs, and s/07, 17, 42, 45, 48, 50, 51, that the first head refused run again. Nothing that master's core runs is refused among 330 programs, and 15 more run than on master. Answers that differ from master's (c/10, 38, 85, 164, 231, u/05) follow T3.6's "an integer arm beside a float arm is a float" and are today's where today's compiles them, but for c/164: today's keeps 2 beside an `f32` as the literal 2.
- Functions inside records: 600 programs whose function returns records or lists of lambdas with no type written. Master's core is wrong on 324, this head on 19, all of those wrong on master too.
- `-O` equals plain on 483 programs. Kept builds as fresh over 25 steps (check, run, bytes).

Left for later:
- third/118.vl, 308.vl, w.vl: where the returned records differ in a field beside the function (`n` in one, `s` in another), `o is { p: { f: (x: i32) => i32 } }` passes for a record whose `f` takes a string. Older than this PR; today's is right.
- third/101.vl, 283.vl run right on master and are now "not built yet: a test between two function types". Master's answer there rests on the look that is wrong in 118, so the refusal is the better one.

# At e5d5a6ac, first reader again (Fable 5.2, about 13:40Z): first written as NOT YET; withdrawn at about 13:50Z, see the correction below this section

Tools: tools/late-reviews/14149/fourth/ (gen.py writes 1,620 programs: 15 places with literal number types, 18 choices of numbers, 6 ways to deliver them; n1 to n5 are the smallest). Oracle: today's compiler, which follows T3.6 "At a destination" on every one it compiles (564). Base: batch 29's core.

## Blocks: a choice of three or more written numbers in a list literal loses its whole numbers (new on this head)
```vl
function go(n: i32) {
  const xs: (1 | 2 | f64)[] = [match n { 0 => 1, 1 => 2, _ => 2.5 }]
  const v = xs[0]
  print(if v is f64 { "f64" } else { "lit" })
}
go(0); go(1); go(2)
```
Today's compiler and batch 29's core print `lit lit f64`; this head prints `f64 f64 f64` (n1). T3.6: each arm of a join whose arms are all literals is delivered on its own, so `1` lands at the member `1`. The same for `[if c { 1 } else if d { 2 } else { 2.5 }]` at `(1 | f64)[]` (n2: `lit f64 f64` on both, `f64 f64 f64` here), for the choice between other elements (`[1, match …, 2]`) and in a record's list field; `match xs[0] { 1 => …, 2 => …, f64 => … }` then takes the `f64` arm for a written `1` (n3). The same choice in a variable, a return, an argument, a record field, `m["k"] = …` and `push` is right, and a choice of two (`[if c { 1 } else { 2.5 }]`) is right. In the 1,620: p2ccf4, p3ccf4, peccf4, p3c8f4, p2c8f4, pec8f4.

## Not blocking, older (batch 29's core answers the same), but in the part this PR repairs
- n4: `const a: 1 | 2 | f64 = if c { if d { 1 } else { 2 } } else { 1.5 }` is `lit` for the whole numbers; today's says `f64` (T3.6: a nested join is joined first, has the type it would have bound to a `const`, `i32`, and is delivered as one value). In a list literal this head is now right, so the two places disagree. 24 of the 1,620 (c9 in every form but the list).
- n5: in a list literal a literal beside a typed arm doesn't land at its literal member (`[if c { 1 } else { xf }]` at `(1 | 2 | f64)[]` is `f64`; in a variable `lit`), and a typed arm doesn't land at its own member (`[if c { xi } else { 2.5 }]` at `(i32 | f64)[]` is `f64` for the `i32`; in a variable `i32`). Today's: `lit`, `i32`. 9 of the 1,620.

## Held
514 of the 564 that today's compiles answer as today's (13 more than on batch 29's core); all 1,056 that today's refuses are refused (float literals as types, a decimal at whole-number literals). 6 more run than today's (`(if c { 1 } else { 2 }) + (if d { 0 } else { 0.5 })` at `f32 | 1`), as on batch 29.

## Correction, about 13:50Z: the block above is withdrawn; OK from me at e5d5a6ac

I judged the list literal by today's compiler. That was the wrong oracle there: scripts/both-cores/known.txt lists today's answer as the wrong one for a choice in a list literal (numerics/coalesce-union-destination-delivers-per-arm, unions/coalesce-boxed-under-a-leading-head-positions: "a choice inside a list or another choice is joined first (T3.6)"), and T3.6 says so: the elements of a list literal are a join, and an `if` or `match` that is an arm's value is joined first, has the type it would have bound to a `const`, and is delivered as one value. `match n { 0 => 1, 1 => 2, _ => 2.5 }` bound to a `const` is an `f64`, so `f64 f64 f64` in n1, n2 and n3 is the right answer and this head moved to it. The two "older" lines about list literals in n5 are right answers too, not faults.

What is left, not blocking, the same on batch 29's core:
- n6: in a list literal a choice of two written numbers still lands each on its own: `[if c { 1 } else { 2.5 }]` and `[match n { 0 => 1, _ => 2.5 }]` at `(1 | 2 | f64)[]` keep `1` as the literal, where three arms and an `else if` chain give `f64`. By the rule above all four are `f64`.
- n4, in a variable: `const a: 1 | 2 | f64 = if c { if d { 1 } else { 2 } } else { 1.5 }` keeps `1` and `2` as literals; the nested choice is an `i32` joined first, so `f64` (today's says so, and this head says so in a list literal).

# At b4b5fa84 (master d707a15a merged, repair 187f31ed), first reader (Fable 5.2, about 14:30Z): OK

Tools: tools/late-reviews/14149/fifth/ (scn/k5, k6 kept builds; gen-texts.py), fourth/gen.py.

- The merge in `exprs.vl:chosen`: the 1,620 choices of numbers at places with literal types (fourth/gen.py) answer exactly as at e5d5a6ac. 864 more programs with texts beside numbers (gen-texts.py: 9 places such as `"a" | 1 | f64`, `string | 1 | 2`, `"a" | "b" | 1 | 2 | f64 | null`, 16 choices with texts, a typed string, `null`, `??`, nested choices, 6 ways to deliver): nothing that today's compiler or batch 29's core runs is refused, 375 of 380 that run print today's answers (46 more than on batch 29's core), 484 are refused as today's refuses them. The other 5 are list literals and are the same on batch 29: four follow "a choice in a list is joined first"; q3d5f4 and q7d5f4 don't (`[if c { "a" } else if d { 1 } else { 2.5 }]` at `("a" | 1 | f64)[]` keeps `1` as the literal, where the `else if` link is an f64 joined first, which this head says everywhere but in a list). Same family as n6; not blocking.
- The repair (answers dropped where each walk begins and ends): kept builds k5 (three modules ask `v is F` and `match … { G => … }` of the same `pick`, whose functions change type five ways; the first asker is removed and comes back; the second asker is edited) and k6 (the function inside a record, asked as `v is R`, `v.f is F` and `vs is R[]`): all 19 steps run from the cache as from nothing. On batch 29's core these scenarios differ at most steps. Left, older: a refusal from the cache names the type `function` where a build from nothing names `(string) => i32` (k5 steps 2, 8, 9, k6 step 4: "match pattern `G` is not a member of function").
- 189 earlier programs of this review (tools/late-reviews/14149/ and its rest/, second/, third/, fourth/): each answers as at e5d5a6ac.
- Repo against batch 29's core, 14,406 flat programs and the 2,151 newer ones: nothing lost, 35 newly right with today's answers or `@log`, 9 refusals reworded. Two of those stop inside the compiler before and after (unions/inferred-list-union-return-into-field, unions/lists-of-records-in-two-field-orders-beside-a-third: "stack-order retry" where batch 29 says "rule 2 at node 11"); operators/eq-function-legal-shapes gets past `===` and is refused at `!==` of `((i32) => i32) | null` with a type error's words, as `===` was before. 93 `_aux` programs and 291 folders: 383 the same, modules/match-const-type-shadow newly right.

# Third look, at b4b5fa84 — OK

The repair (each function that asks whether a function fits a type asks itself: `table.vl:dropAnswers` around each walk) holds.
- tools/late-reviews/14149/fourth/two.py: 1,200 series of six edits. `a`'s two functions change what they take and give; `b`, sometimes a module between, and the last module each ask in one of ten ways, the same or their own. lane.sh compares kept builds with fresh ones: 7,200 steps, answers and bytes. The head before shows two stale answers in the first six series; this one none. One step (533, step 3) words a refusal differently: "function" for `(string) => i32`, the kind known from batch 29's c3.
- Compile time is the same as before the repair: three compiler and script files checked twice each.
- The 330 number programs answer as on e5d5a6ac, fnr.py's 600 and #14154's 1,300 as before.
