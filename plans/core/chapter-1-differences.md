# New core, chapter 1: where its answers differ from today's compiler

What was compared, over the 14,012 programs in tests/cases:

- **Fits and joins:** 15,286 distinct pairs of types that meet in those programs, asked as a
  delivery, as elements of a mutable list, and (2,100 of them) as a join. 30,086 answers, about 97%
  the same. 243 pairs were left out: open types, `void`, `never`, storage widths, and types whose
  text doesn't parse alone.
- **Storage:** the 8,226 types those pairs are made of. 7,629 have the same rep, and 491 more differ
  only in how it is spelled (a box beside `null` against one box with a `null` member; an atom
  against a string; a union of records that differ only in literal types). The other 106 are below.

Counts are of type pairs, not programs.

## Today is wrong by the spec

| Pairs | What | Rule |
|---|---|---|
| 213 | A mutable `T[]` goes into a list of a wider union or nullable | T6.2 |
| 30 | A `readonly` list, or a record field, whose value would be stored differently is accepted, such as `(i32 \| string)[]` into `readonly (f64 \| string)[]` | T6.2, T4.5 |
| 21 | A function that returns a value is refused where `=> void` is expected (4 of them joins) | T1.4 |
| 21 | Records of one field set that meet become a union, where one arm is not a literal and stores a field differently; the core refuses | T4.10 |
| 16 | Joins of `null` and record fields, and `f64` beside a typed `1 \| 2` | T4.10, T3.6 |
| 11 | "One record layout" in a slot of two | T4.6 (its Status says partial) |
| 9 | `readonly` lists, maps and sets of narrower records or wider values are refused | T6.2, T7.5 |
| 5 | `string` goes into `new string \| null` without `as` | T10.2 |
| few | The order of union members or fields inside a function type matters; `(f64 \| f32) \| null` into `f64 \| null` is refused; `f32` beside a float it can't hold stays `f32 \| f64` | T3.1, T4.1, T3.6 |

## The spec allows both

| Pairs | What |
|---|---|
| 373 | A record whose fields could be stored alike goes to a wider record in place (T4.5). Today's emitter stores those fields apart, so today refuses. The core refuses them too, behind one function, `storedApart` in `fits.vl`; without it the core would accept them, guarded. Two more pairs are refused that today accepts. |
| 106 types | Storage. Most are types whose `null` field today stores as whatever the rest of the program puts there: the core takes that from the layouts table, which was empty in the comparison. The rest are plain functions, which today are a number into a table, and the two spellings above inside a recursive type. |

## Cases the spec leaves open, and what was decided

1. **A record that fits several members of a union** is each of them (Robert, N2.2). `is` answers
   yes for each, in either order. A delivery is judged against every member it fits, and the answer
   is guarded where a write through one member would break it as another. 109 of the pairs above are
   guarded for this, such as `{n: i32 | string}` into `{n: i32 | string} | {n: string}`. Today lets
   such a write through: a 7 can reach a field written `1 | 2`.
   **Hidden fields** are the case the types can't settle: a slot of `{b}` holds an `{a, b}`, goes into
   `{b} | {a: i32, b}`, and a test finds the second. A write of `a` is asked of the closed logs
   (`brokenBy`): it is refused only where a value in slots of that type has its
   `a` at another type. The delivery after the test is marked `checked`, for a look at the layout
   when the code runs.
   - Counted over 11,682 test programs that build today, as if every member were tested for and
     every field written: 84 hold a value that such a write could break, 52 of them only through a
     hidden or an empty part. Two of the 52 write the field, and both only read it while the test
     holds, which no write breaks. So the count is 0.
   - In random programs made for it: about 0.4% of those with a passed test.
   - A module is judged by its own log and those of what it imports, so an unrelated module never
     causes it. An importer of both can be refused without need, where two lists of one shape never meet.
2. **Two flat types with the same content in one union** are refused, as today. So are a nominal
   type and its base below the top, such as `M[] | i32[]` with `M = new i32`: today accepts the
   list, answers yes to both tests, and can't build the record.
3. **`({a, b} | null)[]` into `({a} | null)[]`** is allowed with the condition of T4.5, as today.
4. **Lists told apart by a literal field** are tested by reading the elements, and an empty list is
   both, as today.
5. **A function that converts into several members of a union** goes to the one that has its own
   parameters, where there is one. Today refuses it. A join needs it, since each arm has to go
   into the join.
6. **Several layouts of one written record** are one plain reference, told apart by heap type: a rep
   of its own, `RLayouts`, beside the box of a written union.
7. **Unions of literals that go into a float,** such as `9000000000 | 1` into `f64` (9 pairs), are
   accepted where each value fits exactly, as today. The core refuses them now and is to change
   (integrator's ruling, 2026-12-24).
