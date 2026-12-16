# Formatter notes

Long-form rationale and measurements moved out of `compiler/format.vl` by the
2026-09-02 comment trim (the comment-block budget: 12 lines a block, 40 a module
header — `compiler/lint.vl`'s `comment-block-too-long`). Each section is the
block's text as it stood in the file; the code keeps the invariant, the WHY, and
a pointer here. Nothing in this file is graded by a gate — a claim that needs
grading belongs in `silent-class-inventory.md` as a row with a repro.

**Two references in the archived text below are STALE, and are kept only because
the move is verbatim.** `compiler/format.ts` was deleted in #458 ("kill-TS: retire
the orphaned TS formatter"), so "the VL port of `compiler/format.ts`" and "like the
host" name a file that no longer exists; `scripts/vl-compiler-driver.vl` (removed in #524) is likewise
gone, and `docs/vl-tech-debt.md` is now `docs/internals/vl-tech-debt.md`. The
trimmed comments in `compiler/format.vl` do not repeat them.

## Module header — coverage, surface-form recovery, residual divergences

Moved from `compiler/format.vl` (the 57-line block at line 4, as it stood at 2026-09-02).

```text
AST-driven source formatter for the self-hosted VL front end — the VL port of
`compiler/format.ts` (kill-TS step 1).

`formatProgram(progRoot)` walks the parser arena (`P.nodes`) and *generates*
canonical VL source from it. Like the host it is a HYBRID:
  - EXPRESSIONS are printed structurally (operator spacing, list reflow), with
    TYPE syntax (variable / parameter / return annotations, `is` check-types,
    `type`/union declarations) recovered VERBATIM from source via per-node
    `[start, stop)` spans (`pos` .. `nodeEndOf`), since the AST stores types as
    synthetic NAME strings only.
  - CONTROL FLOW / BLOCKS / statement sequencing are pretty-printed, placing
    comments (own-line vs trailing) around them, mirroring the host's `Printer`.

SOURCE + COMMENTS are supplied by the driver through module globals before the
call: `fmtSetSource(src)` and `fmtAddComment(...)` (the lexer's retained
comments). A driver (`scripts/vl-compiler-driver.vl`, since removed) lexes → parses → calls
`formatProgram`, then the host reads the result string char-by-char.

── WIDTHS ARE CODE POINTS, OFFSETS ARE BYTES ────────────────────────────────
Every number in this file that is compared against `fmtWidth`, or added to
something that will be (a `column`), is a WIDTH and is spelled `dispWidth(s)`
(`fmt_util.vl`, which carries the argument). Every number that indexes or
slices a string is an OFFSET and stays `s.length` / `s[i]`. Stage 2c split the
two — `.length` is a byte count now — and `.length` left in a width position
wraps any line holding a non-ASCII character early, silently: a 60-column line
of em dashes measures 132 and breaks into three. An emptiness test (`s.length
== 0`) and an ARRAY length are neither, and are left alone.

── COVERAGE (what this port DOES and DOES NOT yet cover) ────────────────────
Covered: top-level + nested let/const (with `export` recovered by token scan),
function declarations (block + single-expression bodies), `type` struct decls
and union decls (verbatim), if / else if / else (with one-line collapse of a
single plain `if`), while, for-range, for-in, break/continue/return, blocks,
and the full expression grammar (names, literals, unary, binary chains with
precedence-minimal parens, `is`, member / optional / index access, calls,
object / array literals, parenthesised expressions, function expressions,
`if`-expressions), with own-line and trailing comment placement, blank-line
preservation, list reflow at the width, the multi-line trailing-comma policy,
and fit-or-break layout of member/call CHAINS (two links or more — see the
"member / call CHAIN layout" section for the threshold and why the fit is
measured flat).

SURFACE-FORM RECOVERY: the self-host parser DESUGARS several constructs in the
arena. Most carry a faithful-surface MARKER on the node so the printer reprints
the written form directly: compound assignment and prefix increment (`a += b` /
`++x`, via `binCompound`), the negated guard (`x !is T`, via `IsExpr.isNeg`);
postfix `x++` rides a `Unary "p+"`. `else if` is the one chain form (no fused
`elseif` keyword). The remaining token-scanned forms are quoted operator /
index-trap object keys (`"[]"`, `"*"` — the parser strips the quotes), the
`export` modifier, and `import` statements (which the parser consumes without a
node) re-emitted from the token stream. The self-host KEEPS explicit `Paren`
nodes, so a paren round-trips as written.

RESIDUAL host divergences (semantics-preserving, so they still satisfy the
idempotent / AST-round-trip / comment guarantees): object-literal method
shorthand `m(a) { … }` is expanded to `m: function(a) { … }`, and short
`else if` chains are not collapsed onto one line. See docs/vl-tech-debt.md.
```

## alignComments — the whole-text trailing-comment pass

Moved from `compiler/format.vl` (the 15-line block at line 266, as it stood at 2026-09-02).

```text
── trailing-comment alignment (a whole-text post-pass) ───────────────────────
`vl fmt` normalizes the spacing before a trailing `//`/`///` comment to a
SINGLE space per line; this pass re-aligns runs of them to a common column so
hand-aligned comment groups survive a format. It runs over the FINISHED text
so it treats EVERY trailing comment uniformly — both the ones the printer
emits (`trailerSuffix`) and the ones reproduced verbatim inside a `type`/union
slice — without the printer having to special-case any node.

A BLOCK is a maximal run of lines that are neither blank nor an own-line
comment; a comment-LESS code line inside it is tolerated (it neither breaks
the block nor pulls the column). Within a block, every trailing comment aligns
to `max(code width of the commented lines that still leave room before the
width) + 1`. A commented line whose code is already too wide keeps its single
space and does NOT drag the column out. The column is recomputed identically
on a re-run, so the pass is idempotent.
```

## imports and body-scoped `type`s are filtered from the statement walk

Moved from `compiler/format.vl` (the 13-line block at line 549, as it stood at 2026-09-02).

```text
Imports are emitted from the TOKEN stream (verbatim slice / reflow — the
strategy that keeps comment-bearing imports byte-exact), so the parser's
`ImportDecl` nodes are FILTERED out of the statement walk: emitting them
there too would duplicate every import. Seed the top-level blank-line
policy with the last import's line.

D1045 — A BODY-SCOPED `type` IS FILTERED FOR THE SAME REASON, one scope in.
The parser hoists such a declaration into `progStmts` so the checker and the
emitter register it (they read that list and only that list), and it stays at
its lexical position inside the block as well — so the walk reaches it TWICE
and printed it a second time at the end of the file. Measured, not reasoned:
`vl fmt` on `scripts/capability-probes/body-scope-type-decl.vl` appended a
stray `type P = { x: i32, y: i32 }` after the last statement.
```

## wrapTypeDecl — isRecord is the parser's verdict, not the text's

Moved from `compiler/format.vl` (the 24-line block at line 1016, as it stood at 2026-09-02).

```text
Wrap an over-width single-line type decl `codeLine` (already carrying its
`export ` prefix) across lines, emitting at `indent`; `suffix` (a trailing
comment) goes on the final line. Returns `true` when it wrapped, `false` when
the decl is not a shape we know how to wrap (a non-union alias) — the caller
then falls back to the verbatim path. A UNION (`type N = A | B | …`) keeps its
first member on the `=` line and gives each remaining member its own `| …` line
(the form the parser accepts — a NEWLINE right after `=` does not parse). A
struct RECORD (`type N = { a: T, … }`) opens the brace, one field per line with
a trailing comma, then a closing `}`.

`isRecord` is the PARSER's own verdict, threaded down from the `n is TypeDecl` /
`n is UnionDecl` test at the statement dispatch — not re-derived here from the
rendered spelling. `parseTypeDecl` emits a `TypeDecl` for exactly one RHS shape,
a `{ … }` with NO `&`/`|` continuation, and a `UnionDecl` for every other,
INCLUDING `{ … } & { … }` and `{ … } | { … }`, which it re-encodes as a union
over synthetic member names. Asking the text instead (`body[0] == '{'`) called
both of those re-encoded shapes a record and peeled `body.slice(1, len - 1)` off
a body whose first `}` is not its last, producing a decl that does not re-parse:
`vl fmt` failed with "formatter produced invalid output — file left unchanged,
please report" (rc 3) on valid source. The wrapped shapes it now emits are pinned
by `tests/cases/parser/type-decl-brace-{union,intersection}-multiline.vl`, which
are the PARSER half; the fmt half has no corpus pin because `tests/` is excluded
from the `vl fmt --check` gate by construction (see the D-FMTDECL hand-off).
The parser has already decided this; the spelling is not asked a second time.
```

## emitIfChain — the canonical multi-conditional layout

Moved from `compiler/format.vl` (the 14-line block at line 1324, as it stood at 2026-09-02).

```text
Render an `if … else if … [else]` chain whose every branch is a brace block, in
the canonical multi-conditional layout:
  if cond {
    …
  } else if cond {
    …
  } else {
    …
  }
A chain is a nested `IfStmt` in the `ifElse` slot (`else if` — there is no fused
`elseif` keyword), detected by `elseIsIf`. Returns false when the node is not
such a chain (no nested-if else, or some branch is not a brace block) — the
caller then uses the plain `if`/`else` forms. Every chain keeps this stable
multi-line block form (no one-line collapse).
```

## asExpr — the suffix is part of the operator

Moved from `compiler/format.vl` (the 17-line block at line 1925, as it stood at 2026-09-02).

```text
`x as T` — the target is stored canonically on the node (`asTy`), so it needs
no source recovery (unlike `is`). The operand renders through `primary`, which
parenthesizes a composite (`(a + b) as f64`) so the cast keeps binding the whole
value; a chained `x as i32 as i64` stays flat (an `AsExpr` operand is not
composite), which round-trips idempotently.

THE SUFFIX IS PART OF THE OPERATOR, AND DROPPING IT CHANGED THE PROGRAM. This printed
a bare `" as "` for every member of the family, so `vl fmt` silently rewrote
`x as! T` and `x as? T` to `x as T` — turning a TRAP into a propagation, or a coalesce
into one, with no diagnostic. That is the one thing a formatter may never do, and it was
reachable on any file using the error-handling trio at all: the three differ only in
this token (`error-handling-design.md` §Trio — `as` propagates, `as?` coalesces to null,
`as!` traps, `as%` wraps). `as%` is the fourth suffix and carries the same risk: dropping
its `%` turns a wrap into an exact-or-fail propagation.

The mode rides the node (`asMode`, set by the parser from the token it consumed), so
like `asTy` it needs no source recovery — the bug was simply never asking. Pinned by
`tests/vl/fmt_cli_*.test.vl`, which round-trips all four beside a `%` remainder.
```

## member / call CHAIN layout — the threshold and the flat fit

Moved from `compiler/format.vl` (the 36-line block at line 1972, as it stood at 2026-09-02).

```text
── member / call CHAIN layout (fit-or-break) ─────────────────────────────────

A postfix chain of TWO OR MORE `.name` / `?.name` links is laid out fit-or-
break — the same policy `wrapList` gives an argument list, measured against the
same `fmtWidth`. Inline while the chain fits from its start column; otherwise
ONE LINK PER LINE at `indent + 1`, starting from the FIRST link:

  expect(build(cfg))
    .toEqual(want)

The broken form is only printable because a leading `.` / `?.` on a new line
CONTINUES the chain ([spec L4.2](../spec/lexical.md#l4-2), owner 2026-09-02); before that ruling the
formatter had no choice but to re-join one, which is what made the spelling
unusable in a `fmt --check`ed tree.

THE THRESHOLD IS TWO LINKS, and a LINK STARTS AT THE FIRST CALLED STEP. It is
a threshold on structure, not on width. `(args)` and `[i]` suffixes RIDE the
step they follow, and every `.field` step BEFORE the first step that carries a
call belongs to the chain's HEAD — so

  P.toks.push({ … })          head `P.toks`, ONE link — never breaks
  node.callArgNames.length    head, no link at all — never breaks
  xs.filter(f).map(g).length  head `xs`, THREE links — breaks when wide

That merge is what keeps the rule off the dominant shape in this tree. Without
it a plain field path whose only call takes a long object literal breaks into
`P` / `.toks` / `.push({ … })`, which is worse at every width: the overflow
lives in the ARGUMENT, and `wrapList` already had the right answer for it.

AND THE FIT IS MEASURED FLAT. The width policy being decided here is the
CHAIN's, so the measurement forbids the interior lists to wrap first —
otherwise a long final argument list absorbs every overflow (`wrapList` runs
before the chain is ever consulted) and no chain is ever wide enough to break.
A flat form that fits is what the ordinary path would have produced anyway, so
a fitting chain prints byte-for-byte as it did before this rule existed, and
costs one render.
```

## the trailing-lambda exception

Moved from `compiler/format.vl` (the 16-line block at line 2249, as it stood at 2026-09-02).

```text
── the trailing-lambda exception ─────────────────────────────────────────────

The generic list rule is "an argument spans lines ⇒ break EVERY argument",
which is right for every multi-line argument but one: a BLOCK-bodied lambda in
FINAL position already carries its own vertical structure in its braces, so
breaking the list around it adds four lines and a level of indent to say
nothing, at ANY width — `it("adds", () => { … })` became a six-line vertical
list in a 34-column call. Every JS formatter carves this exception; the three
rulings behind ours (LAST argument only / two lambdas ⇒ no hug / a lambda
followed by another argument ⇒ not trailing ⇒ no hug) and the corpus
measurement behind each live in `docs/internals/fmt-trailing-lambda-design.md`.

The guards below are what make those three rulings ONE rule: an EARLIER lambda
renders multi-line, so it fails "every preceding argument fits on one line"
and the whole call breaks; a lambda that is not last fails "the last argument
is a block lambda". Neither needs a rule of its own.
```

## an `import { … }` name list is SORTED; statements and annotated lists are not

Moved from `compiler/format.vl`'s `fmtImport`, and extended with the two non-rules the
printer's own comment left implicit (D1651).

```text
Sort the names (a `{ … }` list is a set — order is not significant), so the
wrapped one-per-line block reads alphabetically and duplicate/stale imports are
easy to spot. Case-sensitive ASCII: capitalised types/singletons (`P`, `T`,
`Tok`) sort before lowercase functions. An `a as b` item sorts by its full text
(i.e. the source name `a`).
```

Two things the sort deliberately does NOT reach, because a formatter must not re-order what
the language treats as ordered:

* **import STATEMENTS keep source order.** `emitImports` walks the token stream, so the
  statement written first is printed first, whatever its path.
* **a comment inside the braces suppresses the sort.** A comment-bearing import takes the
  verbatim path (which is what keeps such an import byte-exact), so an author who annotated the
  order keeps it.

The rule reaches only what the fmt gate reaches. `lint-self.sh`'s fmt half runs
`find compiler std scripts`; `tests/` and `bench/` are passed to nothing, which is how ten
checked-in fixtures sat with unsorted import lists — see D1651 for the whole-tree count and
which buckets are deliberate.

## a list literal of SCALAR literals is FILLED, and uniform author rows are a table

The owner's ruling (#2814), implemented in `arrayLiteral` / `wrapFill`. It applies only to a
list literal — an object literal, a call argument list and a parameter list keep `wrapList`.

```text
A list literal that does not fit one line is filled — as many elements per
continuation line as fit the 80-column budget — when EVERY element is a scalar
literal: a number, a string, a char, `true`/`false` or `null`, optionally behind
a unary sign. One intent rule: a literal the author already wrote as two or more
rows, every row the same width, keeps those rows exactly. There is no opt-out
comment.
```

Three consequences worth stating, because each is a decision and not a fall-out:

* **The row width is read BEFORE the one-line form.** A 4×4 identity matrix fits on one line,
  and collapsing it destroys exactly the shape the intent rule exists to protect.
* **A one-per-line list is kept one per line** (2026-11-21: coordinator ruling, amends the
  owner's #2814 floor; the owner may overrule). The floor (two elements a row) existed so the
  rule would not pin the printer's own output. For scalars wrapFill emits one per line only when
  the items are too wide to share a row, and old and new `vl fmt` output were byte-identical on
  all 23,536 tracked `.vl` files when the floor dropped. Why: a closed set written one member
  per line (the IR kind lists in `compiler/lint.vl`) lets two PRs adding different members merge.
  **Price:** a list wrapped one per line for wide items keeps that layout after the items shrink;
  it no longer refills.
* **Any non-literal element takes the whole literal back to one per line** — a struct, a
  closure, a nested list, a name, a call. Those carry their own vertical structure, and the
  element test reads the TOKEN stream (one literal token, or a sign and one) rather than
  laddering the node kinds.

## a comment in a bracketed list's PUNCTUATION pins its row

All three bracketed lists — a list literal, an object literal and a call's argument list —
reproduce themselves from source when a comment sits in their own punctuation, through
`sliceFallback` / `sliceSpanFallback`, the verbatim anchor `ifExpr` takes for the same reason
(D1776, D1777). `markVerbatim` records the span, so the placement helpers skip the comments
inside it rather than re-emit them one construct later.

```text
The span tested is the GAPS between the items — before the first, between two,
after the last — and NOT the whole node. An item renders itself and hosts its
own comments (a block-bodied lambda flushes them through `blockExpr`), so a
whole-span test freezes a construct that has no defect. `commentInListGaps`.
```

* **A call's anchor is the ARGUMENT LIST, not the call.** The callee is already rendered into
  `head`, and the node's span reaches back over a whole receiver chain, so `callTail` slices
  `[callArgOpenAt(node, ix), nodeEndOf(ix))` and leaves the chain layout untouched.
* **An `import { … }` name list is not in the family.** `fmtImport` has its own verbatim path
  for a comment-bearing list, which is what keeps such an import byte-exact — see the section
  above.

## the token-recovered declarations — `import`, a re-export, and `extern function`

Three constructs the parser consumes WITHOUT minting an arena node, so the printer's walk
cannot see them and each has to be recovered from `P.toks`:

| construct | why there is no node | how it is placed |
| --- | --- | --- |
| `import { … } from "…"` | the parser resolves it and moves on | the block at the top, before the statements |
| `export { … } from "…"` (a re-export) | as above | with the imports |
| `extern function name(…): T` | an extern has no body to run and no local index to occupy, so it is banked in the program-wide manifest (`ast.externAdd`) | by its own SOURCE LINE, among the statements |

**The extern was missing until D1653, and `vl fmt` deleted it.** The failure was not a
layout difference: the formatted program had no declaration, so every call became
`undeclared identifier` — rc 0 from `vl fmt`, and a program that no longer checks.
`tests/cases/extern/` carries seven such fixtures and none of them was in the fmt sweep,
which is why nothing said so.

The placement differs from the imports on purpose. An extern may be written anywhere at
top level (`tests/cases/extern/exported-from-host-module/host.vl` puts three between
comments, and a module may declare one after a statement), and a formatter that hoisted it
would be moving code rather than printing it. `emitStatements` flushes every pending extern
whose source line precedes the next statement's, and once more after the last statement —
the shape a module that only declares its host boundary needs.

The declaration is REBUILT rather than sliced when nothing stops it: the head, the parameter
list through `wrapList` (one line when it fits, else one per line with a trailing comma), and
the `: T` tail. A comment inside the parentheses takes the verbatim path, for the same reason
a comment-bearing `import` does — collapsed to one line, the `//` would swallow the return
type. The parameter TYPE syntax is recovered as written, like every other type in this file.

## object method shorthand is CANONICALISED, and its coverage lives in the fmt test

`{ f() { … } }` is a legal spelling — `parser.vl` desugars it to the function-valued field
`{ f: () => { … } }`, and `docs/internals/constraints-design.md` builds the `{ f(): string }` type-side
bound on it — and the printer re-spells it as that field, at every position (const initialiser,
argument, return, nested literal, array element, assignment). Measured rather than assumed:
the two spellings print the same output and emit **byte-identical wasm**, so this is a
formatting change and not a rewrite. The archived header block above still calls this a
"residual host divergence" and spells the target `m: function(a) { … }`; the target has been
the arrow since #531 retired the `function(…)` expression form.

**What the canonicalisation costs, and where the price is paid.** A fixture written in the
shorthand loses it the first time anyone formats the file, silently: #531 ran `vl fmt` over
the corpus and `tests/cases/objects/method-shorthand.vl` and `-equiv.vl` have carried the
arrow spelling — with comments still describing a shorthand — ever since. So the shorthand is
pinned where a formatter cannot reach it: `tests/vl/fmt_cli_*.test.vl` reads its text, asserts the
canonicalisation, and proves the two spellings agree on output and on bytes.

## object FIELD shorthand is kept as written (D3478)

Unlike the method shorthand above, a field `{ seq }` is not canonicalised: it prints as `seq`,
and a written `seq: seq` prints as `seq: seq`. The parser desugars both to a `FieldInit` whose
value is an `Ident`; the shorthand's `Ident` carries the KEY's position (`parseObjLit` mints it
at `fp0`), which a written value after a `:` never can, so `fieldIsShorthand` reads the spelling
off that and nothing is added to the arena. A lone shorthand field written with a
comma keeps it (`{ id, }`, `loneShorthandComma`): in a body position the comma is what makes
it an object (D3475). Until D3478 the printer expanded every shorthand,
which is why the tree held none: the whole-tree A/B of this change moved zero files.

Shorthand is a supported spelling, and a formatter that rewrites it leaves a file holding only the
long form and moves text under the author's next scripted edit. An object literal takes the
`wrapList` layout every bracketed list takes (one line when it fits, else one field per line),
since keeping the author's breaks would make objects the one list whose layout is the author's. The
round trip (shorthand in a body position, nested, beside a comment, with a trailing comma) is
pinned in `tests/vl/fmt_cli_*.test.vl` and `tests/cases/objects/field-shorthand-kept.vl`.

## a `match` arm's or-patterns written one per line stay one per line

Coordinator ruling, 2026-11-21, implemented in `matchExprFmt` / `patsOnePerLine`. An arm whose
or-patterns each start on a later source line than the one before prints as `P1 |`, then each
further pattern on its own line one indent deeper, the last followed by `=> body`. Any other arm
joins its patterns with ` | ` on one line, as before. The rule is opt-in by source layout, so no
already-formatted file changes. A multi-line type union (`type U = A` / `  | B`) needs no rule:
`emitTypeOrUnionDecl` keeps a multi-line declaration as written. Why: the long IR kind arms in
`compiler/ir.vl`, `ir_verify.vl` and `ir_lower.vl` are edited by every PR that adds a node, and
one member per line lets two such PRs merge.

**A seed built before #9380 undoes both rules.** Its formatter rejoins one-per-line arms and
refills one-per-line lists, so `vl fmt -w` on a branch that has just merged master must run
after `scripts/refresh-compiler.sh`. `tests/vl-scripts/ir_lists_layout.test.vl` names any IR kind list
that comes back packed.

**The IR kind lists are also sorted** (coordinator ruling, 2026-11-21). One member per line
still conflicts when two PRs insert after the same member; in sorted order most insertions land
on different lines. Put a new member at its sorted place in the `Rhs`/`IrNode` unions, each long
IR arm, and the `klRhs`/`klIrNode` sets; the guard reds on the first one out of order. The other
`lint.vl` IR sets mirror string unions and keep their declared order (`scripts/ladder-sets.vl`).
A line-level `git merge-file --union` is not a substitute: two arms ending in the same closing
lines keep one tail between them, and the `match` no longer parses.
