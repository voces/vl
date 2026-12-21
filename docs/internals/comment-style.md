# Comment style — what a comment in `compiler/*.vl` is for

A comment is read by someone changing the code beside it, and is never re-graded, so
anything that can go stale belongs where a gate re-runs it. The mechanical half of rules
1, 2, 3 and 5 is `compiler/lint.vl`, gated at `info` by `scripts/lint-self.sh`. (`std/`
has its own consumer-facing rubric: `std-comment-audience`, `std-api-review.md` §4.)
The two are DISJOINT: the lint grades the four codes under `compiler/` alone, so neither std's comments nor a
consumer's own file is ever read against this page (D1601).

1. **Contract and the non-obvious why, nothing else.** What a caller may rely on —
   inputs, the sentinel it returns and when, the invariant it keeps — and what breaks
   without it. A measurement needs a graded home beside it (`D<row>`, a spec rule,
   a `docs/**.md`); `comment-measurement-uncited` fires when it has none.
2. **Length.** A function header is at most 4 lines, an inline block at most 2, the
   module header at most 12. `comment-block-too-long` applies 4 to every block but the
   module header, which is the first block with no code before it (blank lines and the
   leading `import` region may precede it).
3. **No history.** No "was / used to / previously / no longer / landed / measured", no
   dates, no instrument output, no session or sweep ids, no "the first cut / a candidate
   that …" narration. The known case holds the defect, `git log -S` finds the rest.
   `comment-history` matches those phrases and any `yyyy-mm-dd`, whole-word and
   case-folded, outside backticks.
4. **At most one `D<id>` per block**, and only when the row is the evidence for a
   constraint the code cannot explain in a line. A `D<id>` is never the comment's
   subject: the sentence says what holds, the id says where it was graded.
5. **No emphasis by capitalisation.** Identifiers go in backticks, ordinary words in
   lower case. `comment-shouting` fires on two words of three-or-more capitals in a row
   outside backticks; the acronym allow-list (`ABI`, `AST`, `WASM`, `UFCS`, …) lives in
   `cbIsAcronym` in `compiler/lint.vl`.
6. **No cross-block narration.** Not "see three functions up", not "as above" — name the
   function, so the sentence survives the next reordering.

## The gate

The compiler tree is at zero for all four codes, so `scripts/lint-self.sh` fails on any finding.
`tests/vl-scripts/comment_budget.test.vl` pins the lint's hit lines fixture by fixture.

**A comment-only change must produce a byte-identical seed** — `scripts/refresh-compiler.sh`,
then `cmp` against a seed built from the pre-trim source. One byte different means the edit
touched code.
