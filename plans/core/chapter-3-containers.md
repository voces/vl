# New core, chapter 3: lists, records, maps and sets (plan, C118, 2026-12-24)

Reviewed by the study thread (`chapter-3-study-review.md`), its four changes are in, and accepted by the integrator. Ends at Stop 1, Robert's decision point. The brief is `briefs/CORE-3-containers.md`. Chapter 2's findings are still to be added.

**Lines: about 7,400 expected, against 6,000 planned** (part 8).

## 1. What it delivers

- **In:** list, record, map and set literals and types; reading, writing, `push`, `pop`, `slice`, `+`, spread, rest parameters, `for` over all of them; records with more fields than the place asks for; `readonly`; `==` and map keys on all of these; empty lists and maps that get their type from use; generic functions over them; small integers as elements.
- **Out, refused as "not built yet":** `T | null` and other unions as values, `is`, `match`, lambdas and so `map`, `filter`, `some` (chapter 4); `sort` and the rest of std (chapter 5); `flat` types.
- **A map read has four forms here:** `m[k] ?? d`, `m.get(k) ?? d`, `m[k] == null` and `m.has(k)`. `pop()` has the first and the third. They need a hit or a miss, never a value that may be null. Any other use is refused by name. Of the 63 chapter 3 tests with a map that should run, one prints a missing entry; a few more read a key bare and move to chapter 4.

## 2. Where the pages disagreed

| Question | Settled |
|---|---|
| `putInto` for every value (chapter 1), or only after `deliver` accepts (facts rule 4)? | One function, `intoSlot(value, slot, node)`: asks `deliver`, records the error with that node, or converts and calls `putInto`. Nothing else in the walk calls either for a slot |
| Map reads belong here (speed rows 21, 22), but `null` belongs to chapter 4 | The four forms above |
| `std-leftovers.md`: lists of different widths differ for `is` **and `==`** | **Wrong for `==`.** Inside a union, `u8[]` and `i32[]` compare by value (`unions/eq-union-packed-list-members`, T1.3), and `i8[]` with `i64[]` is unequal. Compared directly they are refused today; keep that. `is u8[]` tells the two apart; `is (1 \| 2)[]` reads the elements as `i32` |
| Deletes "from a map of this type" (row 20), or one answer for the program? | Recorded per type, answered once for the program. Today's runtime takes one flag, and it also decides which fields a map has (`gMapDeletes`). std deletes from no map today |
| Records as fields and flat lists need every use (rows 23, 24) | C117 has answered: possible, planned over all units before code is written. See part 5 |
| "Copies into another layout keep origins" (chapter 5) or "no copy" (T4.5)? | Both. A record is never copied to fit. A literal, a spread and a numeric list built at another width are new objects, and what they *hold* keeps its origin |
| Facts rule 6 and start order both ask whether a list got shorter | One event, "changed", with "may have lost elements" on it. `pop`, `delete`, `clear` and an own low-level length write set it; `push` doesn't |
| All 1,322 rows of `required-chapter-3.tsv` | Of the 8 lost tests 6 are required here; `arrays/anon-record-row-keyed-by-its-type` and `types/error-record-join-nested-value` need a union as a value and go to chapter 4. The 1,186 repo rows are required. Of the 128 known cases only 29 use no lambda, `null`, union or `is`; the other 99 are re-run in chapter 4 |

## 3. Storage

**Lists.** Today's struct: elements, length, capacity (`collections`). The element slot is the type's own storage: a number, a string, a record reference. The core mints the heap type and calls `repStoreNote`; `u8[]` uses the runtime's own. One function mints a list's type, so that C117 can later make lists of small records flat there.

**A record type written `K`, filled by several modules.**

```vl
// a.vl
export type K = { n: i32 }
export const ks: K[] = [{ n: 1 }]
export function sum(): i32 { let t = 0; for k in ks { t = t + k.n }; return t }
// b.vl
import { ks, sum } from "./a"
const w = { a: "x", n: 2 }
ks.push(w)
print(sum()) // 3; today's compiler refuses the push, the throwaway prints 3
```

- `b`'s record says "`{a: string, n: i32}` went into a slot written `K`". `a`'s record doesn't change.
- After the last walk, `layoutsOf` closes the logs: `K` has two layouts. Only then is code written.
- **With one layout** a `K` slot is a typed reference and `k.n` is one field read. **With several** the slot is the common reference, and `k.n` calls a small shared function, `K.n`, which tests the layouts. A third layout then changes that function only.
- One layout is the common case and must cost nothing: of 5,375 written record types in slots in the repo's tests, 73 have two layouts and 5 have three. That doesn't show that several stay rare, because the tests hold only what today's compiler accepts, and it refuses the push above. So calling `K.n` gets its own speed row: `tools/c118/programs/c3-two-layouts.vl`, beside a twin with one layout.
- **What a function's stored code depends on.** It is good while all of these are equal, compared by content:
  1. its IR, with its statements in their final order (chapter 5 may move a `const`, so the order is settled before the comparison);
  2. the storage of each type it names;
  3. the final signature of each function it calls, since C117's plan can turn a record parameter into several;
  4. whether the lists it touches are flat, if C117 builds that (3b);
  5. the program's flag for deletes.
- **Code refers to heap types, functions and `K.n` by name;** the numbers are put in when the program is put together, from the list the door gives with each function (`ucRefs`). So the storage of a type is compared one level deep.
- In the example, an edit that adds `ks.push(w)` to `b` walks `b` alone and writes `sum` again, though `a` is not walked.

**What a module's record gets in this chapter**

| Entry | Holds | Asked by |
|---|---|---|
| puts, tests | chapter 1's log: value type, slot type, place | `layoutsOf`, `brokenBy` |
| writes | receiver's type, field or element, type written, node | `brokenBy`, chapter 4 |
| deletes | the map and set types something is deleted from | the program's flag |
| events, per instance | look (with depth), changed (may lose elements), put (with part) and the origin of each | chapters 4 and 5 |
| storage named, per function | the types whose storage its code uses | reuse of code |

Types by content, places as declaration and offset, names by module. None says a layout.

**Maps and sets.** Today's runtime stays: entries in order, an index above 8 entries, integer keys hashed as integers. The map functions (`ir_helper.vl:irMapOpFnCode`, `irMapSetFnCode`, `irMapCompactFnCode`) take a shape of plain heap types (`MapCompactTys`), so string, `i32` and `boolean` keys can be handed over as they are. Other keys (`f64`, `i64`, records, lists, literal unions with null) look up a checker type by number (`mapValKeyTyOf`), and need a table of key storages the producer fills. A map's shape is a function of its key and value storage, so two types stored alike share the functions.

**`readonly`.** The same object at a type that allows no write. No copy and no wrapper; `deliver` (chapter 1) says where a wider `readonly` list may stand.

## 4. Small integers: tried

In a copy of step 19 with real one and two byte elements (`tools/c118/small-ints/`, 119 lines net):

- **Of the 137 repo programs, 112 run right;** none did with real storage before, and 89 with the names read as `i32`. The rest: 6 need host file functions or `__array_copy__`, 6 read a list through a literal set (`is (1 | 2)[]`, a gap of the throwaway for every width), the others single gaps.
- **All 13,391 repo tests: 129 better, 5 worse.** Two of the five are fields of `flat` records, three are errors about `__array_new_default__`.
- **800 random programs (4,000 functions) over all five widths print what today's compiler prints.**

The rules it took:

1. **Two questions, never one.** `slotOf(list)` is what is stored; `readOf(list)` is what a read gives. Only the list's type, its writer, `is` on the list and storage ask the first.
2. A write is an `i32` whose low bits are kept by the array itself. A literal, and every arm of a literal `if`, must be in range.
3. **A new list may be built at the small width:** a literal, a spread, and later `map`. An existing `i32[]` never goes to a `u8[]` place, and an `i32[]` spread into a `u8[]` literal is refused. The throwaway accepts that, `u8[] + [300]` and a direct `u8[] == i32[]`; today refuses all three, so all three are tests.
4. `[...bs]` of one small list keeps its width; beside another element it is refused. `slice`, `filter` and `+` of one width keep it.
5. A type parameter never takes a small integer: `f<T>(xs: T[])` refuses a `u8[]`.
6. Only `as u8` exists as a cast today; `as i8` and the others are refused. A cast whose operand is bounded (`x & 255`) can't fail, so a plain `as u8` there needs no way to return.

**Expect 280 lines** in the core, with the first list and not later: the two questions reach every place that takes an element.

## 5. Output speed

- **`-O` before C117 is done:** the core assumes nothing about records passed as fields or flat lists. Its `-O` bar leaves out c3-record-argument, c3-record-local and c3-list-of-records and reports them apart. Expected until then: 1.7 to 3.0 times today's time on those shapes.
- **What the core must leave possible:** function and heap types are written after all walks, through one function each, because C117's `unitsPlan` will change a record parameter into several and a flat list's element type. A body copied from another module is a question in the asking module's log.
- **Its own forms from the first commit that has the construct:** `for x in xs` in the exact loop shape, with the length in a variable; the constant values of a list or literal that only the loop reads, handed to C117's copier (rows 16, 17); a counted loop of pushes starts at its final size, from the trip count known where the loop is walked (row 18), each push still checking; `for k, v in m` over the entries (row 21); `m[k] ?? d` as find, then read (row 22).
- **Named operations, not raw ones:** `RListGet`, `RListLen`, `RListPush`, `RMakeList`, `RMakeRec`, `RGetField`, `SListSet`, `SSetField`, `SBoundsCheck`. A raw read is correct, and loses the passes without any test noticing.
- `counts.vl --only c3` runs with every PR.

## 6. Errors and facts

- Every slot refusal goes through `intoSlot` and so has the node of the wrong value. An error is a question with its facts.
- **`brokenBy`** is asked after all walks. The question over all logs is only a shortcut: no fault there means none anywhere. It never reports by itself, or an unrelated module could refuse a program. If it finds something, each module is judged on its own log and those it imports, and only that answer counts. **Count false refusals here,** as the integrator ruled: over the required tests and 10,000 random programs. If more than 1 valid program in 2,000 is refused, narrow it with the origins this chapter already keeps: a put and a write whose origins can't be the same object don't meet. No finer key before the count.
- **The three wrong programs step 19 accepts** share one cause, proved by the review: a record *read out of a slot* isn't merged with another record of the same fields, so the list becomes one of `{x: i32} | {x: f64}`.

  ```vl
  const s = [{ x: 1 }]
  const v = [s[0], { x: 2.5 }] // builds `s` as {x: f64}[], since `s` holds only a literal (T4.5)
  function g(t: { x: i32 }[]) { print(t.length) }
  g(s)                          // must be refused: `s` has taken the other type
  ```

  **Chapter 1's `join` has the same gap** (`adopts` in `joins.vl`). The fix is two lines, `tools/c118/review/chapter-1-adopts.diff`, and lands before part A: the review found 2,644 of 20,000 random pairs joined differently without it, 4 with it. Then a part taken from a new literal (`s[0]`, `...s`) raises that literal's type entry, and the last round refuses `g(s)`. An *existing* record can't take the wider type and is refused. In step 19 the same change lost one test, `generics/holder-of-pinned-param-read-in-lambda`, so watch it in chapter 4.
- **A literal's type entry is raised only by the module that owns it.** If `b` could raise a list literal of `a`, `a`'s types would depend on who imports it (M7.1).
- **Before part C:** the narrower `putInto` (`tools/c112/review/rule3-narrower.diff`), which chapter 2 lands. The count of false refusals means nothing without it.
- **Unknown, also inside another type, raises nothing.** Element types raised by use skip it.
- **An element type that use decides** (`const xs = []`) is one entry per literal's node and copy in an instance. It only rises, and an error is taken from the last round.
- **Wording that belongs here** (`plans/core/messages.md`): `m.key` on a map names `m["key"]`; `Map([[k, v]])` and `Set(xs)` say to add after making it; `[..."ab"]` and `[...s]` name the way to a list. One mistake, one error.
- A fact that a write ends keeps the node of that write. Chapter 4 fills the rest.

## 7. Order

Each part ends with programs the bench can run, and with its rows of `counts.vl`.

| | Part | Then runs | Lines |
|---|---|---|---:|
| A | Lists of numbers and strings, small integers from the start, `for`, loop forms, bounds errors | c3-list-read, -byte-list, -copy-loop, -counted-push, -constant-list, -literal-walk | 1,700 |
| B | Records alone: literals, fields, nesting, named and recursive types, methods on them | c3-record-*, records in functions and results | 800 |
| C | **Records in lists and in fields:** `intoSlot`, puts, several layouts, code after the walks, `brokenBy`, two modules | the example in part 3; random programs of two modules that fill each other's lists; c3-list-of-records, c3-two-layouts; `structs/width-param-declared-return-instance` | 1,400 |
| D | Lists and records whose type comes from use, spread, `+`, rest parameters, generics | most of the 834 repo rows that should run; the other 5 lost tests | 1,200 |
| E | Maps and sets: string and integer keys, then the others; walks that change the map | c3-map-default, c3-map-walk | 1,150 |
| F | `==`, printing refusals, records as keys; `readonly` lists and maps | the rest of the required tests | 650 |
| G | Reuse of code by storage, the edit bench, random programs, both speed bars | Stop 1 | 500 |

- **C comes third because it is the riskiest:** the design study needed the most rules there, and everything after it writes into slots. If its random programs need a rule this plan doesn't have, stop and say so.
- First PR: A to C. Second: D to G. The architecture review after C sees the slot code before D and E use it.

## 8. The bill

Measured: the characters of step 19's functions for each part (`tools/c118/bill.py`). Chapter 1 is 2.6 times the text of the throwaway files it replaced, and it does more than they did. Low is 1.5 times, high is 2.6 times. The table in part 7 takes 2.6 for what is measured, the only ratio a chapter has shown so far, and the middle of the guesses.

| | Low | High | Basis |
|---|---:|---:|---|
| Lists | 1,270 | 2,200 | measured |
| Types from use | 670 | 1,160 | measured |
| Records | 390 | 680 | measured |
| Maps in the walk | 310 | 530 | measured |
| Equality | 260 | 460 | measured |
| Small integers | 250 | 300 | measured, 119 lines in the throwaway |
| Slots, logs, `brokenBy` over modules, reuse of code | 600 | 700 | guess |
| Loop and map forms for speed | 400 | 450 | guess |
| Origins, events, errors as facts | 400 | 450 | guess |
| In the shared code: map shapes and keys, `==`, `i8` to `u16` lists at the door | 500 | 600 | guess |
| **Sum** | **5,050** | **7,530** | |

- I expect **7,400**: 5,330 measured and 2,050 guessed. If chapter 2 comes out at another ratio than 2.6, use that one. The stop rule (half again as large) is 9,000.
- 1,100 lines of step 19's width rules at the high rate are not in the sum, because chapter 1's `deliver`, `layoutsOf` and `brokenBy` do that work.
- **Stop 1 comes at about 18,000 lines,** not 15,000: chapter 1 is 4,642 against 3,000 planned, chapter 2 is planned at 6,000. Say this in the report to Robert.
- **If it runs over:** `readonly` maps and sets, and map keys that are records or floats, can wait for chapter 5 (about 350 lines). Row 18 can wait too (100).

## 9. The demo at Stop 1

**Programs.** `tools/stop1` with records, lists and maps added in `progs.vl`, 3 to 20 modules; and C121's edited programs, whose answers come from a model and not from a build from nothing.

**Edits**, each in a sequence of 5 to 20, about a third putting a mistake in or taking one out:

| Edit | Should walk | Should write again |
|---|---|---|
| A body | its module | its functions that changed |
| A comment, blank lines, an unrelated module | that module | nothing |
| A field's type; an exported function removed | the module and who asked about it | what changed in them |
| **The first record with more fields put in another module's list, and taken out** | one module | that, and every function that names the record type's storage |
| A third layout | one module | that, and the shared `K.n` functions |
| **A write that breaks a value another module put there, and its repair** | one module | nothing; the error appears and goes |
| The first `delete` on a map, and its removal | one module | functions that walk a map, and the map functions |
| A function starts to hand on the record it was given, and stops (at `-O`, once C117's plan is in) | one module | that function, and every one that calls it |
| A list from `u8[]` to `i32[]` | the module and who asked | functions that name that list |

**It passes when**

1. 10,000 edits: status, every message with its place, and the bytes are the same as from nothing. **One missed error fails it.**
2. The model agrees with every answer in C121's programs.
3. No module is walked that the table doesn't allow, and no function is written again whose IR and storage are the same.
4. Required tests: 1,192 of 1,192, or a listed cause for each miss. 5,000 random programs from `core-tests`, twice on one frozen version: none wrong.
5. The nine planted faults of `tools/stop1` and two new ones are found: code kept after a layout changed, and `brokenBy` not asked again for a module that was reused.
6. Compile time on annotated programs, and output speed plain and at `-O`, within the bench's bars; the three `-O` record programs apart.

**What Robert gets:** fresh compile time and time after each kind of edit, against today's; output speed; the share of modules and functions reused; lines so far. A slower fresh compile is a result to report, not a reason to hide the other number.

## 10. Open

- `is` on an empty list nothing wrote (T6.1) is chapter 4's, but the entry for "nothing was put here" is made here. Today marks it in the list itself, with a negative capacity, and the core's lists must carry that mark.
- Whether a map's walk that meets its own deletes costs anything where the program never deletes: the flag says no; row 20 measures it.
- C119 decides the file format of a record. This page only says what it holds.
