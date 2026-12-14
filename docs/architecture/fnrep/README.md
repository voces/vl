# Function-value representation (`fnrep`)

[Architecture](../README.md) › `fnrep`

**Status:** partial

**Invariant.** Every class of function-holding places joined by moves has exactly one
representation (Direct, Tag, Closure or Bundle), decided once over whole-program IR, carried by a
set whose storage is written before any reader of storage reads it.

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
   class. A call the builder lowers as a direct call through a `let` or parameter binding records
   that binding's variable (`RCall.caVia`), so it is a value call of the binding's class like any
   other (`compiler/ir_fnrep.vl:directCall`). Before the first unit is built, every row a declaration names is minted: a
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
   in for a class called at two or more signatures. A nullable place (`F | null`) is decided as
   its function type and keeps its `| null` (`compiler/ir_fnrep.vl:slotLeafMint`): a Tag stores
   the id in the `i32 | null` box, registered where the reach walk meets a closed `F | null`
   (`compiler/nul_fn_test.vl:nulFnIdTyNoted`, through `collectTyReachRegisterGo`), and the re-type
   refuses a Tag when the walk met none. Its
   `!= null` and its `is F` read the null, never the tag (`compiler/nul_fn_test.vl:testsNonNull`),
   by its decided rep's discipline (`compiler/ir_build.vl:nulTestAt`).
4. **Rebuild.** Every unit whose frame holds a node the decision re-typed (a place's node, its
   binding's reads, its loop-value nodes, a container of a slot class), and every unit holding a
   place of the class or calling a re-typed parameter or result, is built again reading the
   decision (`compiler/ir_fnrep.vl:irFnrepRebuildUnits`), each from the copy its prebuild built,
   the one the walk saw: a generic instance built from its header is built from it again, not
   from mono's clone (`compiler/emit_sections.vl:prebuildAgain`). A class whose storage already
   agrees is decided on the same path; its tables are kept only where every node, container,
   parameter, result and leaf it writes is what its readers built before the decision read, so it
   rebuilds nothing, and otherwise it keeps today's storage unwritten (`held-agrees-moved`).
   Lowering then reads the rep: Direct is `call $m`, Tag an arm chain of direct calls
   keyed by member index (a member capturing through its frame is called through the closure the
   frame makes of it, `compiler/ir_build.vl:capturedCallRhs`), Closure a load of the table index and `call_indirect` at the call's
   signature (the closure struct is signature-free), Bundle the entry at the call's key, which the
   decision records per call: a Closure class called at several signatures stores one entry per
   key in `$closure_k` ([`member-at-signature`](../proposals/member-at-signature.md)).
   A member's instance at each call key of its class is demanded once, from the class's composed
   calls, before the elaboration round that reads it; no instance is demanded from a binding's set
   or an argument's spelling. The check-time composition unites the parameter places whose
   elaboration keys (`elabKeyStrFor`) agree once a parameter bound to one function called at one
   signature is re-bound to that closed signature (`acClassKey`, the composition's rule; see
   Status and gaps), and the places a caller hands its own parameter on whole into, and demands each
   member a class holds at each closed signature called through it
   (`compiler/arrow_compose.vl:acClassDemands`); the elaboration enqueues those at its round start
   (`compiler/emit_elab.vl:elabClassDemandsEnqueue`), and `instSigDemands` reads the keys.
   Each member has a unit at each signature of its class: mono instances every call-signature key
   the elaboration makes for a hole lambda (a key binding only its own parameter holes, beside what
   its enclosing key binds) that no unit serves (`compiler/inst_sig_demand.vl:instSigDemands`): a
   top-frame key whose units can take a creation's environment, and a key under the instance its
   encloser's slot resolves to, built in that slot's frame (`compiler/emit_mono.vl:monoPinLamAtTys`)
   where the lambda has one env layout. A slot is a unit of a key where it resolves to the key and
   is the key's declaration emitted. A creation capturing nothing is its declaration's unit at any
   signature (`compiler/ir_fnrep.vl:creationUnitAt`); a creation lifted into a keyed instance's
   frame takes its declaration's key under that instance (`keyedUnitOf`), and a capturing creation
   is its lambda's unit there that takes the creation's environment: one env layout, and either no
   encloser with keyed instances or a unit lifted into the same instance's frame (`sharesEnv`,
   `compiler/env_share.vl:envShareable`). "Capturing nothing" is read from the creation record, not the
   declaration's environment, so a Closure entry also gates on the target unit's environment
   (`keyUnitOf`).
   A Tag arm passes its dispatching call's arguments: a copy of the call that takes arguments of
   its own re-makes its arms at them (`compiler/check_elab_cap.vl:fnTagCallCopy`).
   Whether a member fits a call is one predicate (`compiler/ir_fnrep.vl:memberFitsAt`): the
   member's type as a value (its instance's own signature, else its declaration's type in its
   unit's frame) assignable to the call's type (its keyed signature, else its callee's type, where
   either names the call's `$fnsig`; else, for a closed member, its own signature, position by
   position, even where it names another `$fnsig`). A Closure entry's key type is a different
   reading (`sealedCallTy`): it must name its `$fnsig`, and it never stubs an arm. A Tag arm of a member with one unit that does not
   fit is a trap stub, an `unreachable` arm, not an instance (`armUnitAt`). A Closure class's entry
   at a call's key is the member's unit at that key: its own unit, a conversion of it where it
   fits, else the declaration's unit keyed there for a member with no environment, or, for a
   capturing member, its lambda's unit there sharing its environment (`keyUnitOf`,
   `memberUnitAtTy`); a call whose callee type is open, or whose own arguments do not fit its
   callee's type, is keyed at its own sealed signature (`sealedCallTy`): a place's type can be
   pinned by its first call, while the signature, whose literals are widened, is the call's own. A key is a sealed signature, not its `$fnsig`: two signatures one `$fnsig`
   lowers (`(i32) => i32` and `(boolean) => boolean`) are two entries (`keyIndexOf`). The checker checks every
   value reaching a callee against the callee's type, so a pair that does not fit was never
   validated and no value of the member reaches the call; the class holds the member only because
   unification joins places, not values.
   A generic instance's parameters and result read the decided storage by its slot and the
   parameter's position, and every other node its re-type writes by the node's source, not
   through a node's type, and a value call's dispatch is keyed by the call's source node. Every
   unit is built again from the copy the walk saw, so the tables keyed by slot and by source answer
   every node the rebuild reads. A creation's id leaf is keyed the same way, by the unit that made
   it and its source, so two instances of one body take their own classes' leaves. A declared
   function read where its class is decided at a tag is that id
   (`compiler/fnrep_decided.vl:fnrepLeafIdAt`).

**Sets.** Every write of a set's storage goes through
`compiler/check_fn_tag_facts.vl:fnTagStorageWrite`; the decision never moves a set's storage, so no
rep, row or `$fnsig` key dealt before the decision reads a fact that later moves. A write moving a
set the rep layer has read (`fnTagRepReadNote`, in `compiler/emit_rep.vl:rtGo` and `repIdGo`) is an
internal compiler error at the decision's end. A Tag class whose members' set is tagged takes
it; otherwise it takes the set its siblings (the same members, in the same units) share, minted
tagged (`compiler/check_elab_cap.vl:fnSetDecidedTag`). The units are in the sibling key because a
key of members alone would re-type together the classes of one member set in different generic
instances, which are called at different signatures. A class whose members' set a place outside
it and its containers carries is held (`held-shared-set`): that place keeps the members' set at
closure storage (a gap below). A place of a sibling class or of a container holding one is not
outside; a class that took a decided set is undone where a class of the same members is held, so
the two never carry one member list at two storages. A class with a container in a keyed unit keeps the hold: an instance's literal
builds at the rep stamped before the decision.

**Module cells.** A global's place is its declaration's, minted with the place. A constant module
cell's initializer is built outside the walked units, so each of its nodes down its parens is the
cell's node too (`compiler/ir_fnrep.vl:retypeNodes`); a cell whose initializer nests another
container is held.

A move between two places of one class is the identity by construction: no id-to-closure
conversion, no per-position delivery arm. The conversions that remain are at a class
boundary: projecting a Closure class onto an extern's parameter, injecting into a union with
several function arms, where the arm is picked per member, and a result called through a closure.
A closure is called at its `$fnsig`, whose result its type fixes, so a unit whose result class is
decided at other storage is held in the table by a thunk that converts its result to the
signature's (`compiler/ir_build.vl:buildThunk`; a converting thunk the IR does not build is an
internal error, never legacy's tail call), which takes the address of each member it makes a
closure of (`thunkConvertedMembers`, read by `compiler/emit_sections.vl:collectCloThunks`), and the
call's value is converted to its own
class's storage where the builder lets it (`irBLetTempTy`). One producer owns each key's result
conversion: the table thunk at the unit's own key, the conversion entry at any other key
(`compiler/ir_build.vl:buildConvThunk`, [`member-at-signature`](../proposals/member-at-signature.md)).

Functions stored in one place need not return one type: a call through the place dispatches on the
member, and its result is the join of theirs; requiring one result type would be a guard for a
missing lowering, not a language rule. Two closures share a functype exactly when their rendered
signatures are byte-identical, and that is decided where the bytes exist: the type section renders
each signature-pool entry once and points a later identical entry at the first, since heap indices
are not assigned when signatures are interned. Units with one env layout take one env struct type
(`compiler/env_share.vl:envTypeFor`, by `envShareKey`): types
in one rec group are nominal, so a creation's env must be the type its unit's body casts to. A slot token's kind letter is a coercion contract
read at the call, so two kinds that share a heap type still keep distinct tokens.

**A class decides storage; reach decides what a call must cover.** The union-find joins both ends
of every move, so a class can hold members that never reach a given call: after `let b = a` and
`b = g`, `g` is in `a`'s class, but no move carries `g` back into `a`. Storage is a fact of the
class, because every place in a class must hold one encoding. Which members a call must dispatch
between is a fact of directed reach along the walk's edges (`compiler/ir_fnrep.vl:reachSets`,
`reachSites`, with container slots keyed by allocation site). A class that an unrecorded call or
place may reach (`unseenCallClasses`) widens that reach to the whole class. Two instances of one
generic are two members of that reach, not one declaration. Today three things fall short of
this. The reach keys a member by its source declaration (`srcKey`). Only the lost-call guard and
`convRefuse` decide anything from reach, and neither widens it. And a member's instances are demanded at every
signature its class is called at. [`call-plan`](../proposals/call-plan.md) keys reach by creation,
widens it, demands from it, and puts the resulting plan on the call.
Between two classes of containers there is no conversion edge, however much smaller it would make
a class: a container conversion is a copy, and a copy of a shared container hides one name's
writes from the others. The only conversions are the class-boundary ones above.

## Interface

- **Producers** (write the fact):
  - `compiler/ir_fnrep.vl:irFnrepDecide`: the class decision, over the walk's union-find.
  - `compiler/fnrep_state.vl:fnrepResultSet`: the decided storage of a function's result.
  - `compiler/fnrep_state.vl:fnrepParamSet`: the decided storage of a function's parameter.
  - `compiler/fnrep_state.vl:fnrepLocalSet`: the decided storage of each node the re-type writes,
    for every decided class (one that passed every hold of `compiler/ir_fnrep.vl:irFnrepRetype`,
    an agreeing class included), in every frame (the module and start bodies at slot -1), by the node's source
    (`compiler/ir_fnrep.vl:retypeNodeAt`). In an unkeyed frame the re-type also writes the column,
    through `compiler/check_node_tys.vl:nodeTyRecordDecided`, past the check's set pin: the check's
    pin does not co-produce a node the decision re-typed.
    A binding's read is written at the frame of the unit whose code holds it: the units are
    `fnStmts` (instances and lambda clones included) and their nesting `fnParent`, so a read inside
    a function, a generic instance or a lambda takes its own slot (`compiler/ir_fnrep.vl:readsOf`).
    A place's node is its binding's declaration, or for a temp the statement defining it; for a
    valued statement (`compiler/ir.vl:irOutVarOf`), the statement itself, not an arm
    (`compiler/ir_fnrep.vl:valuedOut`).
    The nodes it writes for a place are its node, its binding's annotation and reads, and each node
    the loop-value rewrite made to carry a loop's value (the value `if`, its arms, the carrier and
    its reads), which `compiler/emit_rewrite.vl:loopValueRewrite` records in
    `compiler/fnrep_state.vl:lvValueOf` and `compiler/ir_fnrep.vl:retypeNodes` reads. A loop's
    value nodes sit in the loop's unit, so they take the unit of the node that reached them.
  - `compiler/fnrep_state.vl:fnrepLeafSet`: the id leaf of each creation the walk saw that names
    its member, by (`fnStmts` slot, source): its member's id in a Tag class, none in a Closure
    class; an undo clears it. Two classes creating at one key are both held (`held-shared-node`).
  - Legacy co-producers of the id leaf, removed by FNREP R4-6 with `fnTagDecide`: the check's own
    `fnTagMark` and `fnTagLeafJoin` mark the leaves (`fnTagLeafId`) and their sets
    (`fnTagLeafSetOf`, read before the decision only) of the sets it tags. After the decision they
    are read where the decided table has no entry at the reader's unit and source: a creation the
    decision did not walk or held, or one read under a key other than the walk's, where the
    check's mark answers.
  - `compiler/ir_fnrep.vl:containerWithSlot`: a slot class's containers (each record holding its
    field place, each list holding its element place) take a container type minted with that slot
    at the class's storage, as their node type and as the type each is built at (its rep stamp,
    `stampMove`). An undo restores both, the container's first type last.
  - `compiler/ir_fnrep.vl:irFnrepConvNote` (`compiler/fnrep_state.vl:fnrepConvSet`): the
    conversion entry a Closure creation stores when its class calls it at another signature.
  - `compiler/arrow_compose.vl:arrowComposeBuild`: the composed facts, at the check: each instance
    the check closes, keyed by the elaboration's key routine (`emit_elab.vl:elabCanon`, through
    `arrow_compose.vl:arrowKeyBinding`), and per instance each call it makes through a set with
    each member's result there, into `compiler/check_arrow_facts.vl`'s composed table. A set it cannot follow is left open
    (`arrowComposedOpenNote`). Per instance it joins what each place holds over a union-find of
    places (`compiler/place_class.vl:pcJoin`, from a copy of the module scope's classes): a binding
    is a place; a field, element or map value is a slot of its container's class at any depth; a
    `for` variable is its iterable's element slot; a built-in's result is placed by its declared
    signature. A declared function's container result is a new place seeded with its checked type
    under the binding, where every function slot of that type names a set: the check's type holds
    every member any alias of it holds, so the seed over-approximates it; one naming none is lost. A nested function's or lambda's instance is composed under the instance
    of its encloser in whose body the call is composed, its binding extending that instance's, and
    its join starts from that instance's, so a binding it captures holds what the encloser's join
    holds; where no such instance is in hand, it starts from the module scope's join. Every
    container-typed move unifies its ends, and a container value with no class
    makes its destination lost, never fresh; function values flow along the writes by inclusion.
    A place is caller-rooted when every value reaching it comes from a hole parameter's slot, or a
    hole parameter the seed rule follows into it (`acRootedBuild`). It exports each storage class
    of parameters' member instances (`check_arrow_facts.vl:arrowComposedClassDemands`): every
    member the class holds at every closed signature called through it, a `null` argument and a
    member nested in a generic or hole-parameter function included: the elaboration keys an
    instance at each.
  - `compiler/ir_fnrep.vl:irFnrepRebuildUnits`: the units built again after the decision, read by
    `compiler/emit_sections.vl:buildCodePayload`: each unit holding a re-typed node, by the node's
    frame, and each holding a place of a re-typed class or calling its parameter or result.
- **Readers** (consume it):
  - `compiler/fnrep_state.vl:fnrepResultTyOf`: the IR builder's result chain, and through
    `compiler/ir_build.vl:thunkConvertedMembers` the table's thunk collection.
  - `compiler/emit_capture_frames.vl:scopeTyAt` (and `nodeTyAt`): the one node-type reader the IR
    builder, the route classifiers and the decision's own checks share, except
    `compiler/ir_fnrep.vl:containersAgree`, which checks the column the bypassing readers read.
    It answers
    the decided storage first (`compiler/fnrep_decided.vl:fnrepDecidedTyAt`): the parameter table, then the decided-node table by
    the node's source (`idCanon`); the frame's type only where neither decided the node.
  - `compiler/fnrep_state.vl:fnrepParamTyOf`, through `compiler/fnrep_decided.vl:fnrepParamDeclTy`:
    the IR builder's parameter type (`compiler/ir_build.vl:paramCheckedTy`) and the type of its reads
    in a keyed unit (`compiler/ir_build.vl:decidedLetReadTy`), on the callee's side and at each
    caller.
    A read is a name of the parameter, or an assignment to it used as a value: the reads
    `compiler/ir_fnrep.vl:readsIndex` gives the decision, both resolved through
    `compiler/fnrep_decided.vl:fnrepAssignTargetOf`.
  - `compiler/fnrep_state.vl:fnrepLocalTyOf`: the IR builder's type of a generic instance's node
    (`compiler/ir_build.vl:exprTyOf`, `irBDeclVar`, `decidedLetReadTy`).
  - `compiler/fnrep_decided.vl:fnrepStorageAt`: whether a node of a frame is stored as a member id
    (1), a closure (0), or undecided (-1), keyed as `fnrepDecidedTyAt` is, over the parameter and
    decided-node tables' tag flags. It is -1 where the decision wrote no entry (a held or served
    class, a node outside every class, a typed parameter of an unkeyed unit, a node with no type of
    its own), and for a decided nullable place, whose readers read its decided type (a flag of 1
    would read its `i32 | null` box as a bare id); there the reader takes the node's type's set (the check's storage, the legacy
    co-producer). Read by `compiler/emit_classify.vl:exprTypedTagId`
    (and through it `blockTailIsClosure` and `ifExprRefKind`), `identIsBoundClosureGo`'s
    initializer rung and `fnHandsBackTaggedParam`, which reads the parameter table by position.
  - `compiler/fnrep_state.vl:fnrepLocalTagged` and `fnrepParamTagged`: a decided node's and
    parameter's tag flag, read by `fnrepStorageAt` and `fnrepParamIdAt` alone. The locals layout
    and a function's parameter and result kinds read the decided type
    (`compiler/fnrep_param_kind.vl:fnOwnLetKind`, `fnOwnParamKind`,
    `compiler/emit_sections.vl:fnOwnResultKind`, through `repSigKindOfTy`).
  - `compiler/fnrep_decided.vl:fnrepLeafIdAt`: the member id a creation is built as, in its frame:
    the decided leaf at the frame's unit and the node's source, else the check's
    (`compiler/check_elab_cap.vl:fnTagLeafId`: at the node, else at the first source it copies,
    stopping at a creation the decision walked, `compiler/fnrep_state.vl:fnrepWalked`). Before the
    decision (prebuild, mono's classifiers) every reader gets the check's leaf; after it, the
    decided leaf first.
  - `compiler/fnrep_state.vl:fnrepCallStorage`: whether a value call of a class the decision kept
    goes through a tag (1) or a closure (0), by (unit position, source), keyed as the dispatch arms
    are (`compiler/ir_fnrep.vl:flipCallKey`); written for every call of a kept or served class.
    Read through `compiler/tag_set_at.vl:callStorageAt`, at the frame's unit position (a start
    body's, `compiler/emit_state.vl:emitCurStartPos`): by `tagSetAt` first, where a call decided a
    closure dispatches by no tag and one decided a tag at its callee's set, and by the own-signature
    keys (`compiler/fnrep_call_key.vl:callKeyedOwn`, `compiler/wasmEmit.vl:callInstSplitUntagged`,
    through `callDispatchesTag`). The IR builder reads the dispatch's arms and
    member ids from the one set it answers at the unit's position.
  - `compiler/tag_set_at.vl:tagCallArms`: the one answer to which member calls a call dispatches
    between by tag, read by the IR builder (at its unit position), the emitter, the classifiers
    (`exprString`, a call statement's value) and mono; `compiler/emit_bundle.vl:bundleFieldOfCall`
    chooses a Bundle component at a call. `compiler/wasmEmit.vl:tagValueIds` and
    `callRefArgPlain` read a value's id storage from the node (`fnrepSetIdAt`).
  - `compiler/ir_lower.vl:closureIdsAt` and `compiler/fnrep_conv.vl`: the creation's stored id
    and the conversion entries' table slots and thunks (member-at-signature).
  - `compiler/ir_fnrep.vl:irFnrepPlaceStorage`: a place's storage answer, read by
    `compiler/ir_rep.vl:placeRepAt`: -1 where no function can be held there, -2 where the place
    holds a function and the decision does not serve it yet. A record field's, a list element's
    and a map value's; the builder reads the last two through `elemPlaceRepAt` and `mapValRepAt`.
  - `compiler/arrow_compose.vl:acArgFwds` (table `compiler/compose_fwds.vl`): the parameters a
    composed instance's join carries into a named callee's argument, read by the elaboration's mint
    forwards (`compiler/emit_elab.vl:elabMintFactsPass`) and, per read, by `elabMintHandedIn`.
  - Legacy co-producer, read here: `compiler/check_fn_tag.vl:fnTagDecide`, through `ftTryComposed`,
    writes the tag the composed facts decide (removed by FNREP R3-5 and R4-6): the check's tag
    decision of a set the composed facts name and leave closed, whose members are not all closed
    functions, and that is called through a caller-rooted place, which each caller's binding
    decides (`arrowComposedPerCaller`; a parameter whose type names a type
    parameter joins it once a call through a field of an `is`-narrowed width parameter has a
    dispatch over the field's decided storage, which `compiler/ir_build.vl:nonBuiltinMethodRhs`
    lacks), or that its instances call at two signatures (`arrowComposedTwoSigs`), whatever its
    member count. Both tests read the set's co-decision class
    (`compiler/check_arrow_facts.vl:arrowComposedCoNote`, pooled by `arrowComposedPool`): sets
    joined by a move the composition sees between places of two sets share one storage, so their
    signatures and callers count together. One rule forms the class: a value read from a place
    and moved into a place (a binding, a container slot, a list literal's element slot) joins its
    set with the place's sets, both the one the place's type names under the binding and the one it
    holds (`compiler/arrow_compose.vl:acCoMove`); a join of values (`if`, `match`, `??`) moves each
    value it passes on. A named function or lambda written is a member, not storage, so it joins
    nothing. On the composed facts a class is planned whole, so a member whose leaf no node of the
    set carries takes it from another set of its class (`ftTryWith`). A member the composition
    cannot key at a call through the set
    (`compiler/check_member_binding.vl:memberBindingAt`: the member's binding at the call's
    argument types, solved, closed as a key, at the member's arity) marks the set open. An
    argument is keyed at the set it holds (`acArgSetTy`), and a member's result at a call is read
    from the instance it is keyed at (`compiler/arrow_sites.vl:arrowMemberResultAt`, through
    `elabCanon`'s call-result entries), else re-checked (`memberRetQuiet`, legacy, until R4-4). A set is planned with every set a call through it keys a member's instance at
    (`arrowComposedKeyedAtNote`, read with the class by `arrowComposedPlanSets`): tagging it tags
    those sets in the same plan, and it is owned only where none of them is open or owes a misfit.
    The relation is directed, so a keyed-at set is still decided on its own; a set of closed
    functions is never planned this way, since the composed facts decide none
    (`arrowSetMembersClosed`) and a key names the set, not its storage. A set's id is handed into a call
    through a parameter only where every member of every set composed through it takes it there: a
    named member by its instance keyed at the set, a lambda member only where it never reads the
    parameter (`ftParamSetsTake`); every call through a parameter notes its set, fact or not
    (`arrowComposedTakesNote`). A holder handed to a hole parameter is held at the type its
    instance's key binds the parameter to: every composed instance the call reaches, noted per call
    and parameter (`arrowComposedArgBindNote`); a call the composition makes no instance for is
    keyed at the argument's checked type ([fn-param-key](../proposals/fn-param-key.md)'s chain),
    which holds the set. A literal-rooted argument's checked type is not its key until the
    elaboration re-types it, so before the decision after the elaboration it is held only through a
    composed instance (`ftLitRooted`). A spread's operand is held nowhere: the check refuses every
    holder under a spread, so its set is left to the decision after the elaboration.
    No delivery of a set of the class may owe a misfit refusal (a gap below). Any other set is left to the decision after the elaboration (see Status and gaps).

  - `compiler/check_member_binding.vl:memberArmRowNote`: every arm the check builds, composed or
    late, records its call row at the binding the composition keys the member at
    (`memberBindingAt`), so the elaboration keys the arm's instance at its own call.
  - `compiler/tag_set_at.vl:tagSetAt`: the one set a call dispatches through in a function, read
    through `tagCallArms` by the emitter's dispatch and by mono's walk of its arms
    (`compiler/emit_mono.vl:monoWalk`). Legacy co-producer: `compiler/emit_mono.vl:monoTagSetAt`
    decides a cloned call's set for itself and copies it onto the clone (`fnTagCallCopy`), which
    `tagSetAt` then reads as the noted set; removed by FNREP R3-5 with the mint facts it reads.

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

- `compiler/fnrep_early.vl:fnrepDecideEarly` and `fnrepEarlyCensus` (under `$VL_FNREP_SHADOW`,
  rows under `$VL_IR_SHADOW`): FNREP R4-6's early decision in shadow. Beside the IR's decision
  (`compiler/ir_build.vl:irFnrepDecideOnce`), from the elaboration's instance table and nothing the
  IR built, it decides each instance's function-typed parameter classes from the composition's
  parameter places (`compiler/arrow_compose.vl:arrowComposedParamPlaces`), keyed by the instance
  key without set entries. It uses the IR decision's own rule (`compiler/fnrep_state.vl:fnrepRepOf`)
  and reads capture from the declaration's body (`check_capture_widen.vl:crBodyReads`). After the
  IR decision it counts, per decided parameter, whether the two agree on id or closure storage. It
  also counts the places the composition did not compose and the keys two slots share, the switch's
  preconditions. `$VL_TEST_FAULT=nofs=1` builds every key without its set entries
  (`compiler/fn_param_key.vl:elabFsEntries`), as R4-4's will be. Removed when R4-6's switch makes
  it the producer.
- `compiler/ir_verify.vl:irVerifyFlips` (verifier rule 11): each dispatch over a decided Tag class
  tests every member but its final arm's, and each arm calls that member's unit at the call's
  signature, or is a trap stub (`RDeadNever`) where the decision recorded one (`IR_STUB_UNIT`).
  Why: a stub is sound only where the decision proved the pair unreached, so the rule checks the
  built arm against the recorded unit rather than admitting any `unreachable` arm; the shadow's
  `stub-arms=` counts them, and every program that builds one must run to its pinned output.
- After the rebuild, every call site's expected type must equal its callee's, or the build fails
  as an internal compiler error. `tests/vl/fnrep_flip_verify.test.vl` injects faults that the rule
  and this assert must refuse.
- `compiler/arrow_compose.vl:arrowComposeVerify`: every instance call the elaboration's mint
  routes record through a set the check decided from the composed facts meets a composed fact at
  its instance key, call and set, with the same member results, or the build fails as an internal
  error.
- `compiler/ir_fnrep.vl:convRefuse`: a call of a closure class at a signature its storage does not
  hold, list storage included (a declared member at its place's element type), with no conversion
  entry there, fails the build at the call.
- `compiler/check_fn_tag.vl:fnTagComposeSecondDecider`: a set the check's composed retry refused
  because a call's arguments are not plain at the late decision's reading too (`ftPlainArgsIn`,
  read through the one `once` rule `ftArgsOnce`) may not be tagged by the decision after the
  elaboration, or the build fails as an internal error.
- `scripts/fnrep-flip-check.sh` runs every `@run` case with the decision on and off and fails on
  any difference outside `scripts/fnrep-shadow/flip-allow.txt`.
- `compiler/emit_sections.vl:prebuildAgain`: a generic instance its prebuild built from its header
  is built from that header again, or the build fails as an internal compiler error where its frame
  or its build declines after the decision; its clone is never the copy the walk saw.
- `compiler/ir_fnrep.vl:readersCheck`: every node of a re-typed class must read the class's
  storage through `scopeTyAt`, and in an unkeyed frame in its column too, or the build fails as an
  internal compiler error.
- `scripts/fnrep-holds-check.sh` ratchets held classes by reason against the change's base. A hold
  is a class whose storage the hold keeps from the decision: an agreeing class (its decided storage
  is today's at every place, `compiler/ir_fnrep.vl:decAgreeing`) keeps nothing, so it counts under
  no reason but `held-agrees-moved` (`compiler/fnrep_shadow.vl:heldNet`). `scripts/late-demands.vl` ratchets late tag rows; and
  `scripts/arch-ratchets.vl` holds the frozen files' function counts so they may only shrink.

## Prevents by construction

Two places a function value moves between disagreeing on its storage. A rep, row, field code, seal
or `$fnsig` key dealt from a set's storage before the decision that disagrees with that storage
after it. A list cell, local or read declared at another row than the one the IR builds its value
at. A dispatch arm, an
instance demand or a parameter join made for a (member, call) pair no value of the member reaches:
a pair that does not fit is a trap stub, and joins nothing. A member instance demanded from a
binding's set or a syntactic argument rather than the storage class it is called through. A closure whose env is built at one
struct type and read at another: units with one env layout take one env type. A call at one sealed
signature running a unit built at another its `$fnsig` also lowers, including a unit keyed under an
enclosing instance: each key is its own entry, and each unit is found at its key.

## Status and gaps

Partial: the decision runs over whole-program IR, but owns only the classes it covers.
- Gap: `compiler/check_fn_tag.vl:ftLitRooted` reads the elaboration's re-typing of a literal from
  its syntax (a literal, or a field, element or choice tail of one), since the check's first pass
  has no key for a hole argument; removed when that pass reads a handed-back key fact.
- Gap: the check's slot dispatch has two copies, a list literal's element join
  (`compiler/check_fn_tag.vl:ftLitJoin`) and a slot write's (`ftScan`); one dispatch would take
  their two differences as parameters: the literal's admits an `S | null` slot, and joins a record
  slot's write only for a splitting set.
- Gap: a spread is a move into its literal (place-sig's Orientation), but the check holds no set
  under one, and mono's slot delivery (`compiler/emit_mono.vl:monoStoredSlotFnTy`) does not follow
  a value through a spread.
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
- The late decision's forwards of a parameter handed on inside a container come from the composed
  instances' joins (`compiler/arrow_compose.vl:acArgFwds`, through literal slots, `if`, `match` and
  `??` values, and a binding's class), so only an instance the check closes has them. The
  elaboration notes one only at a read whose direct parent is a list or record literal
  (`compiler/emit_elab.vl:elabMintHandedIn`), so a read reaching the literal through an `if` or a
  `const` element alias falls to the partial mark, until R3-3b. The
  elaboration's other `mintParamFwdNote` writers (a whole hand, `elabAliasSetFwd`, `elabMintSetFwd`,
  `elabMintElemFwd`) co-produce the same table and are removed by FNREP R3-6. After the elaboration, a lambda made in an instance body stands as its id where its own one-member set
  is decided with a wider join of the plan in hand and no node of its body is typed with an
  encloser's type parameter (`compiler/check_fn_tag.vl:ftInstLamIdOk`, read by every lambda leaf), so each instance
  builds the join's ids at its calls' arms. Removed by FNREP R3-3b, once a returned list's set is
  followed to its callers' calls (R3-4).
- Legacy: the decision after the elaboration retries each set an instance's mint fact names
  (`viaMint` in `compiler/check_fn_tag.vl:fnTagDecide`); removed once storage leaves the type
  (FNREP R4-4, R4-5): a hole function's set the check tagged puts its set type into the
  elaboration's re-check of an instance, where two calls handing two such sets bind one member's
  hole at both, so the second call keys no instance.
- A call row the composition cannot key (a hole parameter the row leaves unbound, an argument
  that does not close: `compiler/arrow_compose.vl:acEnqueue`) composes no instance and marks no set
  open, so a set handed there is decided on the facts of the instances it did compose; the
  verifier holds the elaboration's call only where a mint route records it. A set of a co-decision
  class with no composed fact of its own is planned on the facts of the set that owns the class.
  Removed by FNREP R4-4, when the instance key carries no storage.
- The check's first try of a set on its own reading (`ftTry` before `ftTryComposed`) and the
  decision after the elaboration decide a co-decision class's sets one at a time; removed by
  FNREP R3-5, which deletes the late decision.
- The composed join has no result place, so a value returned into a wider result set joins no
  co-decision class; removed by FNREP R3-4's returned-value follow.
- A one-member set called at two signatures is decided at the check. A maker's lambda with a
  nullable result held in a container place (a record field or a list element) and called through
  it has no call key (`callRefPlainKey` keys no nullable result), so its call is refused; removed when
  `callRefPlainKey` keys a nullable result. Where a
  hand-back returns it (`lap(f) { ...; return f }`), the composition does not follow the returned
  parameter, so its facts lack the caller's calls (loud, at the verifier); removed by FNREP R3-4's
  returned-value follow. A tagged dispatch's result read at the type's storage is loud too; it
  goes at R4-5.
- A set the composition cannot follow (a lost member, an argument with a pending part, a callee
  the binding types at no set, a member result its arguments leave open) is left open and decided after the elaboration;
  removed by FNREP R3-4 and R3-5, which compose every late tag and delete that decision.
- Legacy: a member's result at a call through a set is re-checked
  (`compiler/arrow_compose.vl:acRsAt` reading `memberRetQuiet`) where `arrowMemberResultAt` gives
  none; removed by FNREP R4-4.
- The decision after the elaboration decides a class one set at a time and reads no keyed-at
  order, so a calling set it tags may meet a handed set it leaves a closure; removed by FNREP R3-5,
  which deletes that decision.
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
- The check builds no composed fact's arm for a hole function member
  (`compiler/check_fn_tag.vl:ftFactArmsAtCheck`): the decision after the elaboration builds it, so
  such a set's tag and arms have two producers. An arm whose member's binding `memberBindingAt`
  does not solve or close records no call row and is keyed by the elaboration (`elabArmKeyFrom`,
  else the late round's walk). Removed by FNREP R3-5, which deletes that decision and keys each
  arm's instance by the elaboration's routine.
- A set a delivery owes a misfit refusal is left to the decision after the elaboration
  (`compiler/check_fn_tag.vl:ftDeliveryMisfits`), so that refusal, not the adapter's, stands: the
  refusal is raised only where the set stays untagged, and the late decision may tag it and accept
  the program. Removed by FNREP R3-5, which deletes that decision; whether a tagged set's misfit
  delivery is refused is that step's ruling.
- The completeness rule (`compiler/check_fn_tag.vl:ftMintComplete`) names a callee by spelling: a
  parameter, a `const`, a `let` (any, on the composed facts), a `for` variable, and a parameter
  returned past the set, whose calls the composition does not follow back. Removed by FNREP R3-4,
  when the composed facts follow a returned value and the rule is the open mark alone.
- A place rooted through a map value slot is decided per caller only at a second signature
  (`compiler/arrow_compose.vl:acCallerRooted`, `acElemSig`), because the IR has no map-to-map
  conversion for a caller's map whose values a decision re-types. Removed by FNREP R4-5, when the
  container re-type converts a map's values per value.
- A value created in one instance of its encloser and called in another is composed under the
  instance where it is called (`compiler/arrow_compose.vl:acEncFor`), and one called where no
  instance of its encloser is in hand reads the module scope's join; a write through a declared
  function's container result is not seen by the callee's container. Removed by FNREP R3-3 and
  R3-5, when a creation carries its instance and the composition reads place-sig's classes.
- The set-call rows (`elabCalleeTargets`) and the arms (`fnTagInstanceArms`) still read the
  binding's set, and `mintScopeRows` and the call-bind loop still demand instances beside the
  class: co-producers, removed by FNREP R4-4 and R4-6. The class
  union's own reading of which instances the elaboration keys alike (`acClassKey`, re-binding a
  one-function parameter to its one called signature before `elabKeyStrFor`) and its call
  signatures at raw argument types rather than the call's bind row are a second statement of the
  elaboration's key: removed when the decision is made before mono on check-time classes
  (R4-6/R3-3).
- Before the decision, a function value's storage at a keyed parameter is the check's:
  `compiler/check_fn_tag.vl:fnTagDecide` writes it on the set the parameter's pinned type carries,
  and mono types the instance's parameter at that type (`compiler/emit_mono.vl:monoMakeInstanceParams`,
  `monoSynthPinRef`, and `monoPinRepTyOf` for an open pin). The decision writes a parameter's storage
  only for a class it decides, and rebuilds every unit that reads it, so a held class's parameter
  keeps the check's storage and its callers deliver it. Removed by FNREP R4-6, which decides before
  mono on the check-time classes: it deletes whole mono's pin storage half (`monoPinRepTyOf` and
  `monoMakeInstanceParams`' tagged arms), the check's leaf as `fnrepLeafIdAt`'s fallback
  (`fnTagLeafId`), and mono's `fnTagTyIsTagged` reads.
- The composition's per-instance join (`compiler/arrow_compose.vl:acHeldJoin`) is a co-producer of
  the member sets place-sig computes (`compiler/check_place_sig.vl:psBuild`): its instances are
  keyed by the elaboration's routine (`elabCanon`), place-sig's by INST's
  (`compiler/check_inst_keys.vl:ikKeyIn`), and a value handed to a callee that writes into it is
  not followed back. Removed by FNREP R3-3, when the composition reads place-sig's classes.
- Legacy: the decision's own sets are listed apart from the late tags
  (`compiler/check_elab_cap.vl:fnTagFnrepMarked`, read by `compiler/check_fn_tag.vl:fnTagLateRows`),
  and the decision is switched by `compiler/emit_state.vl:fnrepSwitchOn`; removed by FNREP R4-5a.
  R4-5 is split by when a reader runs: R4-5a moves every reader after the decision onto the decided
  tables (the id leaf, `fnrepStorageAt`, `fnrepCallStorage`) and fixes a set's storage at its mint;
  the tag halves read before the decision and `fnTagHeldRepOf` are removed by R4-6.
- An agreeing class whose tables would change a reader's answer is held unwritten
  (`held-agrees-moved`): the reader's legacy rung (`letBindTy`'s annotation and alias rungs, the
  held rep stamp, `vtKindOfParam`, the check's leaf) answered for code built before the decision,
  which the class does not rebuild. Removed with those rungs (FNREP R4-6).
- A class whose members' set a type outside it and its containers carries is held
  (`held-shared-set`): the builder's closure-to-id cross (`compiler/ir_build.vl:tagCrossTakes`,
  through `tagCloTy`) finds the members on a tagged type, not the class the decision decided at the
  node. Removed by FNREP R4-5a when the cross reads the decided class at its node.
- The check's tag decision and the late decision write a set's storage after its mint
  (`compiler/check_elab_cap.vl:fnTagMark`), and the guard sees only the rep layer's reads
  (`rtGo`, `repIdGo`), not the other storage readers (the field codes, the shape rows, the seal
  key, `compiler/fn_param_key.vl`); removed by FNREP R4-6 with `fnTagged`.
- Legacy: storage is a fact of the type (`compiler/check_fn_tag_facts.vl:fnTagTyIsTagged`), read also by the substitution reader's delivery fact (`compiler/inst_delivered.vl:instDeliveredAt`, through `tyClosedGivenTags`) and by its template answer (`compiler/emit_elab.vl:elabTplTyAtIn`), which answers a type its holes leave open only where every open part is a tagged set's value; removed by FNREP R4-5a for the readers after the decision and R4-6 for those before it.
- A list of a function set delivered at a readonly list of a closed function type (a view), or
  spread into a list of one, is a converting copy at the check
  (`compiler/check_assignable.vl:fvaListSetCopy`, noted by
  `compiler/check_fn_tag_facts.vl:fvaListDecidedNote`). The walk takes the copy as its source's
  place, not as a call of its adapter (`compiler/ir_fnrep.vl:mapFilterMoves`), so the decision
  decides both lists' element class at once; a container node with no type of its own (a spread
  run's synthesized literal) is built at its holder's type (`compiler/wasmEmit.vl:spreadRunLit`)
  and is not re-typed itself. Where the decision holds
  both at one storage, the builder elides the copy (`compiler/ir_build.vl:copySource`): a view
  shares the source's storage, and a spread pushes the source's elements. A class it holds keeps
  the copy, so a later write to the source is not seen through that view. Any hold on the class
  keeps the copy and its adapter; owed by FNREP R2's remaining hold steps: the copy goes once no
  such class is held.
- A decided container's storage is read from the decision only for a list: `fnOwnLetKind`
  (`compiler/fnrep_param_kind.vl`), `compiler/ir_build.vl:globalStorage` and `globalInitValue`,
  and its row too (`compiler/emit_classify.vl:letRefListSlot` and `exprStoredRepTy` read the
  decided type first, its row minted on a miss by
  `compiler/emit_ref_list_kinds.vl:listBuildOfTy`; a decided list cell declared at another row
  than its value is an internal compiler error, `compiler/ir_build.vl:cellDeclStores`), since a
  record's kind also carries its holder row and nullability, which the type does not state. Owed
  by FNREP R2 with the record holds (`held-record-nested`).
- Legacy: the row rungs that serve a list binding or node the decision did not decide (the
  checker's held rep, `heldRepOf`; the slot fact, `letDeliveredSlotTy`; the literal's
  intern-minted row) are read after the decision too; removed by FNREP R4-6 with
  `fnTagHeldRepOf`. A function's list result (`fnRetRefListSlot`) and a captured parameter's
  annotation row read the type, not `fnrepResultTyOf` or `fnrepParamDeclTy`.
- Legacy: an instance key carries the member set a function-typed parameter's storage is decided
  from as its `$fs.<i>` entry (`compiler/fn_param_key.vl:elabFsEntries`), and the substitution binds
  the parameter at its type carrying that set; removed by FNREP R4-4.
- Legacy: an instance key carries the set the tag decision typed a `let` at as a storage entry
  (`compiler/emit_elab.vl:elabLetSets`), banked from the units' record at the instance's key and read by
  substitution as the binding's own variable; the frame's own reads take the units' `let` check
  instead (inst gaps); removed by FNREP R4, when a holder's reads take the decided storage by slot.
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
- Legacy: a held list literal's build reads `compiler/check_elab_cap.vl:fnTagHeldRepOf` ahead of
  its rep stamp, which the container re-type does not move: the `i32` id list a Tag re-type keeps;
  removed by FNREP R4-5 with `fnTagged`. Record builders also read
  `compiler/ir_fnrep.vl:irFnrepRetypedRecord`, a second statement of the moved stamp; removed once
  they read the stamp.
- A class held before its rep is chosen (`held-inst`, `held-declined`) has no decided rep: it
  keeps today's conversion entries only where it has a list element place, and it marks no
  container held, so a sibling slot class may still re-type the container. Owed: such a class is
  held for every reader, its storage, entries and containers' types alike.
- A class with any place in a map value or captured cell is held. A list element place is a
  container slot like a record's field; one with no list node to re-type (a rep-keyed place) is
  held. A class with a record under a list element, or with a literal nested in a literal no
  binding of the class names, is held (`held-record-nested`): such a container builds at the type
  recorded before the decision. The re-type moves a list's function leaves only, so a class whose
  lists' elements differ elsewhere (a `| null`, a record's shape, a leaf of another class's set) is
  held (`held-list-convert`); a nullable function slot is held (`held-shape`). Containers along a slot path are
  re-typed outward, each at the container type minted with the slot below it
  (`compiler/ir_fnrep.vl:containerWithSlot`).
- A class whose set the decision mints, with a list whose element is an open list type (an
  inference hole or a type variable), is held (`held-open-list`): the container re-type keeps the
  checked type's openness, and no row is minted for an open list type (`listBuildOfTy`), so the
  decided cell would name no row. Removed when a slot's leaf is minted at its set's closed type.
- An annotation's rows are minted once, before the decision; a re-type of the annotation does not
  mint them again; removed by FNREP R2.
- A class with a generic instance's parameter not of one function type or its nullable (a
  record-typed or bundle parameter), a result of neither, or a value
  place with no node there, is held (`held-keyed`): an instance whose header declines builds from mono's clone, and the
  tables serve only its function-typed parameters, its function-typed result, and the
  nodes its re-type writes. Removed by FNREP R2 (the parameter step). Two classes that re-type one
  node, by (unit, source) in a keyed unit and by node id elsewhere, are both held
  (`held-shared-node`), the target behaviour while a decided-node entry has one class, as are two
  classes that create at one unit and source. A
  record container two field classes re-type is not covered, and an undo clears its entry; both are
  safe only while a keyed class is decided at today's storage.
- A legacy-emitted caller of a generic instance delivers at the parameter's node, not the decided
  storage. The decision holds such a class only when the walk saw that caller, and a declined unit
  is never walked.
- Legacy: `compiler/emit_classify.vl:nulTagIdRepTy` answers a nullable function's `i32 | null`
  storage from the check's tag of its inner type, read by `coalStashTy`
  (`compiler/emit_plan_null.vl`), `unionNameOfCall` and `wasmEmit.vl`'s `recU` through the node
  column, which a keyed re-type leaves at today's storage; removed by FNREP R4-5 with the column
  write.
- Legacy: outside generic instances a parameter's storage is its node's re-type
  (`compiler/ir_fnrep.vl:irFnrepRetype`), and the closure-signature, captured-call and bundle
  argument readers read the node in every unit; consistent through `held-value-fn` and the
  declined holds; removed by FNREP R4-5.
- Legacy: a reader that types a keyed node through `nodeTyIxOf`, `nodeTyInOf` or
  `nodeTyIxAtFrame` instead of `scopeTyAt` reads the walked copy's column, which a keyed re-type
  leaves at today's storage; the assignment re-read (`compiler/emit_classify.vl:asgReReadTy`) is
  one. `compiler/ir_fnrep.vl:containersAgree` requires each keyed record container's field at the
  frame's own type, which the record row and literal readers read; else the class is held
  (`held-reader`). The readers past `nodeTyAt` that decode a set from the column
  (`compiler/wasmEmit.vl:emitFnCloDispatch`, `compiler/tag_set_at.vl:tagSetAt`'s fallback to the
  check's call sets and `tagParamHolds`, `compiler/emit_classify.vl`'s direct `nodeTyIxOf` reads)
  read the decision in an unkeyed frame only through the column write; mono reads `tagSetAt`
  before the decision and the emitter after it, so the two walk one set only where the decision
  does not re-type the callee. Removed by FNREP R4-5 with the column write.
- A unit's nesting is `fnParent`, its capture frame, which is -1 for a `.map` or `.filter` callback
  clone and a `$cb` specialisation wherever its code sits; a function's local read inside one is
  written at its source lambda's frame, not the clone's slot, and `readersCheck` sees only the
  reads collected. Removed when `readsUnder` nests a clone by its template's slot
  (`monoLamTplSlotNote`).
- A class with a re-typed node not of one function type or its nullable (a loop value that can
  run out, a union with a non-null arm), or a container slot of a nullable function, is held
  (`held-shape`): `elabFnSetTyMint` re-types a function type, `slotLeafMint` keeps a nullable's
  `| null`, and a container's rows are minted before the decision, none holding the nullable's
  box. Removed when the re-type maps through a union's function arm and container rows are
  minted at the decided type.
- A unit not built from its header that the rebuild declines after the decision is emitted by legacy at its nodes' storage, while
  its locals layout and its function type read the decided tables (`fnOwnLetKind`,
  `fnOwnParamKind`); nothing refuses that pairing yet.
- Two value calls of one unit copied from one source share a dispatch key; their classes are held
  (`held-shared-node`) unless one class calls at one signature. A call through an alias of a
  function in a generic instance (`const g = less; g(a, b)`) is such a class and makes an indirect
  call. Removed by FNREP R4-2c.
- A class holding a unit's result is held (`held-result`) where a value of that unit is called
  through a class that does not dispatch by tag and neither conversion of a closure-called result
  is built (`compiler/ir_fnrep.vl:valueResultsAgree`, `entryConverts`): the unit carries the env,
  so its body is its table entry and no thunk converts; a member of the class captures, so only
  its frame can make its closure from its id; the unit's result is nullable, which `buildThunk`
  does not convert from `i32 | null` to a nullable closure; or the call's value is not let by the builder (a
  `.map` or `.filter` loop stores its callback's result as it stands, and a call or move the walk
  did not record may reach the class, `unseenCallClasses`). A class is judged first against the
  classes decided before it, so one whose calls go through a Tag class decided later is held.
  Removed by FNREP R4-1b (rest): an entry that carries the frame its members capture in, and the
  loop's conversion.
- A class holding a maker instance's result and a lambda the maker makes is held
  (`held-result-maker`): no leaf is read per instance for a member made in an instance body.
  Removed by FNREP R3-3b.
- The check's Tag decision takes a set a maker's value converts at a closed result as a
  candidate (`compiler/check_fn_tag.vl:fnTagDecide` reading `fnTagConvSets`), as a call through
  it is: the IR cannot build an unfixed generic member's read before the decision, so FNREP's
  walk never sees that class. Removed by FNREP R4-5, when the builder reads such a member as an id
  the decision decides.
- A maker that does not return only declared functions named directly (one returning a lambda,
  an alias, a relay or a call) keeps its twin at each closed result it is read or called at
  (`compiler/emit_mono.vl:monoMakerTwin`, behind the check's maker row,
  `compiler/check_elab_cap.vl:elabMakerRowNote`). FNREP R3-3b removes it for a lambda; the
  rest have no step yet.
- A maker's call delivered at a closed result banks a wide row per result
  (`compiler/check_assignable.vl`'s maker-call and relay loops), so the call is built at a twin of
  the maker even where the maker returns declared functions only, and a value read of the maker
  at that result takes that twin, not the conversion. Removed by FNREP R4-1b's call half, which
  deletes the twin; R4 does not close while it remains.
- The table's thunks are collected before any thunk body is built, so a converting thunk's
  members are taken from `compiler/ir_build.vl:thunkConvertedMembers`, which `buildThunk` decides
  from, not from the marks its lowering makes (`thunkMembersTaken`). A conversion thunk
  (member-at-signature) is covered only because its target is a closure thunk's target, or held
  when it carries the env. A member with no instance at the closure's signature
  (`tagCloMemberFe` -1) fails the compile loudly at the conversion. Removed when thunks are
  collected after their bodies.
- A key under an instance other than the lambda's direct encloser's is not demanded, nor a
  capturing lambda's key whose env layout has no key, nor a key no call made (a place's call outside
  a maker that wrote and called it inside), and a member with no unit at a call's signature
  holds the class (`held-inst`). A creation's own slot in an instance holding several of its keys
  resolves to none (`elabKeyAtPos` -3) and is typed at the template, so a capture two instances type
  apart misses its binding. Both instances' creations are recorded at the template's site, which
  holds one bundle, so classes sharing a site at different keys get none and are judged as kept at
  today's storage. The step that removes these types a creation in its frame's
  instance and demands every key a value call makes. A place's type pinned by its first call is
  corrected only where the call's arguments contradict it (`sealedCallTy`); the producer keeping a
  hole lambda's place at its open type removes that reading. A closure class kept at today's
  storage with no entry at a call's key (a call keyed at an open signature, or a place written with
  two different hole lambdas made in place), or whose creation has no unit built at the call's
  parameters at its `$fnsig` (`unitBuiltAt`), is refused at that call (`convRefuse`) rather than
  called at the creation's own entry. A maker's lambda is exempt only at a closed callee type, where the check
  adapts it. A class kept at today's list storage is judged at its element's storage signature: a
  declared function that owns its bindings, read into a list whose element type is closed, is
  stored at that type, and a call at any other signature is refused (a lambda value is stored as
  its creation made it; at an open element type the storage is not known and nothing is judged). A keyed field class reads its
  set's members at the key's reps whatever its storage (`served-field`, `carriesSet`). Removed by
  FNREP R2 with the capturing member's entry per key; the open-signature call has no step yet.
- Legacy: mono's earlier lambda-instance producers (`compiler/emit_mono.vl`: the
  `elabLamProducerList` loop, `monoPinListElems`'s one-pin branch, `monoPinLamFromFlow`,
  `monoPinLamAtDelivery`) instance some of the same keys before the demand; removed by FNREP R2
  with the Bundle deciders, when the demand reads the composed calls.
- A devirtualized call through a binding the builder keeps no variable for records no value call
  (the shadow counts it as unkeyed); nothing checks that such a binding holds one creation.
- A trap stub exists only for a Tag arm of a one-unit member; a member with several instances that
  has none at a call holds the class. `compiler/ir_fnrep.vl:instOf` still answers a closure whose
  own signature is not the call's by sealed sameness (its `-6`), a second decider beside
  `memberFitsAt`. A creation capturing nothing is its declaration's instance at the call's
  signature (`creationUnitAt`); a capturing one's `-6` holds the class. Removed when a value
  call's reach and result are its callee's class and `instOf` reads `memberFitsAt`.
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
