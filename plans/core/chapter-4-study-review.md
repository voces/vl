# Review of chapter 4's page on narrowing

From the design study, 2026-12-24. Page: `chapter-4-facts.md`. Programs, scripts and the change to rule 3: `tools/c112/review/`.

## Verdict

- **The design holds, and all eight rules stand.** No constructed program got a wrong value through the trial copy.
- **Rule 3 is needed and right, but stops valid programs.** A slightly narrower form closes the same holes and stops fewer of them.
- **Part 5's question is Robert's to answer** before chapter 4 starts, because dropping it takes away something that works today.

## 1. Rule 3: `d.checked || d.guarded`

**I asked chapter 1 itself**, with random questions (`rule3.vl`). Each one is a record type or a union of two, a test, a destination, sometimes a second one, and then a write through one of the first types. Two seeds, 80,000 questions:

| | Harmful writes let through | Writes stopped without harm |
|---|---:|---:|
| As merged | 24 | 65 |
| Your rule | **0** | 207 |
| The narrower form | **0** | 130 |

A third seed of 40,000 also lets none through with the narrower form. All 90 tests of chapter 1 pass with it.

**A valid program your rule refuses:**
```vl
type A = { m: 1 | null }
type I = { m: i32 }
function f(x: A) {
  if x is I { const y: I | A = x
    x.m = null }        // stopped, though y may hold an A
}
```
The delivery is guarded because of `I`. But whatever is written through an `A` leaves an `A`, and the place takes one.

**The narrower form:** a guarded delivery is remembered only if no member of the destination takes the value's own type without a guard. In `putInto`, for each member of the value (`rule3-narrower.diff`, about 10 lines):
```vl
safe = members of the slot .some((k) => stands(ts, plainOf(ts, m), k, "value") == YES)
kept = if safe { null } else { place }      // only for guarded; `checked` stays as it is
```

**What stays refused in both forms:** a write to *another* object of the same type. If a module delivers one tested `C | S` to an `S`, then every `c.m = 7` on a `C` in that module or in one that imports it is stopped, also on a `C` that was never tested. That is the price of asking by type. It is still better than refusing the delivery, as today's compiler does. Please say so on the page, since a user will ask why the write is wrong. The message should name both places.

## 2. Rule 6: the mark "not shortened since"

I tried 26 ways to shorten a list and fill it again, most of them directly, through a function, and on a field: aliases, loops with `break` and `continue`, early return, a shortening in one function and the push in another, closures run by value, lists in lists, a `match` arm, and a generic helper. I also tried `insert`, `fill`, `removeAt`, `swapRemove`, `retain` and `sort` from `std:array`, imported. **Every one the trial can compile is refused.** A push alone and a pop alone keep the fact, as the page says.

std needs no list of its own, because its functions are walked like any other and end in `pop`, `push` and writes to elements. **One thing for the page:** if the real core gives a list operation its own instruction instead (a bulk remove, say), that operation has to state "shortens" itself.

## 3. Rule 7: what a write reaches

Twenty-odd pairs of types that can be the same object: a wider record, un-annotated parameters, unions with one or two members holding the field, generic types against written ones, members in another order, a literal type beside its base, a record inside a record, and proofs of the whole record or list. **None lets a harmful write pass.**

Two pairs could not be tried: a nominal type (`Id(1)` isn't in the trial), and un-annotated parameters both given the same object (step 19 finds no fixed point). Please put a nominal type into `facts.vl` when chapter 1's types are used, because the comparison is by storage there and by type in chapter 1.

**"Store the field alike" should be said in chapter 1's words:** the two slots have the same `slotType`. In the trial it is a storage number.

## 4. Closures, and no type from a fact

- **26 programs on closures** (called after the arm, in a loop, before the declaration, through another function, stored, returned, recursive, with a default argument): all refused.
- **35 ways to hand a proved value on**, then write through the first name and read the second: 31 are refused for the right reason. The other four say nothing: two casts the trial can't compile (`p as D`) and two programs I wrote wrongly.
- **Your own generator, two steps at random** (`leak.vl`, seed 4242): 1,500 of 1,500 wrong programs refused. 1,317 of the 1,500 valid twins run. The other 183 are of the kinds you list, or a `null` that a loop is known to have filled.
- **20 other ways to end a fact** (operators, `toString`, default arguments, the order inside one expression, `&&` and `||`, `break`, `match`): all refused.

A getter and a guard function weren't tried here, since I wrote them in a form the trial can't parse. Your sets have both.

## 5. Part 5: JSON maps tested as records

Two thousand lines for a conversion nobody wrote is a good reason to drop it from `is`. But it is user-visible, and Robert has said he prefers refactoring to deleting functionality. So the integrator should bring it to him as one question, with what a user writes instead. Until he answers, chapter 4 can start without it: no other rule depends on it.

## 6. What I did not check

The estimate of 50 lines, the full repo tests, C103's 15,000 pairs, and part 6's two faults of today's compiler.
