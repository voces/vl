# The deferred read (`deferred-read`)

[Architecture](../README.md) › [Proposals](README.md) › `deferred-read`

**Status:** planned. The check is one pass in source order, so a read can meet a fact the walk
has not reached: the element type of an open list a later write pins, or whether a write later in
a loop body ends the narrowing the loop's top reads. Today each has its own record: the open-read
protocol (`compiler/check_asg_rows.vl:oerBank`, resolved by
`compiler/check_operators.vl:resolveOpenElemReads`), which refuses a function's return typed from an open
element (`compiler/check_node_rules.vl:refuseOpenElemRet`); and a look-ahead scan of the loop
subtree before the body is walked (`compiler/check_narrow_flow.vl:crLoopPreRetire` with
`crLoopLeavingWrite` and `crLeavingWriteIn`). This page is the staged route to
[`place-solve`](place-solve.md) for the element half and the mechanism for [`narrow`](narrow.md)'s
plan to merge the loop-top retire into the one join; neither page's end state changes.

**Invariant.** A read's answer does not depend on walk order: a read whose deciding fact is later
in the walk is recorded with what it assumed, and the scope that decides the fact closes the record
and judges again the reads recorded under it.

## Prevents by construction

A read's answer depending on which spelling the check met first.

## Interface

- **The record** (the open-read bank generalised, one table): per deferred read, its node, the place
  or row it depends on, the fact it assumed, and the judgments recorded under it (an operator, a
  valued `if`, a store, a declaration, a binding's later readers). A target: no reader asks whether
  a row exists (`oerIsOpenRead` and `oerPend` are such readers today).
- **Producers of a row:** a read of an open element (today); a declaration typed from one (new: the
  binding takes the declaration's deferred type and its readers are rows under it); a read at a
  loop's top of a place the loop writes (new), assuming the entry fact.
- **Closers:** an open element closes at its pin, or at the check's end where the default applies
  once (`list-elem-fact` step 1b); a loop closes at `compiler/check_narrow_flow.vl:loopRegionClose`,
  whose one `narJoinPaths` already meets the zero-trip, back-edge, `break` and `continue` paths. A
  loop-top row compares its assumption with the join below.
- **Readers of the answer:** every judge of the read, through `nodeTyIxOf`.

## How it would be built

1. **Declaration consumer** (the first prerequisite of `list-elem-fact` step 1b, and the first
   change): a declaration whose initialiser is pending is a row; a declaration's refusal is the close's, said once (`refuseOpenElemDeferred`).
   No walk is repeated: the rows are operators and bindings, which the resolve already judges again.
2. **Loop consumer**, after step 1 and after the capture-check gap below is closed: the loop's top
   reads of a written place are rows, and `crLoopPreRetire` with the subtree scans under it are
   deleted. The look-ahead is deliberately conservative (an unknown value counts as leaving, a
   same-named last step may alias) and the join is precise, so where the join keeps a narrowing the
   look-ahead ended, the join's answer is the correct one and the cell is re-graded, not held.
   Statements walked under an assumption (an `is` arm at the loop's top) cannot be recorded, so a
   loop whose assumption fails is walked once more with the place's fact ended at the top. That
   walk needs rollback of the first walk's diagnostics, node types and narrowing frames, which no
   existing journal gives a loop body (`compiler/check_fn_decl.vl:fnDeclSaveInference` journals a
   nested function's check); it is part of this step's design, and the walk is bounded to once per
   loop, an inner loop's decision memoised so a nest is not walked 2^depth times. Whether the set of
   loops that pay it equals the set the look-ahead fires on is measured first, not assumed.

Gap (step 1, built): a `const` or `let` whose initialiser is pending (`oerDeclWaits`, whatever the
expression) is a row. `oerBindingTy` is the one derivation of its type: the element's once pinned for
a plain read, else the type the close gave the initialiser's own rows (operators, an `if` join),
accepted only when closed. `checkIdentNode` (the first read after the pin) and `resolveOpenElemReads`
(the close) both write it. The close is total: every such declaration and read gets a type or the
declaration's refusal. A read claims its row by being queried (`oerIsOpenRead`); the consumers that wait
on a pin are `checkPrintCall`, whose judge the close runs (`oerPrintJudge`), and
`pinOpenReadFromDest`; a new waiting consumer adds its judge to the close.
Not yet rows: a binding put in an object literal; an initialiser that is a call
or a literal over an open element, whose type no row re-derives (it reaches an emit refusal, as
before). Both need the initialiser checked again at the pin, which needs the checker state a rollback
does not cover (narrowing, the join tail). Every store whose place root is a waiting binding is graded at the close or refused: a store to the
binding (`y = e`, `y += e`, `y++`, from a loop or a lambda) is a row, `binAsgToWaitingPlace` banking it
for `oerPlaceTy`; a store through it (`y[0] = e`, `y.a = e`) refuses the declaration. The store types no node, so its value used (`const z = y++`) and a right side that also waits (`y = y`) are refused. A function's
return keeps `refuseOpenElemRet` (`list-elem-fact` step 1b).
A lambda reading a waiting binding gets the return refusal's wording, not the declaration's.

Gap: `crLoopLeavingPathWrite` has a second caller, the capture check of a function value
(`compiler/check_narrow_flow.vl:cbElemNarrowFor`), a second producer
of "a write leaves this narrowing". It stays until that check reads a row; step 2 does not start
before it does.

Acceptance, with `vl run scripts/silent-sweep/distilled/regress.vl -- <seed>`: the distilled cells
`listelem_if_module_unwritten`, `listelem_if_module_generic`, `listelem_if_module_hole_fn`,
`listelem_if_module_let_unwritten`, `listelem_if_module_arms_swapped`, `ura_guard_h5` and
`ura_guard_r4` keep running under step 1b's close default; the census classes that moved from a
check refusal to an emit refusal under it (`a000027`, `b003260`, `b000975`, `b006050`) stay put; and
step 2 adds a named cell for a loop-top read after a write that leaves its narrowing, plus one for
a path place under an alias write. Self-compile fuel is the ratchet's, not an acceptance row.

## Open questions

- Whether a judgment walked under an assumption can be recorded without the second walk.
