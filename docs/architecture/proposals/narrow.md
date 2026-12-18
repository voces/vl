# Flow narrowing (`narrow`)

[Architecture](../README.md) › [Proposals](README.md) › `narrow`

**Status:** planned

**Invariant.** Every read of a place reads the one narrowing fact that reaches it, produced by a
test (one rule over either side) or by a write and merged at control-flow joins; `match` coverage,
the unreachable-arm warning, chain exhaustion and path ends read that same fact, `never` meaning
no path.

## Prevents by construction

A narrowing and a coverage or reachability verdict that disagree about one place at one node: a
`match` or `if` chain the facts leave at `never` refused as falling through, or passed as total
while a member falls through; an arm the facts make unreachable left unwarned; a write through
another place that a hole or generic body treats as ending a fact its instances keep, or the
reverse; a fact the emitter
holds where the checker dropped it; a test spelling that narrows on one side or one place kind only;
a null-handling finding that disagrees with the type the checker gives the same read, through an
exemption that silences a dead operator or a finding that fires where the read is not dead; a
write after which the checker keeps a narrowing, or re-narrows to one member, while the store
lands the value on another.

## Interface

- **Producer (test):** `testFacts(cond, side)`, the (place, type) facts a condition gives on the
  side that holds or the side that fails: null compare, literal compare, discriminant field
  compare, `is`, `?.` hop and `.length` test, composed by `!`, `&&` and `||`. It is
  `compiler/check_narrow_flow.vl:collectThenNarrows` and
  `compiler/check_narrow_flow.vl:collectElseNarrows` made one function.
- **Producer (write):** a write's fact is the value written, checked against the declared type
  (`compiler/check_narrow_flow.vl:retireNameNarrowing`,
  `compiler/check_narrow_flow.vl:writeLetOfHole`, `compiler/check_narrow_flow.vl:letFnWriteRow`,
  `compiler/check_narrow_flow.vl:letUnionWriteNarrows`). For a binding
  [`reach-writes`](reach-writes.md) re-points, the fact is that page's join of the reaching writes;
  `narrow` does not compute it.
  The member a write lands on is `compiler/check_relate_core.vl:writeMemberTy`, in
  [types.md T3.1](../../spec/types.md#t3-1)'s order: the member the value is, else its nearest
  lossless widening (`compiler/check_ty_relate.vl:numNearer`), else the sole member it fits; a
  never-filled `let x = null` lands on the value written.
  Whether a write keeps the narrowing in force is whether that member is within it
  (`compiler/check_narrow_flow.vl:writeLandsWithin`), asked alike by a straight-line write, an
  arm, a guard and a loop's pre-retirement. A value whose type the instance decides (a type
  parameter's, written or a hole, that no member names) lands on itself; whether it, or a value
  several members fit, keeps the narrowing is answered gradually, and the instance decides both. Three
  readers still ask `assignable` instead and move onto `writeLandsWithin`: a guard's outer layers
  (`compiler/check_narrow_flow.vl:narRetireLayers`), the kept write's end clamp in
  `retireNameNarrowing`, and `writeRetiresOwn` for a target with no storage type. A nullable
  declaration re-narrows by `writeReNarrowTy` to the declaration, the rep the emitter retires
  to, which the type-parameter arm of `retireNameNarrowing` patches back to the member written.
  A guard the narrowing already decides pushes a layer and no row; that layer is transparent to the
  write producers, which read the rows beneath it (`narDeclaredTyAt` with `below`), while every other
  reader asks for the top layer's own row.
  A list literal's member is the arm it is built at
  (`compiler/check_fit_rules.vl:listLitUnionArm`), which the write reads as the value written. The
  store re-derives the member by the same order (`numNearestOf`) in
  `compiler/emit_rep.vl:boxWidenAtomFor` and `compiler/ir_build.vl:boxWidenPlanOfRep`, each with
  its own widening table; recording the member on the value removes them.
  The non-empty list fact ([narrowing.md §N3.5](../../spec/narrowing.md#n3-5)) has a write
  producer too: a `k.push(…)` statement that pushes a value, noted by the built-in push's check
  (`compiler/check_narrow_ends.vl:nePushSeen`) and opened by the statement walks of a block and a
  function body (`compiler/check_narrow_ends.vl:nePushStmt`) once the push's own call has ended
  the earlier facts. Each walk opens with `compiler/check_narrow_ends.vl:neWalkOpen` and releases
  what it opened with `neLeave` at its end, so a push in a branch, a loop body or a function value
  proves nothing after it, and no fact reaches a re-check of the same body. It is a second row
  kind in the `.length` test's store (`neKeys`), not yet a row of the one fact store; the module's
  own statement walk is not hooked, since it does not check statements in source order.
- **Producer (write through another place):** a write through one place ends a path fact on
  another when the written cell may be one of the path's cells. That is one predicate over types,
  `cellsMayAlias(w, k)`: the written cell's container type `w` and the path's step-prefix container
  type `k` may alias when some type reachable from one (itself included, through elements, field
  types, union members and nullables) is assignable to or from the other, so a record aliases its
  width subtypes and a self-reaching recursive list aliases every level; they are apart only when
  no such pair exists. A receiver no other place refers to is apart whatever the types
  (`recvFresh`, `crSoleRefHolds`), and that test composes with the predicate. The write ends the
  fact when the cells may alias and the member written is not within the narrowing by
  `writeLandsWithin`, the write producer above. Today the answer is assembled from several places
  that each decide on their own:
  - `compiler/check_narrow_flow.vl:aliasWriteHitsKey` (direct writes) and `shapesHitKey` (a call's
    write summary), through `shapeHitsStep`'s cell tags
    (`compiler/check_fit_rules.vl:cellTagsMayAlias`, which answers "may alias" for an empty tag,
    and `keyStepTag` gives an empty tag for any type holding a variable);
  - `objTysMayAlias`, which answers "may alias" for any hole or variable;
  - the keep half of `aliasWriteHitsKey` (its own `assignable(stored, narrowed)`, the `is`-else
    arm over `holeElseTested`, `numericVariantUncovered`), `shapeStoresWithin` and
    `elemOnlyStoreKeeps`, each a second copy of `writeLandsWithin`;
  - a loop's pre-retirement `compiler/check_narrow_flow.vl:loopWriteMayReach`, which compares last
    steps only;
  - the "killed for sure" reads `compiler/check_narrow_paths.vl:killedNarrowingSure` (`npKillSure`)
    and the `aliasWr` arm of `holeRemainderEndedSure`, with `aliasWr`'s other readers.

  In a hole or generic body the operands are open, so each of these decides "may alias" early.
  The instance's re-check, at closed types, may decide "apart", and then the template term and the
  instance disagree on one read.

  A fact whose holding side binds a copy of the tested value (a JSON test the deep walk decides)
  is marked by its producer with the tree's member it pinned. No write that may reach the tested
  object keeps it, whatever value the write stores, a writing method or store through the place
  included; it ends before the write and the place reads that member after. The rewrite cuts its
  copy at every such write, so the write lands on the original and later reads see it. A record
  pattern over a map member adds the `p[*]` entry, so a key write ends it as a list's index write
  does.
- **Producer (region and join):** the check walk installs a side where it dominates
  (`compiler/check_statements.vl:checkIfHead`, `compiler/check_statements.vl:checkWhileStmtNode`,
  `compiler/check_operators.vl:checkLogicalBinNode`); a `match` arm in its own scope
  (`compiler/check_match.vl:matchArmBodyTy`). Every construct that chooses between arms or skips
  code (an `if`, a `match`, the right operand of `&&`, `||` and `??`, and a `?.` call's
  arguments) records each path's ledger rows
  (`compiler/check_narrow_flow.vl:armPathEnd`), and one join,
  `compiler/check_narrow_flow.vl:narJoinPaths`, merges the place facts of the paths that fall
  through, using [`value-join`](value-join.md)'s `join` as the type operator, where the construct
  ends. A path's start fact is its arm's narrowing; past a path that exits, the surviving
  paths' facts meet below the construct. A path whose fact is an inference hole meets the other paths at that hole's pin: its instance decides what the write kept, whether the entry is a hole or concrete. A loop is a construct of this join: its paths are the zero-trip path (the facts at the loop's
  entry; absent for `while true`), the back-edge path (the body's rows, including each `continue`)
  and each `break` path, and the loop's exit is the meet of those below the loop. A `return` path drops out; an
  inner loop's exit feeds the outer loop's back-edge. A write on any path of a construct is joined
  at the construct's exit by the one `narJoinPaths`, with no loop copy. A hole-typed write on the
  back-edge meets the zero-trip fact at the hole's pin, as an arm's does: `t: i32|string = 1;
  while .. { t = a }` stays within the narrowing for an `i32` instance and leaves it for a `string`
  one. The join answers what holds after the loop only. What the loop-top reads see on the next
  iteration is a retire decision made before the body is walked, and it stays with
  `crLoopPreRetire` and `crLeavingWriteIn` (with their null-binding block and nested-loop position
  arms) as a co-producer, to be merged into the one join. A `break` or `continue` is a path of the exit join: at the jump,
  `loopExitJump` reads the type each bare name the body has written holds there (`placeNameTy`, the
  narrowing in force on that path, so sibling arms' rows do not count), and `loopRegionClose` adds
  those as a path beside the body's. Legacy, each to be replaced by the arm's own `armPathEnd` rows:
  the jump's rows are synthesized from that name snapshot and cover bare names only, so a path place
  (`o.f`) reaches a sound type through the break walk; a labelled block a `break` leaves early is
  not a path of any join. Places are
  named by `compiler/check_place_ids.vl:placeOf` alone. Facts are rows of one store
  (`compiler/check_narrow_flow.vl:applyNarrows`).
- **Dead region:** past a join that leaves a place `never`, the rest of the enclosing block is a
  dead region (`compiler/check_side_rows.vl:deadRestNote`, in the dead-arm store); the `never`
  refusals skip it through `compiler/check_side_rows.vl:inDeadArm`.
- **Path ends:** `compiler/ast.vl:stmtAlwaysExits`, reading `compiler/ast.vl:callIsNever` and the
  chain-exhaustion mark. It keeps each `if` and `match` answer keyed by the arena epoch, the node
  count and the `callNever` writes, so an in-place field write that appends no node and changes an
  exit answer must stamp `arenaNoteEdit`. `compiler/ast.vl:markNeverCallsByDecl` fills a subset of `callIsNever` for
  lint, which therefore reads a subset of the checker's answer. `compiler/ast.vl:exprExits` is
  that answer for an operand, read by the short circuit's checker and its lowering
  (`compiler/ir_build.vl:shortCircuit`, which closes an operand's arm with a trap where the
  lowering's last node does not end it). The lowering also ends a path at an instance's `never`
  call (`compiler/ir_build.vl:callNeverHere`), which is wider and so safe; the `??` default's
  lowering (`compiler/ir_build.vl:coalNeverDefault`) tests only for a call until it reads
  `exprExits`.
- **Readers:** read typing (`compiler/check_nar_store.vl:identTyOf`,
  `compiler/check_narrow_flow.vl:narrowedPathTy`); `match` coverage and the dead `_`
  (`compiler/check_match.vl:checkMatchTypeArms`, `compiler/check_match.vl:checkMatchLitUnionArms`,
  `compiler/check_match.vl:checkMatchIntArms`, `compiler/check_match.vl:checkMatchStrArms`), and the
  vocabulary the `match` dispatch picks (`compiler/check_match.vl:matchArmVocab`: a narrowed single
  member takes its own literal patterns unless an arm is a type pattern other than `null`,
  `compiler/check_annot_resolve.vl:matchPatIsTypePat`, and an open member with no type arm takes its
  un-narrowed route); a pattern only an excluded member could match is dead in every vocabulary,
  decided once before the dispatch (`compiler/check_match.vl:matchPatExcluded`), skipped by every
  arm check and dropped from its arm's test by the lowering
  (`compiler/check_match_desugar.vl:desugarMatchAt`), an arm with no live pattern still joining
  and lowering as an untaken `if false` arm;
  return totality (`compiler/check_node_rules.vl:checkTrailingChainTotal`); the first `pop()`
  (`compiler/check_member_call.vl:memberCallArrayTy`); the dead-`??` reason
  (`compiler/check_coal.vl:coalNonNullWhy`). The emitter has one reader,
  `compiler/emit_elab.vl:readNarrowedStoreAt` (wrapped by
  `compiler/emit_capture_frames.vl:readNarrowedTyAt`), and the proven last link of a chain
  (`compiler/wasmEmit.vl:ifLinkExhausts`). At an instance, a decided test is this page's fact under
  [`inst`](../inst/README.md)'s substitution, except a test inst decides per instance.
- **Readers (null-handling findings):** `dead-coalesce-default`, `dead-coalesce-left` and
  `dead-optional-chain` read the operand's type at the read, narrowing included, and none exempts a
  narrowed place (`compiler/check_operators.vl:checkCoalesceBinNode`,
  `compiler/check_access.vl:optReadNullOnly`). The two null-only findings report only in the
  program's own text (`compiler/check_elab_cap.vl:ownTextChecked`); `dead-coalesce-default` is
  silenced in an instance by its open-type and gradual-read exemptions and by trial rollback. A
  `??` or `?.` over a null hole nothing filled is judged at the program's end
  (`compiler/check_relate_core.vl:judgeOptHoleHints`, over the `chPend*` and `opPend*` rows). A
  `??` whose left is a `?.` chain that drew `dead-optional-chain` reports once.
- Not here: the kill ([`effects`](../effects.md)), the reach of a write
  ([`reach-writes`](reach-writes.md)), the arms an `is` admits ([`is-width`](is-width.md)), the type
  operator of a join ([`value-join`](value-join.md)).

## How it would be built

**One test rule.** The then and else collectors each re-spell every atom. They merge, with the
side a parameter and `!` a side swap. `compiler/check_narrow_flow.vl:pushOptChainThenFacts`, holding
side only today, becomes the hop rule every atom applies on both sides.

**One store, one keyer.** Today a bare name's narrowed type lives on the scope layer
(`compiler/check_scopes.vl:declareSlot`) and only its kind in the row, while a path's type lives in
the row overlay. The target moves a name's narrowed type into the row, so the store is one. Stores
keyed by spelling are deleted for `placeOf`: the `.length` store
(`compiler/check_narrow_ends.vl:neEnter`, `compiler/check_narrow_ends.vl:neKill`,
`compiler/check_narrow_ends.vl:neAssigned`) and the push producer
(`compiler/check_narrow_ends.vl:nePushSeen`, `compiler/check_narrow_ends.vl:nePushStmt`), whose
facts become rows of the one store retired by
`compiler/check_narrow_flow.vl:callMayWrite` like any fact, a `pop()` being a write.

**Coverage is the residue.** A `match` is total when the scrutinee's fact after every arm fails is
`never`; an arm is unreachable when its holding side is `never` under the facts reaching it; a `_`
is dead when the fact reaching it is `never`. An integer or string residue is never `never`, so
their `_` is required by the same rule. The impossible-test error reads declared types only, so a
test the facts alone make redundant warns and is never refused. Over an open member (a hole-typed scrutinee,
`compiler/check_match.vl:checkMatchOpenScrut`) the residue is a demand recorded with
[`hole-infer`](../hole-infer/README.md), never `never`. `compiler/check_match.vl:matchElseArmAcc`
already folds that residue and becomes the one fold. It deletes the member bitmaps
(`compiler/check_match.vl:matchPatCover`, `compiler/check_match.vl:matchValPatCover`,
`compiler/check_match.vl:matchStrPatCover`, `compiler/check_match.vl:matchTypeExhaustive`,
`compiler/check_match.vl:matchLitUnionExhaustive`, `compiler/check_match.vl:matchArmRemoved`) and
`compiler/check_narrow_flow.vl:matchRestNarrows`.

**Chain exhaustion is the residue.** `compiler/check_narrow_flow.vl:ifChainExhausts` recounts
coverage over the members of the head operand's recorded type (`nodeTyIxOf`), for a bare name
under `is` or `==` only, a nullable always open; `compiler/check_match_desugar.vl:ifCondIsDiscriminating`
and `compiler/check_node_rules.vl:checkTrailingChainTotal` read the same. It and
`compiler/check_narrow_flow.vl:markChainLastArmProven` are deleted: a chain is
exhausted when its last failing side leaves the place `never`, its last test proven when the
holding side is the fact reaching it. `stmtAlwaysExits` reads that mark as it reads a `never` call.

**The emitter re-derives nothing.** `compiler/emit_base.vl:narrowRegionReads` and
`compiler/wasmEmit.vl:narrowReadsName` recompute by name and syntax where a test dominates, and
`compiler/emit_base.vl:placeNarrowKeyOf` is a second place keyer.
`compiler/emit_classify.vl:placeReadIsNarrowed` decides "narrowed" by comparing variant counts, and
`compiler/emit_plan_union.vl:monoStaticIsResult` decides a test from the instance's operand type,
which a test decided per instance keeps ([`inst`](../inst/README.md)). Each other is deleted onto
`readNarrowedStoreAt`, and every other emitter narrowing check
(`compiler/emit_classify.vl:asgReadNarrowTy`, `compiler/emit_local_scope.vl:narrowedArmTyAt` and
their kind) reads it.

**An alias write is one predicate, decided where its operands close.** The type half of
`aliasWriteHitsKey`, `shapeHitsStep` and `loopWriteMayReach` becomes the one predicate
`cellsMayAlias(prefix, receiver)` over the two container types at a hit step (the receiver's
widest member for an every-element key, `listUnionWidest`). Direct writes, call summaries and the
loop pre-pass call it. The write ends the fact when that holds and the member written is not within
the narrowing by `writeLandsWithin`; the keep half's copies (`aliasWriteHitsKey`'s own
`assignable`, its `is`-else arm, `numericVariantUncovered`'s arm, `shapeStoresWithin`,
`elemOnlyStoreKeeps`) read `writeLandsWithin` and are deleted. `writeLandsWithin` is asked at the
receiver's storage type for the written cell. For a call summary, the member written is the
summary's stored cell type (its container's element or field type), and `keyStoresNarrowedTy`
reads `writeLandsWithin` at it and is deleted. So are `objTysMayAlias`,
`cellTagsMayAlias`'s empty-tag answer and the alias use of `keyStepTag`'s type-variable empty tag.
Where every operand is closed the conjunction decides now. Where any operand is open (a hole or a
type variable), the entry is not retired: its type becomes a deferred term, a derived-hole row
holding the operands, the narrowed type and the retired type (the place's declared type through its
prefixes, or a map cell's value type). At an instance the term is evaluated by
[`inst`](../inst/README.md)'s substitution like any narrowed read's term; a hole's pin answers it
through [`hole-infer`](../hole-infer/README.md) by the same conjunction; when this step is built,
hole-infer's list of derivations gains the alias-write term as one of its producers. A pin that leaves an
operand open rebases the term, as the guarded-complement rows do. A later write composes by
wrapping the term. At `narJoinPaths` a path carrying the term joins the other paths' facts by
[`value-join`](value-join.md)'s join as a held term, which the pin answers as the concrete join.
Every operation on a read of the term is a bound of the term, as hole-infer records any operation
on a hole, and the pin judges it at the answered type. `npKillSure`, the `aliasWr` arm of
`holeRemainderEndedSure` and `aliasWr`'s readers read the term, and their own decisions are
deleted. The template's loop and capture refusals (`crLoopReadCheck`, `crCaptureCallCheck`) become
rows the pin answers. The term's row is keyed by (write, place), so the quiet and real passes and
repeated loop walks mint one. An entry of an enclosing function (`aliasNestSlots`) is pinned at
that function's key. The `is`-else record (`holeElseTested`) is keyed by place, not by the
narrowed type's id.

## How it is checked

By the corpus, the capability probes and the distilled `regress.vl` cells; the proposal adds no
checker of its own. Its acceptance set is the else-less chain spellings the residue rule closes
(a discriminant field, a field path under `is`, null then non-null, two boolean literals), and for
the alias predicate a hole or generic body whose instances keep a fact through a disjoint write: a
field write through a second hole parameter of an unrelated record type, a declared `<T>` list of
lists, the same body inside a loop with the guard outside it, and the same write made through a
call. Each annotated twin keeps running, and a self-reaching recursive list keeps aliasing every
level.

## Spec rules it owns

[N1.1](../../spec/narrowing.md#n1-1), [N1.2](../../spec/narrowing.md#n1-2),
[N2.1](../../spec/narrowing.md#n2-1), [N2.3](../../spec/narrowing.md#n2-3),
[N2.5](../../spec/narrowing.md#n2-5), [N2.6](../../spec/narrowing.md#n2-6),
[N3.1](../../spec/narrowing.md#n3-1)–[N3.5](../../spec/narrowing.md#n3-5),
[N4.1](../../spec/narrowing.md#n4-1), [N4.2](../../spec/narrowing.md#n4-2),
[S7.2](../../spec/statements.md#s7-2), [S7.3](../../spec/statements.md#s7-3),
[S7.5](../../spec/statements.md#s7-5), [S7.6](../../spec/statements.md#s7-6),
[S7.7](../../spec/statements.md#s7-7), [S8.2](../../spec/statements.md#s8-2).

Gap: the failing side of a null test does not narrow to `null`, so the null-only findings are
silent there; the one test rule (side as a parameter) closes it.

Gap: a literal-set `match` arm's fact ([S7.1](../../spec/statements.md#s7-1)) is produced from the
coverage bitmaps (`compiler/check_match.vl:matchArmRemoved`,
`compiler/check_narrow_flow.vl:matchRestNarrows`), not by the test rule over the arm's test; the
residue fold deletes both, and the arm's fact becomes the test rule's holding side after the
earlier tests' failing sides. The test rule's `||` holding side gives no discriminant fact, so a
multi-pattern arm is narrower than its `if` spelling until the one test rule composes `||`.

Gap: a write through another place decides "may alias" early wherever an operand is open, so a
hole or generic body drops a fact an instance keeps (or refuses where the instance runs); the one
alias predicate with its deferred term closes it.

Gap: a copy fact ends at every write that may reach the tested object, and at every call whose
callee may write anything (an alias the call does not name may reach the object), so a write that
keeps the tested shape, a write to an unrelated cell, or a store through the place followed by a
read at the tested type, is refused where a narrowing held on the object itself would run; reading the arm from the object, with no copy,
closes it. A container read out of such a copy is refused where a write may reach it (a store, a
writing method or one the write table does not know, passing it to a callee that may write, or
a block's value), and only reading it runs; the same per-level view closes it.

Gap: the deep walk finds the writes through the place it cuts at by syntax, beside the checker's
retirements it also reads, so two deciders place one cut; the checker recording each cut closes it.

Gap: where the paths that fall through mix own facts and none, a retiring write in the condition
ends the key (`compiler/check_cr_walk.vl:crCondRetired`) instead of folding into the paths without
a fact; the head-row fold makes the veto redundant and deletes it.

Gap: a `?.` call's argument region never ends its path, and the path that skips it carries no
receiver-null fact, because the region also holds the receiver's evaluation; splitting the receiver
out of the region closes it.

## Open questions

- Whether the `.length` fact is a non-empty refinement of the list's type or a second fact kind.
- `compiler/check_guard.vl:guardFactOf` narrows through an inferred guard call with no spec rule:
  an atom to specify, or a producer to delete.
- Whether definite assignment (`compiler/check_definite.vl:daJoinArms`), forking at the same
  nodes, becomes an "unassigned" fact on this walk.
- Whether a computed index place (N1.1, planned) is a key step here or IR narrowing's.
