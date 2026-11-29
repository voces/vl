# Write inference through an `is`-narrowed parameter (D17968, D17973)

COV-CALL's design note for the coordinator's ruling, 2026-11-29. Nothing here is built yet.

## The question
An unwritten list (`const openList = []`) passed to a hole function whose `is f64[]` arm pushes
an f64. Does that push settle the list at `f64[]`, as a direct `openList.push(1.5)` would? Today
it does not: the default settles the list at `i32[]` first. Since D17951 the arm then reads the
list at that row, so the push is the check error D17968 pins: `push: cannot add f64 to i32[]`.

## The rule proposed
**A write through a name an `is` narrowed pins the collection it names, across a call.**

D16047 already has this rule inside one body. A write through a narrowed name pins the open
collection as a direct write does (`noteNarPin`, check_narrow_flow.vl). The proposal carries the
same pin from a hole parameter in one instance back to the argument that instance was made for.

1. **Where the pin is recorded.** When an instance's re-check of a narrowed arm pins its
   parameter's row (`noteNarPin` on a parameter), the pin goes to that instance's call sites. At
   each site where the argument is an unwritten collection's root, the pin lands on that root,
   exactly as a write at the call site would.
2. **When it takes effect.** The pin must land before the default settles the root at `i32[]`.
   The settle reads the pins the instances record; it does not read the default and then revisit
   it. If a pin can only be known after the default has fired, the drain must be ordered so that
   it cannot happen. That ordering is the part to build and measure first, under both drain
   orders, the way D17951 was graded.
3. **Conflicts.** Two pins of different element types on one root, from two instances or from an
   instance and a direct write, are a type error. It is the same error two direct writes give, at
   the second write, naming both.
4. **The test after the pin.** Once the root is pinned at `f64[]`, `v is f64[]` in that instance
   is a real test, not a vacuous pass. The arm is taken because the list is an `f64[]`, and the
   program prints `11`, `1`, `13`.
5. **What does not change.** An annotated list, a list some code writes by name, and a list that
   is never written anywhere all settle as they do today. A pin reaches only an unwritten root.

## Why this is owed
The program has one consistent typing (`openList: f64[]`), and inference is the language's banner
feature. The check error names a mechanism, not a contract: the list's row was chosen before the
only write to it was seen. By the standing bar (clause 2) it is owed.

## Until it lands
The check error should say why the list is `i32[]`. Proposed sentence, appended to the store's
error when its receiver is an unwritten list the default settled:

    an empty list with no write of its own settles at `i32[]`; annotate it, e.g. `const openList: f64[] = []`

It stays honest after the fix, because the fix removes the error, not the case the sentence
describes. Its home is the store errors' builder, where `push: cannot add` and
`cannot assign … to …` are written.

## D17973, beside it
D17973 refuses one hole function handed both an unwritten list and a written `i32[]`: "one body
cannot answer both yet". Since D17951 each instance decides its own arm (`isTestedTyAt`), so the
two instances no longer share one answer, and the refusal is probably no longer owed. Under this
rule, the unwritten list's instance would see the pin, if any, and the `[7]` instance its fixed
row; each answers its own test.

The work: find the refusal's site, check that no shared per-node answer remains between the two
instances, and drop the refusal with the D17973 repro (`10`, `6`) as its witness, under both drain
orders. That is a smaller change than the pin, and can land first.

## Measure before building
- How many corpus programs today write through a narrowed hole parameter at an unwritten argument.
  Count them from a census row at `noteNarPin` on a parameter, never from a message grep.
- The pin's position matrix: push, index store and `+=` through the narrowed name; the argument a
  `const` or a `let`, a field, or a list element; one and two call sites; both drain orders.
