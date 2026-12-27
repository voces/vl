# #14212 Core: a cast never copies, and a write leaves a tested value the member that it is (CORE-4c, part 15)

Second review, 2026-12-26 23:38Z, Fable 5.2. Code read and built at ff6ce8e1e5 (batch 39 merged in); 8e1cedcd02 adds only lines of scripts/both-cores/known.txt and right.txt, which I read. Base: 1896ecf204, the same tree as master 37a0926a.

**Verdict: OK to merge. Nothing found that this PR brings.** One older wrong answer in its neighbourhood is below; it is the same on the base.

## What I ran

All programs are in tools/late-reviews/14212/. 308 of them were first run on the earlier head c04ee726 and answer the same on the final code.

- **Writes while a cast or a tested list is read** (writes/, more/, order/, 119 programs): the write through a callee, a closure, a function value in a record or a parameter, a method on `self`, another name, a map that holds the list, an inner list of a list of lists, a later turn after `continue`, a nested loop, recursion; the read through a loop, `map`, `filter`, `some`, an index, `slice`, `concat`, a spread, a `Set`, a `Map`. Each is refused, by name ("not built yet: what a test showed of a part, past this code") or with the copy to write, or runs and is right, or traps at a cast that runs again. None prints a value of the wrong type.
- **What stays known after a write** (`nulls.vl:standing`; kept/, 126 programs; json/, 7): a list of records tested `is B[]` or cast, then given to `filter`, `slice`, `concat`, `map`, a spread, `reversed`, `sorted`, and a field written through six routes: every later read of the field as `i32` is refused. Through a field, an element, a map entry, a parameter of several types: which member the value is stays known (`.length` of a list that was written, `u[1] + 1` of an `i32[] | string[]`), what the test showed of the elements does not.
- **`match` on one type** (`matches.vl:hasPatterns`; match/, match2/, 60 programs): every program that today's compiler runs still runs with the same answer. The ones now refused (`match` on a float, a function, a record or a list with no union inside, a 64-bit pattern on `i32`) are refused by today's compiler in the same words.
- **Every repo program**, head against base: 16,541 of 16,557 the same. I read the 16 others. Five now run and print what today's compiler prints. Five are the three test programs this PR rewrites (my copy has the old text) and two `error-` cases: a cast kept at the cast's type is refused with the copy to write, as E8.6a says. known/D20908 is refused as its `@want` line asks. Four only change words. unions/error-deep-is-json-closure-after-write.vl now runs and prints 3, which is right: the closure reads `r.length` and the write is a `push` to the same list; known.txt names it.
- **Folders and `_aux` programs**: 383 of 384 the same, the other is the path of my std folder.
- **Kept builds**, cached against fresh for check, run, plain and `-O` bytes: kept-e2 (a library's function that leaves the cast list alone, then writes it, then not; a cast of a call's result), 8 steps; z1, 8; z3, 14; sc68/k1, 9. All the same, and kept-e2 is refused or traps at the steps where the library writes.
- The copies the messages offer compile and run: `[...(ws as! K[])]`, `wide.map((n) => n as f64)`.

## Older, same on the base: an argument that writes between the test and the read

```vl
type K = 1 | 2
const wide: i32[] = [1, 2, 1]
function idx(): i32 { wide[1] = 9; return 0 }
if wide is K[] {
  const c = wide.slice(idx())
  const k: K = c[1]
  print(k) // prints 9
}
```

The same with `(wide as! K[]).slice(idx())` and with `[...wide, one()]` where `one()` writes: the receiver is typed when it is read, the argument runs after that, and the copy is made last. An index is caught (`(ws as! K[])[idx()]` is a type error). Programs: tools/late-reviews/older-faults-1226/argument-writes-tested-list/ o1 to o3. Today's compiler refuses all three.

## Not checked

`isBuiltHere` (a cast of what the function built itself) beyond that six programs of mine that reach it are refused by name.

# Third part (head 98298a0f on master bee98e0a, batch 43)

Second review, 2026-12-27, Fable 5.2. Head built as the new core; base is batch 43's build. Programs: tools/late-reviews/14212/part3/.

## Finding 1 (blocks): `w is T` answers false for the very function, where `w` is a union of two function types and `T` comes from a function that is not a typed variable

```vl
type F = (i32) => i32
type G = (string) => i32
function inc(n: i32): i32 { return n + 1 }
function len(t: string): i32 { return t.length }
const fi: F = inc
const fs: G = len
function is2<T>(_t: T, w: F | G): boolean { return w is T }
print(is2(inc, fi))
```

Head prints `false`. Today's compiler prints `true`, and the base refuses with "not built yet: a test between two function types", so this is a new wrong answer. `T` is `inc`'s type and `w` holds `inc`.

- Wrong the same way (function-test-wrong/): `is2(inc, inc)` (g2), `is2((n: i32) => n, fi)` (g4), `is2(len, fs)` (g5), `const k = inc` then `is2(k, fi)` (g7). In g8 the same program prints `false true` for `is2(inc, fi)` and `is2(fi, fi)`.
- Right: `is2(fi, fi)`, `is2(fi, inc)` (g3), and every form where `w` is the one type `F` (g9: `one(inc, fi)`, `one(inc, inc)`, `one(len, inc)` print `true true false`).
- So it takes both: `w`'s type a union of function types, and `T` bound from a function's own type (a declaration, a lambda, or an untyped `const` of one) instead of the written `F`.

## Finding 2 (blocks by the part's own rule): a function of both types that reaches the `G` place through a place of its own wider type is not counted, so the test answers false

```vl
type F = (i32) => i32
type G = (string) => i32
type W = (i32 | string) => i32
function wide(x: i32 | string): i32 { return 7 }
function mkw(): W { return wide }
const w = mkw()
print(w is F)
print(w is G)
const g: G = w
print(g is F)
```

Head prints `true true false`: the same function is an `F`, then is not one once it stands in a `G` place. docs/architecture/core/functions.md says such a test is refused "where the two types say that no function is of both and the program has one that is", and the direct routes are refused by name (function-routes/ h1 to h10, h12 to h14, h16, h17, h19, h21, h23 to h25: a `const g: G = wide`, a list, a record field, a result typed `G`, a generic identity, a map, a passing function, another module). The base refuses all of these.

Routes that slip through and answer `false` (function-routes/, with `function one(w: G): boolean { return w is F }`):
- i1, i2: `function mkw(): W { return (x: i32 | string) => 5 }`, then `const g: G = mkw()` and `one(g)`; also with a captured variable (h15).
- i3, i4: `function mkw(): W { return wide }`, then `one(mkw())`.
- i5: `const ws: W[] = [wide]`, then `const g: G = ws[0]`.
- i6: a record field of type `W`, `one(r.w)`.
- i12: the same into `u: G | i32`.
- A parameter of type `W` passed on is refused (i7, i8), so the missed case is a value read out of a `W` place that is a call's result, an element or a field.

Today's compiler prints `false` for all of these, and for `w is F` on a `W` too, so the answer matches today's. It is wrong by this part's rule, under which `w is F` is `true`.

## The rest of the third part at 98298a0f: nothing else found (01:17Z)

- **T9.9, a generic function given a union of lists, maps or sets** (generic-union-calls/ 45, generic-union-calls-2/ 28): arguments are made once and in order (a log of calls, an assignment as an argument, a lambda that counts), two unions in one call, three members, nine pairs, a result of `T`, `T[]`, `T | null`, a lambda of `T`, `v is T` inside, writes into the list, recursion, generic calling generic, a union in a field, an element, a nullable union, maps and sets, a fact kept or ended by a later argument, short circuits. 49 run and equal today's compiler where it runs them, and are right by hand where it refuses (j2, j3, j19, j27, j28, a13, a14, a21, a22). The rest are refusals in plain words (`add(q, "s")` on a list that may hold numbers, the same type parameter from two unions, members that storage doesn't tell apart).
- **Copies of a tested list** (copies/ 20 and the three older programs): `slice`, a spread, `concat`, `push(...xs, ...f())` whose arguments write the list are all refused now; none prints 9.
- **Empty lists, list and map tests, byte lists** (functions-empty-bytes/ c1 to c12, d1, d2): equal today's or right by hand. `em is Map<string, K>` on a `Map<string, string>` is still refused with "can never match" where N2.2b's list case now answers false (same on the base).
- **Function tests besides the two findings** (b1 to b20, f1 to f8): right.
- `-O` gives the same answers on all 107 of these programs.
- **Repo:** 16,546 of 16,557 as on the base. The 11 that changed print their wanted lines, but for the two that known.txt lists as now running (generics/error-union-of-lists-split-past-eight-combinations.vl, generics/shape-infer-name-test-refused.vl). `_aux` programs and folders: 383 of 384 the same, the other differs in a path.
- **Kept builds:** kept-u1/ (generic functions in one module, the union's maker in another, nine edits that change the function, add a member, swap the members): cached as fresh with bytes and `-O`. Older scenarios e2, z1, z3, k1 (39 steps): cached as fresh.

## Third part, repaired head ad6b9b80 (f7d4c2fa on master d10b1e7c): OK to merge

Read: the change since 98298a0f (`tests.vl:tellsFunctions`, `looks.vl:functionsAt`, one condition in `values.vl:deliveredNow`) and the merge of master.

- Finding 1 (a type parameter that is one function): g1, g2, g4 to g9 are refused by name ("not built yet: a test between two function types"); g3, where the value is that very function, still answers true.
- Finding 2 (a function reaching a `G` place out of a `W` place): i1 to i9, i12 and h15 are refused by name.
- New routes, tools/late-reviews/14212/part3/repair-routes/: through two wider types in a row (call results, lists), a field of a field, a map entry, a union narrowed by `!(u is i32)`, a generic `id`, an untyped list of the call's result, `??`, a `let` read by another function, a function handed as `() => W`, and the same three across a module boundary (m1 to m3): all refused by name. Where only functions of `G` come to the place (k11, k12, m4, m5) the answer is still given and is today's.
- The 107 earlier programs of this part: two more are refused by name (b8, b19), none answers differently.
- Repo, new core: 16,552 of 16,557 as on 98298a0f; four of the five use the std names that #14229 removed (my flat copy predates it), the fifth is master's gain. Folders and `_aux` programs 384 of 384 the same.
- Kept builds: kept-u1 (9 steps), z1 (8), z3 (14) cached as fresh.

Nothing found. The refusal is wide (any test between function types once a function of a wider type reaches the place), which the rule for this chapter allows.
