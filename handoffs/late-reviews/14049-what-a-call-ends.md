# #14049 (a write to a field starts a fact, a call ends only what its function writes) at 4e1fac14

Reviewer on Fable 5.2. Base master b71df4d0. Programs and edits: tools/late-reviews/14049/.

**Not yet: a build that takes the one before keeps a caller whose callee began to write.**

## 1. After an edit of the callee alone, the kept caller still trusts its test (accepted mistake)

```vl
// a
export type P = { x: i32 | null }
export let p: P = { x: 1 }
export function f(v: P): i32 { return 1 }        // edit: { v.x = null; return 1 }
// b
export function g(v: P): i32 { return f(v) }
// c
function h(q: P): i32 {
  if q.x != null {
    const k = g(q)
    return q.x + k
  }
  return 0
}
print(h(p))
```

`pair.vl` (CORE-4b's tool without its lines on shared variables; copy to tools/zz/, build, `vl run pair.wasm --
pairs/q1`) compiles a1 b1 c1, then a2 b2 c2 with the first run kept, then a2 b2 c2 from nothing:

```
ONE
TAKEN walked a:
FRESH @46 operator '+' is not defined for i32 | null and i32
other bytes
```

Only `a` is walked again, so `h` keeps reading `q.x` as an `i32` after a call that nulls it. The same in every
form I tried, 12 of 12 (`pairs/q1` to `q12`): the write is in a helper of `f` (`q3`), `c` calls `f` itself
(`q5`), `g` has no types (`q6`), `f` writes the module's `p.x` (`q7`) or puts a new record under `p` (`q8`,
`q12`), the edit is in `b` (`q10`). The other way round (the callee stops writing: `q2`, `q4`, `q9`, `q11`) the
kept build still refuses a program that a fresh build runs.

## What held (no reuse)
- 47 programs where the callee nulls a module variable, a field of its argument, a field of a global, or
  puts another record under a name (`d1` to `d47`): declared below its caller, two and three calls deep,
  rings of two and three with and without written result types, declared operators (`+`, `[]`, `<`, `+=`,
  in a loop), a method, a type parameter, a function and a lambda inside the callee, a lambda handed on
  inside it, a function value, a variable of two functions, `map`, a function parameter with and without a
  type, an argument that is the same object under another name, `a.w = wipeRet(a)`, `h.in.w = rebind(h)`,
  a string hole, an index, `&&`, `??`. All refused. Getters that write are refused as getters.
- A field write as a fact: ended by a write through another parameter, another name, another list element,
  a global, a lambda, a loop's later round, a callback (`d34` to `d42`); kept when nothing writes (`d39`).
- All 14,406 single-file repo programs against master: none lost, 9 newly right, 3 refused with other words.

Not this PR's: `xs[0] = x`, `const s = xs[0]`, `s + "!"` with `xs: (string | null)[]` is refused with a
type error on master too (generics/hole-param-written-into-nullable-place.vl, `v1`, `v2`); today's runs it.

Not tested yet: the same edits through a cache folder (batch 8 has #14027), more than three modules.
