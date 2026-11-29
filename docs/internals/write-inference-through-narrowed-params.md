# Write inference through an `is`-narrowed parameter (D17968, D17973)

COV-CALL's design note, 2026-11-29. The coordinator accepted its direction the same day, with the
conditions written into §The rule. The write inference is not built yet; D17973 is.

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

1. **The writes.** A write through a narrowed name is read from the checker's check-time record
   of parameter writes (`fnParamWriteJoins`), or the cross-call pins run at check time. The live
   write scan (`cwDeclWriteValues`, `cwDeclFnWrites`) is not the population: read during the
   elaboration, it sees the arena after capture boxing has rewritten closure writes (found by
   COV-CLOS-3; the coordinator's amendment).
2. **Where the pin is recorded.** When an instance's re-check of a narrowed arm pins its
   parameter's row (`noteNarPin` on a parameter), the pin goes to that instance's call sites. At
   each site where the argument is an unwritten collection's root, the pin lands on that root,
   exactly as a write at the call site would.
3. **A phase, not a drain.** Every cross-call pin, over every call edge, is collected into one
   complete fact before the default settles any unwritten root at `i32[]`. Only then does the
   settle run, reading that fact. A pin that lands before the settle only because of queue order is
   the order dependence being removed, so the phase is graded under both drain orders.
4. **Conflicts.** Two pins of different element types on one root, from two instances or from an
   instance and a direct write, give the existing two-direct-writes error, at the second write and
   in the same contract sentence. The position matrix has one cell each for:
   - one write;
   - two agreeing writes;
   - two conflicting writes;
   - a write inside a closure;
   - a write through a copy of the narrowed name.
5. **The test after the pin.** Once the root is pinned at `f64[]`, `v is f64[]` in that instance
   is a real test, not a vacuous pass. The arm is taken because the list is an `f64[]`, and the
   program prints `11`, `1`, `13`.
6. **What does not change.** An annotated list, a list some code writes by name, and a list that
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
D17973 refused one hole function handed both an unwritten list and a written `i32[]`: "one body
cannot answer both yet". Dropping the guard alone answered wrong (`5`, `6`): the unwritten list was
keyed at its default `i32[]`, the same key as the written list, so one instance answered both.

The coordinator ruled that the two bindings are different facts and get different keys. An
unwritten list's binding is keyed apart from a written one of its default (`elabBindStr`), still
lowered at the default rep, and its instance tests the list vacuously, as the program's end does at
the root. The repro prints `10`, `6`.

Two spellings still share one binding, so the guard stays for them:
- an empty literal handed straight to the parameter takes the parameter's own row, which the fixed
  call writes; bound to a variable, it keys its own instance;
- a parameter annotated with a type parameter keys its instance by that parameter's default, not
  by the list.

## Measure before building
- How many corpus programs today write through a narrowed hole parameter at an unwritten argument.
  Count them from a census row at `noteNarPin` on a parameter, never from a message grep.
- The pin's position matrix: push, index store and `+=` through the narrowed name; the argument a
  `const` or a `let`, a field, or a list element; one and two call sites; both drain orders.
