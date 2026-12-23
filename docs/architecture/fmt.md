# Source formatting (`fmt`)

[Architecture](README.md) › `fmt`

**Status:** partial

**Invariant.** `vl fmt` changes layout only: the output has the input's tokens, keeps every
comment at its anchor, and is its own fixed point.

## The contract

A format is a function from a program that parses to its canonical text. Five properties make up
the invariant, and each is checked over every case and spec example (below).

1. **Meaning and tokens.** The output's token stream is the input's, except for the separators a
   layout chooses (a line break, `;`, `,`) and the import block, which is hoisted and sorted (each
   declaration's names too). Every other token keeps its kind, its text and its order, so the
   program means what it meant ([L4.1](../spec/lexical.md#l4-1): a line break and `;` are the same
   separator). The printer adds and drops no parenthesis: a source parenthesis is a node
   and prints itself, and an operand prints bare where the parser bound it bare.
2. **Comment anchors.** A comment's anchor is its position in that token stream, with whether it
   trails code on its line. An own-line comment belongs to the node that starts below it; a
   trailing comment belongs to the token it follows, and so to the outermost statement that ends
   at that token (the statement that owns its line). A trailing comment stays on the line of the token it follows; an
   own-line comment stays an own-line comment between the same two tokens. So a comment after `}`
   or after the last statement on a line stays after it. A comment after a construct never changes
   its layout: the construct takes the layout it takes without the comment. A comment inside a
   construct keeps it on more than one line.
3. **Idempotence.** `fmt(fmt(x)) == fmt(x)`.
4. **Uniform statement separation.** A run of statements the author wrote on one line, every one
   a leaf (no block of its own), stays joined by `; ` when it fits the width, and is split one
   statement per line, at every `;`, when it does not. A run that holds a non-leaf statement is
   always split at every `;`. A trailing comment does not affect either choice. Input whose only
   parse errors are missing statement separators (lexical.md L4.1) is formatted with the `;` in
   place, or left unformatted with the parse error when a construct prints its source slice; any
   other parse error leaves the file unformatted.
5. **The width rule.** A construct that fits in 80 columns at its indent is laid out on one line
   when the author wrote it on one line or it has a one-line form that never needs the author's
   consent (a one-statement block); one that does not fit breaks at its outermost break point
   (list items, chain links, clauses). Joining across the author's lines is limited to those
   one-line forms; a `;` run or an `else if` chain is never introduced across lines.

## How it works

**Printing.** `formatProgram` walks the parsed arena and prints each statement through one
dispatcher (`emitStatement`); expressions are printed structurally with fit-or-break layout, and
the spellings the arena does not keep (types, imports, externs) are recovered from source spans
and tokens. The lexer's comments come in as a table in source order.

**Every comment has an anchor token.** An own-line comment's anchor is the token that follows
it; a trailing comment's is the token it follows. Every printer asks for comments by its anchor
token's offset, never by a line number.

**Own-line comments.** The printer of the line that starts with the anchor token writes the
comments before it (`emitLeadingComments`, `takeLeadingComments`: every comment that starts
before the token's offset): a statement, a `match` pattern, a chain link, an `else` clause, an
import or extern, and a block's closing `}` for the comments after its last statement.

**Trailing comments.** A trailing comment's anchor is the token it follows: the comment's gap (the spaces, tabs, `;` and `,` between the code and the `//`)
holds that token's end offset. The printer that writes the line ending with that token takes the
comment by the offset (`trailerAt`), and no printer asks for "the comment on line L". A statement
takes the comment anchored at its last token in `emitStatement`'s epilogue (`attachHeld`),
whatever layout the statement took: collapsed, expanded, or joined into a `;` run (the run takes
its last statement's). The other line-ending tokens take theirs the same way: a block's opening
`{` (the block's first comment flush), a `match` arm's body, a chain link, a bare loop header, an
extern, and an import hoisted past code.

**One placement device.** A placed trailing comment is written as its own line carrying a marker,
right after the line that ends with its anchor token; `joinTrailers` folds each marked line onto
the line before it once the text is whole. A printer that builds its text as a string, not
into the buffer (a lambda body, a block expression, a `match`), therefore places comments exactly
as a statement printer does.

**The drift check.** `formatSrc` compares the output with the source (`fmtDrift`): the
significant tokens in order, and each comment with the tokens before it and whether it trails.
Where they differ, the innermost statement around that source offset is kept as written
(`fmtKeepAt`) and the program is formatted again, until nothing differs. A difference that is left
when no more can be kept leaves the file unformatted. So a printer with no place for a comment
costs that statement its layout, never the comment.

**A list's gap comments.** A call's arguments, an array's elements and an object's fields with
a comment between items, after the opener or before the closer are laid out one row per line
(`commentedList`): a row is the items the author wrote on one source line with no comment
between them, and a source blank line between rows is kept. A function's or a
lambda's parameters take the same layout (`commentedParams`). The list finds its gap comments by
offset in the table (`gapTrailer`, `gapLeads`), and decides to take this layout by offset
(`commentInGap`), never through the cursor, and marks each one placed.

**Trial renders.** A printer may render an expression, throw the text away (it did not fit, or a
one-line form was refused) and render it again. Every render goes through `expr`, which records
each node rendered (`exprSeen`); a node rendered a second time first has its comments made
unplaced again (`replayCommentsIn`): those in its span, and any after it the cursor already
passed, which only a discarded trial of an enclosing node can have placed, since the cursor
advances in source order. Their placed marks are cleared and the cursor returns to the span's
first comment, so the render that is kept places every comment, whichever render that is.

**A broken condition.** An `if` or `while` condition too long for one line breaks at its
operators, each continuing line led by one ([L4.2](../spec/lexical.md#l4-2)), and gains no
parenthesis; the author's own parentheses keep it inside them (`emitCondHead`).

**Source slices.** A construct the AST cannot print (a type declaration, an import with a
comment inside its braces) is its source slice, which reproduces every comment inside its
span; the span is marked (`markVerbatim`) so no printer places those comments again.

**Layout never consults a comment's line.** Whether a construct may collapse (`inlineBlockBody`,
the `else if` chain, a `;` run, a lambda body, a `match`) asks whether a comment lies inside the
construct's own source span (`commentInNodes`). A comment after the construct's last token trails
it and is placed by its anchor, so it can neither force an expansion nor end up inside the
expanded body. Whether the author wrote a construct on one line is one test
(`writtenOnOneLine`), read by the `else if` chain, an `if` expression, a multi-statement block
body, a lambda's block body and a `match`. A one-line form fits when it fits from the column the
construct starts at (`fitsAt`), not from its indent.

## Interface

- **The parse gate:** `compiler/parser.vl:parseProgramFaithful`, whose `fmtFixed` counts the parse
  diagnostics the formatter may print through because its reprint is the fix (a missing separator it
  inserts, an import below the code it hoists); `compiler/driver.vl:formatSrc` refuses an unchanged
  output that had one.
- **Producers:** `compiler/format.vl:trailerAt` (the comment anchored at a token's end offset);
  `compiler/format.vl:commentInNodes` (whether a construct holds a comment and must stay
  multi-line); `compiler/format.vl:writtenOnOneLine` (whether the author wrote it on one line).
- **Drift:** `compiler/format_drift.vl:fmtDrift` (where an output first differs from its source);
  its reader is `compiler/driver.vl:formatSrc`, which hands the offset to
  `compiler/format.vl:fmtKeepAt`.
- **Readers:** `compiler/format.vl:attachHeld` (every statement), `compiler/format.vl:trailerFor`
  (a printer that builds the line as a string: `match` arms, chain links, bare loop headers,
  externs), `compiler/format.vl:emitImports` (a hoisted import),
  `compiler/format.vl:emitLeadingComments` (a comment after `{`);
  `compiler/format.vl:inlineBlockBody`, `compiler/format.vl:emitIfChain`,
  `compiler/format.vl:emitStatements`, `compiler/format.vl:ifExpr`,
  `compiler/format.vl:functionExpr` and `compiler/format.vl:matchExprFmt` (the collapse and join
  decisions).
- **Placement:** `compiler/format.vl:emitTrailer` writes the marked line;
  `compiler/format.vl:joinTrailers` folds it; `compiler/format.vl:emitLeadingComments` writes the
  own-line comments before an anchor; `compiler/format.vl:commentedList` lays out a list around
  its gap comments (`compiler/format.vl:gapTrailer`, `compiler/format.vl:gapLeads`);
  `compiler/format.vl:markVerbatim` marks a source slice's comments placed.

## Entry points

- `compiler/driver.vl:formatSrc`: lexes, feeds the comment table, parses, formats until
  `compiler/format_drift.vl:fmtDrift` finds nothing, and re-parses the output as the round-trip gate.
- `compiler/format.vl:formatProgram`: the printer's entry.
- `compiler/format.vl:emitStatement`: the one statement dispatcher, whose epilogue places the
  statement's trailing comment.
- `compiler/format.vl:emitStatements`: statement sequencing, blank lines and `;` runs.

## How it is checked

- `tests/vl/fmt_props.test.vl` checks properties 1 to 3 over every `tests/cases` program, every
  `docs/spec` ```vl block (a multi-file block split at its `// file:` lines; a ```vl layout block
  is skipped) and `tests/fixtures/fmt/*.in`, and pins each fixture's formatted text
  (`*.want`), which covers 4 and 5 for the trailing-comment, `;`-run, one-line chain, lambda and
  `match` shapes.
- `compiler/driver.vl:formatSrc` compares every output with its source and re-parses it, so a format
  that drifts or does not parse fails loudly instead of being written.
- `scripts/lint-self.sh` keeps the tree a fixed point of `vl fmt`.

## Prevents by construction

A token or comment that a printer loses, repeats or reorders: the output is compared with the
source, and the statement that differs is kept as written, or the file is left alone.

A comment moved to a construct it did not follow: a trailing comment re-attached to the first or
an inner statement of its line because some printer asked for "the comment on this line" first,
and a one-liner expanded, or a `;` run split, only because a comment followed it.

## Status and gaps

- Four constructs still reproduce their source slice when a comment sits inside them, rather than
  laying out around the anchor: a comment between a binary operator and its operand
  (`commentInOperatorGaps`), inside a parenthesised expression's parentheses, between an object
  field's key and its value (`commentInFieldKeyGaps`), and inside an `if` expression. Each also
  keeps a missing statement separator its slice holds, so such a file is left unformatted. The step
  that removes both prints from the AST.
- A statement whose comment no printer places is kept as written (`fmtKeepAt`). No program in the
  tree reaches it; a comment in a gap such as `if a // why` does.
- A line break inside explicit type arguments (`h<i32` then `>(null)`), or after a type in
  `x is B` then `| null`, parses as comparisons, and the one-line form does not. `formatSrc` sees
  the node counts differ and leaves such a file unformatted.
- The drift check does not compare what `emitImports` hoists (imports, `export { … } from` and
  the comments it moves with them, `hoisted`), only counts the comments, and accepts an added `:`, `=` or `>` anywhere, which the arrow form of an object's method
  needs; the parse of the output is the check on those.
- The trial-render replay is per expression node: a statement printer that renders a statement
  twice outside `expr` is not covered, nor is a trailing comment a discarded trial placed by its
  anchor (`trailerAt`) beyond the cursor's position.
- Property 5 is checked only by the pinned fixtures; nothing sweeps the width rule.
- A statement with no span of its own (a synthesized one) takes its own-line comments by the
  offset its source line starts at (`lineStartOffset`), not by an anchor token; the step that
  removes it gives such a statement the span of the token it was synthesized from.
- A block arm of a `match` (`1 => { n = 2; 5 }`) renders through the block-expression printer,
  which expands it even when the `match` was written on one line; the block-expression printer
  does not yet read `writtenOnOneLine`.
