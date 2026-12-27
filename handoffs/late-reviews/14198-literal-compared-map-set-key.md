# PR 14198: what begins with a read shown to be a literal; a map's `set` at a written key

Read at 95c25b9f (head 157abfc9 adds a line to right.txt only) on claude/batch-1226zd (20c75084) by the second
reviewer, Fable 5.2, 2026-12-26 20:35Z.

**Verdict: NOT YET, for one finding in words. No wrong answer, no accepted mistake found.**

Programs: tools/late-reviews/14198/ (39 files).

## Finding: a store through another name of the map now reads as a type error

Smallest (w2.vl; w1, w3, w4 are the same with `is`, parameters and a union):

```
const m: Map<string, i32> = Map()
m["k"] = 1
const m2 = m
if m["k"] != null {
  m2["k"] = 5
  print(m["k"] + 1)
}
```

Today's compiler prints 6. The base refuses by name: "not built yet: what a test showed of a part, past this code".
The head says: "operator '+' is not defined for i32 | null and i32 — `m["k"]` may be `null` again here: a call or a
write since the test may have changed it." A store of an `i32` cannot make the entry null, so the sentence is not
true of this program, and a program that today's compiler runs is refused without "not built yet".
In the repo this is soundness/narrowed-write-join-keeps-numeric-members.vl (`aliasMap`, line 65), the one program
of 16,557 whose refusal changed its words this way. The change is on `m[k] = v`, not only on `set`: `exprs.vl`
no longer calls `storedAt` for a keyed store, and `storedKey`'s bump carries a reach, so `lapsedAt` no longer names it.

## What held

- **`beginsAs` against writes (l1 to l8, c1, c2):** the new variable written in a `for`, a `while` whose test is the
  fact, a `match` arm, an `if`, a labelled `continue`; by a lambda called at once, kept in a list and called after
  the function returned, kept in a map and called by another function, a record's field; by a nested function
  declared after its call; a swap of two such variables in a lambda; at module level after `while n != 0 { … }`.
  Every answer is today's (base refuses these with "expected 0").
- **Storage (s1 to s4, k1, k3):** `i64 == 0`, `i32 | null`, `i32 | string`, `f64 == 0` and `== 0.0`, `0 | f64`,
  `boolean == true`, strings, `i32 | boolean | null`, record fields, list elements, map entries; each into a `let`
  that is then written with another value of the type, a list that is pushed to, a record whose field is written, and
  a lambda or nested function that reads it after the variable was written again (`v = null` after `() => v`).
  No trap, no invalid module; answers are today's or, where today's refuses the arithmetic on the union, by hand.
- **Calls (g1 to g6, k2, k4, k5):** type parameters, parameters with no type, `self` with no type, rest parameters,
  recursion through an untyped parameter, an open result, lists of lists, spreads, `for x in [n, n]`, sets and
  maps. A place that asks for the literal still gets it (`const z: 0 | 1 = n`, `(0 | 1)[]`, `{ v: 0 | 1 }`, `lit(n)`,
  `const a = n; lit(a)`). `sign(x)` with `return n` under `n == 0` into `0 | 1 | 2` is refused on the base too.
- **Map `set` (m1 to m5, n1 to n4):** the same key through another map, a parameter key, `"\u{61}"`, a `const` key,
  `"a" + ""`, `0x1`, `-0`, `0.50`, `5e-1`, `1` for `1.0`, `i64` keys; a `set` whose value expression writes the tested
  key itself or calls a function that does; `set` in a `for` and a `while` above the read; maps in record fields and
  in maps; `set` of null; `delete` after `set`. Every answer is today's.
- **Repo:** 16,557 programs: 16,554 the same, soundness/map-set-ends-value-narrowing.vl now runs and prints its
  three lines, soundness/alias-write-shape-keeps-narrowing.vl gets past `putB()` to an older refusal, and the one above.
  Folders and `_aux` cases: 383 of 384 the same, one by a path. Kept builds: 11 runs (77 steps) cached as fresh.
- Stated gaps that I met and did not count: `let a = if c { n } else { n }` keeps the literal; `n == 1 || n == 2`
  shows nothing (base too).

## Second round: head a59b2bc6 (21:13Z). **OK to merge.**

The repair is two files (`nulls.vl:storedKey` ends the key with no type said, `maps.vl:writeEntry` calls it so).
On a build of it: w1 to w4 are refused by name again ("not built yet: what a test showed of a part, past this code"),
the other 35 programs answer as on the first head. Repo: 16,555 of 16,557 as the base; map-set-ends-value-narrowing.vl
runs, alias-write-shape-keeps-narrowing.vl gets past `putB()` to its older refusal, and
narrowed-write-join-keeps-numeric-members.vl has the base's words back. Folders and kept builds were run on the first
head only; the repair touches neither.
