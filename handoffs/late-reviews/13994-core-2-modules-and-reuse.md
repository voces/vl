# Final review of #13994 (CORE-2 steps 4 to 6), head bfd8ad30, 2026-12-24 (Opus 5.6)
**Verdict: don't merge yet. Finding 1 prints a wrong number and has a small fix. Finding 2 is internal errors on ordinary programs.** Everything was seen on a build from nothing, too.
Programs, the edit fuzzer (`fz.vl`, `one.vl`) and the fix: tools/late-reviews/13994/.

1. **An unrelated function changes a list's type (wrong output, blocks).** Master prints 1 and 1, today's compiler too, this head prints 1 and **1.5**; without the call of `f1` it prints 1. `w1.vl` is the same cause and is refused, though master runs it.
   ```vl
   function w1(p: { l: f64[], n: i32 }) { p.l.push(0.5) }
   function w2(p: { n: i32 }) { print(p.n) }
   function f1(p) { w1(p[0]) }
   function f2(p) { w2(p[0]) }
   const x = { l: [], n: 1 }
   const y = { l: [], n: 1 }
   f1([x])
   f2([y])
   y.l.push(3)
   print(y.l[0] / 2)
   ```
   Cause: `anyOpen` names an argument's open part "open slot 1", one name for every call of the program, and `noteSlots` puts it in `opens` with `home: ""`, which `rise` never stops. Delivering the argument links the caller's part to that slot (`o.ty = other.name`), the callee's answer then gives the *slot* its type, and every later call that uses slot 1 has it.
   Fix I tried (`slot-fix.diff`, 3 lines in `rise`): a slot is never given a type, and meeting one says nothing. The three programs are right with it, and one of the fuzzer's two reuse differences goes away (seed 4, program 276). I haven't run your tests on it.

2. **Internal errors where today's compiler runs the program (blocks by our rule: refuse by name).** Master says "not built yet: a variable that functions share" for these.
   a. A shared variable gets an empty list from a call: `global store needs a coercion`.
      `function f(p) { return [] }  let x = f(1)  function g() { x.push("u") }  g()  x.push("v")  print(x[1])`; also with `x = f(1)` as a later write.
   b. An element of a list that stays empty, in code that a call reaches: `reads temp v5 before its definition`.
      `let x = [[]]  function f(p) { const t = []  t.push(p[0])  x.push(t) }  if x.length > 5 { f([]) }  x.push([[3]])  print(x.length)`. Today's compiler refuses this one, so a refusal by name is enough.
   c. Rarer in the fuzzer, not reduced to runnable programs: "a push of a non-element", "field 1's rep differs", "an element write's reps do not match the list", "reads v-N, which does not exist". `vl run fz.wasm -- <seed> <count>` prints each reduced (lines that begin `INNER`).

3. **Reuse gives another error than a fresh build (doesn't block).** After an edit of `a` that `d` doesn't rest on, `d`'s mistake is reported at another node: "26: expected nothing[], got i32[]" instead of "22: expected nothing, got i32". Fuzzer seed 1, program 199 (still there with the fix of 1). `d` puts `a`'s list, never filled, into its own open list.

4. **Older than this pull request:** a correct program with an uncalled function is refused with "compiler bug: the types of 'f' do not settle": `function f(p) { if p.length > 3 { return [{ l: ["u"], n: 1 }] }  return p }  print(1)`. Master does it too. A guess that doesn't settle should count as nothing found.

**What held:** about 28,000 builds after an edit, 2 to 4 modules dense in lists that start empty: 5 differences, all of them in refused programs, no wrong bytes. I read opens.vl, reuse.vl, record.vl, module.vl, tops.vl, solve.vl and the changes in values.vl and driver.vl. I did not read casts.vl, numbers.vl, strings.vl or unit.vl.
