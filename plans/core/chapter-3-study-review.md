# Review of chapter 3's plan (lists, records, maps, sets)

From the design study, 2026-12-24. Pages: `chapter-3-containers.md`, `briefs/CORE-3-containers.md`. Programs and changes: `tools/c118/review/`.

## Verdict

**The plan can be built.** Four things should change first:

1. Chapter 1's `join` gives the wrong type for a record that comes out of a slot. A two-line fix (section 1).
2. A function's stored code depends on more than its IR and the types it names (section 2).
3. Part C can't end with "the 8 lost tests" (section 3).
4. Expect about 7,000 lines, not 6,250 (section 4).

## 1. The three wrong programs: the cause, now proved

Your explanation is half right. The union is made, but not because the list literal ignores the merging rule. Step 19 merges two literals well. **It doesn't merge a record read out of a slot,** because its join skips "some K" members.

I changed those lines in a copy (`trial-join.diff`). All three programs are then refused at the right line. It is not only about wrong programs: this valid one prints 0 in step 19, and 0.5 with the change.
```vl
const s = [{ x: 1 }]
const v = [s[0], { x: 2.5 }]
print(s[0].x / 2)
```
Of 2,600 repo tests that use records and lists, 6 change: the three, two of the other five lost tests now pass, and one gets lost (`generics/holder-of-pinned-param-read-in-lambda`, where my change also merges a named type).

**Chapter 1 has the same gap.** The plan says its `join` decides, but:

| Joined | Today's `compiler/core/` | Should be (T4.10) |
|---|---|---|
| `{x: i32}` with `{x: f64}` | `{x: f64}` | `{x: f64}` |
| the same, the first read from a list | `{x: i32 \| f64}` | `{x: f64}` |

`adopts` in `joins.vl` looks at the slot's own node where `meets` looks through it. Using `armNode` in both is two lines (`chapter-1-adopts.diff`). Random pairs of record types, one or both read from a slot (`slot-join.vl`): **2,644 of 20,000 gave another type than the plain pair, 4 with the fix.** Those four only keep a literal beside its own base (`i32 | 0`). Chapter 1's 90 tests pass. Land it before part A.

**For part D:** a literal's type entry may only be raised from the module that owns it. If `b` could raise a list literal of `a`, `a`'s types would depend on its importer (M7.1).

## 2. Several modules fill one record type

**Which edit leaves stale code?** Part 3 says code is good while its IR, the storage of the types it names and the delete flag are equal. Three more things reach it:

| Also needed | Edit that shows it |
|---|---|
| The final signature of each function called, once C117's plan can turn a record parameter into several | a callee starts to hand its record on, so it goes whole again. The caller's IR and types are the same |
| Whether lists of a type are flat (C117, 3b) | another module reads such an element whole |
| The order its top-level statements run in, if that is decided after the walk (chapter 5) | see `chapter-5-start-order.md`, part 4 item 5 |

"Storage of a type" can stay one level deep only while code refers to heap types and to `K.n` **by name**. If indexes are written into the bytes, it has to be deep. Please say which.

**"Several layouts are rare" is not shown by the repo's tests.** Today's compiler refuses `ks.push(w)`, so no test that must run can do it directly. Once it is allowed, people will use it. The common path should still cost nothing, but **add one speed row:** a loop over a list with two layouts, reading one field. Then the cost of calling `K.n` is known at Stop 1.

**`brokenBy` "once over all logs, then per module"** is right only if the first pass is a shortcut: no fault over all logs means none anywhere. It must never report by itself, or an unrelated module refuses a program. One sentence on the page settles it.

**Land before part C:** the change to `putInto` from my review of narrowing (`tools/c112/review/rule3-narrower.diff`). It decides how many valid programs `brokenBy` refuses, and you count that here.

## 3. Order

**C as the third part is right.** It holds the most risk, and it needs only A and B. But its goal has to change. Of the 8 lost tests:

| Need | Tests |
|---|---|
| A to C | `structs/width-param-declared-return-instance` |
| D (types from use, spread) | 5: the two `record-list-const-*-reject`, `-call-spread-*`, `-const-spread-into-*`, `held-list-call-*` |
| a union as a value, so chapter 4 | `arrays/anon-record-row-keyed-by-its-type` (`[a, b]` of two list types), `types/error-record-join-nested-value` (a field `i32 \| string`) |

So C should end with its own two-module random programs, and D with the five. The brief's "done when" 1 has to name the last two as chapter 4's, or as refused with "not built yet".

## 4. The bill

The sums are right. The expectation isn't: 6,250 is the middle between 1.5 and 2.6 times the throwaway's text, but the only chapter built so far came out at **2.6**. With 2.6 for the measured rows and the middle of the guesses it is 5,330 + 2,050 = **about 7,400**. If chapter 2's real figure is lower, use that. I would tell the integrator "about 7,000, and 7,500 needs no new question", and Robert "Stop 1 at 17,000 to 18,000 lines".

## 5. Small integers

I ran 27 small programs on the trial and on today's compiler. The rules in part 4 hold: generic parameters, literals out of range, `if` arms, spread, `slice`, `pop`, rest parameters, `readonly`, `map`, `filter`. Besides the spread you name, **the trial accepts two more that today refuses**: `bs + [300]` with a `u8[]`, giving an `i32[]`, and a direct `u8[] == i32[]`. The page has the right rule for both. Put them in the tests.

## 6. The settled questions (part 2)

I agree with all of them, `==` by value inside a union included: the test exists and T1.3 says so.

## 7. What I did not check

The speed rows, the map runtime's table of key storages, the 800 random programs, and parts E to G beyond reading.
