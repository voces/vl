# Second review of #13983 (C147), 2026-12-24, head c4d95b1c
Verdict: sound with notes; the reviewer advises against landing until finding 1 is fixed. The trap's fix is right: 1,800 generic programs, no trap and no wrong output.

1. **Ordinary generic functions stop compiling (blocks).** No copy is needed:
```vl
type Cached<T> = { value: T, hits: i32 }
type Missing = { reason: string }
function label<T>(e: Cached<T> | Missing): string {
  if e is { value: string } { return "text" }
  if e is Missing { return e.reason }
  return "value used \{e.hits} times"
}
const a: Cached<string> | Missing = { value: "x", hits: 1 }
const b: Cached<i32> | Missing = { value: 5, hits: 2 }
print(label(a))
print(label(b))
```
master: `text`, `value used 2 times`. head: "no field 'hits' on Missing (in the call of 'label')".
Cause: the template's check keeps `Cached<T>`, since its field is open; the re-check at `T = string` sees closed types and takes the member out. D21133 is the same disagreement seen at emit. After `if s is { v: i32 } { return "int" }` with `G<T> = { v: T, a: i32 }`, also refused now: `if s is { v: T } { s.a }`; the same as `match` arms; `if s is { a: i32 } { s.v }`; `if s is H { return }` then `s.a`, `show(s)` with `show<T>(g: G<T>)`, or a closure that tests `H`; `const t = s` then the same; `[s]` then a test of `r[0]`; `for s in [xs]` with `continue`.
**A trial of about 25 lines brought all of them and D21133 back** with no wrong output, no trap and the gains kept (3,087 case files and the random sets the same): when the template leaves a member in because its field is open, record that against the test node; the instance's re-check then leaves the same member in. In `collectElseNarrowsRaw`, bracket `elseRemainderTy(cur, tIdx)` with `recTestEnter(condIx, elabCapLive())` and `recTestLeave(...)`; in `recTestTakes`, push `objNameSetOfRow(mt)` on the "open" `return false`, and end with `return !i32ListHas(recTestHeld, objNameSetOfRow(mt))`; enter and leave load and store a map from node to those names, written by a template and read by an instance. Its weakness: two members with the same field names count as one, so key by the member's place instead.
2. **Without type parameters, more stops running than the PR says.** Ordinary: `if s is { kind: "c" } { return "c" }  const f = () => name(s)  return f()` with `name(s: C | Q)`, also `[1, 2].map((i) => name(s))`: "cannot yet lower this statement (capture binding)". Master refuses it after `is C` too. Others at emit: `[s].map((o) => o.kind)[0]` (str to atom), an un-annotated parameter tested inside `&&` (is guard). At check, following from the narrowing: writing a `C` where the rest is `Q`, comparing `s.kind == "c"`, `match s.kind`.
   1,200 random closed unions, heavy on repeated tests and closures: 791 same, 202 to a check error, 61 to an emit error (35 capture binding, 17 array ref, 4 object layout, 4 is guard, 1 internal), 24 refused before and right now, none with another output.
Page: the invariant in union-arms/README.md ("passes whole only where the test spells that type") is false at an instance today.
