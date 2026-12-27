# Review of chapter 7: compiling the compiler, and the switch (C132)

From the design study, 2026-12-24. Programs, diffs and logs: `tools/c132/review/`.

## Verdict

- **Large unions: I found no reason in the design for the cost.** Two small changes make chapter 1's code up to 6 times faster on them, and one line makes the trial about a quarter faster. The page measured the cheap question and missed the dear one (section 1).
- **Sharing an instance made by a module below gives the same answers.** I found no program where an importer sees a difference. But who *owns* the instance matters for reuse after an edit, and the page's rule gets that wrong (section 2).
- **Step 3 is a good test, but not "the strongest there is".** It needs one condition and one extension. The three compiles are right (section 3).
- **The bill:** row 4 leaves out half of what the editor asks. Row 3 can be sized better from the table in `chapter-2a-boundary.md` (section 4).

## 1. Large unions

*C136 was building its own fix while I wrote this, and by its checklist it is faster than mine. Mine only shows where the cost comes from. What C136 should take from here: the bench `union-whole.vl`, and the one-line change to the trial.*

**What chapter 1 does twice.** `membersOf` builds a union's member list anew at each question, and looks up each member's name by going through all the others. One delivery asks for that list, so it costs the square of the members. `unionOf` does the same, and compares each member with every other to see which contains it, though only literals and a few special types can be contained.

**The change** (`chapter-1-members.diff`, 30 lines added): keep the member list per type, find names through a map, and ask about containment only where it can happen. No answer is kept. All 90 tests of chapter 1 pass.

| n members | Your bench: 10 n repeated deliveries | A chain of n tests |
|---:|---:|---:|
| 100 | 45 → 27 ms | 10 → 5 ms |
| 200 | 351 → 97 ms | 77 → 26 ms |
| 400 | 3,082 → 550 ms | 914 → 152 ms |

**What the page misses: a whole union handed on.** `union-bench.vl` delivers *one record* into the union, 0.03 ms at 90 members. The compiler mostly does something else: `f(r)` with `r: Rhs` where `f` takes an `Rhs`. For one type to itself there is a shortcut, but not if a member is a record. So all 90 members are judged against all 90 (`union-whole.vl`):

| n | The same union to itself, first | Again | After the change, again | Delivering what each arm of a match leaves |
|---:|---:|---:|---:|---:|
| 45 | 3.0 ms | 1.0 ms | 0.4 ms | 16 → 7 ms |
| 90 | 10 ms | **5.0 ms** | 1.5 ms | 232 → 48 ms |
| 180 | 50 ms | 34 ms | 4.9 ms | 2,504 → 466 ms |

5 ms for a call that passes on an `Rhs` is over 150 times the page's figure. This is where I expect the time in `ir_build.vl` to be.

**So do both, in this order:**
1. The change above.
2. Keep `deliver`'s answer per (from, to, fresh), as you propose. It is a function of the types alone. One condition: an answer that asked `knownFits` may only be kept once that is final, which chapter 1's review already asks for.
3. Don't rely on kept answers alone. In a `match` with 90 arms each arm leaves another union, so each pair is new. That is the last column, and only step 1 helps there.

**In the trial** the same mistake is one line of `goIn`: to see whether union A fits union B, it compares each member with B's members in turn, also when that very member is in B. Asking "is it in there?" first (`trial-same-member.diff`) gives, for `ir_rec_writes.vl` with all it imports, both runs side by side:

| | Before | After |
|---|---:|---:|
| First walk, 346 modules | 173 s | 135 s |
| Second walk, the first 238 modules | 79 s | 57 s |
| `emit_elab.vl` | 19.0 s | 10.8 s |

`goIn` goes from 45% to 37% of the time in `ir_rec_writes.vl`, and collecting garbage takes 23%. Your quick version with a text as key gained nothing, perhaps because making the text costs as much as the answer.

**Is anything left that is the design's?** One thing: "a record that fits several members is all of them" means each delivery has to look at every member. That is one step per member, not its square. If it ever shows, an index from field name to members removes it. I would not build it before measuring.

**I'd add to the CORE-2 brief:** the speed check needs one row with a union of 90 records passed through 100 functions and matched in each. None of today's rows has it.

## 2. An instance made by a module below

**Same answers.** I wrote 13 programs in which two modules call one un-annotated function at the same types: open lists filled differently, `[]` against a typed list, a closure returned, state and a late constant in the function's own module, a literal result raised to `f64` in the importer only, a record with a hidden field, a function called through another. The trial with sharing prints what the C129 trial prints without it, and what today prints where today accepts the program. Mistakes in the shared body are refused in both. (`share/`)

**One fault of the trial, which the core must not copy.** A function that its own module never calls is walked only to find its mistakes, and its code is then replaced by a trap. With sharing, an importer gets that instance: `export function b(): i32 { return 5 }`, and `print(b())` in another module traps (`share-stub/x1`). One condition fixes the trial (`trial-keep-idle-code.diff`); the 13 programs were run with it. For the core: **an exported function with written types needs its code in its own module's record, even if nothing there calls it.**

**The problem is ownership.** Say `a` has `f(x)`, `b` calls `f(1)`, and `c` imports both and calls `f(2)`. By your rule `c`'s record points at the instance in `b`'s record. Now someone deletes the call in `b`, inside a function body. Nothing `b` exports has changed, so `c` should be reused. But the instance `c` points at is gone. Either `c` is walked again, and a body edit now reaches importers, or it breaks. I have reasoned this out and not built it.

**Better: the instance belongs to nobody's module.** What `f` gives at some types depends on `a`'s record and on those types, and on nothing else. So give it a record of its own, named by (module and function, content of the types). `b` and `c` both point at that name. If it is missing, whoever asks makes it. Then:
- deleting `b`'s call changes nothing for `c`;
- two modules that don't import each other share too, which "below" doesn't allow, and M7.1 still holds, since the answer rests on `a` and the types;
- its list of writes and puts counts for each module that uses it, so `brokenBy` is asked as before.

Functions that take functions stay out, as in your rule. This belongs beside rule 10 of `saved-records.md`, and chapter 2's record has to leave room for it.

**The first rule** (written parameters and result: one instance, in its own module) has no such problem, because that instance is there whoever calls it.

## 3. The order of the switch

**Step 3: the result is A only if A is a fixed point.** A is today's core from the *last seed*, applied to the source. B, told to use today's core, runs today's core from the *current source*. If the source changed today's core since the seed, the two differ and nothing is wrong. So compare with "A builds the compiler once more", or make A the end of the usual ladder. One more compile.

**"The strongest test there is" says too much.** It covers only what today's core does while it compiles *itself*: no refusals, no messages, few floats, no `Json`, no editor, none of the shapes the compiler's source avoids. **The extension is cheap and exists:** `tools/c74/bytes.sh` builds every test program plain and with `-O`, checks it, and compares two compilers byte by byte, messages included. Run it with A and B, both using today's core. Its header says 10 minutes on 4 cores, and C74's notes say 25. That runs today's core on about 14,000 programs, wrong ones too. I'd make it part of "done when" for step 3.

**A difference need not be a fault.** `changes-at-the-switch.md` lists programs that print something else under the new core. If the compiler's source holds one, B differs from A rightly. Walk that list over the source before step 3. The quiet ones are lists of decimals that become whole numbers, and `is` on a widened view.

**Step 5: exactly three compiles, yes.** I went through the ladder in `refresh-compiler.sh`. The seed's old default builds the first, the first builds with the new core, and the third proves it. It stays three if the seed is older than the source. Going back is also three. One thing to add: **builds of the seed run without host functions** (`VL_NO_HOST_IMPORTS=1`), so check that `VL_CORE` still reaches the compiler there, for steps 2 and 3.

**The compile cache is safe.** The host puts every `VL_` variable it doesn't know into the key, so `VL_CORE=old` and `new` never share an entry. The compiler's own hash is in the key too, so a changed default can't hit an old entry.

**The speed bar comes late.** By the page's own table the whole compiler takes 11 to 16 times today's check. Robert's terms for the first stop are speed against today's, and stop if it looks bad. That bench has no program with a large union. **So I'd put section 1's row into Stop 1,** not leave it to step 5.

## 4. The bill

**Row 4, the editor (2,000).** It names hover, definition, references, inlay hints and needless annotations. `driver.vl` takes 73 names for the editor from today's core, and many are for things not on that list: **completion** (members, methods, type names, names in scope) and **the signature shown while typing a call.** The three files it rests on have 2,690 lines, and most of what they do with types has to be written again. I'd say 2,500, and name the two in the row, since completion works on code that doesn't parse or check yet, which the walk has not been asked to do.

**Row 5, the driver (1,500).** Of the 198 names, 73 are the editor's (row 4) and only 14 start or reset a phase. Another 40 or so serve exports, the name section and source maps. So "one order of work instead of today's resets" is the small part. 1,500 is fair if exports and source maps are counted in chapter 5; please say which chapter has them.

**Row 3, the code generator.** `chapter-2a-boundary.md` already splits these names into three: data that sits in the wrong file, questions that storage can answer, and today's own design. For the files that stay, about 500 names are of the third kind, 378 of them in `ir_lower.vl` and `ir_lower_ref.vl`. The rest moves. So "3,000 changed" looks right to me, and two things follow:
- What moves out of `emit_rep.vl`, `emit_state.vl` and the like is *kept*. "About 430,000 lines deleted" has to come down by that much, since moving isn't deleting.
- `seam.py` sorts files by the start of their name. It counts all of `emit_rep.vl` (7,112 lines) as going, though the kept files use 99 names from it.

**Row 2 (500)** is fair with section 1.

**The sum** goes from 4,900 to about 5,400, inside your range. 5,000 in `total.md` can stay.

## 5. What I did not check

The walk of all 460 modules, the memory figures, the 21 planted mistakes, and the six generated shapes. My times are from a shared machine with both versions running at once, so read them as ratios.
