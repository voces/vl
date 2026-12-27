# New core, chapter 6: errors (design)

Status: reviewed by the study thread (`chapter-6-study-review.md`, `chapter-6-study-review-2.md`). Its two repairs of rules 2 and 4 are built and tested. The last three points of the second review are built and tested too (C129): on the 1,207 refused programs every error is the same as before, and no correct program is newly refused.

From C111 and C126, 2026-12-24. Read-only study: nothing in the repo changed. Tools, data and the throwaway code: `tools/c126/`, and `tools/c111/` for the tallies.

## Answer

- **Size: I expect about 12,300 lines, in a range of 7,000 to 18,500.** Stop and ask at 16,000. Tests aren't counted. 2,320 lines of throwaway code are measured, for the rule, five of 22 groups of messages and ten of 18 typed warnings; the rest is judged from them (part 4). It was 11,000 before the warnings were tried: they cost more than I had judged. The earlier 7,500 counted throwaway lines as if they were finished ones. Chapter 1's finished code has 2.6 times the text of its throwaway, and that is most of the difference.
- **One rule for whose error it is** works, also across files. In the throwaway build it puts an error on today's line for 1,920 of 2,541 errors in 1,090 test files, 1,275 of them at exactly today's column. The rest is mostly rules the prototype lacks, follow-on errors, and cases where today doesn't agree with itself.
- **An unrelated file changes no error's place.** In 1,142 refused programs (2,391 errors), importing one that uses the same kinds of types moved nothing. It did change the order of types inside some messages, which needs a rule (part 3).
- **6 of 11,641 correct programs are refused** by what was added for this study, each for a known cause (part 4).
- **None of the four groups needed another repair of the rule in part 2.**
- **Functions nobody calls lose nothing by design,** given rule 2 below. `after-a1.md` expected the new core to find fewer errors there. The missing kinds I read are rules not built yet.
- The walk records **data, not text**. That is cheap if every chapter does it from the start and costly to add later, so part 5 matters now.

## 1. What today's compiler says

14,278 files in `tests/cases` and `tests/fixtures`, run through `vl check`. A *form* is a message with its names, numbers and quoted code removed; types inside a sentence still make several forms of one message. *Files* adds up the files of each form, so a file with two forms counts twice. Nearly every one is pinned: the cases hold 4,176 `@error-at` lines, each with a position and the start of the text.

"Chapter 1 has it" says whether `deliver`, `tests`, `brokenBy` or the annotation reader already answer what the message needs.

| Question | Forms | Files | Chapter 1 has it? | Rule or kindness |
|---|---:|---:|---|---|
| Doesn't fit | 89 | 752 | Yes: `why`. The way down to the differing field is found again from the two types | Rule; "write `as!`", "it may be null" are kindness |
| Container shared at two types | 150 | 241 | Yes: `container`, `stored`, `readonly`, `proved` | Rule; the advice to copy is kindness |
| Operator not defined | 121 | 247 | No, the walk knows it | Rule |
| No such member, may be null | 123 | 218 | Field and method names yes; std's no | Rule; "did you mean" is kindness |
| Unknown, repeated or reserved name | 45 | 163 | No, scopes | Rule; "import it from std:fmt" is kindness |
| Function values | 51 | 109 | Mostly: a function's parameters are slots, so it becomes "doesn't fit" | Rule |
| Only today's storage or emitter | 45 | 103 | Not needed | Neither: see "Drops" |
| Types as written, bounds | 37 | 101 | Yes, `annotations.vl` reports these itself. Bounds no | Rule |
| Start order | 27 | 96 | No, chapter 5 | Rule |
| Match and patterns | 45 | 82 | Yes: `tests` | Rule |
| Can't infer a type | 29 | 64 | No | Rule |
| Argument count and names | 40 | 62 | No, the walk knows it | Rule |
| Writes to a `const` or a read-only view | 38 | 60 | Views yes, `const` no | Rule |
| Constants out of range | 29 | 58 | Literals yes (`lossy`), arithmetic no | Rule |
| Print, holes and `==` | 28 | 55 | No | Rule |
| No value (`void`) | 30 | 53 | `NOTHING` yes, "a path returns nothing" no | Rule |
| Export that needs annotations | 3 | 48 | No | Rule |
| Getters | 38 | 44 | No | Rule |
| Loops and ranges | 26 | 41 | No | Rule |
| `as?` that returns early, casts | 22 | 42 | Partly | Rule |
| Intrinsics, extern | 15 | 20 | No | Rule |
| Others, a few files each | 147 | 187 | Mixed | Mixed |
| Parse and import | 149 | 275 | Stays as it is | Rule |

**Warnings, infos and hints** (40 codes):

- **`lint.vl` stays whole** (4,320 lines, 22 of the codes, among them unused names, `prefer-const` and shadowing). It imports only the syntax tree and the name table, never a type.
- **18 codes need types** and move to the new core: `dead-test`, `dead-null-test`, `dead-coalesce-default`, `dead-coalesce-left`, `dead-optional-chain`, `dead-non-null-assertion`, `redundant-type` (1,269 files), `contained-arm-is-test`, `collapsed-arm-value-test`, `same-type-members`, `test-cannot-tell`, `discarded-tail-value`, `return-void-value`, `deep-record-compare`, `divide-by-zero`, `fraction-exact-cast`, `prefer-match`, `inferred-export-param`.

## 2. The rule: whose error is it?

The new core checks a function's body once for each set of argument types, so one mistake can show up many times, and a wrong call shows up inside the function it calls.

1. **The function's own error.** A place in a body is the function's own mistake only if **every walked instance is wrong there, and so is a walk with its un-annotated parameters unknown** and each type parameter known only by its bound. Then it is reported there, once. If one call is right there, the mistake is the other call's.
2. **Parts no instance reached.** After a module settles, each of its functions with a statement or branch that no instance reached is walked once with unknown parameters, and errors in those parts are its own. A function nobody calls is the case where nothing was reached. The cost falls on such functions only: 2.7% in total over 2,288 correct programs, measured by the reviewer with the match rules included. **This walk is one more caller:** a mistake inside what such a part calls is placed by rule 4, and one in a function written there is the function's own, also when nothing there calls it.
   - An **element** no value has reached yet is as unknown as a parameter, so nothing put into it is a mistake. The list itself is not: `let xs = []; xs = 3` is refused.
   - **A project's own modules are always walked this way,** imported or not. **A dependency** (D4.7: a module under another root, with its own `vl.json` or `.git`) doesn't show errors of a function that nothing reaches, its signature included. The function is still walked if it writes a binding the program reads, since that gives the binding its type. Its errors stay in the module's record, and printing decides whether to show them, because the same module can be the project itself elsewhere. Two correct programs need this.
3. **What an unknown is.** It fits everything and raises nothing, also inside another type (`{ v: unknown }`). After `a is string` it is a `string`.
4. **The call's error.** Otherwise the argument types caused it. Go up to the first call whose arguments don't depend on the caller's own un-annotated parameters (top-level code never does), and report at the argument to blame. That argument is found by making one parameter unknown at a time: if the error goes away, it is that one. If no single one decides, as in `a * b`, report at the call. **The answer is kept per instance, not per function:** `pick(1, "s")` and `pick(true, 1)` can have different arguments to blame. **Each module has a budget** of placing walks: as many as it has live instances, and 64 more, since a small module would otherwise name the wrong argument. When it is used up and no argument is known to be at fault, **the error doesn't climb**: it is reported at the first call, with the words for the whole call. That call is on every path from the mistake, so it is never an unrelated one. (The build climbs here and can blame a correct call: `tools/c126/review/two70.vl`.) Errors are placed in the order of the calls, so the first ones in a file are the exact ones. Halving the set of parameters finds the argument in about 4 walks where 8 parameters now take 8. A method's receiver isn't counted as an argument (the build still counts it).
5. **A function written in place answers for its own parameters.** In `xs.map((x) => x.foo)` the error is at `x.foo`, not at `xs.map`. An error decided by what it **captured** goes to the instance that made it, and on from there by rule 4: with `function make(a) { return () => a.length }`, the mistake is the call `make(3)`. A closure that captures nothing is shared by all its makers, so each of them is asked.
6. **A function delivered to a written function type is checked there,** parameters and result, not at a later call. The error is at the delivery, and rule 4 applies to it when the function came in through a parameter.
7. **std never gets the blame.** Go up until the code is the program's own.
8. **Endless instances** (a call whose argument type is built from its own) is always the function's own error.
9. **Repeats.** One call and one argument give one error, with the first mistake in the text and "and 2 more in `take`". Different calls are different errors, as today.
10. **How it reads.** The message, then where in the body: "argument 1: no field `length` on i32 (`len0` reads it, at 5:27)". It names the function that holds the mistake, not every function on the way. The editor gets that place as a second location.
11. **Silence after an error.** A value that has none because of an error raises no more of them. Today `print(xs.map((x) => x.foo))` also says "print expects …, got <error>[]".
12. **Order:** by place in the text, module by module.

**Between modules**

- A module's own errors (rules 1 and 2) are settled from its own calls and its imports', and kept in its record. **An importer's call never adds an error to another module:** if the record doesn't have it, it is reported at the importer's call.
- An error whose cause is in another module goes up through as many modules as it takes, to the call that is wrong.
- A module after a faulty one is still walked, so both report.

**Warnings are the other way round:** one is given only where every walk of the body agrees. A test that is always false for `i32` but not for `string` is not dead.

**Checked on the build:** all the reviewer's programs come out as asked, and so do five small programs of several files (`tools/c111/xmod/`): a function relayed through a middle module, a closure made in a library, a type parameter's bound in a library, a branch no call reached, a delivery in a library, and std functions given a bad callback or value. The existing tests hardly cover this: of the 159 with imports outside `known/`, 49 stop at parsing or importing today and 28 aren't supported by the build. In the 51 that both refuse, 85 of today's 109 errors are on the same line, and the reviewer found only one test with a body error reached from another module. Chapter 6 needs these programs as cases.

### Real cases

Places are line:column, from `tests/cases`. "New" is what the throwaway build reports. Wording is shortened.

| Case | Today | New |
|---|---|---|
| closures/error-hole-fn-in-record-field-judged-at-field-call | 9:12, 10:16, 12:13, 13:7 no `.length` on i32 (`len0`, 5:27) | 9:7, 11:7, 12:7, 13:7, the same. Today's 10:16 is where the record is built, the new 11:7 is the call that uses it |
| generics/error-generic-fn-to-hole-param-result-type | 9:1 `r`: expected i32, got string | 9:6, the argument |
| closures/error-hole-fn-choice-bound-arm-body-off-type | 6:33 `*` not defined for string and i32 | 7:9, the argument `"abc"` that made it a string |
| closures/error-forwarded-hole-fn-called-off-its-type-list | 13:12 `+` not defined for f64 and string | 13:1, the call: both arguments share the blame |
| closures/error-generic-field-written-lambda-called-in-generic-body-misfit | 7:7 a call through `r.f` passes i32 to a function that takes `string` | 7:9 argument 2: expected string, got i32 |
| closures/error-choice-of-closed-differing-results-at-closed-delivery-not-admitting | 8:13 cannot deliver this choice as (i32) => string | 9:33 `g` doesn't fit (i32) => string, because of `inc`. The choice at 8:13 is fine by itself |
| closures/error-closed-fn-of-other-param-type-written-to-let-of-hole-param | 10:12, inside `go` | 13:1, the call `go(same, dbl)` |
| closures/error-generic-handed-back-to-a-destination-it-cannot-meet | 4:27 and 7:36, both in bodies | 10:6, the argument `t5`, once, naming the delivery at 7:36 (rules 4 and 6) |
| functions/error-hole-index-store-param-handed-a-string | 5:3, in the body | 8:10, the argument `"s"` |
| functions/error-hole-push-param-handed-a-literal-union | 6:5, in the body | 10:10, the argument |
| functions/error-hole-lambda-delivery-demands | 13:20 no field `x` on P | 14:12, the argument `g` of `useP(g)`, and 18:12, the same for `useI(k)` |
| functions/error-hole-param-concrete-fn-handed-at-two-types | 6:1 one error | 6:6 one, "and 2 more" (rule 9) |
| functions/error-fn-value-to-hole-param-wrong-arity | 12 errors at 28:7 to 39:7 | 11 of the 12, each at the argument (28:14 …) |
| generics/error-binop-pin-argument-anchored | 31:20, 32:17, 33:18, 34:13 | 31:20, 32:13, 33:18, 34:19 |
| generics/error-coalesce-hole-default-at-pin | 25:7, 26:7, 27:7, 28:7 | 25:12, 26:11, 27:11, 28:12, the arguments |
| generics/error-declared-return-hole-vs-body-at-pin | 41:12, 45:12, 49:12, 56:12 | the same four calls, at the argument |
| generics/error-hole-call-through-nullable-field | 15:1, 17:1, 22:1, 23:35 | 15:12, 17:13, 22:13, 23:35 |
| generics/error-hole-field-else-arm-write-ends-remainder | 51:1 to 54:1 | 51:9, 52:10, 53:12, 54:14, once each |
| generics/error-lambda-recursion-grows-hole | 9:12 and 16:10, the recursive calls | 9:12 and 16:10, by rule 8 |
| generics/error-arg-demand-at-method-pin | 8:7 expected i32, got string | 8:7 |
| constraints/error-member-on-field-member-alias-bound | 17:50 and 19:62, in the bodies | 17:48 and 19:62, in the bodies |
| arrays/error-void-result-list-from-call | 9:12, 10:1, 16:12 | 9:19, 10:8, 16:22, the callbacks |

The case names and places come from `tools/c111/twenty.mjs`.

**What the cases teach:**

- Where today points into a body "in the call of `st`, at 8:7", it does so for some kinds of mistake and at the call for others. The rule makes that one habit.
- **The two cases that were worse are right now,** because a function is checked against the written type where it is delivered (rule 6). Chapter 4 has to do that check.

## 3. The shape

**The walk records a question and its facts.** The throwaway build has this for two groups:

```vl
type Asked = { q: "misfit", place: Place, from: i32, to: i32 }
  | { q: "absent", name: string, on: i32, use: "read" | "write" | "call" }
  | { q: "maybe null", name: string, on: i32, use: "read" | "call" }
```

- An error is `{ asked, at }`, where `at` is the syntax node of the **value or name** that is wrong. Recording the value and not the statement took exact matches from 683 to 1,001 in one step.
- **One file makes every sentence** (`words`), from the question, after the walk has settled. It asks the types what it needs, such as the way down to the field that differs. It never affects the walk, and nothing reads facts back out of a sentence.
- **Members of a union are shown in an order that comes from their content or from the source,** never from the order in which types were first seen. The build prints `1 | 2`, and `2 | 1` once an unrelated file is imported. The same goes for the number it prints to tell two equal names apart.
- **Three steps after the walk:** *collect* the errors of every function that is reached, *place* them by the rule, then *say* them. Machine output and quick fixes read the question, not the sentence.
- **`annotations.vl` keeps its own texts.** Its problems have one place each and belong to no call, so changing them buys nothing.
- **A type is shown as the program knows it,** never as one of the layouts it is stored in. The prototype printed `{y: i32, zzz: string}` for a `P`.
- **Typed warnings** are recorded the same way, with a yes or no for each walk of a body, and joined at the end.

## 4. The estimate

**Measured**, formatted with `vl fmt`, net of what was replaced. Tests aren't counted. "Before" and "now" are today's errors that the build has on the right line; the last column is test files in which every error of the group is.

| Part | Lines | Errors before | Now | Files |
|---|---:|---:|---:|---:|
| Collect, place and merge errors, one record per module (rules 1 to 9) | 434 | | | |
| The two repairs: callers indexed, blame per instance, budget, the unknown walk as a caller | 65 | | | |
| The last three points of the second review: no climbing without a known argument, dependencies, halving | 70 | | | |
| Words for "doesn't fit", shared containers, "no such member", "may be null" | 262 | | | |
| Match and patterns | 266 | 24 of 100 | 84 of 114 | 39 of 63 |
| Unknown, repeated or reserved name | 433 | 108 of 201 | 171 | 86 of 112 |
| Constants out of range | 119 | 89 of 129 | 102 | 32 of 41 |
| No such member, may be null, operators' words, why a tested value may be null again | 195 | 220 of 251 | 220 | 99 of 118 |
| **Sum** | **1,844** | | | |

(C111 counted 100 match errors by another pattern; its build had 76 of the 114.) The member group was already on the right line. What it lacked was the sentence and the exact place: 20 errors were at today's column before, 159 are now.

**What the four groups showed:**

- **Names need a pass of their own** over the syntax tree, 316 lines. It is the only group that did, and it cost twice my guess for rules and words together. Constants came out at less than half of theirs. Single guesses are that uncertain; the sum of the groups was off by much less.
- **A message form costs 2 to 6 lines**: constants 119 for 51 forms, match 266 for 65, names 433 for 68, about 4.4 on average.
- **What is left in each group is mostly not its own**: rules for small integers, sentences about shared records, forms the prototype can't walk (`infer`, field walks).
- **Newly refused correct programs: 3 by names, none by the other groups.** Two are the uncalled library functions above, one is an `infer` name inside a map key.

**From throwaway to finished code.** Chapter 1's finished code has 2.6 times the text of the throwaway files it replaced, and it does more than they did. It is the only ratio there is. I use 2.6 for the expected figure and 1.5 for the low one, as chapters 3 and 4 do.

**All of it**, in throwaway lines until the last rows:

| Part | Lines | Like | Basis |
|---|---:|---|---|
| Built, as above | 1,844 | | Measured |
| The rest of the four built groups | 150 | Itself | 12% to 26% of each group's errors are left |
| The 114 forms no group holds (never, overloads, `{}`, fields shadowing methods) | 200 | Constants: small rules, each alone | Judged |
| Getters | 150 | Names: rules on the declaration | Judged |
| Can't infer | 130 | Match: the walk knows it, but has to say why | Judged |
| Doesn't fit, the special cases (spread, extra fields, `self`) | 120 | Members: words more than rules | Judged |
| Types as written, bounds | 200 | Names. 48 of the 200 errors are one rule: a float literal can't be a type. With a type beside its base (T10.2) and map keys (T7.3), which the build wrongly accepts | Judged |
| Shape functions as values, field walks | 40 | Names | Judged |
| Function values | 120 | Members. Chapter 4 has the rule | Judged |
| No value (`void`) | 110 | Match | Judged |
| Operators, the rest | 100 | Members: 264 of 330 are on the right line | Judged |
| Loops and ranges | 100 | Constants | Judged |
| Intrinsics, SIMD, operator declarations | 100 | Constants | Judged |
| Exports, imports, `extern` | 90 | Names | Judged |
| Casts, `as?` that returns early | 90 | Members: 114 of 158 | Judged |
| Writes to a `const` or a read-only view | 70 | Members: 55 of 76 | Judged |
| Argument count and names | 70 | Members: 49 of 76 | Judged |
| Shared containers, the rest | 60 | Words only. Chapter 3 has the rule | Judged |
| Print, holes and `==` | 60 | Members: 68 of 77 | Judged |
| Start order | 60 | Words only. Chapter 5 has the rule | Judged |
| Only today's storage or emitter | 0 | See below | |
| Ten typed warnings | 477 | See below | Measured |
| The other eight, and what the ten miss | 270 | See below | Judged |
| **Throwaway lines** | **4,611** | | 2,321 measured |
| times 2.6 | 11,990 | | |
| Fixes, second locations, machine output | 300 | Nothing built | Judged, as finished code |
| **Total** | **12,290** | | |

- **Low, 7,000:** 1.5 instead of 2.6 (6,920), and little for the last row.
- **High, 18,500:** the judged groups cost twice as much (17,900 at 2.6), and 500 for the last row. It passes the 16,000 where the chapter stops and asks, so that stop now means something.

**What would move it**, largest first:

1. **The ratio.** Each 0.1 is 460 lines. Chapter 2's real figure replaces 2.6 as soon as it is known. Text inside quotes doesn't grow when code is finished; leaving it out takes off about 300 lines.
2. **The 2,290 judged throwaway lines** for what isn't built. Names was twice its guess.
3. **`redundant-type`**, more than half of the warnings by itself. It still misses a fifth of today's.
4. **Two groups look low** to the reviewer: can't infer (200 throwaway lines, not 130, since it has to say where a type would have come from) and types as written, which has since gone up to 200.
5. **Wording.** Keeping today's special advice, form by form, would add most to "doesn't fit" (532 forms) and shared containers (161).

**The typed warnings, tried (C129).** 18 kinds need types. Ten are built, in the same copy, and compared with today's findings on the 10,685 test programs that both accept.

| Kind | Lines | Today | Found | Extra |
|---|---:|---:|---:|---:|
| What all of them share: an answer per walk, and a join that needs every walk to agree | 73 | | | |
| `dead-test` | 68 | 226 | 189 | 328 |
| `redundant-type` | 285 | 2,264 | 1,824 | 609 |
| `dead-coalesce-default` | 16 for four | 251 | 240 | 653 |
| `dead-coalesce-left` | | 204 | 173 | 106 |
| `dead-null-test` | | 39 | 36 | 471 |
| `dead-optional-chain` | | 22 | 10 | 0 |
| `contained-arm-is-test` | 35 for four | 74 | 62 | 296 |
| `collapsed-arm-value-test` | | 8 | 8 | 256 |
| `deep-record-compare` | | 87 | 44 | 0 |
| `divide-by-zero` | | 22 | 8 | 4 |
| **Ten kinds** | **477** | | | |

- **A warning about one expression is almost free: about 5 lines each** once the join exists. The walk already knows the answer.
- **`redundant-type` is different.** Every value needs a second type, the one it had before its place asked for one. That is why it costs 285 lines, and today 668.
- **The eight not built, 170 lines judged:** `prefer-match` 45, `same-type-members` and `test-cannot-tell` 40 together (they need point 23 below), `discarded-tail-value` 30, `fraction-exact-cast` 25, `inferred-export-param` 20, `return-void-value` and `dead-non-null-assertion` 10 together. Another 100 for what the ten miss.
- **Time:** all ten together add 2% to 8% to a check, measured on 40 large test programs.

**The extra findings, by cause.** Each needs a rule before chapter 6 is done, because an extra warning on a correct program is the worst result:

- **`dead-test`, checked by running:** I put a `print` in each arm said to be dead. Of the 214 that could be tried, 177 never ran. 37 did: nearly all are tests of `Json`, where the new core drops a special case (Robert, 2026-12-24), and three are wrong values in the prototype.
- **`redundant-type`, checked by running:** without the annotation 590 of the 609 programs print the same, 14 are refused and 5 print something else. Those 19 are the false ones left. They are literals whose width the annotation chooses, places where today's compiler has a limit, and parameters or lists that took their type from the annotation (point 18 below).
- **Exported names** must never get `redundant-type` (D3.3). The build still reports them, which explains some of the 609.
- **The null warnings** are true but unwanted. Most of the extras read an entry just written, as in `m["k"] = 7` and then `m["k"] ?? 0`. Today that default is even required. Point 24 below marks such facts, and the warnings have to skip them. Some others are in functions with un-annotated or type parameters, where D3.1 forbids these warnings altogether, so no walk is needed there, only a look at the function.
- **`contained-arm-is-test` and `collapsed-arm-value-test`** ask too little. Today warns only for records, and for a literal that a written union had swallowed (point 23). The build warns for every test of a value, also for `is string[]` on an `(i32 | string)[]`, which is a real test and must never be warned about.
- **Not checked by running:** the extras of the eight smaller kinds. I read a sample.

**What needs no lines**

- **Only today's storage or emitter needs these** (38 forms, 124 errors, 78 test files). Each program runs in the new core or falls under a plain "doesn't fit", unless the spec says otherwise:
  - "union members … have the same runtime representation, so `is` cannot tell them apart", for lists, records and functions stored alike, and "`is` cannot tell … yet"
  - "an object value of shape … drops the field …: type-valid but not yet supported"
  - "a function of type … cannot be used as …: calling it through that type needs …", and "a handle to it reaches a function literal on line …"
  - "a map of functions keyed by a non-string type is read through an un-annotated parameter"
  - "the element type of … is still open here", "through a call the checker cannot follow", "a function returning a generic function is handed to a lambda"
  - "an existing record keeps its own record layout where it is delivered"
  - "shape functions are not built yet", when field walks are built (chapter 5)
  - **Not in this list although the tally puts them there,** because they are rules of the language: "a … -keyed `Map` is refused", and "same runtime representation" for a type beside its own base (T10.2, `types/newtype-base-union-rejected`). Both are counted with "types as written".
  - **Read against the spec, one by one, in `refusals-that-go.md`:** 20 files should run, 43 must stay refused and 4 are for chapter 4. The build wrongly accepts 25 of the 43, and the table above now has lines for those rules.
- **Two of today's rules say these twice.** In 32 places one mistake gets two different errors at the same column. Rules 9 and 11 leave one:
  - "expected K, got …" and "they store field … differently"
  - "is not …: they store field … differently" and "cannot be delivered as … here: the assignment on line …"
  - "expected …, got …" and "a function of type … cannot be used as … here"
  - "a default value must be a literal …" and "undeclared identifier"
  - "takes its type from its uses, and they conflict" and "argument 1: expected …"
  - the same operator error once per instance, with the types swapped

  Only the first three pairs save lines, because they are whole second mechanisms today.

**The 6 correct programs refused:** the three above; a map as what is matched; an unknown inside a union in a record field; and a type parameter's `refuse` branch that runs in the unknown walk.

**What the 15,000 to 40,000 assumed**, as far as I can tell, is today's way: sentences made where the mistake is found, and a second mechanism to carry a callee's demands back to the call. The rule in part 2 replaces that second mechanism.

**What could break the estimate:**

- Matching today's sentences. The `@error-at` lines pin the start of each text. Grade the new core by line and question until the switch, then rewrite the expected texts by script and read the differences.
- **Time on wrong programs is settled for the shapes tried.** With the index of callers and the budget, 40 functions called with 40 types take 189 ms wrong and 174 ms right with 2 parameters, and 471 against 400 with 8 (1,472 without the budget). 800 functions, each called wrongly, take 311 ms against 192, and one function with 800 wrong callers 222 against 151.
- The prototype did not support 123 of the 1,858 files, and 17 crash it or never finish.

### Drops a user would notice (for Robert)

None of these needs an answer before chapter 6 starts.

1. **An error caused by an argument is always shown at the call.** Today some are shown inside the function.
2. **The special messages for sets of functions go** ("cannot write 'inc' to an element of 'ys': a call through it at (string) runs it"). They become "doesn't fit" or an error at the call.
3. **The advice for shared containers gets shorter.** It says to copy, or to take a `readonly` list, without spelling out the copy.
4. **20 test programs that only today's storage refuses start to run**, for example `is` between two maps that are stored alike. 43 stay refused, and 4 are for chapter 4 (`refusals-that-go.md`).
5. **A function that is wrong only for some argument types is accepted when no call uses those.** Today `function f(a) { const x = if a is string { 1 } else { "s" }; return x * 2 }` is refused even if only `f("q")` is called. The new core accepts that call and refuses `f(3)`. If nothing calls `f`, it is refused, and it becomes accepted once `f("q")` is there.

## 5. What chapters 2 to 5 must keep

For the CORE-2 brief:

1. **Every error is a question with facts.** No sentence is made in the walk. One `words` file, even if it is plain at first.
2. **Every error has the node of the value or name that is wrong.** `deliver` and `putInto` take that node from their caller.
3. **An instance keeps its own errors, and its calls with their places** (callee instance and call node). Without the second there is no way up to the caller.
4. **A function can be walked with chosen parameters unknown,** at any time after the walk has settled, without changing the record. "Unknown" fits everything and raises nothing, also inside another type.
5. **A type parameter with a bound is known by its bound** in that walk.
6. **A function reaching a written function type is checked there,** parameters and result, not at a later call (chapter 4).
7. **Each typed yes or no that a warning needs is kept per instance:** a test that can't match, a default never used, an annotation equal to the value's own type.
8. **A literal's own text can be reached** from its node, for "got 3" and "got "x"".
9. **Types are named from what the program knows,** never from the layouts table.
10. **Errors in a module's record hold types by content.** A place is a declaration and an offset in it, second locations too, so an edit above `f` in `lib.vl` doesn't move `main.vl`'s kept error.
11. **Why a fact ended, and where:** the node of the write or call that ended it, kept with the fact. 60 test files quote "is no longer narrowed … the call to `g` on line 3". The build has lost it.
12. **Which instance made a closure,** and at which node.
13. **Which statements and branches of a body no instance reached.**
14. **What an unknown is after a test:** the tested type.
15. **Errors come from the last round only,** never from a half-settled one.
16. **One error can need two places in two modules,** as `brokenBy` gives them.

Found by building two of the typed warnings (C129). Each is a fact a walk has for a moment and then loses, so the chapter in brackets has to write it down:

17. **The type a value had before its place asked for one,** per node, or "unknown" where the asking made it: a literal, an empty list, a call that uses the wanted type (chapter 2; chapter 3 for lists and maps). `redundant-type` is this type compared with the annotation.
18. **What first gave an open type its type:** which annotation or delivery (chapter 2 for parameters, 3 for list and map elements, 4 for functions). An annotation that did so is not redundant.
19. **Each test's answer per instance and node:** always, never or open, the same for what is left at each pattern, and for `??`, `?.` and `== null` whether the left side can be null and whether it is only null. From the last walk alone, not from a quiet or repeated one (chapter 4; the plain tests in chapter 2).
20. **The declared type of a tested place beside its fact.** A test its declared type rules out is an error; one that only flow rules out is a warning (chapter 4).
21. **For a container annotated and started empty, every use and the own type of each stored value** (chapter 3).
22. **"Nothing was ever put in" kept apart from "unknown"** for a container's elements (chapter 3).
23. **A union's members as written,** before members of one shape are merged (chapters 1 and 4). `same-type-members` and `test-cannot-tell` need them, and so do messages.
24. **A fact that came from a write to an element or a field, marked as such** (chapter 4). After `m["k"] = 7`, the default in `m["k"] ?? 0` is truly never used, but today's compiler is silent there, and correct programs do it often.

The unknown walk of point 4 can also say "no" to a warning, for functions with type parameters and for closures inside them. A warning is shown only if no walk of the body says no.

## Order of work in chapter 6

**The tests exist** (C138): `sh chapter-6.sh` in `tools/core-tests/` plants 77 kinds of mistake in real programs, several at once, and wrong calls graded by the rule of part 2. Its README has today's score, which is the bar. `BASE=` shows only what a change moved. `mistakes/rules.tsv` lists the spec rules with few or no refused tests.

1. The question type, `words`, collect and place, with the programs of several files as cases. Grade by line and question over the refused programs.
2. The missing rules, largest group first, each with today's cases as the tests.
3. Typed warnings: the shared join and the null warnings first, `redundant-type` last. If the chapter reaches 16,000 lines, that one can wait until after the switch. The reviewer suggests a cheaper way to try first: walk an annotated binding's initializer once more with nothing asked, and compare.
4. Read every sentence once against `messages.md`, then rewrite the expected texts.

Done when every program today refuses is refused at the right place or is listed with the reason, the 411 above are at zero apart from that list, an unrelated module changes no error, no correct program takes longer to check, and, within the budget of placing walks, a wrong one takes at most twice as long as the same program without its errors.

## Decisions made while building (CORE-6b)

- **An exported function that nothing calls** is refused where its body leaves the type of a parameter open. The core walks the body with each of seven types (`i32`, `i64`, `f32`, `f64`, `boolean`, `string`, `i32[]`) and refuses it where more than one fits, unless one of them takes all the others (`const m: f64 = x` pins `f64`). Where none fits, the one type that its uses want pins it (`h(x)` with `h(r: R)`), and several are said to disagree. More is accepted than today: `export function t(x) { print(shout(id(x))) }` only fits `string`, so it runs, though today's compiler asks for an annotation.
- **Sentences** follow today's words where the walk has the facts (`compiler/core/place_words.vl` reads the place and the literal from the text). A list that would have to widen says what to write in one sentence: ``a list never widens: copy it with `.map((x) => x as f64)`, or, to only read it, declare the place `readonly f64[]` ``.
- **Not copied from today**: the 0-based position in "`foo` here names a const at 7:2"; "an integer-spelled binding cannot take f64" (the cast note says it).
- **The core never writes `as!`**: a trap needs the print imports, which the compiler's module doesn't have, so the tooling compiler would build and then fail to load.
- **A type parameter named like a built-in type** hides it, as the module rules say (docs/spec/modules.md, the Status note of M5). Today the built-in wins, so `generics/type-param-shadows-builtin-application.vl` runs today and is refused by the new core.
- **An assignment's value** has its right side's own type: with `let w = 0.0`, `narrow(w = seven())` passes an `i32`.
- **A constant's zero divisor** is judged at each read (T2.4). `const q = 5 % (0xFFFFFFFF + 1)` is fine where an `i64` reads it. In `function r(x) { return x % (0xFFFFFFFF + 1) }`, `r(7)` is refused at `i32` (D6.4); today it traps when run.
- **A program that does not parse** gets its parse errors only. Today also checks the types of what was read.
- **Left out for now**: where a list or map got its element type ("inferred as i32 from its first use, at 5:1"), and "`f` ends in a call with no `return`" beside a `void` value.
