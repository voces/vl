# #14072 (a map or a set as a key is refused by name) at 138c0041, one commit on master ef5004ec

**Verdict: OK to merge; it does what it says where a map or a set is made or indexed. The answer to its author's
question is yes: a key type that is only written skips `maps.vl:isBuilt` and still ends in the internal message (1).
One small step back in a message (2).**

## What was run

- 21 programs (`tools/late-reviews/14072/q1.vl` to `q21.vl`) on today's compiler, master's core and this head's
  core. Today's compiler refuses every one that has such a key ("a map or set key is not built"). Routes tried:
  an open `Set()` or `Map()` that gets its key from `add`, `set`, an index or a loop (q1, q5, q9, q13); a type
  parameter as the key, in a map made in the callee or handed back (q2, q4, q14); an untyped parameter (q3); a
  record that holds a set, a list of lists of maps, a union with a map in it, a nominal type over a set (q5, q9,
  q6, q8). On the head each of these is refused by name; on master nine of them printed
  "entry#…: a map read as another type".
- The repo's 14,406 single-file programs, head against master: every output and refusal is the same. No repo
  program reaches the new refusal. 16 still print one of the internal map messages, from other causes (first
  four: `generics/map-box-retag-per-instance.vl` and `-reversed.vl`, `maps/readonly-map-view-reads-the-map.vl`,
  `maps/record-join-into-map-union-field.vl`).

## 1. A key type that is written and never made or indexed still gives the internal message

| program | the head says |
|---|---|
| `q15.vl`: `function f(m: Map<Set<i32>, i32> \| null): i32 { return if m == null { -1 } else { m.length } }`, `print(f(null))` | "entry#f(…): a map read as another type" |
| `q16.vl`: `type R = { by: Map<Set<i32>, string> \| null }`, `const r: R = { by: null }` | "entry#: a map with keys or values of this type" |
| `q17.vl`: `const l: Map<Set<i32>, i32>[] = []`, `print(l.length)` | the same |
| `q19.vl`: `const m: Map<string, Map<Set<i32>, i32> \| null> = Map()` | the same |
| `q20.vl`: `function f(m: Map<Set<i32>, i32> \| i32)` called with 3; `g(s: Set<Map<string, i32>> \| null)` with null | "a map read as another type" |
| `q21.vl`: `size<T>(m: Map<T, i32> \| null)` handed a null of type `Map<Set<i32>, i32> \| null` | the same |

No `Map()` or `Set()` with that key is written and nothing is indexed, so neither `typeOfNew` nor `keyIn` sees the
type. A check where a written type is read (or where storage is asked for the map) would close all six. A
function with such a parameter that nothing calls runs (`q18.vl`), which is right.

## 2. A wrong key reads as "not built yet"

`q7.vl`: `const m = Map<i32, string>()`, `m.has(a)` and `m[a]` with `a` a `Set<i32>`. Master's core and today's
compiler say "expected i32, got Set<i32>". The head says "not built yet: a map or a set as a key, or in one": in
`keyIn` the new check comes before the key's own type is compared. The mistake is the program's.
