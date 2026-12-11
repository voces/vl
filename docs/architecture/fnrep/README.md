# Function-value representation (`fnrep`)

[Architecture](../README.md) › `fnrep`

**Status:** partial

**Invariant.** Every class of function-holding places joined by moves has exactly one
representation (Direct, Tag, Closure or Bundle), decided once over whole-program IR.

## How it works

A **place** is anything in built IR that holds a function value: a local or parameter of one
`IrFn` instance, a module global, a function's result, a capture cell, and the three container
rows (a record row's field, a list rep's element, a map rep's value). Container rows are keyed by
rep, not by value, so every value of one row shares one place. A field's storage is decided per
record layout, not per flow, because record types are structural and every value of one type shares
its field's storage; splitting per allocation site would be a type-system change.

The fact is `fnRep(class, S)`, decided after every function's IR is built and before any body is
lowered:

1. **Walk.** As each unit is built, the walk records its places and the moves between them: an
   argument and its parameter, a return and its call's result, a store or load and its field,
   element or map-value place, a capture and its cell, a global read or write. Each creation of a
   function value (a named function read as a value, a lambda, a closure) is recorded as a member
   entering a place. Both operands of a tag/closure conversion are places, so its two ends are one
   class. Before the first unit is built, every row a declaration names is minted: a
   frame's when it is laid out, every module cell's when the global section counts the cells,
   by reading its slot as it does again after the decision (`compiler/ir_build.vl:irCellDeclared`),
   so the walk records the IR the claim builds.
2. **Unify.** The shared union-find (`compiler/place_class.vl:pcJoin`) joins the two ends of
   every move, and merges the classes' container slots and cell pointees with them. A class's
   **members** are the declarations whose values flow into it; its signature set `S` is the sealed
   signatures of every call made through any of its places.
3. **Decide.** The rep is a pure function of the members and their reach: one member with no
   captures is `Direct`; a closed set with no captures is `Tag` (an `i32` member index); a class
   with a capturing member, or one that reaches an extern, is `Closure`. A class called at several
   signatures is a `Bundle`: one value holding one instance per signature, never a widened join.
   `Bundle(S)`, one component per call signature in the class, is correct for any class, so every
   other choice is an optimisation, never a capability; a single-signature `Closure` cannot stand
   in for a class called at two or more signatures.
4. **Rebuild.** The units on either end of an edge into a decided class are built again reading
   the decision. Lowering then reads the rep: Direct is `call $m`, Tag an arm chain of direct calls
   keyed by member index, Closure a load of the table index and `call_indirect` at the call's
   signature (the closure struct is signature-free), Bundle the entry at the call's key, which the
   decision records per call: a Closure class called at several signatures stores one entry per
   key in `$closure_k` ([`member-at-signature`](../proposals/member-at-signature.md)).
   A Tag arm passes its dispatching call's arguments: a copy of the call that takes arguments of
   its own re-makes its arms at them (`compiler/check_elab_cap.vl:fnTagCallCopy`).
   A generic instance's parameters and result read the decided storage by its slot and the
   parameter's position, and every other node its re-type writes by the node's source, not
   through a node's type, and a value call's dispatch is keyed by the call's source node. So an
   instance built again from another copy of its template reads the same decision as the build the
   walk saw. A creation's id leaf is read by a different walk, along clones rather than by root
   source: the node, then each source it copies (`nodeSrcOf`, a mono clone's lambda template),
   stopping at the first creation the decision walked.

A move between two places of one class is the identity by construction: no id-to-closure
conversion, no per-position delivery arm. The two conversions that remain are at a class
boundary: projecting a Closure class onto an extern's parameter, and injecting into a union with
several function arms, where the arm is picked per member.

Functions stored in one place need not return one type: a call through the place dispatches on the
member, and its result is the join of theirs; requiring one result type would be a guard for a
missing lowering, not a language rule. Two closures share a functype exactly when their rendered
signatures are byte-identical, and that is decided where the bytes exist: the type section renders
each signature-pool entry once and points a later identical entry at the first, since heap indices
are not assigned when signatures are interned. A slot token's kind letter is a coercion contract
read at the call, so two kinds that share a heap type still keep distinct tokens.

## Interface

- **Producers** (write the fact):
  - `compiler/ir_fnrep.vl:irFnrepDecide`: the class decision, over the walk's union-find.
  - `compiler/fnrep_state.vl:fnrepResultSet`: the decided storage of a function's result.
  - `compiler/fnrep_state.vl:fnrepParamSet`: the decided storage of a function's parameter.
  - `compiler/fnrep_state.vl:fnrepLocalSet`: the decided storage of each node a generic instance's
    re-type writes, by the node's source (`compiler/ir_fnrep.vl:retypeNodeAt`).
  - Legacy co-producers of the id leaf, removed by FNREP R4-5 with `fnTagged`:
    `compiler/check_elab_cap.vl:fnTagMarkSwap` writes each creation the walk saw that names its
    member, at the walked node: its member's id in a Tag class, none in a Closure class, so the
    check's own leaf there never survives the decision; `prior` undoes it if the class is held; the check's own `fnTagMark` and `fnTagLeafJoin` mark the leaves of the
    sets it tags.
  - `compiler/ir_fnrep.vl:irFnrepConvNote` (`compiler/fnrep_state.vl:fnrepConvSet`): the
    conversion entry a Closure creation stores when its class calls it at another signature.
  - `compiler/arrow_compose.vl:arrowComposeBuild`: the composed facts, at the check: each instance
    the check closes, keyed by the elaboration's key routine (`emit_elab.vl:elabCanon`, through
    `arrow_compose.vl:arrowKeyBinding`), and per instance each call it makes through a set with
    each member's result there, into `compiler/check_arrow_facts.vl`'s composed table. A set it cannot follow is left open
    (`arrowComposedOpenNote`).
- **Readers** (consume it):
  - `compiler/fnrep_state.vl:fnrepResultTyOf`: the IR builder's result chain.
  - `compiler/emit_capture_frames.vl:scopeTyAt` (and `nodeTyAt`): the one node-type reader the IR
    builder, the route classifiers and the decision's own checks share, except
    `compiler/ir_fnrep.vl:containersAgree`, which checks the column the bypassing readers read.
    In a keyed unit it answers
    the decided storage first (`compiler/fnrep_decided.vl:fnrepDecidedTyAt`): the parameter table, then the decided-node table by
    the node's source (`idCanon`); the frame's type only where neither decided the node.
  - `compiler/fnrep_state.vl:fnrepParamTyOf`, through `compiler/fnrep_decided.vl:fnrepParamDeclTy`:
    the IR builder's parameter type (`compiler/ir_build.vl:paramCheckedTy`) and the type of its reads
    in a keyed unit (`compiler/ir_build.vl:decidedLetReadTy`), on the callee's side and at each
    caller; `compiler/ir_fnrep.vl:readersAgree` reads the same, so for those nodes it confirms the
    table rather than re-deriving it.
    A read is a name of the parameter, or an assignment to it used as a value: the reads
    `compiler/ir_fnrep.vl:readsIndex` gives the decision, both resolved through
    `compiler/fnrep_decided.vl:fnrepAssignTargetOf`.
  - `compiler/fnrep_state.vl:fnrepLocalTyOf`: the IR builder's type of a generic instance's node
    (`compiler/ir_build.vl:exprTyOf`, `irBDeclVar`, `decidedLetReadTy`).
  - `compiler/fnrep_state.vl:fnrepLocalTagged`: a decided function-typed node's kind in the locals layout
    (`compiler/fnrep_param_kind.vl:fnOwnLetKind`, read by `emit_classify.vl:letCellKind`).
  - `compiler/fnrep_state.vl:fnrepParamTagged`: a function's declared parameter kind
    (`compiler/fnrep_param_kind.vl:fnOwnParamKind`), read by its wasm type and by lowering.
  - `compiler/check_elab_cap.vl:fnTagLeafId`: the member id a creation is built as, read at the
    node, else at the first source it copies (`nodeSrcOf`, or the lambda template a mono clone was
    made from, one `monoLamTplStep` at a time), stopping at a creation the decision walked
    (`compiler/fnrep_state.vl:fnrepWalked`). The rebuild re-mints instances and their clones after
    the decision, so the creation the builder reads is often a copy of the one the walk saw; the
    stop keeps a copy from reading another instance's leaf, since the leaf table has no unit, and
    two instances sharing a creation node are held (`held-shared-node`).
  - `compiler/wasmEmit.vl:tagDispatchArms` and `compiler/emit_bundle.vl:bundleFieldOfCall`: Tag
    dispatch and Bundle component choice at a call.
  - `compiler/ir_lower.vl:closureIdsAt` and `compiler/fnrep_conv.vl`: the creation's stored id
    and the conversion entries' table slots and thunks (member-at-signature).
  - `compiler/ir_fnrep.vl:irFnrepPlaceStorage`: a place's storage answer, read by
    `compiler/ir_rep.vl:placeRepAt`: -1 where no function can be held there, -2 where the place
    holds a function and the decision does not serve it yet. A record field's, a list element's
    and a map value's; the builder reads the last two through `elemPlaceRepAt` and `mapValRepAt`.
  - Legacy co-producer, read here: `compiler/check_fn_tag.vl:fnTagDecide`, through `ftTryComposed`,
    writes the tag the composed facts decide (removed by FNREP R3-5 and R4-6): the check's tag
    decision of a set the composed facts name and leave closed, whose members are not all closed
    functions, and that is called through a field or element of a hole parameter, which each
    caller's binding decides (`arrowComposedPerCaller`; a parameter whose type names a type
    parameter joins it once a call through a field of an `is`-narrowed width parameter has a
    dispatch over the field's decided storage, which `compiler/ir_build.vl:nonBuiltinMethodRhs`
    lacks), or that its instances call at two signatures (`arrowComposedTwoSigs`) with two members
    or more, through a parameter (`arrowComposedMultiPar`) or through a `for` variable over such a
    place (`arrowComposedPerCallerLoop`). A set every call reaches at one signature is a closure.

## Entry points

- `compiler/place_class.vl:pcJoin`: the union-find this analysis and the check-time classes share.
- `compiler/emit_sections.vl:buildCodePayload`: the order: every prebuild, the decision, then the
  global section's entries; `emitGlobalSection` has minted the cells' rows before it.
- `compiler/ir_build.vl:irFnrepDecideOnce`: runs the decision once over the prebuild, then drops
  the start bodies it touched so they build again.
- `compiler/ir_fnrep.vl:irFnrepUnit`: records one unit's places, moves and creations.
- `compiler/ir_fnrep.vl:irFnrepDecide`: unifies places into classes and decides each class's rep.
- `compiler/fnrep_shadow.vl:setFnrepShadow`: arms the report-only shadow rows (tooling builds).

## How it is checked

- `compiler/ir_verify.vl:irVerifyFlips` (verifier rule 11): each dispatch over a decided Tag class
  tests every member but its final arm's, and each arm calls that member's unit at the call's
  signature.
- After the rebuild, every call site's expected type must equal its callee's, or the build fails
  as an internal compiler error. `tests/vl/fnrep_flip_verify.test.vl` injects faults that the rule
  and this assert must refuse.
- `compiler/arrow_compose.vl:arrowComposeVerify`: every instance call the elaboration's mint
  routes record through a set the check decided from the composed facts meets a composed fact at
  its instance key, call and set, with the same member results, or the build fails as an internal
  error.
- `compiler/check_fn_tag.vl:fnTagComposeSecondDecider`: a set the check's composed retry refused
  because a call's arguments are not plain at the late decision's reading too (`ftPlainArgsIn`,
  read through the one `once` rule `ftArgsOnce`) may not be tagged by the decision after the
  elaboration, or the build fails as an internal error.
- `scripts/fnrep-flip-check.sh` runs every `@run` case with the decision on and off and fails on
  any difference outside `scripts/fnrep-shadow/flip-allow.txt`.
- `scripts/fnrep-holds-check.sh` ratchets held classes by reason against the change's base; `scripts/late-demands.vl` ratchets late tag rows; and
  `scripts/arch-ratchets.vl` holds the frozen files' function counts so they may only shrink.

## Prevents by construction

Two places a function value moves between disagreeing on its storage.

## Status and gaps

Partial: the decision runs over whole-program IR, but owns only the classes it covers.
- Legacy: the check-time tag decision decides storage for every held class
  (`compiler/check_fn_tag.vl:fnTagDecide`); removed by FNREP R2.
- Legacy: the decision after the elaboration only adds
  (`compiler/check_fn_tag.vl:fnTagRedecide`, looped by `compiler/emit_sections.vl:elabPrepare`
  through `compiler/elab_arm_reach.vl:elabRedecide`): it tags the sets still undecided from the
  instances' calls, and applies every tagged set's kept plan again: its arms at every call through
  the set, the round's instance calls and value sites included, and its leaves, holders and literal
  stamps at the nodes the plan recorded, which the round's elaboration wrote again. Applying a plan
  again writes the same facts at the same nodes and builds an arm only where a call has none, so it
  neither tags a set nor makes an arm a round would count; only a newly tagged set or a new arm asks
  for another round. A round that tags a set asks for another. An arm it
  builds takes the reach its walk would take (`compiler/emit_elab.vl:elabArmKeyFrom`, the rule the
  walk reads, inst's arm key); only an arm with no such instance asks for another round, so the
  elaboration walks it. The arm's walk records nothing else a reader needs where that instance
  exists: its row entries only extend the binding an arm with none is keyed at, and its argument
  rows are the dispatching call's, at the same argument nodes. A value arm (`fnTagValueArmsAtSet`)
  asks for none: it pins a member at a delivery's closed signature, which the elaboration keys
  from the delivery's own row. A tagged set's plan is not checked again against a later round's
  calls (as a check-tagged set's never was); a set tagged in one round and found partial in a
  later one keeps its tag. Removed by FNREP R3-5.
- Legacy: the late decision takes a joined set's call signatures from the syntactic forward record
  (`compiler/inst_join.vl:instValueLands`, read by `compiler/emit_elab.vl:elabLitFwdTargets`), while
  the holder type carries the join from `joinKeepingStorage`; a value holding a list of such a set
  left a closure, whose place class delivers it at two signatures, refuses in
  `compiler/inst_set_sigs.vl:instClosureSetSigsCheck`; a lambda element beside such a closure
  (`[g, (v) => v]`) is not covered. Removed by FNREP R3-3.
- Legacy: the place class has no return edge, so that check follows an instance's result up through
  the expressions that carry it to the parameter it is handed to
  (`compiler/inst_set_sigs.vl:instSetSigsAtArg`); removed by FNREP R3-3, when the late decision
  reads place-sig's check-time classes, whose call moves a result into the call's value.
- Legacy: the decision after the elaboration retries each set an instance's mint fact names
  (`viaMint` in `compiler/check_fn_tag.vl:fnTagDecide`); removed by FNREP R3-4.
- A set the composition cannot follow (a lost member, an argument with a pending part, a callee
  the binding types at no set, a member result its arguments leave open, a hole function handed as
  an argument, which each member instances apart) is left open and decided after the elaboration;
  removed by FNREP R3-4 and R3-5, which compose every late tag and delete that decision.
- Legacy: a set handed to a parameter that the composed facts do not own is asked again as the
  check's retry with no call facts (`compiler/check_fn_tag.vl:ftTry`), a co-decider no verifier
  holds to facts, open sets included; removed by FNREP R3-2.
- A set the composed retry refused on any other test (a member unseen at the arms, a hand-back, a
  literal handed to a hole parameter, a parameter taking no composed set, a multi-signature value
  site), or because the facts do not reach a call's callee, may be tagged by the decision after the
  elaboration unchecked; removed by FNREP R3-5, which deletes that decision.
- The verifier holds only the calls a mint route records: a call through a holder of a set with a
  lambda member, through a binding written more than once, or at arguments that do not close is
  not held to the composed facts; the decision after the elaboration still builds its arms; removed
  by FNREP R3-5.
- The check-time key routine shares `elabCanon` with the elaboration and writes tables `elabRun`
  resets before it reads them (`elabSetRepSeen`, `ekDecl`, `elabStoredDefaultKeys`,
  `elabSetMintSets`: `arrowComposeVerify` keys again after `elabSetRepKeysCheck` has read the
  last); removed by FNREP R4-4, when the instance key carries no storage.
- The composed reader finds a caller-decided place by walking the callee's syntax through `const`
  aliases, fields, elements and `for` variables (`compiler/arrow_compose.vl:acKeyedRoot`), and
  takes a `for` variable's at two signatures only; a `let` alias, an alias of the parameter, and a
  `for` over a method's result name none. Removed by the producer-fix PR that follows R3-1, which
  reads the callee's place class.
- The check builds no composed fact's arm for a hole function member
  (`compiler/check_fn_tag.vl:ftFactArmsAtCheck`): the decision after the elaboration builds it, so
  such a set's tag and arms have two producers. Removed by the producer-fix PR that follows R3-1,
  which keys a hole function member's instance at each call's binding.
- A set a delivery owes a misfit refusal is left to the decision after the elaboration
  (`compiler/check_fn_tag.vl:ftDeliveryMisfits`), so that refusal, not the adapter's, stands.
  Removed by the producer-fix PR that follows R3-1, which raises the refusal at its producer
  before either decider runs.
- Legacy: the decision is written back through the tag channels so the tag query agrees
  (`compiler/ir_fnrep.vl:irFnrepRetype`, switched by `compiler/emit_state.vl:fnrepSwitchOn`); removed by FNREP R4-5.
- Legacy: storage is a fact of the type (`compiler/check_fn_tag_facts.vl:fnTagTyIsTagged`), read also by the substitution reader's delivery fact (`compiler/inst_delivered.vl:instDeliveredAt`, through `tyClosedGivenTags`) and by its template answer (`compiler/emit_elab.vl:elabTplTyAtIn`), which answers a type its holes leave open only where every open part is a tagged set's value; removed by FNREP R4-5.
- Legacy: a list of a function set delivered at a readonly list of any closed function type is a
  converting copy whose elements wrap the source's (`compiler/check_assignable.vl:fvaListSetCopy`),
  so a later write to the source is not seen through the destination. Removed by FNREP R2's
  element flip, when both element places are one decided class.
- Legacy: an instance key carries the member set a function-typed parameter's storage is decided
  from as its `$fs.<i>` entry (`compiler/fn_param_key.vl:elabFsEntries`), and the substitution binds
  the parameter at its type carrying that set; removed by FNREP R4-4.
- Legacy: an instance key carries the set the tag decision typed a `let` at as a storage entry
  (`compiler/emit_elab.vl:elabLetSets`), read by substitution as the binding's own variable; removed
  by FNREP R4, when a holder's reads take the decided storage by slot.
- Legacy: the elaboration's bundle record decides a held class called at several signatures, a
  bundle parameter's (`compiler/emit_elab.vl:bundleRecordTyOf`); a decided Closure class's is
  `$closure_k`; removed by FNREP R2 with the `held-keyed` hold of bundle-parameter reads.
- Legacy: mono's callback bake and the builder's constant-lambda call path choose Direct from the
  AST; removed by FNREP R2a.
- Legacy: a Tag arm is a call node of its own beside its dispatching call, sharing its argument
  nodes, so a copy of the call re-makes its arms (`compiler/check_elab_cap.vl:fnTagCallCopy`), each
  re-made arm reads its template arm's bind row and reach through the template it records
  (`compiler/check_elab_cap.vl:fnTagArmTplOf`, read by `compiler/emit_mono.vl:monoCallTplOf`), and verifier rule 11 checks an arm's signature, not that its arguments are the call's; removed when
  the builder dispatches on the call's own evaluated arguments.
- A class with any place in a list element, map value or captured cell is held.
- An annotation's rows are minted once, before the decision; a re-type of the annotation does not
  mint them again; removed by FNREP R2.
- A class with a generic instance's parameter not of one closed function type (a record-typed,
  open or bundle parameter), a result of no function type or reached by a value call, or a value
  place with no node there, is held (`held-keyed`): the instance builds from mono's clone, and the
  tables serve only its closed function-typed parameters, its directly called result, and the
  nodes its re-type writes. Removed by FNREP R2 (the parameter step). Two classes that re-type one
  node, by (unit, source) in a keyed unit and by node id elsewhere, are both held
  (`held-shared-node`), the target behaviour while a decided-node entry has one class; so are two
  classes that create at one node, since the id leaf `fnTagMarkSwap` writes is keyed by node
  alone, removed by FNREP R4-5 when the leaf is keyed by unit. A
  record container two field classes re-type is not covered, and an undo clears its entry; both are
  safe only while a keyed class is decided at today's storage.
- A Tag class with a move from a generic instance's frame place to any place outside that frame
  (another unit's, a global, a container slot or a cell, or a conversion temp, which has no unit) is
  held (`held-keyed-plain`): the
  instance's re-check unifies the value against the column the re-type writes there, and the
  instance's type parameters would read unbound. A slot target counts because a container's own
  move out marks only the container's class. The family's Tag storage is owed; the hold goes with
  the column write in FNREP R4.
- A legacy-emitted caller of a generic instance delivers at the parameter's node, not the decided
  storage. The decision holds such a class only when the walk saw that caller, and a declined unit
  is never walked.
- Legacy: outside generic instances a parameter's storage is its node's re-type
  (`compiler/ir_fnrep.vl:irFnrepRetype`), and the closure-signature, captured-call and bundle
  argument readers read the node in every unit; consistent through `held-value-fn` and the
  declined holds; removed by FNREP R4-5.
- Legacy: a reader that types a keyed node through `nodeTyIxOf`, `nodeTyInOf` or
  `nodeTyIxAtFrame` instead of `scopeTyAt` is not checked; the assignment re-read
  (`compiler/emit_classify.vl:asgReReadTy`, the node's column) is one.
  `compiler/ir_fnrep.vl:readersAgree` requires each class node read through `scopeTyAt` to give
  the class's storage, and `containersAgree` each keyed record container's field at the frame's
  own type, which the record row and literal readers read; else the class is held (`held-reader`).
  `compiler/check_union_inst.vl:unionPinReadTy` and `compiler/emit_fn_ret_kinds.vl:lambdaCheckedRetTy`
  read past it soundly: the first pins only primitive-union parameters, the second a function's
  own checked result, which `compiler/ir_build.vl:resultTy` reads after `fnrepResultTyOf`.
  Removed by FNREP R4-2.
- A loop or labelled block's value is handed out through a carrier, or an own-value `if`, that the
  loop-value rewrite typed at today's storage (`compiler/emit_rewrite.vl`); a class one of whose
  values leaves one is held (`held-loop-value`). Removed when the rewrite types the carrier from
  the decision (FNREP R4-3a).
- A unit the rebuild declines after the decision is emitted by legacy at its nodes' storage, while
  its locals layout and its function type read the decided tables (`fnOwnLetKind`,
  `fnOwnParamKind`); nothing refuses that pairing yet.
- Two value calls of one unit copied from one source share a dispatch key; their classes are held
  (`held-shared-node`) unless one class calls at one signature.
- A class with a member that has no instance at one of its call signatures is held, because
  instances are not yet demanded for the class's signatures.
- No trap stub exists for a member and signature pair the checker never validated.
- Legacy: the elaboration keeps place classes of its own, a co-producer of this walk's
  (`compiler/emit_elab.vl:eplEdgeAt`, `eplUnion`; read by inst through `eplValueTy` and
  `EPL.boundSrc`), which decides the signature a held member is instanced and created at; removed
  when the elaboration reads the classes this walk unifies.
- Legacy: those classes draw no edge from a record literal's shared field value into the field
  when a whole assignment `b.f = v` re-points it (`compiler/emit_elab.vl:eplEdgeAt`, filed by
  `eplRepointsFile`), because a union edge would make the re-pointed field and the container it
  first held one place; a function value is still copied in. A container value's slots so miss
  that field's reads, and the skip reads only an `Ident` receiver and a literal under a
  `let`. Removed when container places are per allocation site, as place-sig's Orientation states.
- The checker's set judges refuse from check-time set facts that no class analysis feeds. The
  check-time classes are [`place-sig`](../proposals/place-sig.md), built on the union-find this
  analysis shares; storage stays this mechanism's decision.

## Detail

Planned level-2 topics (pages arrive when the matching docs/internals pages move here):
- place-classes: from `docs/internals/fnrep-design-2026-11-30.md`, `docs/internals/fnrep-r1-plan-2026-11-30.md`, `docs/internals/fn-value-flow-design.md`, `docs/internals/fn-value-instance-set-design.md`
- reps-and-calls (the closure struct, `call_indirect`, Tag dispatch): from `docs/internals/fnrep-design-2026-11-30.md`, `docs/internals/selfhost-lambdas-design.md`, `docs/internals/drain-order-design.md`
- bundles: from `docs/internals/bundle-record-value-2026-11.md`, `docs/internals/bundle-map-union-2026-11.md`, `docs/internals/maker-bundle-record-2026-11.md`
