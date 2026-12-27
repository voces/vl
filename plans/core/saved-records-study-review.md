# Review of the page on saved records

From the design study, 2026-12-24. Page: `saved-records.md`. Pairs of programs: `tools/c119/review/edits/<name>/before` and `/after`; `run.sh` runs each on today's compiler and the trial.

## Verdict

**The method is right:** a candidate by name, then every question asked again, with "absent" as an answer. **The list of answers is not complete.** Taken as written, it misses 2 errors, keeps 2 wrong messages, and in 3 more cases it depends on how a row is read. Each is one more field in an answer. None needs another design.

In every pair only `a.vl` changes (in `delete` only `b.vl`), and the other module's record would be used again.

## 1. Edits it misses as written

| # | Pair | The edit | What goes wrong | The answer needs |
|---|---|---|---|---|
| 1 | `assigned` | `a` gets `export function reset() { x = null }`. `b` never names it, but keeps `x != null` in a stored closure | **Missed error.** `b` must now be refused | For an exported variable: **does anything in its module assign it**, and with what types |
| 2 | `shortens` | the body of `f(l)` goes from `print(l.length)` to `l.pop()` | **Missed error.** After `f(l); l.push(null)` the fact about `l[0]` is gone | For a function: **may a list lose elements** (chapter 4, rule 6), beside writes and reads |
| 3 | `suggest` | an export `reverse` is renamed to `revised` | Old text: "did you mean `reverse`?". The answer is "absent" both times | For an absent name: **what the message was made from** |
| 4 | `suggest2` | `a` gets an export `two`; `b` uses `two` without importing it | Old text: today adds "`two` is exported by ./a". No question to `a` was ever about `two` | The same |

`const` to `let` (`constlet`) is number 1 again. "What is `n`" gives the kind, so it is caught only if `const` and `let` are different kinds.

**For 3 and 4** I would not add a question for every name in reach. Better: **keep the error as facts, and look for the suggestion when it is printed,** from the fronts of that build. Chapter 6 already prints from facts. Then no record holds a suggestion.

## 2. Right only if the row is read widely

| Pair | The edit | Say on the page |
|---|---|---|
| `default` | `b: i32 = 1` becomes `= 5`. A stale `b` prints 2, not 6 | A function's type in an answer includes its **defaults, by text**, and whatever their walk looks up |
| `parname` | parameter `b` becomes `c`; the call `f(1, b: 2)` must be refused | …and its **parameter names** |
| `literal`, `openlist`, `private` | an exported `const` without annotation changes value or type; a type that isn't exported is renamed | The row says "annotated function or variable". It must cover **every** exported variable, and types that aren't exported but show in a signature |

A better way to be sure than a longer table: **one function builds the answer for a declaration, and the walk can read only that answer.** A field nobody put in can't be used. Your rule 7 guards the door; this guards what comes through it.

## 3. Functions stored at a function type (step 19's rule 4)

**This is the most dangerous row, and the page has only half of the rule.** `a3.vl` with `m3b.vl` (before) and `m3.vl` (after), also as `edits/stored`:
```vl
// a.vl
export const hs: H[] = []                 // H = { go: () => void }
export function run(g: G) {
  if g.v != null {
    for h in hs { h.go() }
    print(g.v + 1) } }                    // refused, before and after
// b.vl, after the edit
hs.push({ go: () => { g.v = null } })
```
The row asks which functions *the modules below* store at that type. Here none does, so `a` would keep the fact. The function comes from *above*, and `a`'s record knows nothing of importers (your rule 4). **Then `a` is wrong in a fresh build too, not only when reused.**

Step 19 has the other half: a module that exports anything counts such a call as a call of **anything at all**. The trial copy of C112 still has it, and refuses this program with either importer. So:

- the answer is "these functions" **only if** no module above can put one there. Otherwise it is "anything", with no question to ask;
- `chapter-4-facts.md` says "every function of the module and its imports". It has to say this too.

A finer rule is possible (does any export mention this function type?), but it has to be decided inside the module.

## 4. Stored code (part 6)

The hash covers the IR, the layouts and `-O`. It also needs:

- **whether the program deletes from a map** (`delete`): only `b` changes, by its first `m.delete("a")`. `a`'s loop over the map must now skip gaps. Its IR and layouts are the same;
- **the final signatures of the functions it calls and which lists are flat,** once C117's plan exists;
- the callee's body where it was copied in. C117 makes that a question, so it is covered if the asker's *code* depends on it as well as its record.

## 5. Smaller points

- **"Order of its statements" is in the record, but part 5 says start order is never kept.** Chapter 5 can also walk a block a second time in another order, and that changes types. Say which one is saved: I would save the written order and the walk that was used, and treat a different order now as a reason to walk.
- **Is the module the entry?** Exports of the entry module are extra run points. That is graded on every build, so it is fine. If the walk itself ever treats the entry differently, it belongs in the file name.
- **What names a declaration in a place?** Two functions can share a name (methods for two receivers), and top-level statements have none. If it is a counter, adding one above moves the later ones. Use name plus receiver type, and for statements the hash of their text with a number among equal ones.
- **SHA-256, the text hashed being the text walked, cycles as one record, no index file, and the check by walking a share again:** all right as they are.

## 6. For the bench

Add these pairs to `tools/stop1`. Two kinds matter most, because random edits rarely make them: **an edit in a declaration that the other module never names** (1 and 4), and **an edit only in an importer** (3 and `delete`).

## 7. What I did not check

The times, the file format, the tools in `tools/c119/`, and how the estimates were scaled.
