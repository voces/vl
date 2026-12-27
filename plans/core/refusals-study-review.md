# Review of the typed warnings and of the refusals that go (C129)

From the design study, 2026-12-24. Pages: `refusals-that-go.md`, `chapter-6-errors.md` parts 4 and 5, `total.md`. Programs: `tools/c129/review/`. I built the trial.

## Verdict

- **Question A is not for Robert. The spec already answers it: refuse.** Three of its 7 files move to "must stay refused", and four belong to chapter 4 (section 1).
- **The trial accepts more than question A says,** and there it changes numbers elsewhere in the program (section 1).
- **The join of warnings holds.** I found one kind of false warning, on exported names, and D3.3 forbids it by name (section 2).
- **Halving holds** (section 3). **The price is fair** (section 4).

## 1. The lists

**Question A: may a literal take its type through a function that returns it?**

T4.5: a fresh record is "an object literal at the delivery or a binding that holds only one", and "only a record nothing else holds may widen". The result of `named()` is neither: `k` still holds it. T3.2's text is closer still: "a list or record literal returned unannotated keeps its literal element and field types", so delivering it to a wider type "is refused … unless the return says" the type.

It is also the better answer. The trial raises the literal wherever it can trace it, and a line far away changes what another function prints:
```vl
const k = { v: 3 }
function half() { return k.v / 2 }
function named() { return k }
print(half())                      // 1, and 1.5 once the next line is there
const w: { v: f64 } = named()
```
| Program | How `k` gets there | Today | Trial |
|---|---|---|---|
| `a3`, `a9` | by its own name, or a second name | 1.5 | 1.5 |
| `a1`, `a2` | a function returns it | refused | accepts |
| `a4` | an argument that is handed back. T4.5: "a parameter is never fresh" | refused | accepts, 1.5 |
| `a7` | a field of another record | refused | accepts, 1.5 |
| `x1` | `named` is in another module | refused | refused (M7.1) |

The last row shows the other fault: moving two lines into another file would change the verdict. And a refusal can be relaxed later without breaking a program; the other way round can't.

**So the core needs a rule:** a delivery may raise a literal only if the expression delivered is the literal, or a name that holds only it. Not through a call, an argument or a field. It is about 20 lines, in chapter 3's part D, and that brief has to say it. Elements of a list (`a8`) and a function that returns a new literal at each call (`a5`) run today and should go on.

**The 7 files:**

| Files | Verdict |
|---|---|
| `closures/error-lambda-bound-shared-record-…`, the two `generics/error-lambda-bound-*-at-generic-union-elem` | **Must stay refused** (T4.5; for lists, T6: only a binding "which nothing else holds" is fresh) |
| `functions/error-map-identity-*` (4) | **Not this question.** `{ f: id }` at `{ f: F }` raises no literal. It is a container of known functions at a written type, rules 4 and 5 of `chapter-4-build.md`. By those rules they run, and in `…-written-through-result` the function written joins the set |

**B. Two brands over one base:** agree, keep refusing. The reason in T10.2 covers it word for word. The spec sentence only writes down what holds, so it needs no answer from Robert.

**C. A function that fits two members:** agree, keep refusing. T8.3 says of un-annotated ones "if it fits several it is refused", and T3.1 gives the same reason for every function.

So **nothing on this page has to go to Robert.** The counts become 20 that should run, 43 that stay refused (36, 3, 3 and 1), and 4 for chapter 4.

**Lists 1 and 2:** I read 13 files of list 1 (all but the shape function files and two of the three `inference` ones), and the 8 key files of list 2, against the spec. All are in the right list. "A test for fields no member declares" is N2.2 word for word. I did not read the shape function files.

**The most serious point is yours:** the body checked at the wider record. T4.6 says the extra fields "are not readable through the narrower type", at any depth (C85). Chapter 1's types can answer it; the walk has to give the parameter its declared type. Put it into the CORE-2 brief, not chapter 6.

## 2. Warnings: "a yes counts only if no walk says no"

92 small programs: closures that run later, two names for one map, loops whose second turn differs, writes through calls, generics, un-annotated and exported functions, narrowing by `match`. **No test or `??` was called dead that could go the other way.**

What is false or missing:

| | Program | |
|---|---|---|
| **An exported binding's annotation** is called redundant | `e.vl`, `emp6`, `xexp` | D3.3: "is never reported: it documents the API". Three words in the build, and it removes some of the 609 extras |
| `is string[]` on an `(i32 \| string)[]` is called "contained in a wider member" | `lis`, `emptyt` | The test is a real one, and its answer changes in the program. This is the "ask too little" you name. It has to be fixed, not only skipped |
| Un-annotated and generic bodies | | The spec is stricter than the join: the null warnings "are not reported at an instance of a generic or un-annotated body" **at all**. So no walk is needed there, only a look at the function |

**`m["k"] = 7`, then `m["k"] ?? 0`: keep it silent, and for a stronger reason than you give.** Today the default is *needed*: after that write `m["k"] + 1` is refused, since a write to a map entry proves nothing there (`mw.vl`). N1.1 has facts about `m[k]` only as planned. The new core accepts `m["k"] + 1`, so the warning would come up in programs that had no other way to write it. At the switch that is noise on correct code. The new acceptance itself belongs on the list of changes for the switch, and N1.1 has to be brought up to date then.

## 3. Finding the argument by halving

The assumption is: if one argument alone clears the error, any group with it does too. I tried to break it with 9 functions in which a second unknown argument opens a branch that brings the same mistake back (`hal4`, `h1` to `h7`). It held each time, because an unknown value takes over any join it enters. Old and new builds name the same argument in all of them.

Even if it fails, the result is safe: the search comes back empty, and the error is at the call without an argument. It can't name a wrong one, since every argument it names was in a group that cleared the error. One detail: `halves` takes the last one of a group as proved only when the group cleared. Keep that condition.

`two70.vl` is now reported at `take(3, a)`. That is fixed.

## 4. The price

- The sum is right: 4,611 throwaway lines, 12,290 with the last row, and about 48,000 for all chapters.
- **`redundant-type` first asks for a cheaper way.** Instead of a second type for every value, walk only the annotated binding's initializer once more with nothing asked, quietly, and compare. That gives bindings with a plain initializer for perhaps 30 lines. Empty containers and point 18 stay as they are. *Not tried:* lambdas in the initializer are walked twice, so measure the time.
- It is a hint, and the largest single piece of the warnings. **Build it last in the chapter.** If the chapter reaches its 16,000, it is the first thing that can wait until after the switch.
- Of points 17 to 24, chapter 2 needs 17, 18 and 19 *now*, since they change what the walk writes down. I'd put only those three into its brief.

## 5. What I did not check

The counts against today on 10,685 programs, the times, the shape function files, and the extras of the smaller kinds beyond my own programs.
