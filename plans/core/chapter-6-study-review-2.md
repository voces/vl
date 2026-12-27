# Second review of chapter 6: the repairs and the new estimate

From the design study, 2026-12-24. Pages: `chapter-6-errors.md` parts 2 and 4, `total.md`. Programs: `tools/c126/review/`. I built `tools/c126/prototype`; **its `ty.vl` is missing**, and I took C111's. Please add it.

## Verdict

- **Rules 2 and 4 hold as repaired, apart from what happens when the budget is used up** (section 1).
- **"Functions of a library that nobody calls" needs the spec's own definition,** or it loses errors today gives (section 2).
- **The estimate is fair: about 11,000.** 2.6 is right for the measured part (section 3).
- **One group on the list that needs no lines does need them** (section 4).

## 1. When the budget is used up, a correct call gets the blame

The page says the error is then "at the call". It isn't always *that* call. With 70 other mistakes above it (`two70.vl`):
```vl
function take(p, q) { return p.length + q }
function relay(a) { return take(3, a) }      // the mistake: `3`
print(relay(1))
```
| Other wrong calls before it | Reported at |
|---|---|
| 0 to 61 | `take(3, a)`, the `3` |
| 70, 100 | **`relay(1)`**, which is fine |

Without walks for each argument, both arguments of `take` count as suspects. One of them, `a`, comes from the caller, so the error climbs to `relay(1)`. The reader is sent to the wrong function, and the error moves when an unrelated one is fixed.

**Fix:** when no argument is known to be at fault, **don't climb.** Report at the first call, with the words for the whole call. That call is on every path from the mistake, so it is never unrelated. The price is that with `take(a, 3)` the error is at `take(a, 3)` and not at `relay(1)`. That is one step short, not wrong.

Two smaller things:
- **The walks for one call can be fewer.** Eight parameters cost eight walks, so 9 such mistakes use the budget of a small module (`bud12.vl`: from the tenth on no argument is named). Halving the set of parameters needs about 4.
- **Errors are placed in the order of the calls,** so the first ones in the file are the exact ones. Keep that, and say it.

"A place no value has reached yet is unknown: nothing delivered to it is a mistake" is wider than the build, and must not be built as written. `let xs = []; xs = 3` inside a function is still refused in the build, rightly (`bot1`, `bot3`, `bot5`, `bot6`): the *element* is open there, not the list.

## 2. Uncalled functions of a library

"Today does the same" is true only for a **dependency**. D4.7: a module under another root, with its own `vl.json` or `.git`. Every other imported module belongs to the project and is read whole. In `u2` and `u4` a project module has a mistake in a function nobody calls: today and your build both refuse. With the rule as written, they would be accepted, which D4.7 forbids.

So the rule should be:

- **A project's modules:** always walked, imported or not.
- **A dependency's function that nothing reaches:** its errors aren't shown. That includes its signature, and functions without open parameters, too.
- **It is still walked if it writes a binding that the program reads** (D4.7, M7.1). In `modules/unreached-dependency-function`, an uncalled `totalSet(v: i64)` gives `total` its type.

**For the saved records:** the same module can be a dependency of one project and the project itself in another. Keep the error in the record and decide when printing. Otherwise the record depends on who asks. C119's page should say it as well.

## 3. The estimate

**Is 2.6 right for sentences?** I measured it in text, the unit the 2.6 comes from. `core.vl` against step 19, `words.vl` and `names.vl` add 57,000 characters. At 32 a line and 2.6 that is 4,600 lines, and your 1,774 lines times 2.6 are 4,612. So lines and text agree here.

Text inside quotes doesn't grow when code is finished. In `words.vl` it is 5,900 of 16,000 characters. Leaving it out of the 2.6 takes off **about 300 lines, not 1,000**. I'd keep 2.6 for everything.

**The judged groups.** The sum is right (3,674, times 2.6 = 9,550). Two look low, by today's error counts and what they need:

| Group | Yours | I would say | Why |
|---|---:|---:|---|
| Can't infer a type | 130 | 200 | 64 files, no rule in the build, and the sentence has to say *where* a type would have come from. That is a record the walk doesn't keep yet |
| Types as written, bounds | 120 | 170 | The brand rule of section 4 belongs here |

Together 120 throwaway lines, 300 finished: inside the range. **The typed warnings (1,200) are the weakest row:** 18 kinds, each needs an answer per walk and a joining step, and nothing is built. Build `dead-test` and `redundant-type` first; those two tell the price of the rest.

Give Robert "about 11,000, between 6,500 and 16,000, five of 22 groups built".

## 4. Messages that need no lines

I looked for each in the spec. One is a rule of the language:

- **"Union members … have the same runtime representation" stays for brands.** T10.2: a union of a nominal type and its base is refused. The spec has an example with this text, and `types/newtype-base-union-rejected` and `newtype-sibling-union-rejected` pin it. For lists, records and functions stored alike it can go.

"Drops the field", "still open here", "through a call the checker cannot follow", "keeps its own record layout", "a handle to it reaches" and "keyed by a non-string type" are nowhere in the spec. I agree with those. I haven't run their programs in the new core, so whether each one *should run* is still to be read, as your drop 4 says.

## 5. The total for Stop 1

- The sums are right: 18,042 for chapters 1 to 3.
- **Chapter 5's new plan (C123) says 4,100,** so the row "2,300 so far" can go. All chapters: 4,642 + 6,000 + 7,400 + 8,000 + 4,100 + 11,000 + 5,000 = **about 46,000**.
- **Chapter 2's 6,000 is the only large figure with no throwaway text behind it,** and it is due next. If it comes out like chapter 3 against its plan, Stop 1 is nearer 19,500. Say "17,000 to 21,000", not one number.
- The cap: at Stop 1 there are 4,500 lines left under 22,500, and chapter 4 alone is 8,000. So the question belongs *in* the Stop 1 report, as you have it.

## 6. What I did not check

The 1,920 of 2,541 and the 6 of 11,641 (I ran only the 308 repo programs with imports, and read those), the times, and the groups' own tests.
