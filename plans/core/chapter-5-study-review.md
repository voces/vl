# Review of chapter 5's start-order page, and of the page on std's leftovers

From the design study, 2026-12-24. Pages: `chapter-5-start-order.md`, `std-leftovers.md`. Programs, scripts and the fixes: `tools/c113/review/`.

## Verdict

- **The design holds.** Deciding order after the walk, from events and origins, is right, and I found nothing that asks for another shape.
- **Two gaps let a move change a value.** Both are missing records, not faults of the rule. Both are fixed in a copy with about 25 lines (`two-fixes.diff`), and nothing valid was lost in what I ran.
- **The pass needs call order from the start.** Without it, an ordinary shape of 600 small functions takes 9.3 s where step 19 takes 1.3 s.
- **`std-leftovers.md` holds up in what I tried**, and I agree with the claim about "node and copy".

## 1. Gaps

Each program has a function that reads `n`, called above `const n`. Leaving that call out gives the value in the written order.

**1.1 `==` looks all the way down, but the event says it looks at the top.**
```vl
const xs = [3, 1, 2]
function f() { return n }
const zz = f()
xs[0] = 7
const n = [xs] == [[3, 1, 2]]
print(n)          // true; the written order gives false
```
The two outer lists are made by the initialiser itself, so the look at them counts as no look at anything outside. Seven programs of mine get this wrong: lists in lists, records in lists, `!=`, a union, and a comparison inside a function. **Fix:** the look of a comparison names each operand and everything inside it (`x` and `x*`).

**For part 4, item 9: a look has a depth.** Whatever reads deep has to say so: `==` and `!=`, printing a list or record (step 19 doesn't have it yet), and a record as a map key once that is built in. A read through library code is already right, because the library's own loop records each step.

**1.2 What a function value keeps is lost when it is called by value.**
```vl
function ap(g: () => void) { g() }
const xs = [3, 1, 2]
function f() { return n }
const zz = f()
function b() { let t = [1]
  ap(() => { t = xs })
  t.pop() }
b()
const n = xs.length
print(n)          // 3; the written order gives 2
```
`run` takes over what the closure reads, writes, changes and looks at, but not its `puts` and `sets`. So `t` still counts as a list that `b` made, and the `pop` isn't seen. The same happens with `t.l = xs`, with `t.push(xs)`, and with a function in a record's field. A closure that is *given* the list is safe, since a call by value counts as a change of all its arguments. **Fix:** in the fixpoint, a run of a known closure also applies its `puts` and `sets`; a parameter of the closure counts as `?`.

`adv.mjs` has closures of this kind (`closet`, `cap2`), but they are all called by name or through a known function, which is a call and not a run. Its list should get each path a second time through a parameter with a written function type.

**Checked after both fixes:** the 7 programs of 1.1 and the 4 of 1.2 are refused. 1,500 programs of `gen.vl` (seed 77) are all right before and after; 1,400 repo tests picked by name (closures, effects, equality, order) give the same answer before and after. I did not rerun all 13,391.

## 2. The four points you asked about

1. **The three conditions.** Apart from 1.1 and 1.2 I found no program where a move changes a value. I tried about 60 programs that the throwaway can run, each with another way to look at a list, record, map or variable and a change between the call and the declaration. About 30 more needed something it lacks (mostly printing a list) and say nothing.
2. **Origins as short texts.** Sound in what I tried: 15 more ways to write an outer list into an object the function made and then change it through the first name (a value from a loop, `reduce`, `find`, rest and default arguments, a map walk, an object that holds itself). All are seen. Storing through an object of unknown origin is safe because it counts as a change of anything.
3. **Accepting more than S3.6's words.** Right, and in line with Robert's ruling of 2026-12-23 (refuse where a move would change a value or can't be shown safe, move every other). `const ys = xs` above `xs.push(3)` gives the same list either way. S3.6 should say it this way; that is a wording change for chapter 5's PR, not a question for him.
4. **Part 4.** See the next section.

## 3. What part 4 should add

- **Item 9:** the depth of a look (1.1).
- **Item 11:** a call by value applies what the function keeps, as a call by name does (1.2).
- **New: the pass goes in call order,** callees first, and repeats only inside a group of functions that call each other. Part 3 says a real one "should"; make it a requirement. `slow.vl`: 600 functions, each calling the one above it, all called from `main`. Step 19 takes 1.3 s and this version 9.3 s. With 800 of a similar shape it is 1.7 s against 27.7 s. A plain chain, or many calls without the chain, costs nothing extra.
- **New: names in origins are module and name, not numbers.** Item 1 says so for variables read and written. `v:` origins need it too, because a module's summaries are kept between builds.
- **New: what is recorded by node is keyed by node and copy** (from the second page). In `start.vl` that is `spans`, `orders`, `inOwn` and `named1`. With two copies the later span replaces the earlier one, and a write in the first copy would no longer count as "on the way".
- **New: a second walk of a block takes back what the first one recorded.** That includes chapter 1's log of puts, or `brokenBy` would judge a write by puts from an order that isn't used. I conclude this from reading; the throwaway has no such log.

## 4. The page on leftovers

- **The two gaps are in this copy too.** Take both fixes over.
- **Memory:** eight programs, all right: stores in place, in a function, in a closure run by value, atomics, growth, and an `extern` that may fill memory.
- **`extern` and exports:** nine programs, all right, including an export that hands out a list or a closure.
- **Field walks:** I agree that everything recorded by node needs the copy in its key, and that this is the part that is dear to add late. I looked for a construct that already walks a block twice in one instance (a loop over `i32[] | string[]`) and found none: step 19 walks that body once, with the union. So nothing can test the key before field walks exist. Chapter 2 should have the key anyway, with one test that walks a block twice by hand.
- **Order of the chapters:** fine with me.

## 5. What I did not check

C37's and C58's generators, the full repo tests with my fixes, the estimates in lines, and the counts of std programs.
