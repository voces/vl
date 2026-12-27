# #14043 (CORE-4c, unions, `is` and `match` in the new core) at e57fc8a0: not yet, one fault

Reviewer on Fable 5.2. Base master with batch 5. Programs: `tools/late-reviews/14043/`
(run as `STD=<tree>/std CWB=<wasm> tools/late-reviews/batch-6/rb.sh N|T file`).

## Fault: a test of a record in a field, undone by a write to that record's own field, is accepted and stops at run time

```vl
type W = { v: i32 | string, n: i32 }
type N = { v: i32, n: i32 }
type H = { in: W }
const g: W = { v: 1, n: 2 }
function f(h: H): i32 {
  if h.in is N {
    h.in.v = "s"
    return h.in.v + 1
  }
  return 0
}
print(f({ in: g }))
```

The core builds it and the run ends in "wasm trap: cast failure" (`a14.vl`). Today's compiler refuses the
write (`h.in.v`: expected i32, got "s"). The same when the write goes through another name for the
record (`const w = h.in` before the test, then `w.v = "s"`, `a36`; a parameter `w: W`, `a33`), one level
deeper (`x.h.in`, `a34`), and with only a `print(h.in.v)` after the write (`a31`). Refused as it should
be: the same test on a parameter or a shared `let` (`a1` to `a6`, `a10` to `a12`, `a24`), `h.in` replaced
whole (`a13`), and under a list element (`hs[0].in`, `a35`). So `looksIn` ends the fact of `w is N` at a write
to `.v`, but not the fact of `h.in is N`.

## Held

- **28 programs that undo what a test found** (`a1` to `a28`): by a call, a write, a write through another
  name, in a loop's second turn, in a lambda, in a `match` arm, after an early return, in the condition, for
  records, lists (`xs is i32[]` then a push, a write through another name, a call), list and map elements and
  a field's own test (`w.v is i32`). All refused but the one above.
- **Functions in unions** (`f1` to `f3`, `f7`): `i32 | F` told apart by `is` and by `match` with `_`, in a list
  of five kinds of value, `F | null`; as today's. Refused by name: a field of `F | i32` written later, a
  test between two function types, a result that is one of two functions or a number (`f4` to `f6`).
- **Patterns after `null`** (`f9`, `f14`): `null`, `P{x}`, `Q{y}` and a `match` inside a `null` arm, as today's.
- **All 14,406 single-file repo programs against master's core**: 3,281 newly run. Every one that
  differs from its expected lines or runs where an error is expected is a row of `known.txt`: the PR adds 57
  rows (29 accepted, 27 wrong, 1 no end). 24 of the 27 name a ruling (T6.1 empty lists, N2.2, T10.2, JSON);
  **three are wrong numbers the PR knows of** (numerics/radix-literal-join-*, a radix constant in a choice
  inside another under a cast: -1 for 4294967295). One program that ran no longer builds, by name:
  generics/phantom-alias-param-binds-at-check ("a print of this type").

## Notes

- `match v { null => 0, 1 | 2 => 10, "a" => 20, i32 => v, string => v.length }` over `i32 | string | null`
  runs and is right (4330, `f12`); today's refuses literal patterns over a value union. Not in known.txt.
- Valid by today's and refused with a type error, not by name: nothing found. Today's also refuses
  `const n: N = w` after `w is N`; the core's words there are "expected N, got {n: i32, v: i32}", and for a
  list "expected i32[], got i32[]" (`a7`, `a18`).

# Second read, as it is in batch 8 (#14053 at 5a4dfed2, which holds e0330cd0)

Reviewer on Fable 5.2. The head doesn't build alone here (memory), so this is the batch's compiler. Programs:
tools/late-reviews/14043/second/ (`c1` to `c25`, `e1` to `e27`, `rj.sh`).

**Not yet: a record that a test found to be an `N` goes to an `N` place and stays a `W` under its other name.**

The first fault is fixed: `a14`, `a30`, `a33`, `a34`, `a36` are refused, `a31` prints "s" and 0, and 25 more
programs that write to the record after the test (through a global, an alias, a list element, the holder
under a second name, a callee, a lambda, a loop, `match`, `&&`) are all refused (`c1` to `c25`).

## 1. The found record is handed on as an `N` (accepted, then "cast failure")

```vl
type N = { v: i32 }
type W = { v: i32 | string }
function f(u: N | W, w: W): i32 {
  if u is N {
    const k: N = u
    w.v = "s"
    return k.v + 1
  }
  return 0
}
const w: W = { v: 1 }
print(f(w, w))
```

New core: builds, and the run ends in `wasm trap: cast failure` (`e23`). Today's refuses: "'u' is narrowed by
`is` only for reading its fields; it is still declared N | W and a later write may…". The same when `u` goes
to a parameter of type `N` (`e24`) or into an `N[]` with `ns.push(u)` (`e17`). In a record's field it is
refused (`e25`: "a {v: i32} held here may be the {v: string | i32}…"), and with a parameter declared `W`
instead of `N | W` all of these are refused (`c12`, `c13`, `c19` to `c21`). known.txt lists
soundness/is-across-layouts-hole-push-reject.vl as right by N2.2 ("a record that a test finds to be of a type
goes where that type does"); this is where that ends.

## 2. The same test answers differently when its result is returned

```vl
type N = { v: i32 }
type W = { v: i32 | string }
const w: W = { v: 1 }
function asN(u: N | W): N | null { if u is N { return u }
  return null }
const k = asN(w)
print(k == null)
```

prints `true` (`e21`, with a later `w.v = "s"` in the file), while `function rd(u: N | W): i32 { if u is N {
return u.v + 1 } return 0 }` gives 2 for the same `w` (`e16`). Today's refuses `asN`. Either answer may be
meant, but not both.

## What held
- Writes through the narrowed name: `if u is W { u.v = "s" }` with `u: N | W`, the same with `null`, in
  `match`, after `!(u is W)`, in a list's elements, two levels deep, through a typed copy or a callee: all
  refused (`e1` to `e14`, `e19`); `u.v = 7` and a write after `if u is N { return }` run and are right.

## Third read (11:20Z, fb14c7f8, and the batch at e6f5ba55): what I sent is refused; the same fault is open one step further. Not OK yet.

Built: #14043 alone at b943cbc8 and at fb14c7f8, batch 8 at e6f5ba55. Programs in tools/late-reviews/14043/third/ (f1 to f39, g1 to g6, h1 to h15), each run on the new core and on today's.

**Fixed:** e17, e21, e23, e24, e25 are refused by name of the types; w1 to w3 and second/a16-style lists print today's answers. Of 31 new ways to hand a tested `N | W` on (list, record field, map entry, `match`, value `if`, generic call, method, function value, `let` written later, untyped callee that loops, captures, stores, copies or returns it), all are refused. Going back to `N | W` (h1 to h3, h9) answers "W" after the write, as today's.

**Still open (blocks): a record seen through a type that doesn't name the written field.** No handing on is needed:
```
type A = { a: i32 }
type N = { a: i32, v: i32 }
type W = { a: i32, v: i32 | string }
const w: W = { a: 1, v: 1 }
const u: A | N = w
if u is N {
  w.v = "s"
  print(u.v + 1)
}
```
(third/h14.vl) is accepted and stops with "wasm trap: cast failure"; today's prints nothing (`u is N` is false there). Master's core refuses it as not built, so it comes with #14043. `agrees` lets `A` pass because `A` has no `v` ("what `a` doesn't name is asked of the whole program"), and nothing asks the program: the write `w.v = "s"` neither ends the fact on `u` nor is refused. Twelve programs stop the same way on fb14c7f8 and on the batch:
- the write in the tested block (f35), in a called function (f36), in a `match` arm (h12), on a field's value `h.in is N` (h13), on a list's element (h10), through a copy `const j = u` (h11);
- handed on as an `N`: `const k: N = u` (f1, f38), `ns.push(u)` (f33), returned as `N | null` (f34);
- to an untyped callee that writes first (h4), or after a write in the caller (h5).

Also, not a fault by itself but it is where this starts: with `u: A | N` holding a `W` whose `v` is 1, `u is N` is true on the new core (f32 prints `2 0`, f39 prints 2) and false on today's (`0 0`, 0). If that difference is meant, it needs its row; if a `W` is never an `N` through a type that can't see `v`, the fault above goes with it.

**Repo run:** done on the batch's head, which holds this repair beside the batch's other pull requests; see batch-8.md.

## Fourth read (11:50Z, 7a78bd6b = batch 8's head): the twelve are refused; the same fault is open where the tested name has no written type. Not OK yet.

Built 7a78bd6b. Programs: tools/late-reviews/14043/fourth/ (k1 to k36), sequences in fourth/scn/ (m1 to m4).

**Fixed:** all twelve programs of the third read are refused at the write, with the line that puts the wider record there. So are 19 new ones: the hidden field one record, list or map further down (k1 to k6), `null` in place of `string` (k7), a writer that takes the record as a `W`, untyped, through `{ v: i32 | string }`, through a list, a field, a loop variable, a lambda, a record of more fields (k8 to k15), a `W` that comes out of an `A[]`, a map or a `for` (k18, k22, k33), the write before the test or after the function returned (k23, k24). A program where no `W` reaches an `A` place still runs (k25, k27, k28).
Across modules and the cache folder (m1 to m4: the test in one module, the write in another, each coming and going, the writer handed in as a function): every step equals a fresh build, and the refusal names the import.

**Still open (blocks): the tested name is a `const` without a written type, an untyped or generic parameter, or a call's result.**
```
type A = { a: i32 }
type N = { a: i32, v: i32 }
type W = { a: i32, v: i32 | string }
const w: W = { a: 1, v: 1 }
const a: A = w
const u = a
if u is N {
  w.v = "s"
  print(u.v + 1)
}
```
(fourth/k31.vl) stops with "wasm trap: cast failure". With `if a is N` in place of `u` the new core says "`is` check type 'N' can never match a value of type A" (k32), so the two names of one type are treated differently, and the test on `u` logs nothing for the write to answer to. The same through `const u = mk()` with `mk(): A` (k29, k21), `const u = id(a)` (k34), `function f(u) { if u is N { … } }` called with `a` (k30, k16) and `function f<T>(u: T)` (k17). Today's refuses all of these at the test ("`is N` over A: N is within no arm of A"). They trapped before this repair too; master's core says not built.
