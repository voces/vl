# #14083 at 2ea84afb (CORE-4c, third part: views of a found record, joined new records, `==` on parts of several types, which member a literal is made for)

Verdict: **OK to merge**, with one finding to repair after (4 refusals renamed to type errors) and
two things for the integrator to rule on. No wrong answer of this PR, nothing lost.
Base: master d465e8f9. Reviewer on Fable 5.2, first round.

## What was tried

Each program three ways: today's compiler, the base's core, the head's core
(tools/late-reviews/14083/).

- **Views (`viewedApart`, `oneOfThese`), `a1` to `a5`, `h7`, `h8`.** A record with more fields, held
  as `E`, found by `is Sh` to be a `C | R`: read, then written through the view, then through the
  first name, then again through the view (the author's untested case). The writes reach the one
  record both ways (`a1`: 7 7 20 20; `a5`: 7.5 then 8.5 through two names). A record that is two
  members at once is both (`a2`, `a3`, `h7`), a found record kept in a variable, a list and passed on
  (`a4`), two different wider records in one list (`h8`). `a4` trapped with a cast failure on the
  base; the head prints the right numbers.
- **New records that differ in a part (`fieldOf`, `nests`), `b1` to `b5`, `h1` to `h6`.** Lists and
  results of literals whose field is a string, null or a number in turn; nested literals of the same
  field names; functions that return a record holding their own result, directly, in a list and in
  a map's values (the author's other untested case: `h1`, `h3`, `b2`). Every build ends. The three
  recursive ones are refused by name as on the base; with a written type they run (`h2`, `b3`).
- **The "no" side of a test (`besides`), `c1` to `c3`:** a wider record held as the narrower member,
  `!(x is S)` then `!(x is AB)`, a record that is `P` and `Q`. Same as the base, right by hand.
- **`==` on parts of several types (`isOneShape`, `overlapIn`), `d1` to `d5`:** 37 comparisons of
  records, lists, maps and recursive types whose parts are unions, with null, numbers of two types,
  the same record under two names, and two records that differ only in a field one type does not
  name. All right by hand (today's compiler refuses most of these as not equatable).
- **Which member a literal is made for (`onlyOne`), `e1` to `e7`, `g1` to `g6`.**
- **Kept builds, 9 steps (`scn/k1`):** the module below changes a member's fields, the members'
  order, and `==` to `!=`; the importer changes the wider record. Each step equals a fresh build.
- **Repo programs,** old spelling, 14,406: none lost; 262 newly right (41 against today's output, 221
  against `@log`), 52 refused in other words, 15 run with no expectation (all in known.txt).

## Finding: four valid programs now get a type error where the base said "not built yet"

By the ruling of 11:45Z these keep a "not built yet" name until they run:
closures_never-lambda-at-declared-type ("`_block`: expected () => never, got function"),
sets_readonly-set-view-reads-a-narrower-set ("argument 1: expected string, got string | null"),
records_list-literal-join-union-of-records ("no field 'a' on i32 | {a: boolean}"),
known_D20704-record-shared-through-a-local-alias-is-rewritten ("constant 2.5 is a float, so i32
cannot hold it"). Both messages for each: `nbte83.txt`.

## For the integrator to rule on

1. **Three repo cases print another answer than their `@log` lines**, and the PR lists them in
   known.txt as `wrong … records of two types are never equal (T4.3)`:
   structs/eq-fields-stored-apart, structs/eq-union-field-vs-member-field,
   generics/eq-instance-records-stored-apart. The smallest:
   ```vl
   const a: { f: "a" | "b" } = { f: "a" }
   const b: { f: string } = { f: "a" }
   print(a == b)   // today's and the case: true; the core: false
   const s: { f: i32 | string } = { f: 1 }
   const t: { f: i32 } = { f: 1 }
   print(s == t)   // today's and the case: true; the core: false
   ```
   T4.3 says "the same field names with each field of the same type", so the core follows the
   text and the cases follow today's compiler. One of the two has to change before the switch; it
   is an answer users see, so it belongs on C133's list at least.
2. **A written `is S` then a store is refused where today's runs** (`e1.vl`, today's prints str):
   `const s: K | S = { a: 1, b: null, z: 3 }` is both members (N2.2), so `s.b = "str"` inside
   `if s is S` is refused ("expected null"), since `K` holds `b` as `f64 | null`. Consistent with
   N2.2, and today's compiler is unsound here (`g4.vl`), but it is a program that stops building.

## On master's core already, not from this PR: a literal with an empty list is made for the wrong member

```vl
type A = { xs: i32[] }
type B = { xs: string[], n: i32 }
const v: A | B = { xs: [], n: 1 }
print(v is A)   // today's: false   base and head: true
print(v is B)   // today's: true    base and head: false
```
`g1.vl`. `n` is a field only `B` declares, yet the record is made as `A` and is not a `B`. The same
with the members the other way round (`g2`), with an empty `Map()` (`g5`), as a result and as a list
element (`g6`: today's prints s b2 a, the core a a a). With one element in the list it is right
(`g3`). This is a wrong answer, in the function this PR rewrites (`records.vl:onlyOne`), so it is
the author's to close next.

## Repo files in the `Map<K, V>` spelling (2,240, head against master)

2,212 identical, 18 newly run, 10 refused in other words. Of those ten, five now end in an internal
message, a dump of type numbers such as "60:w(06:string()03:i32()) is 60:w(…): a test of what is in a
map" (known/D20754-map-tested-at-a-narrower-key, maps/map-tested-at-a-wider-value,
maps/union-valued-maps-share-one-struct, sets/union-elements-take-the-list-s-members,
sets/readonly-set-view-in-a-union). They don't block, but each was a named refusal on the base.
literal-unions/atom-hook-value-positions joins the finding above ("`g["top"]`: expected K, got
string" where the base said "not built yet").

## The newer head 39b8c019 (batch 1225q merged in): OK to merge, same finding

Built and run against batch 1225q (06263322), reviewer on Fable 5.2.

- The 39 programs of this review print the same as on the first head. 83 programs of my reviews of
  #14078 and of the union-members bundle print the same as on the batch, and three that the batch
  refused for a reason of its own now run right (`c117-union-members/x2.vl`, `x3.vl`, `y1.vl`,
  checked by hand).
- Repo programs, old spelling (14,406): nothing lost; 76 newly right by `@log`, 8 by today's
  compiler; the same three equality cases as above differ from `@log` (T4.3, listed in known.txt).
- Repo files that write `Map<` (2,241): 2,214 identical, 18 newly run, 9 refused in other words:
  the same five internal dumps and the same `literal-unions/atom-hook-value-positions`.
- Valid programs whose refusal moved from "not built yet" to a type error: the same list as on the
  first head less `known_D20704-record-shared-through-a-local-alias-is-rewritten` (list:
  tools/late-reviews/14083/nbte83b.txt). So the merge with #14078's
  `areArmsApart` brought nothing of its own, and the finding above stands as it was.
