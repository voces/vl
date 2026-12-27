# PR #14100 at c68b3815, and its combining on claude/batch-1225u at cb37aa72: two faults first
Reviewer: Opus 5.6. Read: the two repairs (f831504a, 96dc3de9), c68b3815, the merge, and the combined `calls.vl:run`, `stmts.vl:cellBody`, `stmts.vl:giveNow`. Ran: 330 random programs that hand a call's new record with a function in it to a wider, nullable or union place, and 190 that return constants of literal unions beside one another (tools/late-reviews/14100/wp.py), against today's compiler and master's core (30b2b219). Programs named below are in that folder.

## Faults: valid programs that master's core runs and today's compiler too, refused on the PR's own build and on the batch
1. **A new record holding an empty list, read out of a list and returned, into a written list, map or field.** p4.vl:

       type W = { v: f64[] }
       function mk() { const l = [{ v: [] }]
         return l[0] }
       const h: W[] = [mk()]
       h[0].v = [0.5]          // "held here may be the {v: nothing[]} that line 4 puts in one"
       print(h[0].v.length)    // 1

   Without the write (p5.vl) and with a map (u6.vl) it is an internal error, "rule 2 ... read v". Also as a field (q6.vl), an argument `take([mk()])` (u5.vl), a name in between (v2.vl), and a list in a list handed to a field `f64[]` (v4.vl: "not built yet: a list that nothing was put in, at another type"). Straight into `const x: W = mk()` it runs, and so does `return { v: [] }` without the list. What seems to differ from master: `l[0]` now carries a `Made` (`lists.vl:madeElement`), but the type of the outer place does not reach the call inside `[...]` or `{ w: ... }`. That cause is read, not proven.
2. **An unused function above makes a valid program refused.** z1.vl runs; z2.vl is the same with `function open(x) { return x }` in front and says "not built yet: a variable that holds one of several functions". The program is `mk(3) ?? { f: (n: i32) => { hits += n ... }, v: [1] }`, with `mk` returning null or such a record. Master runs both. Any unused function does it, a `const` doesn't, and without the field `v` it runs: something is chosen by the order or number of the functions.

## The combining
`openSets` before `besideNull`, `exact` of a new record, and `exactly` with `takesConstant` read right. No program, random or by hand, answered differently on the batch than on the PR alone.

## Older, on master too, for later
- **Wrong at run time:** w4.vl stops with `unreachable` at `x.f(4)`; today's prints 12. A record with a function that captures a parameter, read out of a list, returned, and handed to a union of two record types.
- a74.vl: `x.v = 4` after `if x is W { print(x.v) ...` says "no field 'v' on null" where `x: W | null` was assigned twice from `mk()`.
- `const p: N = 3; const q = 3; if i == 0 { (w ?? p) } else { (w ?? q) }` gives `i32`; today's keeps `N` (b52, b23 from wp.py).

# The repair, 43aae8ad on batch 71e5ffae: one fault left
Read `git diff 71e5ffae 43aae8ad`; ran the author's build. Both faults above are gone (p4, p5, q6, u5, u6, v2, v4, z1, z2 as on master). 760 new random programs (wq.py: new values that meet in `??`, `if`, `[..][k]`, and land one level inside a literal, with unused functions on top) and 80 more of wp.py: no wrong output, and the field's value before and after a write is what the program says every time. Many programs run that master refuses.

Two of the 760 (wq320, wq432) run on master and are refused, already on cb37aa72, so the repair didn't bring it. Smallest, i8.vl:

    type W = { f: (i32) => i32 }
    function mn() { const l = [{ f: (n: i32) => n + 1 }]
      return l[0] }
    function wr(): W { return { f: (n: i32) => n + 7 } }
    const c = [5].length > 3
    const h: W[] = [if c { mn() } else { wr() }]   // "not built yet: a value with more fields than its place says"
    print(h[0].f(4))                               // master and today's: 11

Also as an argument (i6). It runs as `const h: W = if ...`, as a field `{ w: if ... }` (i4), and where `mn` returns the record without a list (g1 in the review).
