# #14030, the editor's server asks the new core: second review

Head ac93023b against claude/batch-1225e (247b8937). Reviewer on Fable 5.2. Tools:
`tools/late-reviews/14030/` (copy the `zz_*.ts` files into `tests/node/` of a checkout and run
`VL_TOOLING_COMPILER=<tooling wasm> node tests/node/zz_edit.ts pairs1.json`).

**Verdict: not yet. Two wrong places, one in the core's edits and one in today's editor too.**

## 1. Go to definition lands on the old line when lines are added right above a declaration (blocks)

`zz_edit.ts` takes a checked text and an edited one, asks hover and definition at every name of the edited text
without a check, then again after a check. 31 kinds of edit, 1,811 questions, 1,109 answered without a check.

```
const LIMIT = 192
function first(xs: Leaf[]): i32 {      // line 3 (0-based)
  return xs[0].size
}
function second(n: i32): string {
  return "v" + first([{ size: n, tag: "a" }])
}
```

Checked as above, then Enter after `192` (or a comment line typed there). `first` in `second` is asked for its
definition: line 3, where the blank line now is. After a check: line 4. The same with two lines (3 for 5), and
with a comment above `second` asked from the last line of the file.

Why: the common bytes in front end at the `f` of `function`, so the declaration below is the edited statement
(`was`), and `top` is the line after the statement above. A use in another statement still names the checked
declaration's token, whose line lies in `[top, until)`, and `lineOf` moves only lines from `until` on. Uses inside
the edited statement are right.

## 2. Tokens of a long text are wrong after a backtick is opened in the changed lines (blocks; today's editor too)

`zz_retok.ts`: 127 repo files padded to 10,000 characters, 60 random edits each from 35 pieces, the checker's
`tokens` against a fresh checker's. 22,758 edits, 3 differ, all one cause:

- `import { irRecSroa } from "./x"` with a backtick typed over part of it, where a later line holds another
  backtick: the whole scan gives one string token over four lines, `retokenized` gives the line's own tokens.
- A newline typed inside ``// … any `string[]`. Only`` with more backticks on the next comment line: the second
  half becomes code with a backtick string that runs on.

`isClosed` tests `"` strings and template holes of the fresh tokens. A backtick string that the changed lines
leave open isn't noticed. The wrong tokens stay in `lastFile`, so the edits that follow build on them.

## 3. For the integrator: a use elsewhere shows the checked type of an edited declaration until the next check

Not a wrong place, and it follows from the page's rule that everything outside the typed statement answers from the
check. With `first`'s result changed from `i32` to `string` and no check yet, `first` at a call in another function
hovers as `(xs: Leaf[]) => i32`; the same for a renamed parameter, a changed field of a type, a `const` changed
from `192` to `192.5` (`k = n + LIMIT` stays `i32`) and a `let` changed to a string. A renamed function still
answers under its old name. The check after the pause puts each right.

## Held
- Line shifts: lines added or removed inside a function, a list literal, a split header, a new statement or
  function in a gap, the last statement without a newline, two statements on a line (checked whole), lines that
  could continue the statement above (`- 2`, `(total)`, `[0]`: no parse or checked whole).
- Long files (16,693 characters, with characters of 2 and 4 bytes above, inside and below the edit): 666
  questions over 10 edits, each handed over by its changed bytes in both directions; none differs.
- Hints, highlights, colors and rename under `VL_CORE=new` after an unchecked edit (`zz_rest.ts`, 864 questions):
  empty before and after a check alike, so no answer from an older text.
- `askCore` read: from the last `await` to the question, staging, `coreEdit` and the question run with no
  wait between them.
- Not run: completions after edits (the author's 2,478), `modOrderGraph` with `whole`.

## Head 04c28584: OK to merge once CI is green

- **1 fixed.** `zz_edit.ts` with `pairs1.json`: no place differs; the 22 rows left are checked types of an edited
  declaration (point 3) and statements that don't parse. 13 more edits in `pairs3.json`, aimed at `stagedTok`
  (Enter and a comment above a type on several lines, a field added above and below the one asked for, the type
  joined to one line, `export` typed before a function, a `const` split over lines, a header split): 1,163
  questions, 1,004 without a check, no place differs. Long files with 2 and 4 byte characters: 666, none differ.
- **2 fixed.** `zz_retok.ts`, the three seeds that found it and a fourth: 22,758 edits, none differ, on today's
  editor and under `VL_CORE=new`. 7,565 more from pieces that are mostly backticks: none differ.
- **The constant's number from the core** (`zz_const.ts`): 14 constants hovered on both cores. 13 read the same.
  `const K = LIMIT * 2 + 0x10` shows `K: i32` where today's shows `0x190`, a bit pattern that nobody wrote;
  `toldOf` leaves an expression that holds a radix literal out on purpose. A constant inside a function shows
  its number (193), one that rests on a parameter its type.
- `doc_text.vl` is `check_query.vl`'s text moved; not read line by line.
