<!-- Copy this file to `D<id>.md` and fill it in. Not a row itself: the `D*.md` glob that
     feeds every consumer does not match `TEMPLATE.md`. -->

### D0000 — one sentence naming the MECHANISM, not the message

**loud emit reject · 3 cells of the `d0000` grid · filed 2026-09-02 against master `abc1234`**

Family: F6

Mechanism: ir-closed (gap: lowering has no arm for an out-of-range index read)

Repro:

    import { stdout } from "std:io"
    const xs: i32[] = [1, 2]
    stdout.writeLine(xs[9])
    // vl check: rc 0.  vl run: wasm trap, out of bounds

#### Mechanism

What decides the outcome, and where. One paragraph. A validator sentence is not a
mechanism — let the ABLATION define the family, never the message.

#### Ablation

| ingredient removed | outcome | needed? |
| --- | --- | --- |
| the annotation on `xs` | still refuses | no |
| the out-of-range index | runs | **yes** |

#### Grading list

Programs this row's close must re-grade, beyond its own witness — the un-annotated
spelling, the second delivery position, the sibling row this was predicted to fix.

<!-- THE RULES THE GRADERS ENFORCE, all of them cheap:

  * The heading is `### D<id> — <title>` and `<id>` MUST equal the file name's stem.
  * The FIRST `**bold**` line is the status line and must contain one of the grader's
    outcome phrases: `closed`, `runs today and must keep running`,
    `now a loud check reject`, `now a loud emit reject`, `loud check reject`,
    `loud emit reject`, `check-clean invalid wasm`, `check-clean silently wrong`,
    `check-clean wrong evaluation`, `compiler trap`, `loads then traps`,
    `trap after load`, `does not terminate`. Do not negate one: `not closed` grades as `closed`.
  * A `does not terminate` row's witness is graded alone, each `vl` channel bounded at 10 s and
    not retried; a stop is the filed outcome, and a witness that now returns grades MOVED.
  * A `check-clean silently wrong` row must carry a `// PRINTS <text>` line in its repro
    (the WHOLE of today's wrong stdout), a `Want:` block, or both.
  * `Want:` then a 4-space-indented block, after blank lines only, holding the CORRECT stdout,
    one line per output line. Optional, at most one, below `Repro:`. The grader compares it
    whenever the program runs: a closed row must print exactly it (else `wrong_output`,
    MOVED), and an open wrong-value row is as filed while it prints something else. Give
    every wrong-value row one whose right answer is settled; leave it off a row whose right
    answer waits on a ruling (a value or a refusal).
  * `Repro:` then a 4-space-indented program. A multi-module witness splits with
    `// file: <name>.vl` markers; the LAST section is the entry.
  * A defect only an optimized build shows starts its repro with `// build: -O` (or `-O3`):
    the grader builds it with `vl build` under those flags and runs the module written, given
    any words after a `--` on that line as program arguments (`// build: -O3 -- abc`).
  * `Family: <F>` names the row's mechanism family, the one its ablation says decides the
    outcome: F1a function storage decided late or by arrival order, F1b storage disagrees
    across a delivery, F1c a function-holding place has no closed type at the reader, F2
    template versus instance (non-function), F4 evaluation order kept per site, F5 union layout
    and heap identity, F6 optimizer gaps and prices, F7 tooling, F8 other checker semantics
    (soundness-architecture-review-2026-11-30.md §1.2). One value; `ls.vl --family F` lists them.
  * `Mechanism: <id> (gap: …)` names the mechanism whose invariant the row breaks: a page under
    docs/architecture/ (a level-1 page or a proposal). A row no mechanism covers writes
    `Mechanism: none → docs/architecture/proposals/<name>.md` and adds that proposal; a row about
    scripts, gates, the LSP or the host writes `Mechanism: n/a (tooling)`. A cost row about
    generated code or compiler cost names the mechanism whose lowering or pass is slow. Required
    on rows filed from the test's cutoff on; on any row it must name a page that exists.
  * At most three `####` sections, in this order: mechanism, ablation, grading list.
-->
