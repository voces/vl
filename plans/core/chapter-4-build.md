# New core, chapter 4: unions, `is`, facts, closures, function types (plan, C120, 2026-12-24)

Reviewed by the study thread (`chapter-4-build-study-review.md`): storage and parts A to E hold; part 4's rules 2, 4 and 5 and part 5 are corrected here. Comes after chapter 3. The brief is `briefs/CORE-4-unions-and-functions.md`. Tools and the trial: `tools/c120/`, the review's programs in its `review/`. **The five rules that existed only on paper are built and tried (C135): part 10 has them as built.** **Lines: about 9,000 expected** (part 8).

## 1. Answer
- **One storage for every function value, and it works.** A function is one object, whatever type it is known by. Tried in a copy of step 19: 5,105 repo tests and 463 known cases keep their answers, and calls through a list of functions take about 0.6 times as long.
- **Functions in containers work at two signatures.** 2,928 programs hold functions in lists, records and maps and use them at two function types. Step 19 got 490 right and **72 wrong**; the trial gets 2,160 right and none wrong; today's compiler gets 846 right and 1 wrong. The grid has no written-type value beside a known function: `mixed.vl` does, and there the trial is wrong (part 4).
- **Step 19's join rule for functions must go** ("a written function type wins in a slot that holds functions", step 14's rule 8). It causes the 72 wrong outputs. Part 4 has the rule in its place.
- **The trial isn't finished.** It fixes 24 repo tests and loses 29; part 6 says why, and what the builder must watch.
- **What a module above can reach is decided in the module alone** (part 5). The trial still accepts 9 of 53 programs there.
- Of the 471 known cases, 327 print what is wanted, 56 run and have no wanted line in the file, and 88 stay; part 7 lists those.

## 2. Where the pages disagreed
| Question | Settled |
|---|---|
| Stored functions "by number" (speed row 26), or as objects with captures? | An object whose first field is a number. A call branches on the number, so it costs what a number costs (part 3) |
| Literal unions "as numbers" (row 28), but `("a" \| "b")[]` stands at `readonly string[]` (chapter 1: both are strings) | **Shared strings, compared by reference.** As fast as numbers (part 3), nothing to convert, and chapter 1's answer stays |
| T9.14's set, or step 14's rule 8, for a slot that holds functions? | The set (part 4) |
| "Every function of the module and its imports" (facts page), or "anything" in a module that exports (step 19)? | Neither: part 5. The facts page is corrected |
| A known function fits a written type in every place but a field (chapter 1, `fits.vl`) | It fits there too, as a guarded delivery. **Chapter 1 changes** (part 4) |
| A function is checked at its first call, or where it is delivered (errors page, part 5, item 6)? | Where it is delivered: parameters and result. The answer is per function, type and round |
| Origins of functions (start order, items 10 to 15) and the set of a call | Two things. The set is a type and takes part in the rounds. An origin says which object, and is only recorded. Neither is worked out from the other |
| A lambda is part of the argument's type (row 25) | Yes, as chapter 1 has it (`known`). Its key must also hold the maker's instance where the body uses the maker's type parameters (errors page, item 12) |
| `is` on parsed JSON (`j is { port: i32 }` on a map) | **Dropped** (Robert, 2026-12-24). A map is never a record, so the test can't match, as chapter 1 answers. The message names `fromJson<T>` and the `get` that takes a path, both added to std:json before the switch |

## 3. Storage
**`T | null`**: chapter 1's three forms. A reference that may be null, a third boolean, or a box for numbers. `const x: i32 | null = m[k]` makes the box; chapter 3's four map forms never do.

**A union of several**: a box with the member's number and its value. The number is needed because storage can't tell all members apart: `{ f: inc }` and `{ f: F }` are stored alike and are called differently. The trial took a trap from exactly that. A constant put in a union is one shared box (row 29).

**A union of texts** (`"a" | "b"`): the program's one string for each text. `o.kind == "add"` compares references.

| 300 million turns of c4-literal-union, ms | V8 | wasmtime |
|---|---:|---:|
| Numbers (today) | 284 | 663 |
| Shared objects, compared by reference | 326 | 658 |
| Strings, compared by text (a third of the turns) | 873 | 928 |

- A text built at run time becomes the shared one when it goes *into* such a slot, after a test. Until then its type is "proved". Facts rule 1 already keeps the two apart.
- **By reference only if both sides are slots of such a union.** If either is a plain or a proved string: by text. `===` on texts stays refused, or it would show the sharing.
- **Every text literal in the program is the shared object,** also one typed `string`: an un-annotated `["add"]` can later stand at `K[]`, and nothing converts it then.
- What comes from outside (`fromJson<T>`, `as!`, an `extern` result) becomes shared at the check that proves it.
- Several modules use one table, by content, filled in when the program is put together. (Measured with records for strings.)

**A function value**: `$fn { number }`, with the captures as fields of a subtype. A function without captures is one constant object. `===` compares references, so T8.4 needs no code.

| 200 million calls over a list of 3 functions, ms | V8 | wasmtime |
|---|---:|---:|
| A number, then a branch for each function | 202 | 499 |
| **An object with a number, then a branch for each function** | 202 | 419 |
| The object, then a table | 477 | 637 |
| The object holds typed code (`call_ref`) | 210 | 2,624 |
| Step 19 (`call_ref` after a cast) | 299 | 1,660 |

The branches are cheap here partly because V8 can inline all three. **Add a row with 20 functions at one type before part E ends.**

**So no `call_ref`.** A function bound to a `const`, or passed as a known argument, is called directly and needs no object (rows 25, 27).

## 4. Function types and calls
**How a call finds its instance**
- *Known set:* branch on the number, and run each function's instance at the call's own argument types.
- *Written type `F`:* call `F.call`, a small shared function like chapter 3's `K.n`. It holds a branch for every function that stands at `F` in the program, a table from 5 up. Each branch runs the instance at `F`'s parameter types and converts the result. It is written after the walks, from a log: "this function went into an `F`".
```vl
function hlf(x) { return x / 2 }
const c = [hlf]
print(c[0](7))                      // 3: a known set, so `x` is an i32
const g: (x: f64) => f64 = c[0]
print(g(7))                         // 3.5: called as an `F`
print(g === c[0])                   // true: the same object
```
**Two function types are one** when parameter types, result and the `?` marks are the same. Names of parameters don't count. Between two different ones (T8.3):
- same parameters, another result: the same object, and `F.call` converts. Everything that stands at the first type then stands at the second. *Not tried: the trial wraps here too.*
- other parameters: a wrapper with its own number that holds the first object. `===` looks through it. It is needed, since `7` must reach `hlf` as the type it was first closed at.
- **A union with two or more function types** keeps the member's number in its box, so `is` can tell them apart. A value that fits several members is refused (T8.3).

**What a slot holds** (T9.14), in place of step 14's rule 8
1. A slot nobody typed holds the *set* of the known functions put there.
2. **A value of a written type `F` stays an `F`.** In a *new* slot (a list literal, a join, a result) that also gets a known function, the slot is a union of the set and `F`, always. An export may decide a refusal or a fact, never a value:
```vl
const g: F = hlf          // hlf(x) { return x / 2 }
const l = [inc, g]
print(l[1](7))            // 3.5, as today. The trial prints 3
```
   *A write into a container that exists already* (`l.push(g)`) has no room to note which one it is: `hlf` as itself and `hlf` as an `F` are the same object. It is refused, as today, unless what is written is itself a known function. This gives up `a4.vl` and `c2.vl`.
3. A slot that only ever gets values of type `F` is an `F`.
4. **A container of known functions may stand at `F[]` or `{ f: F }` as it is,** if every function in it fits `F`, **and only while no module above and no unknown caller can write through that name.** No copy, and its own type doesn't change. That delivery is guarded. Read through that name, an element is an `F`. Kept in a place others write to, such as an imported `box.l: F[]`, it is refused at that delivery, and the message names both (`review/sets/f/x4.vl`).
5. **A write through that name adds to the set of the container itself.** Every function in the set must then fit every type the container stands at, and every call already made through it. The same goes for whole containers:
   - A new literal is built as the set the real slot holds. The walk looks through the name before it types the literal: `d[0] = [(x) => x + 100]` through an `F[][]` (the trial traps).
   - An existing list that is an `F[]` can't go in: later writes to it would skip the set. Refused.
```vl
type F = (x: f64) => f64
function add(c: F[]) { c.push((x) => x + 100) }
const l = [hlf]
print(l[0](7))   // 3
add(l)
print(l[1](7))   // 107, an i32: the set of `l` is both functions
```
Today refuses this. In `programs/a9.vl` the pushed function doesn't fit the list's second type, and the list is refused there.
**What chapter 1 has to change:** `fits.vl` answers yes for `known` at `func` in a "field" place, guarded; `slotKind` gets a kind for functions, so both sorts are stored alike; `storage.vl` gives both the function object in a slot; `putInto` logs function and written type; `brokenBy` asks rule 5 for them as it does for records. About 80 lines.

## 5. Calls that may run a function from above
```vl
// a.vl
export const hs: H[] = []                       // H = { go: () => void }
export function run(g: G) {
  if g.v != null { for h in hs { h.go() }; print(g.v + 1) } }   // must be refused
// b.vl: hs.push({ go: () => { g.v = null } })
```
A call through `F` runs "these functions" only if no module above can put one there. Otherwise it is a call of anything. **`F` is open in a module when**
1. the type of something it exports names `F`: a variable, a parameter, a result, at any depth, also inside another function type; or an exported function has type parameters;
2. a value whose type only the caller knows goes into a place typed `F` (`export function add(h) { hs.push({ go: h }) }`; also into a `let`, and by `x as H`);
3. a value whose type holds `F` at any depth goes to a place only the caller knows: an argument of an unknown function (`export function give(cb) { cb(hs) }`), or a write into an unknown value (`l.push(hs[0])`);
4. or one of its imports, near or far, is open for `F`, for any of these reasons.

**A call of an unknown value inside a stored function counts as a call of anything.** That isn't about openness. In `export function add(r) { hs.push({ go: () => { r() } }) }` the slot is closed and its function known, but nobody can say what `r()` does. An operator, a getter or a `toString` on an unknown value is such a call too.

**A module gets the same answer whoever imports it.** Points 2 and 3 are looked for in `putInto`, the one door every value goes through; the trial looks in single places and misses some. The body of an exported function counts even if no importer calls it.

An exported *type* alone opens nothing. **The second hole:** a generic or un-annotated function of `a` gets instances while `b` is walked. Step 19 looked up `F`'s functions in the module being walked, `b`, and missed the ones `a` stored. The look-up covers the walked module and all below it.

| Rule, on the first 28 programs of `above.vl` | 6 valid ones refused | 22 to refuse, accepted | Valid multi-module repo programs newly refused |
|---|---:|---:|---:|
| Any export: anything (step 19) | 6 | 0 | 0 of 40 |
| The trial's rule: points 1 and 2, in part | 0 | 0 | 0 of 40 |
| "The module and its imports" (the page as it was) | 0 | 9 | not run |

`above.vl` now has 53 programs. Each library also has an importer that only calls `run`, since a wrong rule passes as long as the importer's own code gives it away. **There the trial wrongly accepts 9**: `give`, `into`, `own-calls-hole`, `let-hole` (two each) and `add-generic`, for the reasons above. The rule as written here has not been run. I would build it: about 100 lines, and it answers from the module alone.

## 6. `is`, `match` and facts
- **One function asks every test.** `split(value type, tested type)` gives the members that pass, those that fail, and those that need a look at run time. `is`, `match` arms, `== null`, `== "a"`, `??`, `?.`, `as?` and `as!` all call it and `tests` in chapter 1. A `match` is a chain of `is` in which each arm gets what the arm above left over. Two arms never repeat a test.
- A record that fits several members is all of them (Robert). A box holds one member's number, so the code for `is C` tests every member that is a `C`.
- `is` on a function: a known set is answered for each function by its number; an `F` by its type; several by the box.
- An empty list nothing wrote (T6.1): `is` reads the mark that chapter 3 keeps. A list of small integers is asked by what it stores.
- **Facts:** the eight rules of `chapter-4-facts.md` as they stand, with part 5 above. 8,743 programs of `facts.vl` keep their answers in the trial.
- **For the other pages:** each fact keeps the node that ended it; each test that can't match and each default never used is kept per instance; a function value has an origin, and a call by value applies what the function stores.

**What the trial still gets wrong.** 29 repo tests that step 19 has right:

| Cause | Tests | For the builder |
|---|---:|---|
| Step 19 keeps a separate layout for a record with another function type in a field, and its rounds don't end | 12 | **A layout never depends on a function type.** Chapter 1's layouts must erase it. With records left at the old rule all 12 pass again |
| A value of a written type meets a set, in a join or a captured variable, a round before the set has it | 6 | The meeting needs its own entry in the log of what a round read. An arm of a join is delivered to the declared type first, if there is one |
| Maps made by `Map()` whose value type is still open, delivered at a written type | 5 | Deliver after the element type is known (chapter 3's part D) |
| Accepted now, refused before | 4 | See below |
| `...v` from a readonly view; a list and its element type in one variable | 2 | Spread is a delivery of each element |

**Four tests ask for a refusal that the set rule doesn't give:** `closures/error-generic-fn-list-local-delivered-at-two-element-types`, `closures/error-captured-cell-annotated-const-written-at-other-type`, `generics/error-fn-result-type-param-uses-at-two-types` and `generics/unbound-type-param-result-uses-disagree`. The first is refused only because today stores functions in two ways; accepting it is an improvement. The last two are a rule of T6.1 about type parameters, and the walk must still ask it. The second should be read with T6.1 before it is decided.

Writing through a typed parameter works for lists and maps, not yet for a record field (`programs/c1.vl`, `c3.vl`, `a6.vl`). 128 of the 768 refusals in the grid are a map written with a value of a written type; the other 640 use a readonly record or map, which step 19 can't read.

## 7. Known cases
**471 for chapter 4** (463 one-file, 8 with modules), **128 for chapter 3** re-run. On the trial:

| | Chapter 4 | Chapter 3 |
|---|---:|---:|
| Prints what is wanted | 327 | 90 |
| Runs, no wanted line in the file | 56 | 11 |
| Refused, not built, or other output | 88 | 27 |

Of the 56 I compared the output with the words in the file. One is wrong: D14943 uses `toString` without importing it. D20740 is accepted where a refusal is called right; its set type is finite, so accepting is fine.

**The 88 that stay:**

| Why | Cases |
|---|---|
| **Right already:** a refusal is wanted or the design gives one | D2101, D3321, D3471, D3482, D4060, D16862, D18113, D18300, D18491, D18559, D18712, D18867, D19010, D19177, D19626, D19743, D20177, D20613, D20681, D20682, D3771 |
| **This chapter, functions** | D3230, D16650, D17013, D18284, D19598, D19840, D19909, D20281, D20642, D20645, D20649, D20701, D20702, D20704, D20800 |
| **This chapter, facts and unions** | D18717, D19716, D19955, D20474, D18585 |
| Layouts (chapter 1's `layoutsOf` answers them) | D18109, D18214, D18582, D19573, D20403, D20692 |
| Numbers and constants (chapters 2 and 3) | D18742, D19218, D19303, D19305, D19674, D19764, D19875, D19887, D19923, D19981, D19986, D20013, D20037, D20300, D20303 |
| Start order, names (chapter 5) | D18033, D18338, D18681, D19022, D19645, D19786 |
| `typeof`, `infer`, shape functions, small integers: not in step 19 | the 16 "unsupported" of `kn.mjs` |
| **The wanted line and the spec disagree** | D4081 and D4262 want a tested value kept in a place that forgets the test (N1.2); D19137 wants 4 where T9.14 refuses; D20707 wants an importer to add a new function to an un-annotated export, which T9.14 forbids |

Chapter 3's 27: D20103, D20420, D20451, D20456, D20457 and D20544 compare records of different types (chapter 1 answers them). For this chapter: D16706, D17004, D18106, D18557, D19067, D19446, D19731, D19969, D20264, D20414, D20630, D20646, D20747, D20830. The others are D16984, D2540, D18434, D19862, D18519, D20486 and D20271, chapter 3's own.

Also this chapter's, of the 8 lost tests: `arrays/anon-record-row-keyed-by-its-type` and `types/error-record-join-nested-value`.

## 8. Order and bill
Each part ends with programs the bench can run.

| | Part | Then runs | Lines |
|---|---|---|---:|
| A | `T \| null` as a value: boxes, `== null`, `!`, `?.`, `??`, bare map reads and `pop()`; facts on variables; joins and loops | the `null` rows without `is`; `leak.vl` for `null` | 1,200 |
| B | Unions as values: boxes, shared texts, `split`, `is`, `match`, casts, `==` on unions, generics over them | c4-literal-union; the two lost tests; `tools/core-tests` families unions, match, equality | 1,900 |
| C | Facts on paths: what writes and calls end, guards, rules 1 to 8 | `leak.vl`, `facts.vl`, `jg.py`, `jh.py`: no wrong program accepted | 1,100 |
| D | Lambdas and closures: known functions, captured variables, copies per lambda, facts kept by closures; `map`, `filter`, `some` | c4-closure-argument; 3,028 rows with a lambda | 1,200 |
| E | Written function types: the function object, `F.call`, wrappers, `is` on functions, checks at delivery | c4-stored-function; families fn, null, union | 1,100 |
| F | Functions in containers: sets, `F[]` in place, writes through it; what is open to modules above | `held.vl`, `mixed.vl`, `above.vl` and `review/`, **module programs included**: all right but for listed causes | 800 |
| G | Several modules: the new logs, `F.call` written again only when its set changes, the edit bench, both speed bars | edits of `tools/stop1`; 5,000 random programs, twice on one version | 700 |

- **First pull request A to C, second D to G.** The architecture review comes after F, because F is the riskiest and only touches what D and E wrote.
- **If F needs a rule this plan doesn't have, stop.** (C135 built F in the trial, over up to six modules, without one.) The fallback is to refuse a list of un-annotated functions at `F[]` unless it was written at that type. It loses the 864 programs of the grid that hand on a whole container, and stays right. **Decide it when F has 1,000 lines of its own.** F over modules starts from zero: the trial refuses even a plain imported `add(c: F[])`, so I expect any overrun here.

**The bill.** Measured as in chapter 3: the throwaway's text for each part (`bill.py`), 32 characters to a line, times 1.5 (low) and 2.6 (high, chapter 1's ratio).

| | Low | High | Basis |
|---|---:|---:|---|
| Unions and null | 780 | 1,350 | measured |
| `is`, `match`, casts | 1,080 | 1,870 | measured |
| Facts | 690 | 1,190 | measured |
| Closures | 450 | 780 | measured |
| Function types, calls by value, sets | 870 | 1,510 | measured, with the trial's 200 lines |
| Logs over modules, reuse, `F.call` | 350 | 500 | guess |
| Shared texts and boxes, copies per lambda, speed rows | 250 | 400 | guess |
| Reasons and nodes for errors | 200 | 300 | guess |
| **Sum** | **4,670** | **7,900** | |

I expect 8,800: the table's high sum, 220 more for the corrected part F, 580 for the write to another object, and 65 to remember what a module shows (part 10). If chapter 3 comes out below 2.6, use its ratio. Say so at 8,500, stop at 12,000 (half again as large). With 17,000 to 18,000 at Stop 1 this makes about 26,000, **over the 22,500 cap of `compiler/core/`,** before chapters 5 and 6. The integrator has to raise that with Robert at Stop 1, not after this chapter. If it runs over: `is` on functions in unions (150) and guards that take two arguments (80) can wait.

## 9. Open
- Not tried: no wrapper for a type with the same parameters; shared texts in the core itself; `F.call` with a table.

## 10. The five rules as built (C135)
Built one after another in a copy of the trial. Scripts, generators and programs (`programs/`): `tools/c135/`, README there. **They hold together, and none needed a second new rule.** The study thread attacked them (`chapter-4-rules-study-review.md`): the rules stand, and it broke the build in six places. They are repaired (`r6.py` and `r8.py`) or withdrawn, and what is left is under "Still open". The newest build is `fA.wasm`.

**1. What a module above can reach** (part 5, as written there).
- One question, asked wherever a value goes to a place: is one side a value only the caller knows? If the value is, every function type in the place is open. If the place is, every function type in the value is open, and the known functions in the value are now called by strangers.
- A function that strangers can call is walked once with unknown parameters, even if the module calls it itself. The errors of that walk don't count; its writes and openings do.
- "Runs something nobody knows" is a write of its own (`?`). In a function with unknown parameters it stays `?`; stored as an `F`, or called by a function that has none, it becomes "anything".
- **Known to be too strict in one place:** a literal with one unknown part opens its other parts too. No program in the repository notices.
- **What a module shows is fixed when it is finished.** Instances that its importers make later don't count. Otherwise the answer for one importer depended on which one was read first.

**2. A value of a written type stays an `F`** (part 4, rule 2), and two things the plan doesn't say:
- **A list or map that started empty** takes the written type for all it holds, from any of its uses and in whatever order they come, as T6.1 has it: a value of type `F` written to it, or a place of type `F[]` it goes to, a name included. So `const c = []; c.push(hlf); const d: F[] = c` makes `c` an `F[]`, and `c[0](7)` prints 3.5, as `const d: f64[] = c` does for a list of numbers. A list written `[hlf]` stays a list of known functions seen as `F[]` (part 4, rule 4). A build that let only the written values decide (`r7.py`) went against T6.1 and is withdrawn: it changed 44 of the 83 programs in `review/names/` that today's compiler runs, and refused 13 more.
- **A union of a known function and an `F`** can go to a wider function type or to `F | null`: each arm converts. Three tests need it.

**3. Whole containers written through `F[]`** (part 4, rules 4 and 5).
- A name's type says both: "written as `F`, really these functions". **Each allocation keeps its own form:** a list of known functions stays one, an `F[]` made as such stays an `F[]`. What a name learns reaches both, each in its form.
- A new literal is built at the form of the real container. An existing `F[]` can't become a part of a container of known functions; the test looks at where the value was made, not at its type.
- **Refused if others could write there,** in two cases, both decided from the module alone: the type of something it exports, or hands to unknown code, holds such a container and isn't `readonly`; or the container goes into a variable or field **of another module**. The second is wider than the plan: `reg(l)`, where the lower module only keeps the list and pushes its own lambda (`x2.vl`), is refused too. Accepting it would mean asking every export of the lower module again for each importer. Today refuses it as well. Passing the list down for the length of a call works, through any number of modules.
- **"Others could write" looks through function types too:** a result `() => F[]`, a callback `(xs: F[]) => void`, and a record typed `{ f: F }`. Refused where a module above can use that function type.
- **A container of known functions doesn't go into a list that came as a written parameter:** `function fill(xs: F[][]) { xs.push(fs) }` is refused, because the caller's list may take any function. Without a written type, the caller's list is told.
- **A lambda that uses nothing of the function around it is one function,** not one per instance of that function. Otherwise `function add(c) { c.push((x) => x + 1) }` makes the set grow with each instance, and each instance calls the next: the trial made 6 copies for each call, and about 4 times more instances for each function in between (2,416 for five modules, now 49; six never ended). Un-annotated parameters had this before these rules. **Chapter 4 needs it in part D.** No function around it may have type parameters: `(a) => a is T` differs by instance.

**4. A write to another object keeps the fact.**
- *Objects.* The write ends no fact if either object is one that only one name reaches: a `const` of this body, filled with a record or list literal or `Map()`, also a literal inside such a literal. Its body must never use the name, or a part that holds the object, other than to read or write a field of it. A call on it counts as handing on, `push` and `set` included. So does a field the literal doesn't have (a getter), any use in an inner function, and an export.
- *Literal places.* A write at one literal index or key is no write at another. Keys are compared by value: `m[1_0]` is `m[10]`, and `"\u{61}"` is `"a"`. A `pop`, a computed index and a `const` index end the fact as before.
- *In a called function,* a write to its own such object isn't among what the call writes, and a literal place stays one. `m.set("b", …)` counts as a write of the entry alone, not of the map's inner lists.
- *In a loop,* the write to such an object must still be known at the loop's start, or a fact survives into the next turn. So it is written down under the object's name, and dropped at the end of the function.
- The question is asked when a write would end a fact, and answered from the syntax once per `const`.

**5. Handing on a tested union value** needed nothing new: rule 1 of `chapter-4-facts.md` gives it. What C133 found accepted was the trial without that page's rules. One case differs from today: a value of a third, wider type that came in under one member's name (`a7.vl`). `is S` is now true for it, and handing it on is refused.

| Tried on | Programs | Result |
|---|---:|---|
| `above.vl`, and the review's libraries under three importers | 53, 106 | all right; each library answers the same for all importers but `set1`, where the importer's own call is wrong |
| `mixed.vl` | 56 | all right (48 were wrong) |
| `whole.vl` (new): 10 ways to stand at `F[]`, 5 writes, 1 to 6 modules | 360 | all right |
| `order.vl` (new): a list or map that starts empty, given `hlf`, passed to `F[]`, and given a `g` and a second `hlf`, directly and through the name, in every order | 1,102 | all run; one answer for each set of steps |
| The review's `empty/` and `names/` | 139, 126 | right by T6.1, but `e_nest-F.vl` (below). `empty/` has its expected answers corrected; `names/` was judged by the reviewer |
| The review's `keys/`, `lambda/`, `param/`, `importers/` | 67 | all right but `gen` (below) |
| `held.vl`, with the answers for maps corrected to T6.1 | 2,928 | 2,288 right; 640 not judged, because the parser lacks a form they use |
| `fresh.vl` (new): 27 ways to reach the written object | 354 | all right |
| `handed.vl` (new): 10 pairs of members, 8 ways to hand on | 320 | all right |
| `vary.vl` (new): the first two grids with an export nobody needs, and under three importers | 1,664 | no answer moves |
| Random programs from `tools/core-tests`, every family, one file and split into modules | 16,004 | the same answers as the trial without the rules, but for one program (below); the same answers on a second run |
| `tools/c112`'s programs that must be refused or keep a fact, and C120's leaks | 31,500 | no unsafe program accepted; 279 more valid ones run |

- **The one random program that differs** (`programs/no-fixed-point.vl`) is valid and never settles. The fault is older: the trial without the rules fails the same way when nobody calls the exported function. Rule 1 also walks it when somebody does. The likely cause (read from the message, not proven) is the order of a union's members, `(W4 | K3)[]` against `(K3 | W4)[]`. The merged `compiler/core/` doesn't have that fault: it gave one type for all 2,166 orders of building and joining the types of that program (`union-order.vl`).
- About 3,000 of the random programs are refused because the trial's parser can't read a `readonly` map. They say nothing about the rules.

**What the repository's programs show:** 11,641 that run today. Against the trial before, 25 more run, one wrong output is now right, and one is refused: `closures/user-list-element-0-written-in-generic-of-other-param`, which writes a parameter of type `F` into a list of known functions. Rule 2 asks for that. Of the 1,871 tests that expect a message, two that expect a refusal now run and print the right number: `closures/error-bound-map-of-open-fns-into-wider-parameter` (T6.1) and `functions/error-list-of-records-set-field-alias-written-through-annotated` (rule 3).

**Lines.** Characters of the trial's change, without comments, in the plan's measure (32 to a line):

| Rule | In the trial | Finished, times 1.5 | Times 2.6 | Plan |
|---|---:|---:|---:|---:|
| 1 | 90 | 135 | 235 | 100 |
| 2 | 70 | 105 | 185 | in F |
| 3 | 230 | 345 | 600 | in F |
| 4 | 225 | 335 | 580 | 150 |
| 5 | 0 | 0 | 0 | 0 |
| Remembering part 5's answers | 25 | 40 | 65 | not named |

- Rules 1 to 3 come to 585 lines at 1.5 and 1,020 at 2.6, against part F's 800, which the bill already counts.
- **Rule 4 is over its 150.** About a quarter is literal places (5 functions, 140 finished lines), the rest is fresh objects (11 functions, 440 lines). The split is by function name, so rough. The integrator keeps it, in two steps: fresh objects first, then literal places, and asks to be told if those pass 200 lines. The study thread would do the first in one pass where names are resolved, and expects 350 for the rule.
- With it the chapter comes to about 8,800.

**Time.** `typecheck.vl` with everything it imports (204 modules, 217,463 lines), in C132's trial with these rules moved over, ten runs each in turn: 39.6 s without the five rules, 41.2 s with them, **4.2% slower on average.** The brief allows 5%. The machine is noisy: single pairs range from -3% to +14%, and the standard error is 1.6 points, so this doesn't prove it is under 5%. (Three pairs before the review's repairs gave 1.8%, with the same noise.) CORE-4 should measure it again. The whole checker is accepted, with no error, so rule 4 refuses no read there either.
- **Part 5's question has to be remembered** ("can a module above reach this type?"). The trial asked it afresh at the end of every body, for every export: on the checker's core that took more than 8 minutes, 95% of it in this one question. A finished module's answer never changes, so it is kept; the module being checked is asked once per type and round (`r5.py`, about 25 lines). No answer changes with it, on the grids, 7,400 random programs and 22,800 attack programs.
- Each pass over all instances (for exports, and for functions nobody called) must start at the module's own first instance.

**Still open, for CORE-4:**
- **A list inside a list that starts empty:** `o = [[]]` given `hlf` and then an `F` is refused (`review/empty/e_nest-F.vl`). T6.1 would run it; a small loss.
- **A list filled first and then handed to a `readonly F[]`, a union or a generic function** prints 3.5, where today prints 3 (three programs in `review/names/`).
- **A generic function nobody calls** isn't walked in the trial. So `function thru<T>(x: T, cb: (a: T, b: F[]) => void) { cb(x, fs) }` is refused only in the importer that writes (`review/importers/gen`). Chapter 6's walk with unknown parameters covers it.
- **Required tests:** the generators above, and the review's folders.

## 11. `T | null` as built (CORE-4 part A)

Decisions made while building, by CORE-RULES ("decide from the spec and the plan, write it here").

- **One test, one step.** A value that may be null is a nullable reference in every storage: the reference itself for strings, records, lists and maps, and a one-field box for numbers and booleans. So `== null`, `??`, `?.`, `!` and `print` all read it by one test (`nulls.vl:isNull`). The walk writes "the same value at another type" as an explicit step (`values.vl:heldAs`), typed by the core's types, and `unit.vl:restored` picks the storage step. The walk never names a storage.
- **Facts are on variables only** (part C adds paths). A fact is (variable, type, how often the variable had been written). A write ends it by the count and starts the next one: the variable holds what was written (rule 8). After an `if`, a variable is known as the join of what each arm that comes out knows. A loop that writes the variable ends the fact before its first turn, and nothing a turn shows holds after the loop.
- **A `let` that functions share has no facts**, since any call may write it. A `const` that functions share keeps them. A constant read from another module has none yet.
- **A declaration does not narrow, an assignment does**: `let x: i32 | null = 5` leaves `x` an `i32 | null`, as today's compiler has it.
- **An arm that a fact rules out is not walked** (Robert's ruling of 2026-12-24 08:32Z: skip branches a call's types rule out). An instance is walked at the types of its call.
- **Refused by name for now**: a set element or a map key that may be null; `==` of two values that may be null unless they are numbers, booleans or strings; a list or map that may be null delivered to another list or map type that may be null (a view under null); a function whose inferred result holds its own result.
- **Refused as mistakes**: `x!` where `x` is always null (E8.8); a list literal of only nulls with no place that gives it a type.

## As built in CORE-4c (2026-12-25)

- **Numbers in a box** are a 31-bit hash of the member's layout, the same in every union and module. Two layouts with one number refuse the program; a salt in the hash is the repair if one ever meets it.
- **One look.** `joins.vl:split` answers from the types and `looks.vl:lookOf` from the value; `is`, `match`, `==` and `??` all use the two. A place holds the layouts its slots were given, so a member's test takes each of their numbers (`boxes.vl:tagsAt`).
- **A declaration narrows nothing**: `const j: string | null = "abc"` is still both. An assignment does (N4.1).
- **A test that never holds** is refused where the type is written, and is false where a call gave it.
- **A radix constant beside an `i64`** is the number it spells, also through nested choices (`joints.vl`). Refused by name: one computed from radix constants beside a decimal, where its 64 bits are below zero and the number is not; a cast of a choice whose own condition runs code and that holds such bits (`Value.bits`).
- **A name for a constant** (`const PROC: Kind = "proc"`) is a pattern.
- **What a test shows of a list's elements or a record's fields** ends at a call, and at a write to one of those fields or to an element, through any name. A program that reads on after such a call is refused, though today's compiler takes some.
- **Two tests in a row** each keep what they showed: `r is A`, then `r is B`, leaves a record known as both, in either order.
- **`r is i32[]` for a declared `readonly f64[]`** can never match: a view of numbers is of the type it was written at.
- **An arm after `_`** is accepted and never runs. A warning is owed.
- **Refused by name**: a test between two function types (one storage), and a test for a list where the value may be a `readonly` view of one.
- **Literals** that a value is known to be one of are compared by length or by one unit of text, where that tells them apart.
- `T | T[]` given a list: `T` is the list, unless another argument says what `T` is. The spec doesn't say (T9.6); today's compiler does this.
- A union of whole literals of two widths (`9000000000 | 1`) is worked out at `i64`; every other union of numbers at each member's own type (E3.3).
- A loop that only constants leave is a choice of constants, so `(@B { … }) + 1` works out each way (E9.1).
- **Members that only function types tell apart** have one number in a box (`unit.vl:tagOf`), so a box goes to a union with more function types as it is, and a test between two of them is refused.
- **A record or list that holds a function** is tested by the types of its place where the function is, since storage leaves function types out (`looks.vl:partAt`).
- Page: docs/architecture/core/unions.md.
- **A cast picks by what `is` finds** (`picks.vl`). A bare `as` returns what is left of the value from the function around it, which must have a written result type. Where a call gave the operand's type and it can't be a number, `as i32` is a miss and not a mistake.
- **A cast that can't miss** by what wrote the number (`& 0xFF`, `>>> 24`) is known by `Value.room`, not by a second walk of the expression.
- **A text in a choice** goes to a place of literals by itself (T3.6, E13.2): `return if c { "a" } else { "b" }` is `"a" | "b"` there.
- **New records of the same fields** meet as one record where the fields are numbers, texts, booleans or null of several types (T4.10). A field that holds a list, a record or a function is still refused by name: a function that calls itself would add to it for ever.
- **A string's hole** calls the `toString` of the value's type in the module that declares it (L7.3a), and writes a union by its members. A union that has a part with a `toString` of its own is refused by name, since a value no longer knows which part it came by.
- **A call's own new record** takes the type of the place, also where the function's result type is written; today's compiler refuses that in a join.
- **A tested record or list is handed on** only where its own type takes no more in the parts that both types name (`deliver.vl:agrees`): `u: { v: i32 } | { v: i32 | string }` found to be a `{ v: i32 }` is read as one and goes to no `{ v: i32 }` place, since who holds it as the other may write a text. An untyped parameter gets it with the test as a fact, which a write or a call ends as it does in the caller (`nulls.vl:cameKnown`).
- **A list that a call gave** stays what it is beside a new one of another number type, as a list with a name does (T6.2); it still takes the type of the place.
- **Whole numbers read as decimals**: an `i32[]` that only a `readonly f64[]` member takes is refused beside a member that lists of its layout are stored at.
- **Code that looks at a type** (`match T`, `if T is X`, `refuse`, `infer`) is taken once per instance: only the arm that the type fits is walked (`kinds.vl`). What is wrong with the form alone is said once for a module (`kind_forms.vl`). Page: docs/architecture/core/kinds.md.
- **A type parameter that only the result names** binds from the type of the call's place where the callee looks at it, since its code can't be chosen later (`generics.vl:boundBy`). A function that only passes such a type on is still refused by name.
- **A walk over fields** walks its body once per field, and each copy keeps its own facts, by a node number of its own (`values.vl:factAt`); at most 500 copies in one instance.
- **A write through a value of a type that the function looks at** is refused by its text (T9.11e), whatever the arm.
- **A radix literal alone beside an `i32` and an `f64`** is the decimal number it spells where an `i32` can't hold it (T3.6); one that is computed keeps its `i32` pattern (T2.3).
- **Records built field by field** (S2.3) are CORE-3's (`building.vl`). Mine had the same design and was dropped.
- **A cast never copies** (Robert, 2026-12-26): `as` gives the same list, map or record. Where another holder's type differs inside, the result is read and not kept, and the error prints the copy to write (`words.vl:ofUnnamed`). Lists take `[...(x as! K[])]`; lists of records take a `map` that builds new records, since a spread would share them.
