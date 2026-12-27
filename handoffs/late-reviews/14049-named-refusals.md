# #14049, third part: refusals by name for what a test showed of a part (c3926e42, in batch 10 as c09e5d15)

**Verdict (14:05Z, 12-25): OK to merge. Nothing is newly accepted and no words differ between a kept and a fresh build. One thing to repair after: the name now also covers real mistakes.** Read by the second reviewer on Fable 5.2.

Built c3926e42 and compared with cf2e1102 (the head before). Programs: tools/late-reviews/14049/named/ (r1 to r27, s1 to s18, scn/c1 to c4; a file's `-T` means the mistake is the program's, `-N` that today's compiler runs it).

## What was run
- **45 new hand programs and the 200 older ones** (x, y, z of the element facts) on both heads: no program runs that was refused, no output changed. 28 changed their words only.
- **Kept builds:** four sequences through the cache folder (scn/c1 to c4: a callee begins to need `i32`, a callee begins and stops writing the list, a lambda gains and loses a test around it). Cached equals fresh at all 15 steps, words included.
- **Repo programs,** 14,406 against cf2e1102: 12 outputs differ, all in words. Ten are valid programs (they have `@log` or `@want`) that said a type error and now say "not built yet", as the ruling of 11:45Z asks.

## Finding (not blocking): a real mistake is now called the core's
The name is given wherever a read is of a part that some test showed and no counted write reached it. That also holds where the test doesn't help the read, so the program's own mistake reads as "not built yet: what a test showed of a part, past this code". Today's compiler gives the real error for each of these, and it will still be an error once the part is built:

| program | the mistake |
|---|---|
| r5-T | `if xs[0] != null { … }` has closed; then `ss.push("b")`, `xs[0] + 1` |
| r6-T, r7-T, s4-T | the test showed null (`== null`, the `else` arm), and `xs[0] + 1` follows a push on another list |
| r12-T | `xs[2]` was tested in a block that closed, and is read under a test of `xs[0]` |
| r20-T, s16-T, s13-T | `m.delete("k")`, `m.clear()`, `xs.fill(null)` between test and read |
| r23-T | a generic function called in between sets `xs[0] = null` |
| r10-T, s1-T | a lambda made under the test; the element is set null before the call, or by the lambda itself |
| s2-T, s3-T, s5-T | a lambda or function with its own parameter or local named `xs` reads that one |
| r18-T, s10-T, s11-T | another mistake on the same read: `xs[0] + true`, `const k: boolean = xs[0]`, `xs[0].length` |

Two repo cases that must be refused now say the name too: `soundness/escaping-closure-path-narrowing-reject.vl` and `soundness/path-capture-every-writer-checked.vl`. They stay refused, so the comparison holds.

What would close most of it, in `nulls.vl:lapsedAt` and `shownInside`:
1. take only a fact that shows what the read needs (not the null side), and one that a count ended, not the end of its block;
2. count `fill`, `delete` and `clear` as writes of the element's type (`insert` and `clear` then `push` already keep the real error: s14, s15);
3. in `shownInside`, mark a read only where the inner function means the same variable and doesn't write the part itself.

r4-N, r11-N, r17-N, r21-N and r24-N are valid programs and are named rightly.
