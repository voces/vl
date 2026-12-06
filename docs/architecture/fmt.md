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
   parse errors are missing statement separators (lexical.md L4.1) is formatted, with the `;` in
   place; any other parse error leaves the file unformatted.
5. **The width rule.** A construct that fits in 80 columns at its indent is laid out on one line
   when the author wrote it on one line or it has a one-line form that never needs the author's
   consent (a one-statement block); one that does not fit breaks at its outermost break point
   (list items, chain links, clauses). Joining across the author's lines is limited to those
   one-line forms; a `;` run or an `else if` chain is never introduced across lines.

## How it works

**Printing.** `formatProgram` walks the parsed arena and prints each statement through one
dispatcher (`emitStatement`); expressions are printed structurally with fit-or-break layout, and
the spellings the arena does not keep (types, imports, externs) are recovered from source spans
and tokens. The lexer's comments come in as a table in source order with a cursor; an own-line
comment is printed by the statement walk before the first statement that starts below it.

**Trailing comments are anchored, not found by line.** A trailing comment's anchor is the token
it follows: the comment's gap (the spaces, tabs, `;` and `,` between the code and the `//`)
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

**Layout never consults a comment's line.** Whether a construct may collapse (`inlineBlockBody`,
the `else if` chain, a `;` run, a lambda body, a `match`) asks whether a comment lies inside the
construct's own source span (`commentInNodes`). A comment after the construct's last token trails
it and is placed by its anchor, so it can neither force an expansion nor end up inside the
expanded body. Whether the author wrote a construct on one line is one test
(`writtenOnOneLine`), read by the `else if` chain, an `if` expression, a multi-statement block
body, a lambda's block body and a `match`. A one-line form fits when it fits from the column the
construct starts at (`fitsAt`), not from its indent.

## Interface

- **Producers:** `compiler/format.vl:trailerAt` (the comment anchored at a token's end offset);
  `compiler/format.vl:commentInNodes` (whether a construct holds a comment and must stay
  multi-line); `compiler/format.vl:writtenOnOneLine` (whether the author wrote it on one line).
- **Readers:** `compiler/format.vl:attachHeld` (every statement), `compiler/format.vl:trailerFor`
  (a printer that builds the line as a string: `match` arms, chain links, bare loop headers,
  externs), `compiler/format.vl:emitImports` (a hoisted import),
  `compiler/format.vl:emitLeadingComments` (a comment after `{`);
  `compiler/format.vl:inlineBlockBody`, `compiler/format.vl:emitIfChain`,
  `compiler/format.vl:emitStatements`, `compiler/format.vl:ifExpr`,
  `compiler/format.vl:functionExpr` and `compiler/format.vl:matchExprFmt` (the collapse and join
  decisions).
- **Placement:** `compiler/format.vl:emitTrailer` writes the marked line;
  `compiler/format.vl:joinTrailers` folds it.

## Entry points

- `compiler/driver.vl:formatSrc`: lexes, feeds the comment table, parses, formats, and re-parses
  the output as the round-trip gate.
- `compiler/format.vl:formatProgram`: the printer's entry.
- `compiler/format.vl:emitStatement`: the one statement dispatcher, whose epilogue places the
  statement's trailing comment.
- `compiler/format.vl:emitStatements`: statement sequencing, blank lines and `;` runs.

## How it is checked

- `tests/vl/fmt_props.test.vl` checks properties 1 to 3 over every `tests/cases` program, every
  `docs/spec` ```vl block (a multi-file block split at its `// file:` lines; a ```vl layout block
  is skipped) and `tests/fixtures/fmt-comments/*.in`, and pins each fixture's formatted text
  (`*.want`), which covers 4 and 5 for the trailing-comment, `;`-run, one-line chain, lambda and
  `match` shapes.
- `compiler/driver.vl:formatSrc` re-parses every output, so a format that does not parse fails
  loudly instead of being written.
- `scripts/lint-self.sh` keeps the tree a fixed point of `vl fmt`.

## Prevents by construction

A comment moved to a construct it did not follow: a trailing comment re-attached to the first or
an inner statement of its line because some printer asked for "the comment on this line" first,
and a one-liner expanded, or a `;` run split, only because a comment followed it.

## Status and gaps

- Own-line comments are still placed by line through the cursor; one that sits inside an
  expression a printer reflows is kept by reproducing the expression's source verbatim.
- A trailing comment after an opening `(` or `[`, or after a list item's `,`, is kept by the list
  printer reproducing the list's source verbatim rather than through the anchor.
- Property 5 is checked only by the pinned fixtures; nothing sweeps the width rule.
- A block arm of a `match` (`1 => { n = 2; 5 }`) renders through the block-expression printer,
  which expands it even when the `match` was written on one line; the block-expression printer
  does not yet read `writtenOnOneLine`.
- `consumeInlineSpan` still finds the comments a verbatim type declaration reproduces by line; it
  only consumes them, and places none.
- A string-built printer that renders twice for a fit test consumes a comment in the trial render;
  a render discarded after placing one would drop it. Comment consumption is not transactional
  over a trial render.
