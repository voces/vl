# Review of chapter 4's build plan

From the design study, 2026-12-24. Page: `chapter-4-build.md`. Programs: `tools/c120/review/`. I built the trial and got your numbers: 28 of 28 in `above.vl`, and 2,160 right, 0 wrong, 768 refused in the grid.

## Verdict

**The storage and the parts are right. Two rules must change before part F is built:**

1. **What a module above can reach (part 5) has three gaps.** In each, a module's own code is accepted or refused depending on who imports it.
2. **Rule 2 of part 4 changes printed numbers.** An unrelated `export` turns a 3 into 3.5.

The shared strings (part 3) hold. Parts A to E don't depend on either point.

## 1. Part 5: what a module above can reach

`above.vl` uses importers that call the exported function. **A module's record is made without them,** so I ran each library three times: the importer ends the fact, does the same with a harmless function, or only calls `run`. The answer must be the same each time. For these it isn't: refused, accepted, accepted.

| Gap | Programs | Example in the library |
|---|---|---|
| **A. The slot leaves through something the caller gave.** No exported type names `F`, and nothing unknown goes in | `give`, `giveeach`, `into`, `intorec`; accepted too: `s/d1`, `s/d2` | `export function give(cb) { cb(hs) }` |
| **B. The module stores its own function, which calls the caller's** | `lam`, `lam2` | `export function add(r) { hs.push({ go: () => { r() } }) }` |
| **C. Point 3 says "open by 1". It must be 1 or 2** | `m3all`, `m3each` | below: `add(h) { hs.push({ go: h }) }`; the middle module keeps a fact over `all()` |

**What I would write instead:**

- *Open*, new point: a value whose type holds `F` at any depth goes to a place only the caller knows: an argument of an unknown function, or a write into an unknown value.
- *Point 3:* one of its imports is open for `F`, for any reason.
- *B is not about openness.* The slot is closed, its functions are known, but one of them makes a call nobody can answer. So **a call of an unknown value inside a stored function counts as a call of anything.** An operator, a getter or a `toString` on an unknown value is such a call too.

The trial misses two more that the text covers: a function assigned to a `let` (`letun`), and `x as H` (`s/e3`). Both skip the place where the trial looks for unknown values. In the core that look belongs in `putInto`, the one door.

**Add the two other importers to `above.vl`.** Today it can't see this kind of fault: with the old importers, a wrong rule passes as long as the importer's own code gives it away.

The finer rule is still worth having. It stays decidable in the module alone, and I'd guess 100 lines, not 60.

## 2. Part 4, rule 2: an export changes a number
```vl
type F = (x: f64) => f64
function hlf(x) { return x / 2 }
function inc(x) { return x + 1 }
const g: F = hlf
const l = [inc, g]
print(l[1](7))
```
| | Today | Trial |
|---|---:|---:|
| As it is | 3.5 | **3** |
| With `export const z: F[] = []` added | 3.5 | 3.5 |

The same for `if c { g } else { inc }`, and `[...l, ...d]` with `d: F[]` prints 3 where today prints 3.5. Rule 2 asks whether the functions behind `F` are known. That is a question about exports, and it may decide a *refusal* or a *fact*, but never a *value*.

**T9.14 also reads the other way:** "a call through a value whose function type is written has that type's result; the set types a call only where no function type is written." `g` has a written type.

**So: a value of a written type stays an `F`.**

- *A new slot* (a list literal, a join, an un-annotated variable) that gets a known function and an `F` is a union of the set and `F`, always. Your trial already does this when `F` is open, and it is what today prints.
- *A write into a container that exists already* (`l.push(g)`, or `c.push(g)` where `c: F[]` is a set underneath): there is no room to note which one it is, since `hlf` as itself and `hlf` as an `F` are the same object. **Refuse it, unless what is written is itself a known function.** Today refuses it as well. It costs `a4.vl` and `c2.vl`.

The grid never puts a written-type value beside a known function in a new slot. As modules, with and without the export, all 2,928 programs give the same answers (`mk7.mjs`). So it says nothing for or against rule 2. Add that kind.

If you want to keep rule 2, it is a change to what programs print, and Robert decides it. I would not ask: today's answer needs no question.

## 3. Part 4, rules 4 and 5: whole containers written through `F[]`

Rule 5 speaks of writing a *function*. Writing a *list of functions* through the name goes wrong in the trial (today refuses all three):
```vl
const n = [[hlf]]
const d: F[][] = n
d[0] = [(x) => x + 100]
print(n[0][0](7))          // trap. The same: `d.push([…])`, `r.l = […]`
```
- **A new list literal** has to be built as the set the container holds, so the walk must look through the name at the real slot before it types the literal.
- **An existing list that is really an `F[]`** can't go in: later writes to it would skip the set. The trial refuses it (`sw2`), rightly. The page should say it.

**What must be refused, not left open:** `F[]` kept somewhere other modules write to. In `x4.vl` a middle module puts its known list into a lower module's exported `box.l: F[]`; a module above then pushes into the box. The middle module's set can't include that function. So a container of known functions may stand at `F[]` **only while no module above or unknown caller can write through it**, else it must be refused at that delivery, naming both. The trial refuses `x4`, but by accident: it refuses every list delivered this way across modules.

**Smaller:** in one module `keep` never settles, and `later`, `clos` are refused with "expected (f64) => f64, got function". All three write through a kept `F[]`. Even `x3`, a plain imported `add(c: F[])`, is refused. So F over modules is untried and also starts from zero. That is where I'd expect F's 700 lines to run over.

## 4. Part 3: shared strings

I found no way around it. 20 programs send a string built at run time through lists, maps, closures, generics, `??`, rest parameters and unions into `"add" | "mul"`. Of the 19 that parse, 14 print the right thing in the trial, four are refused or not built, and `idn` is the `===` below. The trial compares by text, so this shows only that every value passes a delivery on the way. For the page:

- **Every text literal in the program is the shared object,** also one typed `string`. An un-annotated `["add"]` can later stand at `K[]` (`lit1.vl`, accepted today), and nothing converts it then.
- **"By reference" needs both sides to be slots of such a union.** If either is a plain or proved string: by text.
- `===` on texts stays refused, as today. The trial answers it (`s === "add"` gives false), which would show the sharing.
- Say what makes a text shared when it comes from outside: `fromJson<T>`, `as!`, an `extern` result.

## 5. The rest

- **No `call_ref`:** the measurements support it, for three functions. Add a row with 20 functions at one type before E ends. The branches are cheap here because V8 can inline all three.
- **Order:** right. F before G is a risk, though: gaps A to C and `x4` are all about modules. Try the module programs at the end of F, not in G.
- **The fallback of F** (refuse `F[]` for un-annotated functions) is sound, and with the changes above it is a real option. Decide by the count of F's own lines at 1,000.
- **Bill:** the sums are right. The point about the 22,500 cap is right too, and it belongs in the Stop 1 report.

## 6. What I did not check

The speed tables, the 29 lost tests, the lists of known cases in part 7, and how the lines were scaled.
