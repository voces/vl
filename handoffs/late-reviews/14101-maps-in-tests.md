# PR #14101 (CORE-4c part 5: tests of what is in a map, walks over several map types, tested records kept in a variable) at 71b9e51b: NOT YET

Base: master 34eb4748. New core on both, today's compiler as the answer. Programs:
`tools/late-reviews/14101/`.

## Finding 1 (blocks): a map found by a test of its entries gives its found type to a new name, and traps

After `if m is Map<i32, i32>` on an `m: Map<i32, i32 | null>`, the head refuses to hand `m` to a
written `Map<i32, i32>` ("narrowed by `is` only for reading its values": `a13`, `a4`, `a5`, `s10e`).
But a variable with no written type, or a function with no written result, takes the found type:

```
const h: Map<i32, i32 | null> = Map()
h[1] = 4
function g(m: Map<i32, i32 | null>): i32 {
  let n = 0
  if m is Map<i32, i32> {
    const w = m
    h[2] = null
    for k, v in w { n = n + v }
  }
  return n
}
print(g(h))
```

`s2e.vl`. Today's compiler: type error (`v` may be null). Base: "not built yet: a test of what is in
a map". Head: accepted, `wasm trap: null reference`. The write through `h` ends what the test showed
of `m` (the head refuses the same loop over `m`, `a3e`), but `w` is a `Map<i32, i32>` for good.

- `s1e.vl`: `function nar(m: Map<i32, i32 | null>) { if m is Map<i32, i32> { return m } … }`, the
  caller writes `h[2] = null` and walks the result: trap.
- `s27e.vl`: `let w = m`, then `w[2]` read after the write: trap.
- `s28e.vl`: values `i32 | string`, a text written through the other name: `wasm trap: cast failure`.
- `s29e.vl` is a valid program: `first(h)` returns `w` or null, `h[1] = null`, then
  `const v = w[1]; if v != null { … } else { print("null inside") }`. Today's prints "null inside";
  the head traps, because it reads `w[1]` as an `i32`.

Held in a record literal `{ m }`, a list `[m]` or a lambda, the same program is refused (`s3e`,
`s4e`, `s9e`), so it is the plain name and the unwritten result that are open.

**The same on master for lists** (older than this PR, here because it is one rule): `s24e.vl`,
`s25e.vl`: `if ys is i32[] { const w = ys; xs.push(null); for v in w { n = n + v } }` with
`xs: (i32 | null)[]` is accepted and traps on base and head.

## What holds

- **Tests of a map's entries** (`a1` to `a15`, `s3e` to `s23`): an empty map is every map type
  and the first test wins (as today's, `a6`); `match` over three map types and `_` (`a14`); a map
  in a record's field tested by itself and through the record (`a9`, `s23` shape); what the test
  showed ends at a write through another name, through the same name, by a called function, in
  the walk's own body after the read, under a condition, after an early return (`a2e`, `a3e`,
  `a10e` to `a12e`, `s5e`, `s6e`, `s11e`, `s13e` to `s15e`, `s18e`, `s19e`: all refused).
- **Walks over several types of map while the body deletes or inserts** (`w2`, `w3`, `w9`, `w10`,
  with the one-type twins `w2p` …): the head does what the spec says (a deleted entry is skipped,
  an inserted one is visited) and equals today's answer for the one-type twin. Today's compiler
  itself walks a copy when the map has several types (`w2`: 32 against 22), so the difference from
  today's there is today's fault.
- **A tested record kept in a variable and written** (`o6`, `o7`, `o8`): today's answers. `o1`
  (the linked test's program with `c.x + r.x` and a second call) is refused with "no field 'x' on
  A | C" on base and head; today's runs it.
- **Lost tests** (`p1` to `p5`): a type error where today's gives one, right answers otherwise.

## Notes

- `s23.vl` is valid (today's: `i101 mixed sx`) and a type error on base and head: after two tests
  of `w is { m: Map<…> }` in a row, the second block reads `x` as `string | i32`.
- `s16e`, `s17`: a `Set<i32 | null>` tested as `Set<i32>` is "not built yet: a set of another
  element type than its view", a name.
- Repo programs and kept builds: running; appended below when done.

## Repo programs and kept builds (appended)

- **Kept builds**, 8 steps in two folders (`scn/k1`: the callee between the test and the walk is
  edited to write null by the parameter, by the module's map, to delete; `scn/k2`: a callee that
  deletes, inserts or clears during a walk over several map types): each equals a fresh build, and
  the fresh answers are right (refused when the callee can write null, run when it only deletes).
- **Repo programs**, 14,406 in the old spelling: 29 newly right, nothing lost. The 2,242 `Map<`
  files: 41 newly run, every one with its `@log` or `@want` lines; one `@error-at` case is
  accepted (`unions/error-deep-is-json-read-out-container-write.vl`), which the PR lists in
  `known.txt` as E8.6's reading.

## Finding 2 (does not block): six valid programs go from "not built yet" to a type error

Today's compiler runs each and the case files say `@run`; base says "not built yet: a value of
several types"; the head says "{f: i32} is not J: they store field `f` differently, and a record is
shared, not copied: build a new one with a literal" (T4.10's new message):

`globals/heap-nullable-cell-q58-coalesce.vl`, `globals/heap-nullable-cell-q58-if_arm.vl`,
`records/union-arm-record-beside-generic-instance-literal.vl`,
`records/union-arm-record-beside-hole-fn-literal.vl`, `maps/map-read-join-adopts-map-type.vl`,
`records/lambda-reading-a-binding-only-it-reads-at-a-join-record.vl`, and from the `Map<` files
`distilled/d15310_annotated.vl`, `known/D20172-merged-field-read-at-i64-off-an-f64-member.vl`.
Smallest (`records/union-arm-record-beside-hole-fn-literal.vl`):

```
type J = { f: i32 | null }
function mk() { return { f: 4 } }
const m = Map()
m.set("a", mk())
function pickJ(d: J) { return (m.get("a") ?? d).f }
```

By the ruling these should keep saying "not built yet" until the open map's type is taken from
the join.

## Note

- `s31.vl` (not valid on today's either): inside `if j is Map<string, Map<string, f64>>`, with
  `const m = j["a"]`, `if m != null { m["x"] = 5.0; m["y"] = 6.0 }` gives "cannot index
  Map<string, f64> | null" at the second write: the first write to `m`'s entry ends `m != null`
  for the constant `m` itself. With one write (the repo case) it is accepted.

## Second round, 5e7e6e33 (a new name for a list or map that a test looked into keeps its declared type): NOT YET, one route left

Finding 1 is repaired as far as it went: `s1e`, `s2e`, `s24e`, `s25e`, `s27e`, `s28e` are type
errors, `s29e` prints "null inside" as today's, `s31` runs (2, 5). The 22 other programs rerun
are unchanged. 24 new programs (`z1e` to `z19e`, `y1e` to `y9e`) take the found map, list or
record through every other route I could think of: an un-annotated function that returns it, a
generic `id<T>`, an open list or map that takes it, `if`/`match`/`??` joins, `let w = null; w = m`,
a record built by a function, a lambda with a hole parameter, a `for` over `[m]`, a record
pattern. All are refused but one:

### Finding 3 (blocks): a later argument of the same call writes what an earlier argument was found to be

```
const h: Map<i32, i32 | null> = Map()
h[1] = 4
function poison(): i32 { h[2] = null; return 0 }
function sum(x, p: i32) { let t = p; for k, v in x { t = t + v }; return t }
function g(m: Map<i32, i32 | null>): i32 {
  let n = 0
  if m is Map<i32, i32> { n = sum(m, poison()) }
  return n
}
print(g(h))
```

`z17e.vl`. Today's: type error. Base: "not built yet: a test of what is in a map". Both heads:
accepted, `wasm trap: null reference`. The parameter `x` has no written type, so `sum` is walked
at `Map<i32, i32>`, and nothing notices that `poison()` runs between the read of `m` and the call.
When the callee itself writes (`z1e`, `z7e`) it is refused.

**On master too, for lists and records** (not from this PR): `y7e.vl` (`if ys is i32[] { return
sum(ys, poison()) }` where `poison` pushes null) and `y8e.vl` (`if q is { v: i32 } { return
use(q, poison()) }` where `poison` writes `r.v = null`) are accepted and trap on base and both
heads. With a plain field read as the argument (`y9e`: `use(q.v, poison())`) the value was read
before the call and the answer is right.

## Third round, 38e90571 (what a test found ends where a later operand writes; master 40e6e480 merged): OK to merge

- Finding 3 is repaired: `z17e`, `y7e`, `y8e` are type errors. Finding 1 stays repaired.
- 25 new programs on the order of operands (`q1e` to `q15e`, `l1e` to `l11e`): the tested map as
  a method's receiver with a writing argument, as the first of three arguments, after the writing
  argument, twice in one call, through a function that hands it on with a writing argument,
  through a function value, with the write inside an `if`, a list literal or a string hole in the
  later argument, inside a record literal, a callee that takes a callback that writes, a callee
  that returns a lambda called with the writing argument; a list index and a map key computed by
  a function that writes; a record as a method's receiver. All refused, or right where the value
  was read before the write (`l8e`, `l9e`, `y9e`). Valid uses still run (`v1`, `y6`, `s12`, `s20`).
- The 60 programs of the earlier rounds: unchanged, but the three above.

One accepted mistake is left, **older than this PR** (base traps the same way), so it does not
block here: `l1e.vl`: `if ys is i32[] { const out = ys.map((v) => { xs[2] = null; return v + 1 }) }`
where `xs` is the same list: the callback writes the list that `map` is walking, and `v` is read as
an `i32`: `wasm trap: null reference`. `filter` and `some` with the same callback are refused
(`l11e`), and so is `m.values().map(…)` on a tested map (`l10e`).

Finding 2 (T4.10's message on six valid programs) stands as the author says. Repo programs on
this head: running, appended only if something is lost.
