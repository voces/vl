# A faithful parse tree and one lowering module (`lower`)

[Architecture](../README.md) › [Proposals](README.md) › `lower`

**Status:** planned

**Invariant.** No node record the parser built is changed after the parse returns. The source as
written stays readable as `Parsed`. Every reader of a lowered shape reads the working tree. Every
later change is one of two things: a fresh record written into a working slot (lowering, the
check-time replacements, elaboration) or a column keyed by node (a fact about a node).

## Prevents by construction

- A reader that sees a desugared shape where the source wrote another: `vl fmt` re-folding
  `break v` and reading `binCompound`, and syntax features re-deriving what the parser threw away.
- A pass's write that is visible in another phase's tree: an in-place field write made during
  check is seen by a later `vl fmt`, parse-bank replay or memo key on the shared arena.
- A node whose index changes under a lowering: lowering replaces the record in the slot, so every
  node-keyed table and every table holding node indices stays valid without a registry.

## Interface

- **Producer of `Parsed`:** the parser. It builds each construct in the shape it was written: an
  assignment holding its operator, a template with its parts and holes, the written operator for
  `!is` and `===`, a type pattern, a record pattern, a break holding its value, an expression body,
  and a parameter's written `?`. Each of these is its own `Node` kind, never a field or a side row
  on an existing kind, so every exhaustive `match` over `Node` must say what it does with one.
- **Producer of the working tree:** `compiler/lower.vl`, through two entries.
  - `lowerSyntax` runs per module at the end of the parse entry, before `const_lets` and the
    rename. It also runs on the fragment a deep `is` parses during check. It snapshots the slots
    `[n0, n1)` (a pointer copy, where `n1` is `P.nodes.length` at entry). It then replaces each
    faithful-kind slot with a fresh record of the lowered shape and the markers that shape carries
    today (`binCompound`, `binTpl`, `isNeg`, `binIdent`, `whileBlk`, `patGenerated`). New children
    are minted at or above `n1`. Every reader after it sees the shapes it sees today.
  - `lowerResolved` runs at the head of `checkProgram`, after the rename, in this order: the
    syntactic rewrites (paren names, tail blocks, the match-scrutinee and record-field-lambda
    hoists, shape declarations, type-argument lambdas), then `bindProgram`, then the intrinsic
    value wraps. It does this as one walk where today six passes each scan the arena.
- **Readers of `Parsed`:** `vl fmt` (it parses and never lowers), the parse image and parse bank,
  and syntax features of the editor.
- **Readers of the working tree:** `const_lets`, the driver's rename, `bind`, the checker, the
  emitter and the IR. Each reads the lowered shapes and markers it reads today, until it is moved
  to read the faithful kind.
- **Writes after lowering:** a write that changes one field of a node is a `Checked` column, read
  through one accessor per field (`letAnnOf`, `fnRetOf`, `asModeOf`). A replaced subtree is a fresh
  record in the slot, the same operation lowering uses. That includes the check-time rewrites
  (function-value adaptation, `compiler/typecheck.vl:checkIdentNode`) and the deep-`is` splice.

## How it is checked

- A debug fingerprint is a structural digest of each module's snapshot. It is taken when
  `lowerSyntax` returns and compared when the compile ends. It runs on the self-compile under a
  flag, and it fails on any writer that mutated a shared record, by whatever path.
- The exhaustive `match` over `Node` forces every reader to handle each faithful kind.
- Each slice's corpus outputs must be byte-identical, because the working tree each reader sees is
  unchanged.

## How it would be built

1. `lower.vl`, with `lowerResolved` taking over `checkProgram`'s head passes.
2. One change per parser family: the parser's desugaring moves into `lowerSyntax`, the faithful
   kind is added, and fmt's re-folding and marker reads for that family are deleted.
3. Field writes on shared records become columns or fresh records, and the fingerprint is added.
   Each change deletes the epoch and edit-log reads whose writers it removed.

## Status and gaps

- Not built. Today the parser desugars, and `checkProgram`'s head passes write in place, some
  through node fields that `arenaSetNode` never sees.
- The emitter (`emit_rewrite.vl`) and mono still rewrite the working tree during emit, and some of
  those writes mutate records in place. Until L1 the fingerprint's window ends at check, and
  `arenaEpoch` and the edit log keep their emit and `symbols.vl` readers.
- The names the parser mints for block-scoped types, receiver overloads and getters are
  resolution, not lowering. Symbol ids remove them.
- A replayed parse-bank module is lowered again from its faithful image.

## Open questions

- Are the faithful kinds members of `Node`, or a separate `Syn` union that only `Parsed` holds?
  `Node` makes every reader say what it does with each kind. `Syn` keeps the checker's matches
  unchanged but adds a second tree type.
- `const_lets` is a syntactic lowering. Does it move into `lowerResolved`, or stay before the
  rename as one more working-tree writer?
