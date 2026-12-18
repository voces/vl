# A faithful parse tree and one lowering module (`lower`)

[Architecture](../README.md) › [Proposals](README.md) › `lower`

**Status:** partial (step 1 built; step 2 started)

**Invariant.** No record the parser built changes after the parse; every later change is a fresh
record in a working slot or a column keyed by node.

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
  and a parameter's written `?`. Each is its own kind, never a field or a side row on an existing
  kind, a member of a `Syn` union that only `Parsed` holds, so no working slot can hold one
  (coordinator ruling, 2026-12-17).
- **Producer of the working tree:** two entries: `lowerSyntax` in `compiler/lower_syntax.vl`,
  which the parser imports (it imports only `ast.vl`), and `lowerResolved` in `compiler/lower.vl`,
  which imports the checker's passes.
  - `lowerSyntax` runs per module at the end of the parse entry, before `const_lets` and the
    rename. It also runs on the fragment a deep `is` parses during check. It replaces each
    placeholder slot with a fresh record of the lowered shape and the markers that shape carries
    today (`binCompound`, `binTpl`, `isNeg`, `binIdent`, `whileBlk`, `patGenerated`). Its new
    children go in slots the parser reserved, or at or above `n1` (`P.nodes.length` at entry) for
    a family whose child count the parser cannot know. Only those slots change, so `Parsed` is the
    arena's `[n0, n1)` read through `synRecs`, with no snapshot; until step 3 it is readable only
    on a parse that does not lower (fmt's), since `const_lets` and the rename write in place. A lowering whose result is several statements (record patterns,
    `for` patterns, `break v`'s sink) also writes a fresh record of the enclosing block; no slot
    changes index. Every reader after it sees the shapes it sees today.
  - `lowerResolved` runs at the head of `checkProgram`, after the rename: shape declarations,
    then one census walk whose lists feed paren names, tail blocks, literal trees over one join (pushed into its tails), the wraps (with
    `bindProgram` only when an intrinsic is read as a value) and the record-field hoist; the
    match hoist runs between and walks the tree from the root, and the type-argument lambdas
    (keyed by the calls that wrote type arguments) run last. A pass after the census takes its
    slots from the census and the slots minted since, so no pass rescans the arena; no pass
    between the census and a reader turns a slot into a kind that reader lists, except a slot
    the census already hands it (a collapsed paren becomes a name). The hoists live here, not in `lowerSyntax`: which names a
    scrutinee may be read across depends on `const_lets`' `letKw` and the rename's unique names,
    and the match hoist reads the collapsed parens, tail blocks and wrapped intrinsics.
- **Where a faithful kind lives:** a list of `Syn` records beside the arena (`synRecs`), never in
  a slot. The parser reserves a placeholder slot for each node today's lowering mints, at the
  point in the parse where it would be minted (an `op=` its inner binary, a prefix `++` its
  literal and binary, a postfix `++` those and the assignment; a template each part, each hole's
  renderer and call between the holes, and its `+` chain after the closing token; an optional
  parameter its `null`), then the
  construct's own slot, so the record names its slots. `lowerSyntax` walks the records
  the parse entry pushed, not the arena, and writes each lowered record into its slot and the
  reserved ones. So the lowered arena equals today's slot for slot, the token table included.
  `parseProgramFaithful` parses without lowering, for `vl fmt`; `parseProgram` is it plus
  `lowerSyntax`. The parse bank and image take the arena after `lowerSyntax`.
- **The placeholder** is an `ErrExpr` whose `errWhat` is `syn` and whose `errAt` indexes
  `synRecs` (-1 on a reserved slot); `synAt` and `nodeChildren` read the record through it. It
  is a deviation from "no side row on an existing kind" (coordinator ruling, 2026-12-18): a new
  `Node` kind would need an arm in each of the 215 exhaustive matches over `Node`, for a value no
  reader past the parse entry receives. `lowerSyntax` ends with a check that traps on any slot
  the parse entry minted that still holds a placeholder, so none escapes the parse. A slice that needs the placeholder to
  outlive the parse makes it a `Node` kind. No parser read decides differently on a placeholder
  than on the record it stands for (`binOpOf` sees no operator, and its one reader tests only
  `??`, `||` and `&&`), except `noteBraceName`, which reads an expression body as unbraced, as
  written. A parser check that reads a parameter reads `paramAt`, which returns the record
  `lowerSyntax` will write (`optParamRecord`); a second kind in a parameter slot joins that one
  view.
- **Readers of `Parsed`:** `vl fmt` (it parses and never lowers) and syntax features of the
  editor.
- **Writers before check:** `const_lets` (`letKw`) and the driver's rename (identifier and loop
  variable names) write fresh records into the slot, not fields of a shared record.
- **Readers of the working tree:** `bind`, the checker, the emitter and the IR. Each reads the lowered shapes and markers it reads today, until it is moved
  to read the faithful kind.
- **Writes after lowering:** a write that changes one field of a node is a `Checked` column, read
  through one accessor per field (`letAnnOf`, `fnRetOf`, `asModeOf`). A replaced subtree is a fresh
  record in the slot, the same operation lowering uses. That includes the check-time rewrites
  (function-value adaptation, `compiler/typecheck.vl:checkIdentNode`) and the deep-`is` splice.

## How it is checked

- A debug fingerprint is a structural digest of each module's `[n0, n1)` and its `synRecs`. It is taken when
  `lowerSyntax` returns and compared when check ends (until L1). It runs on the self-compile under
  a flag, and it fails on any writer that mutated a shared record, by whatever path.
- No faithful kind reaches a working slot: the arena's element type does not admit `Syn`.
- Each slice's corpus outputs must be byte-identical, because the working tree each reader sees is
  unchanged.

## How it would be built

1. `lower.vl`, with `lowerResolved` taking over `checkProgram`'s head passes, their arena scans
   fused into one census walk.
2. One change per parser family: the parser's desugaring moves into `lowerSyntax`, the faithful
   kind is added, and fmt's re-folding and marker reads for that family are deleted.
3. Field writes on shared records become columns or fresh records, among them the rename's name
   writes and `const_lets`' `letKw`, and the match hoists' moves and shared literals become fresh
   records in place; then the fingerprint is added.
   Each change deletes the epoch and edit-log reads whose writers it removed.

## Status and gaps

- Step 1 is built: `lowerResolved` (`compiler/lower.vl`) runs the head passes from one census walk.
  Paren names, tail blocks, type-argument lambdas and shape declarations write a fresh record in
  the slot. The match hoists still move a record to a new index (`hmsBindMatchInPlace`,
  `hmsBindOptCallInPlace`) and share literal records (`hmsCopyLeaf`); step 3 replaces them.
- `identityNullTestVisit` (`compiler/lint.vl`) reads identity from the operator token after
  `binLeft`, not `binIdent`; `binOp == "==="` tests in `fnrep_early.vl`, `lint.vl` and
  `lazy_check.vl` can no longer match.
- The parser still desugars every family but `op=`, `++`/`--`, templates, `!is`, `===`/`!==`, match type patterns, record patterns, `break v`, expression bodies and optional parameters, and the rename, `const_lets` and the checker's in-walk rewrites
  still change records in place, some through fields that `arenaSetNode` never sees.
- `OptParam.opType` is the `T | null` annotation, built at parse because `setAnnTs` is push-only;
  its span is `T`'s. Step 3 builds the union in `lowerSyntax`, and `opType` becomes the written `T`.
- The emitter (`emit_rewrite.vl`) and mono still rewrite the working tree during emit, and some of
  those writes mutate records in place. Until L1 the fingerprint's window ends at check, and
  `arenaEpoch` and the edit log keep their emit and `symbols.vl` readers (accepted deviation,
  coordinator ruling, 2026-12-17).
- `compiler/check_init_order.vl:initMovesApply` permutes `progStmts` and `blkStmts` in place
  before the elaboration ([`init-order`](../init-order.md)); step 3 replaces it with a fresh record in the slot.
- The rename and `const_lets` change parser records in place today; step 3 replaces those writes.
  `const_lets` stays a separate walk before the rename unless a measurement shows it costs fuel
  (coordinator ruling, 2026-12-17).
- Tokens (`P.toks`) stay live after the parse because later modules read them. A goal: later
  phases read spans, so tokens die when lowering ends.
- Medium 6's design (`docs/internals/refactor-notes/2026-11-15-medium6-lowering-design.md`)
  classed the rewrites PRE, MID and POST. Step 1 here is its 6.1. Its 6.2 put copies above `n1`,
  which changes a node's index; a fresh record in the same slot keeps the index, so this page
  replaces 6.2. Its 6.3 ratchet is the `arena-write-after-lower` lint with
  `scripts/arena-write-budget-baseline.json`, which counts a fresh-record slot write like any
  other write.
- `vl fmt` parses with `parseProgramFaithful`; the extent scan still pays for a lowering it does
  not read.
- The names the parser mints for block-scoped types, receiver overloads and getters are
  resolution, not lowering. Symbol ids remove them.

## Open questions

- Does `arena-write-after-lower` count only field writes and shared records (`arenaReplaceNode`),
  leaving a fresh record in a slot to the fingerprint? Ruled when a step-2 slice first meets the
  budget.
