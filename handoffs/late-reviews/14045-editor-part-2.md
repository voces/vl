# #14045 (C157 part 2, the editor asks the new core what a place expects and what a name means) at b634a5a0: OK

Reviewer on Fable 5.2. Base master 743b3a2c.

**OK to merge. Nothing that blocks.**

- **The walk** (calls.vl, exprs.vl, closures.vl, stmts.vl, values.vl): all 14,406 single-file repo programs
  give the same output or the same refusal as on master's core, so the binding's node of a local
  `const f = (x) => …` has no other reader that a program shows. Read: the readers of a binding's node
  outside the builder are calls.vl:154 and 289 (changed here), exprs.vl:296 (the editor's `means`),
  functions.vl:213 (a copy) and strings.vl:85 (strings only).
- `tests/node/lsp_core.ts` with this head's compiler: 12 of 12.
- **Answers while a text is edited** (`tools/late-reviews/14030/zz_edit.ts`, hover and definition at every name
  before and after a check): pairs1, 31 edits and 1,811 questions, 22 differ as at part 1's head, all of the
  kind ruled fine (a use elsewhere of a declaration being edited shows its last checked type). pairs3, 13
  edits and 1,163 questions: 9 differ where part 1's head had none. All 9 are of that same kind: `Leaf` at
  two uses while a field is added to its declaration (the old fields), `total` at four uses while its
  declaration is split, `H` at one use while its value is changed. So part 2 answers from the last check in
  places where part 1 gave nothing or the new text; say so on the page if it is meant.

Not tested: `typeTest` under a listener with `is` and `match` (the core doesn't build them on this base;
#14043 does), signature help on a line that doesn't parse, and tools/c157/sweep.ts against today's editor.
