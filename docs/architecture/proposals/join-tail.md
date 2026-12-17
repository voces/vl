# A join's tail is delivered through the join, once (`join-tail`)

[Architecture](../README.md) › [Proposals](README.md) › `join-tail`

**Status:** partial. Built for a delivery at a closed type, a union's included
(`compiler/check_join_tail.vl`, state in `compiler/check_jt_state.vl`), for the literal walkers'
summaries, for a record or list adoption's walk and for emit's per-join tail answers; the steps left
are under [How it would be built](#how-it-would-be-built). One reader is not settled yet: a literal
a call builds in its callee (`callBuildsRetLits`) is stamped at the call's fold, and a check-time
reader of that literal settles the literal, not the call; it is settled by the check's end
(`jtDone`).

**Spec:** none new. The delivered value is unchanged; this is the checker's cost and the shape of
the facts it records about a join's leaves.

**Invariant.** No join's check or emit plan re-walks an inner join's tail.

**Class.** No check-time or emit-plan fact about a join's leaves costs more than one visit per leaf per join
nesting level that changes the fact.

## Prevents by construction

Every `if` or `match` check walks its whole value tail through every inner join and writes each
leaf's facts again at its own type. A nest of depth d costs about d²/2 visits per walker, and a
walker that runs a second tail walk per spine node costs d³/6. Skipping an inner join's stamp
cannot fix this exactly, because the stamp's facts read and append to per-leaf state (the table
below).

## Relation to other pages

- **[inst](../inst/README.md)** documents the per-leaf template-delivery facts (`ctxTyStampOne`,
  `nodeBoxWrites`, `nodeCtxFrom`, `recordJoinLeafCtxTy`) and their instance fold (`instBoxIn`).
  This proposal changes what those facts are keyed by, so it is a step of `inst`'s template
  delivery; its entries move here when built.
- **[value-join](value-join.md)** owns which constructs join and what they join to. `joinTail` is
  the traversal its `joinLeavesOf` and the checker's tail enumerators flatten.

## Interface

A join's direct tail (`joinTail`) is computed once, structurally. Every fact about a join's leaves
is recorded once per join, at that join's own type, and is read through the chain of joins that
deliver the leaf. No leaf keeps its own copy of a fact a join recorded.

- **`joinTail(j)`**: `j`'s direct tail, computed when `j` is first walked and ungated: its leaves,
  its inner joins (`if`, `match`) and its `else if` links, through blocks and parens. The links
  between a leaf and its joins are structural; no gate decides them. The other links a value passes
  through, a loop's `break` values (`lpExitsOf`), a `??` left operand that folds to the left
  (`coalFoldsToLeft`) and an optional read's parts (`optReadParts`), are not in `joinTail`: `jtLink`
  links an optional read's parts, `compiler/check_unconsumed.vl:joinBankTail` adds loops and `??`
  by hand, and a union term writes past them when made (below).
- **Join terms**: each join records one term per fact at its own type, under the gates today's
  stamp applies (`litPinN`, `stampsStand`, `templateMuted`, `elabCapLive`, `stampsHeld`,
  `boxJoinWrite`). A link with no recorded term is skipped by readers. An `else if` link records
  its own type, which `numInnerJoinsStamp` delivers today. A term is made only at a closed type,
  where a type fills no hole between the term and its fold (`jtTermGate`, the one predicate a
  delivery and a fold's steps read). A box delivery of a node also writes nodes past it, its exits
  (`boxExitsStamp`) and its parts (`boxPartsStamp`), which a term's fold of that node does not;
  `jtLink` records per join the nodes of its tail that do (`jtReach`, decided by `boxReaches` from
  the sources those writers read, when the join is linked), and a term at a union makes their
  writes when it is recorded; each node written settles first (`boxTyStampOne`). The list taken at
  link stands because a loop's exits (`lpExitsSet`) and a read's parts are written when that node
  is checked, before any join enclosing it is delivered.
- **Flattening**: `valueTailSplit`, `valueTailLeaves`, `tailValueLeaves`, `castTailLeaves` and
  `compiler/check_unconsumed.vl:joinLeavesOf` become readers that flatten by composing `joinTail`.
  No second traversal exists.
- **Candidates** (`jtCands`, `compiler/check_jt_state.vl`): per linked join, the leaves of its
  tail that a delivery may treat as more than a scalar, an inner join's by reference. A candidate
  is any leaf that is not a scalar constant or operator result (`jtCand`); a reader acting on those
  kinds does not read `jtCands`.
- **Delivery steps**: a term carries what a delivery does beyond the node's own facts, a call's
  adoption (`ADOPT_CALL`) and the literals it builds (`callBuildsRetLits`). A node folds them
  with the term, at each term's type, in the order the terms were made
  (`compiler/check_fit_rules.vl:callDeliverAt`, the one producer, which a delivery that is no term
  calls too). A join's delivery visits only its direct tail. An enclosing join's steps are not a
  repeat of the inner one's: an inner join's own type can be open (`(_) => _` for calls of an
  unannotated maker) while the enclosing join is delivered at a closed type, and only the enclosing
  term checks the call there.
- **Summaries**, each keyed by the arena epoch it was computed at, so a rewrite of the arena
  invalidates it: `numAdoptSum[j] = [t, epoch]`, join `j`'s tail adopted with every value and inner
  join at `t`, stored only on a join whose tail is linked (`jtLinkedJoin`), and read by an enclosing
  join's `numLitAdoptJoin` in place of `j`'s tail; `vloJoin[j]`, `valueLitState` of a join or `else
  if` link, read by an enclosing join and by each link of a chain in place of its tail; its walk
  (`joinTailKnown`) does not expand a link that holds one, so a chain costs one walk.
  `valueLitState` also reads the binding in scope for a name leaf (`lbiBindTop`), the module scan
  and a call's operator row. `repAdoptSum[j] = [t, d, epoch, any]`, join `j`'s tail adopted by a
  record or list adoption (`adoptWalk`) with each value at `t` for destination `d`, and whether a
  value took a stamp, which says the walk that stored it stamped `j`'s spine too where `d` is a
  list; it is stored and read only at a closed type that is no union (`jtTermOk` and no union), on a linked join,
  in the program's own recorded check (not under `adoptUnrecorded`, where the walk writes no
  stamp), and dropped with `numAdoptSum`. `repAdoptSum` stands only while the walk that stored it
  was the last write to each leaf's stamp: a stamp write that changes a linked node's stamp drops
  it as a type write does. A hit skips each leaf's `ctxTyStamp`, the adoption-log entries the leaf
  would add and `heldListElemAdopt`. That is sound because the enclosing join's own `ctxTyStamp`
  still records its term, which each leaf folds with its destination and delivery steps; the log
  keeps the last entry per leaf and kind, and no whole-log reader depends on the count
  (`adoptTermsOf` groups the last entry per leaf and kind, `ftDeliveriesNew` asks only whether a
  call has an `ADOPT_CALL` entry); and `heldListElemAdopt` rewrites a fresh `const`'s list, read
  nowhere but at the leaf, at the type the stored walk wrote. `numWideNone[j] = fill epoch`,
  that no inner join or `else if` link under linked join `j` is typed a wide number, so a union
  join's inner pairs (`numInnerJoinsAt`) skip `j`'s tail; keyed by `tyMutEpoch` too, since a
  hole's fill can move a join's width without a column write, stored and read only outside an
  instance's re-check and a node-type frame, and dropped with `numAdoptSum`. The epoch is the whole key on the condition that each is fixed for
  a node within a round: a caller asks about a join only from the walk that holds the join's scope.
  Emit's per-`if` summaries, `compiler/emit_plan_if_tail.vl:ifTailIsValue` (with the else-less then
  arm's and the all-member-values answers beside it) and `ifChainAllBareNull`, are read by an
  enclosing `if`'s walk in place of the inner one's. Their key is the `if`; the instance asked
  (`fnIx`, `ifTailIsValue` only); the node-type frame read (`nodeTyFrameNow`), since frames share
  nodes such as a lambda body cloned per generic instance; the pass (`emitPassGen`); `tyEmitEpoch`;
  `arenaEpochNow`; `arenaRefWritesNow`; and `nodeTyWrites`. They are served only once emit reaches
  `arenaFinal`, because before it a pass may rewrite an arm in place without a reported edit; until
  then each call walks the tail. Emit's per-join record bases (`joinRecordBases`,
  `compiler/emit_plan_if_tail.vl`), the records an `if` or `match`'s leaves are typed, one per class
  of `tyEqSealed`, are read by an enclosing join in place of the inner tail, and
  `initJoinsWiderRecord` asks them for a join or a list literal's elements, `fnRetJoinsWiderRecord`
  for each `return`'s value. Their key is the `if`'s without the instance: the answer reads node
  types only, and the frame (`nodeTyFrameNow`) fixes the instance they are read under. Before
  `arenaFinal` they are kept only in a memo the caller holds (`JrbMemo`): `collectAnnShapes` holds
  one across its walk of the arena, which appends annotations and rows but rewrites no join's tail.
- **The type-write hook** (`nodeTyWriteHookInstall`, `compiler/check_node_tys.vl`): before a column
  write changes node `x`'s type, `x` folds its pending terms at the old type and every join it is
  linked under drops its `numAdoptSum`, `repAdoptSum` and `numWideNone` (`adoptSumDropUp`). A stamp write
  (`repStamp`, `builtTyStamp`, through `stampMoved`) that changes `x`'s stamp drops the same; a
  restamp at the same type drops none. It walks `x`'s links to the outermost join, O(depth).
- **Links and the arena**: links, terms, `numAdoptSum` and `repAdoptSum` are per check round
  (`jtReset`). After a rewrite of the arena (`arenaEpochNow` moved), the next delivery or read folds
  every linked node and drops the links (`jtSync`), since a rewrite may move a node out of its
  join's tail; the next delivery links again, and a candidate read of a join whose link was dropped
  reads its own tail (`jtCandsInto`). A fold after the rewrite re-stamps the atom source from the
  node now in the slot, which is the node emit reads.
- **Entry points**: `compiler/check_fit_rules.vl:recordLeafCtxTy` links a join's tail and records
  the term (`joinTermAt`) where `jtTermOk`; `compiler/check_fit_rules.vl:ctxTermStep` is the
  per-term step, the pair, the destination and at a union the box record and log
  (`boxRecordWrite`), and `jtTermOk` is exactly its domain, which `ctxTyStampOne` writes through
  too; `compiler/check_join_tail.vl:numPairStep` is the pair rule, which `numPairStamp` and
  `ctxTermStep` call; `compiler/check_jt_state.vl:jtSettle` folds a node before any reader or
  writer of its facts, the adoption log's included (`adoptCallTermOf`, `adoptCallPush` and the
  built readers of `compiler/check_core_state.vl`), and `jtDeliveriesSettle` folds every node
  before a reader of the whole log (`ftDeliveriesNew`, `adoptTermsOf`);
  `compiler/check_num_adopt.vl:numLitAdoptJoin` links a join it adopts and reads and stores
  `numAdoptSum`; `compiler/check_fit_rules.vl:numInnerJoinsAt` reads and stores `numWideNone`; `compiler/check_fit_rules.vl:adoptTailAt`, `adoptWalk`'s walk of a join, reads
  and stores `repAdoptSum`; `compiler/check_nj_join.vl:valueLitState` reads and stores
  `vloJoin`; `compiler/check_pins.vl:checkProgram` folds what is left (`jtSettleAll`);
  `compiler/emit_plan_if_tail.vl:ifTailIsValue` and `ifChainAllBareNull` read and store emit's
  per-`if` summaries, and `initJoinsWiderRecord` and `fnRetJoinsWiderRecord` its per-join record
  bases.

The per-leaf facts, each one producer:

| fact | today's merge rule across levels | read through the chain |
| --- | --- | --- |
| `nodeCtxTyIx` (destination) | last write wins | the outermost recorded write in the chain: a join's term, or the outermost join's own delivery |
| `nodeCtxFrom` (box write source) | last write wins; deleted by a non-box write | the outermost recorded write in the chain: a join's term, or the outermost join's own delivery, among box writes |
| `nodeBoxTyIx`, `nodeBoxJoin` | kept when `boxTyKeeps(old, t)` | the fold below, at the template |
| `nodeBoxWrites` (box write log) | appended, pass-major, innermost first | the fold below, per instance |
| `nodeNumPair` (`numPairStamp`) | the last wide or union-arm write wins; a later plain write keeps it, or derives it from the previous destination when none stands | the outermost wide or union-arm join's term, at the node's type when the term was recorded, so a column write that changes the type folds the node first; else the kind of the nearest destination in the chain |
| atom source (`atomSrcStamp`) | independent of the destination | written at the leaf's innermost join, and again when a term folds; its inputs can move between the term and the fold |
| `ADOPT_CALL`, `ADOPT_HOLE` terms | the last per (leaf, kind) stands | the outermost recorded write in the chain: a join's term, or the outermost join's own delivery, expanded in tail order |
| built-literal adoption (`callBuildsRetLits`) | last write wins | the outermost recorded write in the chain: a join's term, or the outermost join's own delivery |

**Box write order.** Today a leaf's `nodeBoxWrites` holds, per check pass, its own writes, then each
enclosing join's write innermost first, then the outermost delivery's (`recordCtxTy`). Passes
append in order, because the table is reset only per compile. Under this proposal, each join's term
is tagged by its pass, and an instance folds pass-major, innermost first within a pass, which
reproduces today's sequence term for term. Terms are appended per pass, not replaced: replacing
drops a pass whose outermost write names nothing, which `boxTyKeeps` keeps today.

**Atom source at a fold.** A folded term re-runs `atomSrcStamp` at the template. The node's own
type cannot move between the term and the fold, because the type-write hook folds first. Its two
other inputs, a `const` read's binding destination and an assignment target's type, are read at the
fold, which is no earlier than the term and no later than the next reader of the node. That is safe
because the stamp is a fact of the last delivery, as today: a delivery after the term writes it
again, and only an atom set is ever written, so a moved input that no longer yields one leaves the
earlier stamp, as a later delivery today would.

**Delivery steps at a fold.** A term is made only in the program's own check, outside a quiet
probe, a pin and an instance's re-check (`recordLeafCtxTy` under `jtTermOk`), and the steps write
under those same gates. A fold runs where its reader runs, so a fold outside them owes the steps
(`jtOwed`): the node takes them, in term order, at its next settle inside them, and every owed step
is taken before the check's builds commit (`jtDone`, then `nodeBuiltCommit`).

## How it would be built

1. **`joinTail`, the terms and the chain read.** Compute `joinTail`, record each fact once per join,
   and read the table's facts through the chain. The flattening enumerators compose `joinTail`.
   Gate: the corpus oracle, `regress.vl`, and the `inst` box-fold cases.
2. **The summaries.** Move each literal walker onto a summary that does not depend on the outer
   type:
   - `valueLitState`, onto `vloJoin`;
   - `adoptJoinArmIn`, onto the candidates;
   - `numInnerJoinsStamp`, onto `joinTail` (`numInnerJoinsAt`);
   - `numLitAdoptJoin`, `numLitJoinSpineSync` and `numLitJoinKeepsTy`, onto `numAdoptSum`.
   `numAdoptSum` stores `[t, epoch]`: the type every value and inner join under the join sat at when
   its adoption finished, and the arena epoch then. Adoption still writes each leaf whose width
   changes. A leaf's width moves at most the height of the numeric lattice, and an outer join skips
   an inner join whose summary is at its type, so adoption is amortized linear.
3. **The guard.** Scaling pairs for statement nests and value nests of `i32` and `f64` literals,
   names, calls and record literals, each graded 200 against 50
   (`tests/vl-scaling/scaling_shape.test.vl`).
4. **Every link in `joinTail`.** `joinTail` takes in a loop's `break` values, a `??` left
   operand that folds to the left and an optional read's parts, which `jtLink` and
   `joinBankTail` add by hand today, each linked with the step a box delivery writes it by. A union
   term then folds them, and `jtReach` goes: today each union term writes past every reached node
   under its inner joins, one visit per reached node per level.
5. **The residue on a nest of `return`s.** Three walks stay above linear there:
   `compiler/check_join_tail.vl:jtFold`'s chain read (`jtUp`) per folded node,
   `compiler/check_node_rules.vl:checkIfTail`'s exit answer for each link's else arm, and
   `compiler/check_elab_cap.vl:fnTagJoinCountNote`'s leaf count of each tail. Each reads a
   per-join answer in place of the walk.
6. **The residue on a value nest.** Four walks stay above linear: each arm's delivery of every
   candidate under its inner joins (`compiler/check_fit_rules.vl:adoptArmLeaves`, its
   `litAtDstStorage` per candidate), the candidate walk of a join whose tail is not linked, as at
   a generic or hole destination (`compiler/check_join_tail.vl:jtTailCands`), an arm's layout
   test (`compiler/check_node_rules.vl:ifArmDropsLayout`, a flat walk per `if`), and the literal
   test of each join delivered at a hole (`compiler/check_fit_rules.vl:litLeavesCtxAtHole`'s
   `joinEndsInLit`). Each reads a per-join answer in place of the walk. A delivery at an open type
   or a hole still stamps each node of the flat tail (`recordLeafCtxTy` outside `jtTermOk`), and
   each stamp's literal test walks the node's flat tail (`litHoldsLitPart`): a term there would
   carry the join its box write names, and its type, which can fill before the fold, as the
   template read it.

## Summary contents

Each literal walker keeps its own summary, because each answers a different question of the same
tail: `numAdoptSum` holds the type the tail was adopted at, `repAdoptSum` the type and destination
a record or list adoption delivered it at, `numWideNone` that no inner join is typed a wide
number, `vloJoin` whether every value adapts,
the candidates which leaves a delivery treats as more than a scalar, and `slJoinTexts` the distinct
string-literal texts a join with no destination yields. One record would hold
fields each reader ignores and invalidate on the union of their causes.
