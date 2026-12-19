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
   frame takes its declaration's key under that instance at its parameter and result types
   (`keyedUnitOf`), and a capturing creation
   is its lambda's unit there that takes the creation's environment: one env layout, and either no
   encloser with keyed instances or a unit lifted into the same instance's frame (`sharesEnv`,
   `compiler/env_share.vl:envShareable`). "Capturing nothing" is read from the creation record, not the
   declaration's environment, so a Closure entry also gates on the target unit's environment
   (`keyUnitIn`).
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
   capturing member, its lambda's unit there sharing its environment (`keyUnitIn`,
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
instances, which are called at different signatures. A class with no re-typed container whose
members' set has a type is held (`held-shared-set`, a gap below); a class that took a decided set
is undone where a class of the same members is held, so the two never carry one member list at two
storages. A class with a container in a keyed unit keeps the hold: an instance's literal builds at
the rep stamped before the decision. A place of another decided class that carries the members'
set needs no hold: the class takes a set minted for it, and the set that place carries keeps its
storage. A place in no decided class that carries it is a flow the walk did not follow, and holds
the class (`compiler/ir_fnrep.vl:setCarriedUndecided`).

**Module cells.** A global's place is its declaration's, minted with the place. A constant module
cell's initializer is built outside the walked units, so each of its nodes down its parens is the
cell's node too (`compiler/ir_fnrep.vl:retypeNodes`); a cell whose initializer nests another
container is held. A non-constant cell holding a function (or `| null` of one) is declared at its
binding's decided storage, read after the decision (`compiler/ir_build.vl:cellDecided`): the
global section and a read's temp take that one valtype (`compiler/ir_lower.vl:cellDeclValtype`),
and every write into the cell is checked against it, a misfit an internal error at the unit.

A move between two places of one class is the identity by construction: no id-to-closure
conversion, no per-position delivery arm. The conversions that remain are at a class
boundary: projecting a Closure class onto an extern's parameter, injecting into a union with
several function arms, where the arm is picked per member, a result called through a closure, and
a list `.map`/`.filter` callback, which the loop calls as a closure
(`compiler/ir_build.vl:mfCallbackCloTy`; a member with no unit at that type is refused there).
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

## Interface

- **Producers** (write the fact):
  - `compiler/ir_fnrep.vl:irFnrepDecide`: the class decision, over the walk's union-find.
  - `compiler/check_elab_cap.vl:elabFnValNote`: each declaration a standing pass reads as a
    function value (`elabFnValRead`), the one source `compiler/emit_collect.vl:collectCloSigs`
    reads to give a declared function its own `$fnsig`. A node minted after the check is not
    noted, so a rewrite that mints a value read of a declared function notes it there.
  - `compiler/fnrep_state.vl:fnrepResultSet`: the decided storage of a function's result.
  - `compiler/fnrep_state.vl:fnrepParamSet`: the decided storage of a function's parameter, by
    slot and declared index, in every unit for a parameter of one function type a decided class
    writes; a container parameter only in a keyed, untyped or record place (`sigTabled`). The
    signature readers read it ahead of the parameter's node: the `$fnsig` key
    (`compiler/emit_classify.vl:fnSigKeyOf`, `fnSigParamOpen`, through
    `compiler/fnrep_decided.vl:fnrepParamStoredTy`), the closure-signature token
    (`compiler/emit_fn_ret_kinds.vl:cloParamTok`) and the captured call's argument arm
    (`compiler/wasmEmit.vl:capturedArgArmOf`), both through
    `compiler/fnrep_param_kind.vl:fnDecidedParamKind`. A held or undecided parameter and a bundle
    parameter answer at the annotation's kind (`vtKindOfParam`), today's storage; a bundle
    parameter's readers (`bundleHeldTy`, `bundlePickOf`) are the bundle record's gap below.
  - Staging until R4-6 step 3, run before any unit is built: `compiler/ir_fnrep.vl:irFnrepEarlyParamStore`. A keyed
    instance's parameter whose checked type carries no tagged set, where its early class stores ids
    (`compiler/fnrep_early.vl:fnrepEarlyParamStoresId`, which also reads each union place's checked
    type), is stored at a tagged set of that class's members in `fnrepParamSet`, so the unit builds and the walk sees it. The decision overwrites it
    where it decides the class; an undo restores it.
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
  - `compiler/check_elab_cap.vl:fnTagConvNote` (fed by `compiler/check_assignable.vl:fvaMakerRowAt`):
    the conversion rows, one per maker converted at a closed result, each with its result's set.
    Read by the conversion entries (`fnTagConvRows`) and by the tag decision through
    `fnTagConvSetsApart`.
  - Legacy co-producer, run first, removed by FNREP R4-6: `compiler/check_fn_tag.vl:fnTagDecide`, the check's tag decision (its
    rule is `ftDecideByRule`, below). It marks each set it tags and that set's leaves through
    `compiler/check_elab_cap.vl:fnTagMark` and `fnTagLeafJoin` (`fnTagLeafId`, `fnTagLeafSetOf`),
    so the storage the check writes is read as a fact of the set's type until the IR decision
    runs. `compiler/ir_fnrep.vl:irFnrepDecide` runs second, over the prebuilt IR, and its tables
    win: every reader below takes the decided entry at the reader's unit and source first and
    falls back to the check's mark only where the decision wrote none (a creation it did not
    walk or held, or one read under a key other than the walk's).
    Its join clause holds a one-member set as a closure where a value join meets it beside an arm
    holding a closure, read at the arm's template type. That syntactic reading of a join's arms is
    a co-producer of storage, removed with the rest by R4-6. A re-point and a slot write that meet
    a closure are not read; a closure there needs the slot's place storage too.
  - Each set a container slot is stored at (its container's element or field type, or the set an
    access of the slot is typed at where that set holds every member) that misses a known member
    place-sig's decision build reaches in the slot (`fnTagSlotReaches`) is held as closures; so is,
    for a slot whose container's type names no set and that no access reads at a set holding all
    its members, each set a value stored into the slot is typed at (a value read whose place flows
    into the slot), unless a member is generic (it has no one closure) or the slot's own type at the
    slot's instance, or the set one of its container literal's own initializers for it is typed at
    (where the container gives the slot none, a set written into it), or a set fn-tag says that
    initializer's read holds (`compiler/check_elab_cap.vl:fnTagReadSetsOf`), already holds them all (the
    join the slot is read at; a write beside an initializer does not widen it, while a container
    with no initializer types the slot at the join of its writes).
    Slots read through one slot hold one storage: slots of one name join where their containers
    are held by one slot class, to a fixpoint (a nested slot joins as its holder does). The sets
    stored at joined slots are one storage: one held as closures holds the others
    (`fnTagSlotJoins`, closed in the final extern worklist), and a joined slot stored at no set
    adds its members to each joined set's slot reach. A binding, parameter or result holding
    several containers joins none: a read through it is typed at its own set, and a container
    moved into a slot joins there.
  - A value call whose callee's type is closed and names no set (an instance's copy, read across
    a return or a binding) calls set `t` where every instance agrees its callee holds exactly
    `t`'s members, no unknown supplier among them (`setOf`), and the callee is a read of slots
    whose containers' types each store them at `t`, none a type a declaration writes stores (its
    storage is the written type's, which the check delivers) (`compiler/check_place_sig.vl:
    placeSigDecisionCallSets`, noted as `fnTagSiteCalls`). A callee typed open at the call (a
    hole or a type parameter) is each instance's to bind, and a call whose callee's type is
    generic at the call is an instantiation the check binds (`IV_CALL`), no set call. Those calls
    take `t`'s set-call instances and, where it is tagged, its arms (`ftDecideByRule`'s unnoted
    calls); they read the set the slot's container type stores, not the storage the rule decides,
    and are no input to that decision (`ftValueCalls`).
  - The check's rule (`ftDecideByRule`): it tags each set of two or more declared functions, none
    capturing, delivered at no closed function type and nested with no set that is, and each
    one-member set a tagged set holds. A member is an id only where it is called by its
    declaration (`ftIdOk`: a module-level declaration, or a lambda capturing nothing; neither
    typed at a type parameter of a function enclosing it); a set
    is one closure exactly where its members have one signature a closure can take
    (`ftNoOneSig`: a member whose own type is open, at a type parameter, an un-annotated
    parameter or its result, has none, a lambda's own type counting only where it is held: put in
    a literal a call receives, or bound whole by an un-annotated `const` that a call receives or
    that is called at two signatures (`compiler/check_fn_tag_sig.vl:ftConstInLit`), or handed as an
    argument to a call of a declared function with every parameter of its own closed, since no
    instance of the call re-types it (a lambda returned or handed on is a bundle); so its
    one-member set is an id, except a generic member's set
    the check bound inside a type parameter's list, function or record slot
    (`compiler/check_elab_cap.vl:fnKeyHeldNote`): the key binding that parameter holds it, so it is
    a closure there unless its value calls pass two signatures). A one-member set whose calls
    pass two signatures (`ftCalledAtTwoSigs` over `compiler/check_fn_tag_sig.vl:ftValueCalls`, the
    producer of a set's calls, which follows what a call hands a parameter through a `const`-bound
    callee, a call through a hole parameter or through a place the derived-hole table records as
    read off one (`hdRootThrough` over place reads and results, typed per caller by `substTyDeep`
    of the root hole), a hand-off to another parameter and an alias of one) has
    no one closure: where a function's one closure body takes it at a parameter and its member has no
    one signature, it is a closure at several keys, no per-signature instance existing there, and a
    call handing that function a closure does not reach the instance at its rep (`ftSetOffRep`);
    elsewhere, where every parameter it reaches only calls it or passes it to a binding or parameter
    that does (`ftParamOnlyCalled`), and it is neither stored nor met by a closure nor held by a
    capture cell, it is an id, each call dispatching to the member's instance at its signature, a
    lambda member included. A whole delivery (an escape at a closed function
    type, a bare hole read off a parameter included, which carries the sets the callers hand that
    parameter (`ftEscSets` over `ftHoleRootTys`); a value bound under a written type, carrying too
    what the callers hand a hole parameter its type is rooted at (`ftHoleRootTysDeep`); a record
    literal's field) makes a set an extern only
    where one closure represents it (`compiler/check_fn_tag_sig.vl:ftCloCovers`): not where a member
    has no one signature and the destination takes each member at its own (two or more members at a
    closed function type, or a record literal's field); not where a join, or a lambda, one storage,
    is delivered at two function types and a member's type, holding a hole or a type parameter,
    takes its signature from there, nor where a set is handed to callbacks at two closed function
    types (`ftSigsAgree`); and, at a function type, not where a set the extern worklist
    reaches from it by nesting or a slot join is such a set or holds members that return differing
    types at the delivery's parameters (`ftRetsApart`). A record bound, stored, returned or handed
    under a written record type holds no direct function field's set, which the destination
    converts at that field's written type, unless the written type holds a type parameter: it
    converts at no one type, so its fields' sets are held as any whole delivery's. A delivery of the result set of a maker the
    check converts at two or more closed results (`compiler/check_elab_cap.vl:fnTagConvSetsApart`,
    each conversion entry reading its result through the set, which one closure cannot be), whose
    every tail value is a call the check recorded `ADOPT_CALL`
    (`compiler/check_fit_rules.vl:adoptCallAt`), is no whole delivery of the set: its type still
    counts among the set's delivered signatures (`ftSigsAgree`). The deliveries are gathered before any is decided. The leaves are the member
    reads typed at the set; a read of a member whose type names no set (not a direct callee) is
    a leaf of the smallest tagged set holding it, so a write into a holder of the set stores the
    id. A set a call hands a hole lambda that two members provably call at differing closed
    argument lists is an extern, no tagged dispatch: the lambda would have no one id
    (`ftLamArgsAgree`, each member's instance read from `holeBindInstance`). It then asks the next check for an adapter at each delivery of a tagged set, or one whose
    result widens, and refuses a call through an untagged set that owes one. A value stored into a
    list element or a map value is held as that slot stores it; a slot whose function type,
    directly or through nested lists, is open at a hole or a type variable has no signature a
    closure could take, so what it holds stays ids (`compiler/check_fn_tag.vl:ftSlotOpen`). Map
    values past the first slot are not walked: a map of maps is stored by its own value mint, not
    by ids. A container type holds ids through its lists, records and map values alike
    (`compiler/check_elab_cap.vl:fnTagHoldsTy`), so an instance handed one is set-bound.
  - The joins the rule decides are minted before it (`compiler/check_elab_cap.vl:fnTagWriteJoinsMint`):
    each holder an un-annotated parameter's value moves into in its own body (the parameter, a
    record field it is handed, a list it seeds) holds the union of what every call hands it and
    every declared function the body, or a function nested in it, writes there
    (`compiler/check_write_scan.vl:cwFvAddValue`; a parameter written with a lambda or a value that
    is no declared function is not joined here); a `let`
    copy the body re-points (`compiler/check_elab_cap.vl:fnTagRepointedCopyNote`, the set
    `elabFnLetTy` widens it by) is that union's own set, the copy's at the instance, so the decision
    decides it. A list's union binds the parameter too, so the two are one set before any unit is built. Gaps, removed
    when FNREP decides a seeded holder's class per instance: the parameter's own calls are checked
    at every member of the list's union, written or handed by another call, which one of them may
    not take; and a list joins only where each of its reads is a call of a slot, a push of the
    parameter, a whole hand-off or a slot write (`compiler/check_elab_cap.vl:elabListSourceOf`), so
    another read, a push of a function or a write from a nested function leaves it at the
    parameter's set; and a re-pointed copy joins only where its initialiser reads the parameter
    through unwritten copies and each call hands its own set, so a forwarded or joined hand,
    another initialiser, or a write whose value carries its own set leaves the copy's set
    undecided (a loud refusal).
  - The written-destination rule, one predicate for both decisions: a parameter or binding
    written at a type holding a closed function type no set tags (or a union one of whose members
    is such a type) is a destination where a set handed to it is an extern, held as a closure
    (`compiler/check_fn_tag_facts.vl:fnTagWrittenHoldsFn`, `fnTagUnionHoldsFn`). The check reads
    it in `ftDecideByRule`; the IR decision reads it for a parameter's source declaration
    (`compiler/ir_fnrep.vl:paramWrittenClosedFn`), where an instance's annotation mono wrote is no
    boundary. There a written closed parameter is a boundary for an argument the check tagged, or,
    at a lambda's parameter (a lambda is held as a value), one whose function type is the written
    type slot for slot with no slot holding a function, a union or a record
    (`compiler/ir_fnrep.vl:argAtWrittenFn`); any other argument joins the parameter's class, which
    a conversion entry serves.
  - A second source of what a list slot holds, beside the rule: the write scan,
    `compiler/check_write_scan.vl:cwSlotWrittenAfter`, read by `compiler/emit_mono.vl:monoFlowListWritten`
    and `compiler/check_relate_core.vl`. Both read one fact for where a container goes when a call
    takes it: the argument -> parameter edge, `cwArgParamKey` for a use and `cwCallArgsOf` for a
    call (the rule's call-site readers), each giving a method call's receiver as argument 0
    (`x.f(a)` is `f(x, a)`) and a named argument at the parameter it names. A
    reader that pairs a call's arguments with its callee's parameters by itself lets the two
    sources disagree.
  - The one crossing between the two storages is `compiler/ir_build.vl:irConvert`: a value held as
    an id (or a tag) and delivered at a closure, handed as a closure call's argument, or handed as a
    list method's callback (`compiler/ir_build.vl:mapFilterRhs`), is converted there (tag to closure, id to closure); no other site builds a closure from an id.
  - `compiler/ir_fnrep.vl:containerWithSlot`: a slot class's containers (each record holding its
    field place, each list holding its element place) take a container type minted with that slot
    at the class's storage, moved from the type each is built at (its own type, or its rep stamp
    where its own type is open, which no value is built at: `compiler/ir_fnrep.vl:builtTyIn`) and written once, to
    the decided-node table (`retypeNodeAt`); the decision writes no stamp. The literal builder
    (`compiler/emit_elab.vl:litRepTyAt`) reads that entry ahead of any stamp in every frame;
    `compiler/emit_capture_frames.vl:nodeRepTyAt` does not, since it also answers a narrowed read,
    whose decided entry is its binding's storage, not the narrowing. An undo restores the type, the container's first type
    last.
  - `compiler/ir_fnrep.vl:irFnrepConvNote` (`compiler/fnrep_state.vl:fnrepConvSet`): the
    conversion entry a Closure creation stores when its class calls it at another signature; and
    `compiler/ir_build.vl:tagCloMemberConv`, the entry a set member crossing into a closure calls
    through, at a body's crossing and, for a converting thunk's result, at
    `thunkMembersTaken`. Entries close there (`fnrepConvsSeal`): after it one is only found, and a
    missing one is an internal compiler error.
  - `compiler/arrow_compose.vl:arrowComposeBuild`: the composed facts, at the check: each instance
    the check closes (a module function once it owns a call row, makes a call through a value
    (`acValueCall`), or a row reaches it), keyed by the elaboration's key routine (`emit_elab.vl:elabCanon`, through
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
  - `compiler/check_types.vl:tvFlowNote` (from `compiler/check_relate_core.vl:assignableGo`):
    each type parameter whose value the check accepts at a slot of another type parameter of the
    same declaration, keyed by that declaration. `tvFlowsInto` reads it transitively for
    `compiler/check_elab_cap.vl:fnTagOwnTyParamJoins`, `fnTagSharedJoinSet` and
    `compiler/check_set_bind.vl:sbSharedTyParam` through `fnTagTyParamFeeds`: an instance binds a
    shared type parameter at the join of every argument whose value reaches one of its slots.
  - `compiler/ir_build.vl:keepBuilt`, through `compiler/fnrep_state.vl:unitParamsSet` and
    `unitResultSet`: a kept unit's parameter types and reps by declared index, and its result's
    type and rep, cleared by `compiler/ir_build.vl:irPrebuildFn`'s decline and by `irPrebuildReset`.
  - `compiler/tag_open_rows.vl:tagOpenInstRowsMint` (from `compiler/emit_collect.vl:registerReachRows`):
    a node typed open only in tagged sets has the rows each instance type names minted at the type
    its ids are stored at (`rlTagOpenKeyTy`), and each such record's shape interned, before the rows
    are final; no reader mints one.
- **Readers** (consume it):
  - `compiler/ir_lower.vl:unitParamDeclValtype`: a kept unit's function type declares each
    parameter at the valtype its IR built the parameter at, the one its body reads: its rep's
    value valtype at the parameter's type (`compiler/ir_lower.vl:repValueValtype`, which a helper
    local reads too), non-null unless its null is the bottom ref.
    Read by `compiler/emit_sections.vl:emitOneFuncType` and, for the call-argument row check, by
    `compiler/ir_lower.vl:lwCalleeParamHeap`. Legacy's kind and slot declare a parameter only where
    it gives no bytes; where legacy names a valtype too, `compiler/ir_lower.vl:unitParamDecl` (the
    writer `emitOneFuncType` calls) refuses one that differs as an internal error.
    `compiler/fnrep_param_kind.vl:fnOwnParamKind` reads `unitParamTyOf`, then its own fallbacks.
  - `compiler/emit_sections.vl:fnOwnResultKind` reads `compiler/fnrep_param_kind.vl:fnUnitResultKind`
    first. An explicit FNREP decision takes precedence.
    Otherwise an inferred result whose kept unit returns an `RClosure` has kind `closure`.
    The Wasm function type, the host ABI and the TypeScript declaration share that kind.
    An annotated result keeps its declared contract.
  - `compiler/ir_lower.vl:unitResultDecl`: a kept unit's function type declares its result at its
    IR result rep's value valtype where legacy's columns named nothing for it (`fRetColsRead`, which
    `compiler/emit_collect.vl:criColsFromRecorded` writes when it reads them off the built result,
    and an annotation), and at legacy's kind and slot where they did.
  - `compiler/fnrep_state.vl:fnrepResultTyOf`: the IR builder's result chain, and through
    `compiler/ir_build.vl:thunkConvertedMembers` the table's thunk collection.
  - `compiler/emit_capture_frames.vl:scopeTyAt` (and `nodeTyAt`): the one node-type reader the IR
    builder, the route classifiers and the decision's own checks share, except
    `compiler/ir_fnrep.vl:containersAgree`, which checks the column the bypassing readers read.
    It answers
    the decided storage first (`compiler/fnrep_decided.vl:fnrepDecidedTyAt`): the parameter table, then the decided-node table by
    the node's source (`idCanon`); the frame's type only where neither decided the node.
    A function value's delivered place type, which the template reader under it asks, is read at
    the types from before any re-type (`compiler/inst_delivered.vl:instDeliveredBank`, banked
    before the decision), so the decision does not depend on the order values are re-typed in.
  - `compiler/fnrep_state.vl:fnrepParamTyOf`, through `compiler/fnrep_decided.vl:fnrepParamDeclTy`:
    the IR builder's parameter type (`compiler/ir_build.vl:paramCheckedTy`) and the type of its reads
    in a keyed unit (`compiler/ir_build.vl:decidedLetReadTy`), on the callee's side and at each
    caller.
    A read is a name of the parameter, or an assignment to it used as a value: the reads
    `compiler/ir_fnrep.vl:readsIndex` gives the decision, both resolved through
    `compiler/fnrep_decided.vl:fnrepAssignTargetOf`.
  - `compiler/fnrep_state.vl:fnrepLocalTyOf`: the IR builder's type of a generic instance's node
    (`compiler/ir_build.vl:exprTyOf`, `irBDeclVar`, `decidedLetReadTy`).
  - `compiler/fnrep_decided.vl:fnrepTyIsId`: whether a value of a type is stored as a member id,
    its set's rep (`fnSetRep`). A set's storage is fixed at its mint, so the decided type states its
    class's storage and no table holds a second tag flag. `fnrepIdAt` and `fnrepParamIdAt` read the
    decided type (`fnrepDecidedTyAt`, `fnrepParamTyOf`) and, where the decision wrote none (a held or
    served class, a node outside every class), the node's type or annotation: the check's storage,
    the legacy co-producer. Read by `compiler/emit_classify.vl:exprTypedTagId` (and through it
    `blockTailIsClosure` and `ifExprRefKind`), `identIsBoundClosureGo`'s initializer rung,
    `fnHandsBackTaggedParam` and `compiler/wasmEmit.vl:tagValueIds`. The locals layout
    and a function's parameter and result kinds read the decided type
    (`compiler/fnrep_param_kind.vl:fnOwnLetKind`, `fnOwnParamKind`,
    `compiler/emit_sections.vl:fnOwnResultKind`, through `repSigKindOfTy`).
  - `compiler/fnrep_decided.vl:fnrepStoredTyAt`: a node's decided type, else its column, for a
    reader with no frame type: a nullable function's `i32 | null` box
    (`compiler/emit_classify.vl:nulTagIdRepTy`, through `coalStashTy` and `unionNameOfCall`; a
    result's, `wasmEmit.vl:fnRecordedUnionRet`, reads `fnrepResultStoredTy`).
  - `compiler/fnrep_decided.vl:fnrepLeafIdAt`: the member id a creation is built as, in its frame:
    the decided leaf at the frame's unit and the node's source, else the check's
    (`compiler/check_elab_cap.vl:fnTagLeafId`: at the node, else at the first source it copies,
    stopping at a creation the decision walked, `compiler/fnrep_state.vl:fnrepWalked`). Before the
    decision (prebuild, mono's classifiers) every reader gets the check's leaf; after it, the
    decided leaf first.
  - `compiler/ir_fnrep.vl:irFnrepCallPlans`: the one producer of call plans
    (`compiler/fnrep_state.vl:fnrepCallPlan`), written once per value call after the decision and
    its conversion note, by (unit position, source), keyed as the dispatch arms are
    (`compiler/ir_fnrep.vl:flipCallKey`): through a tag, a plain closure, or a `$closure_k` bundle's
    field at a `$fnsig` type. A call takes its plan's id when it is built (`RCallRef.crPlan`,
    `RMapFilter.hfPlan`), before the decision for a prebuilt unit, and lowering reads the plan by
    that id. A bundle plan read at a `$fnsig` type not its key's, a second plan for one call, and a
    tag beside a bundle field are internal errors.
    `fnrepCallStorage` reads a plan as a tag (1) or a closure (0).
    Read through `compiler/tag_set_at.vl:callStorageAt`, at the frame's unit position (a start
    body's, `compiler/emit_state.vl:emitCurStartPos`): by `tagSetAt` first, where a call decided a
    closure dispatches by no tag and one decided a tag at its callee's set, and by the own-signature
    key (`compiler/fnrep_call_key.vl:callKeyedOwn`, through `callDispatchesTag`): a closure call
    whose callee's type names no one signature (a split the check notes or an instance's fact
    finds, or an open callee type) is keyed at its own, at the members' join. The IR builder reads the dispatch's arms and
    member ids from the one set it answers at the unit's position.
  - `compiler/tag_set_at.vl:tagCallArms`: the one answer to which member calls a call dispatches
    between by tag, read by the IR builder (at its unit position), the emitter, the classifiers
    (`exprString`, a call statement's value) and mono; `compiler/emit_bundle.vl:bundleFieldOfCall`
    chooses a Bundle component at a call. `compiler/wasmEmit.vl:tagValueIds` and
    `callRefArgPlain` read a value's id storage from the node (`fnrepSetIdAt`).
  - `compiler/ir_lower.vl:closureIdsAt` and `compiler/fnrep_conv.vl`: the creation's stored id
    and the conversion entries' table slots and thunks (member-at-signature). A set id's
    conversion to a closure (`RTagClo`) takes each member's closure at its node, and `tagClo`
    builds it with the class's entries (`closureIdsOf`) as a creation's is.
  - `compiler/ir_fnrep.vl:irFnrepPlaceStorage`: a place's storage answer, read by
    `compiler/ir_rep.vl:placeRepAt`: -1 where no function can be held there, -2 where the place
    holds a function and the decision does not serve it yet. A record field's, a list element's
    and a map value's; the builder reads the last two through `elemPlaceRepAt` and `mapValRepAt`.
  - `compiler/emit_elab.vl:elabCallFacts` (store `compiler/elab_facts.vl`): each instance's
    per-call facts, read off the elaboration's own types once each run's walk is over: a call whose
    callee holds a function set at the instance (its instance type, else its set twin's) notes the
    set, what each member returns at the call's argument types, the instance's call set, the
    parameter's bundle signature and a binding called at two signatures. Read after the walk, not
    inside it: instancing a member at a call's types settles new keys, and doing that in the middle
    of a key's walk reorders the walk, and the reordered walk traps.
  - `compiler/check_member_binding.vl:memberArmRowNote`: every arm the check builds, composed or
    late, records its call row at the binding the composition keys the member at
    (`memberBindingAt`), so the elaboration keys the arm's instance at its own call.
  - `compiler/tag_set_at.vl:tagSetAt`: the one set a call dispatches through in a function, read
    through `tagCallArms` by the emitter's dispatch and by mono's walk of its arms
    (`compiler/emit_mono.vl:monoWalk`). Legacy co-producer: `compiler/emit_mono.vl:monoTagSetAt`
    decides a cloned call's set for itself and copies it onto the clone (`fnTagCallCopy`), which
    `tagSetAt` then reads as the noted set; it reads the elaboration's call facts
    (`elabFactSoleSet`).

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
  IR built and before mono (`compiler/emit_sections.vl:elabPrepare`), it decides each instance's
  function-typed parameter classes over the elaboration's own instances, uniting the places a call
  hands on whole with each instance it reaches (`compiler/inst_call_reach.vl:instCallReachAt`). It
  uses the IR decision's own rule (`compiler/fnrep_state.vl:fnrepRepOf`) and reads capture from the
  declaration's body (`check_capture_widen.vl:crBodyReads`). After the IR decision it counts, per
  decided parameter, whether the two agree on id or closure storage; each place it made external,
  by reason; and, per instance slot, whether its rep agrees with the type mono pinned the
  parameter at ([`r4-6`](r4-6.md)). Removed when R4-6's switch makes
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
- `compiler/ir_fnrep.vl:convRefuse`: a call of a closure class at a signature its storage does not
  hold, list storage included (a declared member at its place's element type), with no conversion
  entry there, fails the build at the call.
- A call whose function set misses a member it receives prints a wrong value or traps, so each
  `@run` case's pinned output gates it (the corpus oracle, `regress.vl`); no shadow count does.
- `compiler/emit_sections.vl:prebuildAgain`: a generic instance its prebuild built from its header
  is built from that header again, or the build fails as an internal compiler error where its frame
  or its build declines after the decision; its clone is never the copy the walk saw.
- `compiler/ir_fnrep.vl:readersCheck`: every node of a re-typed class must read the class's
  storage through `scopeTyAt`, and in an unkeyed frame in its column too, or the build fails as an
  internal compiler error.
- `scripts/fnrep-holds-check.vl` ratchets held classes by reason against the change's base. A hold
  is a class whose storage the hold keeps from the decision: an agreeing class (its decided storage
  is today's at every place, `compiler/ir_fnrep.vl:decAgreeing`) keeps nothing, so it counts under
  no reason but `held-agrees-moved` (`compiler/fnrep_shadow.vl:heldNet`). `scripts/late-demands.vl` ratchets late tag rows; and
  `scripts/arch-ratchets.vl` holds the frozen files' function counts so they may only shrink.

## Prevents by construction

Two places a function value moves between disagreeing on its storage. A rep, row, field code, seal
or `$fnsig` key dealt from a set's storage before the decision that disagrees with that storage
after it. A list cell, local, parameter, result or read declared at another row than the one the IR
builds its value at. A dispatch arm, an
instance demand or a parameter join made for a (member, call) pair no value of the member reaches:
a pair that does not fit is a trap stub, and joins nothing. A member instance demanded from a
binding's set or a syntactic argument rather than the storage class it is called through. A closure whose env is built at one
struct type and read at another: units with one env layout take one env type. A call at one sealed
signature running a unit built at another its `$fnsig` also lowers, including a unit keyed under an
enclosing instance: each key is its own entry, and each unit is found at its key. An instance
binding a shared type parameter at a set that misses a value the body writes to one of its slots.
A tag dispatch over a set that misses a member written into the place it is called through.

## Status and gaps

Partial: the decision runs over whole-program IR, but owns only the classes it covers.
- Legacy: the check-time tag decision decides storage for every held class before the IR
  decision (`compiler/check_fn_tag.vl:fnTagDecide`), by its rule `ftDecideByRule` and the
  clauses beside it: `compiler/check_fn_tag_sig.vl` (`ftNoOneSig`, `ftValueCalls`,
  `ftParamOnlyCalled`, `ftCloCovers`, `ftSetOffRep`), `ftLamArgsAgree`, `ftCopyHeldSets`, the
  generic member's exception
  (`compiler/check_elab_cap.vl:fnKeyHeldNote`) and the slot-reach hold and its slot joins
  (`fnTagSlotReaches`, `fnTagSlotJoins`; place-sig's set-less slot rule included). Each is a co-producer of the class's
  storage beside `irFnrepDecide`; removed by FNREP R4-6, when the IR decision decides every held
  class and the check writes no mark (with R4-6's storage half).
- Gap: `compiler/emit_classify.vl:letListRowMint` mints a let's list-of-lists row when its cell is
  read, because a global re-typed after the rows are final (`letBindTy` differs from the node type
  `registerReachRows` read) misses the per-instance mint; removed by FNREP R4-6's decision
  after elaboration, where binding types are final before rows.
- Gap: a record whose field is a tag-open ref list is not interned by the per-instance mint
  (`compiler/tag_open_rows.vl:recTagOpenRefListField`), because
  `compiler/emit_shape_intern.vl:iisPushFieldElem` names the field's element row at the open type.
- A map of a map of a list of a hole function is refused at emit (`map store value type`): the
  open-slot rule walks no map past the first slot, and no value mint holds an open closure list.
- Gap: fn-tag's read rule (`compiler/check_elab_cap.vl:fnTagReadSetsOf`) gives a written
  parameter's join only to a direct read of the parameter, and place-sig counts it only for a
  record field: a copy, a join arm, `??` or a block result the read flows through is not counted,
  and a list slot keeps its own hold (an alias of the capture cell stored in a list is refused at
  emit). Removed by place-sig's place-version step, where the join is the place's set and flows
  through moves.
- Legacy: the check spells a tagged set in a container slot at its `i32` id or at the set's type
  (`compiler/check_elab_cap.vl:fnTagRepTyOf`, `fnTagStoredTyOf`): a record field is the id where
  the tag decision recorded the set as having no one closure signature (`fnTagNoOneSigNote`: its
  calls take two, or a type carrying it holds a declared type parameter), and keeps the set's type
  otherwise, including every set FNREP's decision tags (`fnSetDecidedTag`, which records nothing);
  a map value is the id where its type is open, and `F | null` is `i32 | null` for every tagged
  set. Removed by FNREP R4-6, when rows are keyed by the decided storage.
- Gap: a class with a list element place is not decided (FNREP R2c), so a generic member's value
  a generic body pushes at its open type is closed by mono over the one unit the member has, in
  every instance of the body. A call reaching it at a signature no unit of the member is built at
  is refused (`compiler/ir_fnrep.vl:convRefuse`). Removed by FNREP R2c, which decides the class and
  gives the member an entry at each call's key.
- Gap: a nested slot created in two or more units outside its frame's scope is refused at
  conversion (`compiler/ir_fnrep.vl:irFnrepConvNote`, `withinFrame`): each instance's copy of a
  hole lambda names the template's slot, not its own. Removed by INST I3, which names each
  instance's lambda slot at its creation.
- Gap: `ftValueCalls` follows a call through a place read off a hole parameter only along the
  derived-hole table's place reads and results (`HDW_PLACE_RESULT`), so a value join of a place and
  the parameter (`if c { xs[0] } else { h }`) is no call of the set; folds into FNREP R4-6, whose
  IR decision reads each instance's calls.
- Gap: a bare hole delivered at a closed function type is adapted only where its parameter is
  handed plainly (`ftValueCalls`: a lambda written at a call whose callee a `const` or a constant
  literal's field names, `ftCalleeFnOf`). A hand-off a record field's lambda receives by a route the
  adapter does not cover is refused at check (`ftOddHandedOf`, `ftUnfollowedArgNodes`,
  `ftLitLambdaCallNodes`): a `const`-bound maker (its closure created through a function-value
  cell), a hole parameter a by-name call handed the forwarder, a `let`-bound record, or a lambda a
  nested literal holds; running them folds into FNREP R4-6.
- Gap: a map whose values are a tagged set's ids, handed to an un-annotated parameter under a
  non-string key, is read whole (walked, `.length`) at the string-keyed map's storage where the
  read is the parameter itself, a loop variable over it, or a binding of that loop variable; the
  check refuses those reads (`fnTagDecide`, `ftParamPlaceNodes`). A keyed read, a binding, a
  return, a call argument, a join arm, a lambda's capture and a field or element read are lowered
  at the handed map and run. A list of such maps walked through the parameter types its loop
  variable at the shape its instance's element type names, where the list has no row
  (`compiler/emit_classify.vl:forInVarStructIdx`). Removed by FNREP R4-6, when the instance's
  parameter read is lowered at its handed key.
- Gap: the check's rule makes a set an extern where any one of its whole deliveries passes
  `ftCloCovers`, not only where every delivery does; it folds into one per-set decision over the
  gathered deliveries, removed with the check's rule by FNREP R4-6.
- Legacy: a list literal holding an alias of a captured, reassigned function binding takes one call
  signature in mono only where every read of the literal (itself or a `const` binding of it) is a
  one-variable for-in whose variable is only a callee dispatching by tag
  (`compiler/emit_mono.vl:monoListCallSig`, `monoLoopCallSig`, `monoListFnElemTy`): a reading of the
  syntax, so any other read (a `let` binding, an indexed call, a helper the element is handed to)
  is refused (`monoCellAliasListFail`). Removed when the signature is read from the instance's call
  facts (`compiler/elab_facts.vl`).
- The set interner has an asking mode (`compiler/check_elab_cap.vl:fnTagSetsAsking`, switched by
  `compiler/arrow_compose.vl` around a composition): a set interned in it is left out of
  `fnTagSetIds` and `fnTagSetHolding` until interned again, so their answer for one member list
  depends on what interned after it (a tagged one excepted, from `fnTagSetIds`). Removed when the composition asks through a lookup that interns
  nothing, or interns into a table of its own.
- Legacy: the check's copy-held clause (`compiler/check_fn_tag.vl:ftCopyHeldSets`) keeps a closure
  every set a capture cell of an un-annotated parameter holds (a `let` the parameter seeds, written
  from another function), whole cells only, unless a set's value calls or a parameter it is handed
  pass two signatures. Not covered: a cell a call forwards a value of no set (a hole parameter's)
  or a write stores one, and a copy re-pointed in its own body. Removed when FNREP decides a seeded
  holder's class per instance.
- Legacy: two co-producers of a hole parameter's calls stand beside `ftValueCalls` and see only a
  direct call: `compiler/check_fn_tag_sig.vl:ftCalledParamSigs` (read by `ftTwoSig`,
  `ftCopyHeldSets` and `handBackCalledWiderIx`) and `ftDecideByRule`'s `paramCalls`, which builds
  the closure-body meet (`oneBody`); and the called-parameter rule's escape guard
  (`ftParamOnlyCalled`) follows hand-offs over `meetAt`, not `ftValueCalls`' reach. Removed when
  each reads `ftValueCalls`' per-parameter calls and reads.
- Gap: a member typed at an enclosing generic's declared type parameter is no id (`ftIdOk`),
  because the instance re-check retypes it and its holders' reads without the
  set the rule decided at the template; ids for it are owed to INST, when the re-check carries
  decided sets.
- Gap: a slot whose type names no set and that holds a generic member keeps a narrower set reaching
  it as an id; its members are read at their tag only where a join is minted.
- Gap: a set a key holds and that any value call calls at two signatures stays an id (storage is
  per set, program-wide), and mono has no spelling for a type parameter bound at it; nor does the
  one producer see a parameter called at two signatures through a record field, or at an
  argument the template leaves open, or a set of two members; nor does the
  key-held note reach a call inside a body typed per copy (a hole function's, a generic's), a set
  entering through another call's result, or a UFCS receiver alone; removed when the decision is
  per class (FNREP R4-6).
- Gap: a function value handed at a written closed parameter whose signature holds a function (a
  higher-order or function-returning slot) joins the parameter's class, so the decision can
  re-type the parameter after `collectCloSigs` keyed its `$fnsig`, and the table thunk refuses;
  removed when the boundary converts a function-holding slot through its conversion entry.
- Gap: the check's rule does not see a hole parameter called at two signatures through an alias
  (`const v = a; v(3); v("w")`): `ftValueCalls` reads no set for it, as the handed type names none.
  `ftConstInLit` stands in for that alias only where an un-annotated `const` binds the lambda
  itself, not for an inline lambda, an alias of the binding, a lambda a call returns or a UFCS
  receiver; removed by FNREP R4-6, when mono reads the IR decision's class for the parameter.
- Gap: the tag rule's other call-site readers (`ftValueCalls`' handed types, `ftNoOneSig`, the
  list-literal typed-parameter test, `ftGenFnParamHand`, `handBackCalledWiderIx`) resolve only a
  named callee and pair `callArgs` by position, so a method call is invisible to them; removed by
  reading `cwCallArgsOf` and `cwCalleeDeclOf`. A named call no positional rewrite
  (`compiler/check_pins.vl:namedCallPositional`) could order is bound by name in `cwCallArgsOf`
  and declined by `cwArgParamKey`, so the write scan does not follow it.
- Gap: module cells other than function cells are still declared at the legacy kind
  (`globalCellKind`), which their builders' store rules (`cellDeclStores`, `cellHeapHolds`,
  `holderCellTakesNull`) and a global's narrowed read (`boxCore`'s `"union"` test) read too;
  moving those readers onto `cellDeclValtype` lets every non-constant cell take its decided
  storage. A read of a decided cell is not checked against the declaration: it trusts the rebuild
  rule, which builds every unit holding a place of a re-typed class again.
- Gap: the type-parameter flow fact (`tvFlowNote`) is a type-keyed co-producer beside place-sig's
  per-place sets, folded in when the join reads place-sig's classes (R3-3). It does not yet cover a
  type parameter that also annotates a non-bare parameter (`xs: F[]`): the holder readers
  `compiler/emit_elab.vl:elabSetArgBind` and `elabCallArgSetTy` key it at the holder argument's set
  only where every argument reaching it carries that set (`elabHolderSetCovers`), and otherwise
  hold it as a closure, whose holder conversion is refused, until R3-3, where the join reads
  place-sig's classes at every annotation position `bindGenWalk` reaches and `elabHolderSetCovers`
  and the holder binding in `elabSetArgBind` are deleted. A flow from another declaration's type
  parameter (a nested generic's own parameter written to the encloser's slot) is recorded too
  (`tvFlowFromAnother`): the encloser's parameter then binds no one call's set and is held as a
  closure, and a holder of it (`F[]`) keys it at no holder's set, so such a holder is refused
  until R3-3. It does not yet cover a declared function a nested non-generic writes (no type
  parameter's value reaches the check), a local alias of the parameter read after the write, or a
  value join built without `assignable` (an `if` value).
- Gap: a spread is a move into its literal (place-sig's Orientation), but the check holds no set
  under one, and mono's slot delivery (`compiler/emit_mono.vl:monoStoredSlotFnTy`) does not follow
  a value through a spread.
- A maker's lambda with a nullable result held in a container place (a record field or a list
  element) and called through it has no call key (`compiler/wasmEmit.vl:callRefPlainKey` keys no
  nullable result), so its call is refused; removed when `callRefPlainKey` keys a nullable result.
- Legacy: a member's result at a call through a set is re-checked
  (`compiler/arrow_compose.vl:acRsAt` reading `memberRetQuiet`) where `arrowMemberResultAt` gives
  none; removed by FNREP R4-4.
- The check-time key routine shares `elabCanon` with the elaboration and writes tables `elabRun`
  resets before it reads them (`elabSetRepSeen`, `ekDecl`, `elabStoredDefaultKeys`,
  `elabSetMintSets`); removed by FNREP R4-4, when the instance key carries no storage.
- A value created in one instance of its encloser and called in another is composed under the
  instance where it is called (`compiler/arrow_compose.vl:acEncFor`), and one called where no
  instance of its encloser is in hand reads the module scope's join; a write through a declared
  function's container result is not seen by the callee's container. Removed by FNREP R3-3, when a
  creation carries its instance and the composition reads place-sig's classes.
- The set-call rows (`elabCalleeTargets`) and the arms (`fnTagInstanceArms`) still read the
  binding's set, and the call-bind loop still demands instances beside the class: co-producers, removed by FNREP R4-4 and R4-6. The class
  union's own reading of which instances the elaboration keys alike (`acClassKey`, re-binding a
  one-function parameter to its one called signature before `elabKeyStrFor`) and its call
  signatures at raw argument types rather than the call's bind row are a second statement of the
  elaboration's key: removed when the decision is made before mono on check-time classes
  (R4-6/R3-3).
- Before the decision, a function value's storage at a keyed parameter is the check's, or the
  early class's (`irFnrepEarlyParamStore`) where the check's type carries no tagged set:
  `compiler/check_fn_tag.vl:fnTagDecide` writes it on the set the parameter's pinned type carries,
  and mono types the instance's parameter at that type (`compiler/emit_mono.vl:monoMakeInstanceParams`,
  `monoSynthPinRef`, and `monoPinRepTyOf` for an open pin). The decision writes a parameter's storage
  only for a class it decides, and rebuilds every unit that reads it, so a held class's parameter
  keeps the check's storage and its callers deliver it. Removed by FNREP R4-6, which decides before
  mono on the check-time classes: it deletes whole mono's pin storage half (`monoPinRepTyOf` and
  `monoMakeInstanceParams`' tagged arms), the check's leaf as `fnrepLeafIdAt`'s fallback
  (`fnTagLeafId`), mono's `fnTagTyIsTagged` reads, and the hold, whose position test is a second
  statement of the early decision's move relation (`compiler/fnrep_early.vl:fnrepDecideEarly`).
- The composition's per-instance join (`compiler/arrow_compose.vl:acHeldJoin`) is a co-producer of
  the member sets place-sig computes (`compiler/check_place_sig.vl:psBuild`): its instances are
  keyed by the elaboration's routine (`elabCanon`), place-sig's by INST's
  (`compiler/check_inst_keys.vl:ikKeyIn`), and a value handed to a callee that writes into it is
  not followed back. Removed by FNREP R3-3, when the composition reads place-sig's classes.
- R4-5 is split by when a reader runs: R4-5a moves every reader after the decision onto the decided
  tables (the id leaf, the decided type's set rep `fnrepTyIsId`, `fnrepCallStorage`) and fixes a set's storage at its mint;
  the tag halves read before the decision and `fnTagHeldRepOf` are removed by R4-6.
- Designed: an agreeing class whose tables would change a reader's answer is held unwritten
  (`held-agrees-moved`). Its storage already agrees with the decision and it builds nothing, so
  the hold moves no storage; the reader's legacy rung (`letBindTy`'s annotation and alias rungs,
  the held rep stamp, `vtKindOfParam`, the check's leaf) answered for code built before the
  decision, which the class does not rebuild.
- A class with a container a parameter or result carries, whose signature places are not each a
  result or a tabled parameter, is held (`held-record-sig`, `compiler/ir_fnrep.vl:irFnrepRetype`):
  the container is typed by its signature, which the record re-type does not move. Removed by
  FNREP R4-6, when such a container takes the decided storage at its slot.
- A map local's storage has one rule and two starting types: the IR's local
  (`compiler/ir_build.vl:localStorage`) applies `localMapHeldTy` to its own `ty0`, and legacy's cell
  (`compiler/emit_classify.vl:letBindTy`'s map rung, through `letMapHeldTyFn` and `letMapHeldTy`)
  to `scopeTyAt`, behind FNREP's decided type. Removed when legacy's cell layout reads the IR's
  local storage.
- A class with no re-typed container, or one in a keyed unit, whose members' set has a type is held
  (`held-shared-set`), as is one whose set a place in no decided class carries: instances of a unit handed two such classes are keyed by the storage of the
  type (`if-join-hole-fns-concrete-arg` dispatches over the first class's members when decided),
  and the builder's closure-to-id cross (`compiler/ir_build.vl:tagCrossTakes`, through `tagCloTy`)
  finds the members on a tagged type, not the class the decision decided at the node. A call through
  an alias of a declared function (`const g = less; g(a, b)`) is such a class and makes an indirect
  call. Removed by FNREP R4-4 and R4-5a, when the key carries no storage and the cross reads the
  decided class. R4-4 follows R4-6: a key by signature alone shares one instance among calls
  handing disjoint sets, so their join must be a class the check decides, every argument handed to
  one instance's parameter in one class. A binding at the union of the handed sets
  (`compiler/emit_elab.vl:elabKeySetsJoin`) is a set no decision decided, refused where its
  members' results differ (regress.vl −5, corpus oracle −59). Over `tests/cases` (`scripts/fnrep-shadow.vl --holds`, 2026-12-16) the hold keeps
  2640 classes: 2484 with no re-typed container and 123 in a keyed container, both held because an
  instance is keyed by its set's storage, and 33 whose set a place of no decided class carries,
  in 11 of 12 programs a class no creation reaches (generic and hole-function values, a flow
  across an instance the walk does not follow).
- The tag decision's two-result rule re-derives each conversion row's instance result
  (`compiler/check_fn_tag.vl:ftConvAsIs`, a member re-instanced at the row's parameters) beside the
  conversion entry's own instancing in mono; the two must agree, and a row that cannot be judged
  stops counting. Removed when both read one instance result per row.
- The tag decision reads `ADOPT_CALL` through its own index (`compiler/check_fn_tag_sig.vl:ftDeliveriesNew`)
  beside the instance side's (`compiler/inst_adopt.vl:instAdoptCallAt`), which also follows a
  rewrite's copy to its source and drops a term whose destination is open; the two disagree there.
  Removed when both read one lookup beside the producer.
- The check's tag decision writes a set's storage after its mint
  (`compiler/check_elab_cap.vl:fnTagMark`), and the guard sees only the rep layer's reads
  (`rtGo`, `repIdGo`), not the other storage readers (the field codes, the shape rows, the seal
  key, `compiler/fn_param_key.vl`); removed by FNREP R4-6 with `fnTagged`.
- Gap: a container slot whose decision-build reach holds an unknown supplier (an import, an
  unresolved method, a spread copy) keeps the rest of the rule's decision; one read reaching two
  slots stored at different sets is left to the check's joins; and a call through a value read out
  of a slot builds its arms with the decision only where its callee is that slot read and every
  slot it reads is stored at one set (`placeSigDecisionCallSets`): one reading a join of literals
  at two sets, a slot stored at no set, a callee typed open at the call, or a callee that is a
  binding or loop variable fed from a slot rather than the slot read itself refuses at emit. Nor
  does the rule's per-set signature test (`ftCalledAtTwoSigs`, `ftUsedOffSig`, `ftNoOneClo`) see
  those calls. They close when the decision joins a read's slots into one set and builds a value
  call's arms at it.
- Legacy: storage is a fact of the type (`compiler/check_fn_tag_facts.vl:fnTagTyIsTagged`), read also by the substitution reader's delivery fact (`compiler/inst_delivered.vl:instDeliveredAt`, through `tyClosedGivenTags`) and by its template answer (`compiler/emit_elab.vl:elabTplTyAtIn`), which answers a type its holes leave open only where every open part is a tagged set's value. Further readers re-read off the type what the decided class states. After the decision, the walk that feeds it reads the type the IR built before it: `compiler/ir_fnrep.vl:directCall` and its loop twin (`mapFilterMoves`), `memberUnitAtTyIn` and `instOf`; removed by FNREP R4-5a once a set's storage is fixed at its mint, so the type states the decided class. Before it, in mono: `compiler/emit_mono.vl:monoElemTagged`, `monoCoerceListCbArg` and `monoPinLamAtTysKey`, and in elab the per-instance slot rebuild (`compiler/emit_elab.vl:eplRebuildGo`), which keeps a tagged set whose members write their parameters' types as it stands (`compiler/check_elab_cap.vl:fnTagTyIsDeclaredSigs`) and rebuilds a tagged set of hole functions per instance; removed by FNREP R4-6.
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
  `compiler/ir_fnrep.vl:irFnrepRetypedRecord`, a second statement of the decided storage; removed
  once they read the decided entry.
- Legacy: frameless readers of the rep stamp (`compiler/check_core_state.vl:nodeRepTyIxOf`,
  `nodeStampTy`) read the type a re-typed container was built at before the decision, since the
  decision writes only the decided-node table; removed by built-ty, which deletes the stamp family.
- A class held before its rep is chosen (`held-inst`, `held-declined`) has no decided rep: it
  keeps today's conversion entries only where it has a list element place, and it marks no
  container held, so a sibling slot class may still re-type the container. Owed: such a class is
  held for every reader, its storage, entries and containers' types alike.
- A class with any place in a map value or captured cell is held. A list element place is a
  container slot like a record's field; one with no list node to re-type (a rep-keyed place) is
  held. A class with a record under a list element, or with a literal nested in a literal no
  binding of the class names, is held (`held-record-nested`): such a container builds at the type
  recorded before the decision. A fresh literal among them is built at its delivery's row
  (`compiler/ir_build.vl:freshRouteOf`), at any depth; a value `if` whose leaves are function
  values the builder instances at the destination's signature, or already holds there, is built at
  a closure destination (`recIfJoinTy`), and a fused map read's default at another rep is delivered
  at the read's (`inlineDefault` through `deliver`); a bound container or a call's result the
  decision tables is not, and is refused, until the decision stores such a container at its join's
  row. A class with a
  slot in a container a declared function's call returns (not a builtin list or map method's, whose
  result shares its source's class, nor a value call's, which `held-result` decides), where the
  decision does not table that result, is held (`held-call-result`): the container is built at the type the call's instance recorded before the
  decision. Removed when the decision stores such a container at its join's row. The re-type moves a list's function leaves only, so a class whose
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
- Legacy: a reader that types a keyed node through `nodeTyIxOf` or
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
  box; a union admitting `null` has no twin row holding its moved record. Removed when
  the re-type maps through a union's function arm and container rows are minted at the decided
  type. A twin union is one per origin union (`compiler/emit_collect.vl:twinUnionAt`, keyed apart
  by `compiler/emit_union_tykey_text.vl:utkOriginSuffix`), so a twin variant carries exactly its
  origin's tag; a twin record heap two origins share is a split heap, boxed per value
  (`compiler/wasmEmit.vl:armSelfBoxed`), never self-boxed.
- A unit not built from its header that the rebuild declines after the decision is emitted by legacy at its nodes' storage, while
  its locals layout and its function type read the decided tables (`fnOwnLetKind`,
  `fnOwnParamKind`); nothing refuses that pairing yet.
- Outside inferred closure results, legacy's named result columns can disagree with the
  kept unit's result valtype. The ABI and TypeScript kinds, `repOfFnSlot`, `retResultVKind`
  and `cloRetValKind` can still read `fRetKind` unchecked against `unitResultDecl`. A
  value-eligible unit's table thunk converts its result to its `$fnsig`'s only where the decision
  stored it elsewhere (`thunkConvTy`), not where the IR rep and the key merely render apart.
  Removed when each reads the kept unit's result at the valtype its body returns.
- A kept unit's parameter is checked against legacy's kind and slot only where legacy names a
  valtype. Where it names none (a table kind with no row), a function value's signature
  (`compiler/emit_fn_ret_kinds.vl:cloParamTok`), legacy's argument fit
  (`compiler/wasmEmit.vl:directCallInstanceArgMisfit`, through `vtKindOfParam`), a bundle pick
  (`compiler/wasmEmit.vl:bundlePickOf`, through `paramStructIdxOf`) and the ABI and declaration
  kinds (`compiler/emit_abi_kind.vl`, `compiler/emit_dts.vl`, through `fnOwnParamKind`) are unchecked
  against `unitParamDeclValtype`. A kept parameter whose rep declares no valtype is declared at
  legacy's kind and slot. Removed when each reads the kept unit's parameters.
- A class holding a unit's result is held (`held-result`) where a value of that unit is called
  through a class that does not dispatch by tag and neither conversion of a closure-called result
  is built (`compiler/ir_fnrep.vl:valueResultsAgree`, `entryConverts`): the unit carries the env,
  so its body is its table entry and no thunk converts; a member of the class captures, so only
  its frame can make its closure from its id; or the call's value is not let by the builder (a
  `.map` or `.filter` loop stores its callback's result as it stands, and a call or move the walk
  did not record may reach the class, `unseenCallClasses`). A class is judged first against the
  classes decided before it, so one whose calls go through a Tag class decided later is held.
  Removed by FNREP R4-1b (rest): an entry that carries the frame its members capture in
  ([`entry-env`](../proposals/entry-env.md)), and the loop's conversion. Entry-env's step 1 is
  parked on branch `claude/r4b-entry-env` until R4-6: alone it fails three corpus cases (a unit
  with an env returning a member that carries an env, whose closure only that frame makes), and
  holding those classes leaves it no run gained. Next: re-take it once R4-6 makes FNREP the
  storage's producer, holding only a member whose env provenance is not the entry's.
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
  members, and the conversion entries they call through, are taken from
  `compiler/ir_build.vl:thunkConvertedMembers` on the route and pick its crossing takes
  (`tagCloRoute`, `tagCloMemberPick`), not from the marks its lowering makes (`thunkMembersTaken`). A conversion thunk
  (member-at-signature) is covered only because its target is a closure thunk's target, or held
  when it carries the env. A member with no instance at the closure's signature
  (`tagCloMemberFe` -1) fails the compile loudly at the conversion. Removed when thunks are
  collected after their bodies.
- A converting closure thunk's lowering is built once before the tail rows are written
  (`compiler/ir_build.vl:irThunkDemands`), so a tail helper it demands is declared and written
  with them. Conversion thunks, and closure thunks the second collect adds, are not pre-built; a
  tail helper either demands is declared with no body. Removed when tail helpers are written last
  in index space, until no demand is left.
- A set id's conversion to a closure serves each member it takes capturing nothing, through a
  conversion entry (`tcConv`) or not, as a creation at the conversion's node
  (`compiler/ir_fnrep.vl:tagCloCreations`), and a class only crossings make is served as one with
  creations. A capturing member (an env, `fnEnvIdxOf`) is a plain closure in a Bundle class, so a
  call at another key traps (clause 1), and `convRefuse` and the miss check do not judge crossings.
  Removed when the crossing is recorded as a creation of its frame.
- A crossing site that classes of two layouts, or two instances of one generic body, reach keeps no
  bundle, and a class that needs an entry there is not served at all; one that needs none there
  stays served, and its site holds the first instance's closure. Where the decision gives a
  crossing no bundle (a split site, an unserved class), the builder's own entry
  (`compiler/ir_build.vl:tagCloMemberPick`, `tcConv`) is stored instead. Removed when a crossing
  site's bundle is keyed by its holding unit.
- A conversion entry a bundle stores is admitted only where each value it converts, between the
  target unit's kept rep (`compiler/fnrep_state.vl:unitParamRepOf`, `unitResultRepOf`) and the
  key's, carries no map or set (`compiler/ir_fnrep.vl:entryRepsHold`); its thunk calls the unit at
  those kept reps, and a target with no kept rep at its frame's. A thunk's own storage lowers a map at its type's struct, not at its place's
  keyed one; a value at the same rep is returned as the call leaves it. A key refused there keeps
  no entry, and its call traps. An entry `tagCloMemberConv` mints for a crossing is not judged.
  Removed when map and set reps are lowered per keyed place in the IR.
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

- [`r4-6`](r4-6.md): the plan for deciding storage before mono (R4-6), from the early census.
- [`r4-7`](r4-7.md): the plan for delivering a function value at its place's decided storage, read after the decision (R4-7).
- [`r4-4`](r4-4.md): the plan for keying an instance by signature, with storage in the class (R4-4).

Planned level-2 topics (pages arrive when the matching docs/internals pages move here):
- place-classes: from `docs/internals/fnrep-design-2026-11-30.md`, `docs/internals/fnrep-r1-plan-2026-11-30.md`, `docs/internals/fn-value-flow-design.md`, `docs/internals/fn-value-instance-set-design.md`
- reps-and-calls (the closure struct, `call_indirect`, Tag dispatch): from `docs/internals/fnrep-design-2026-11-30.md`, `docs/internals/selfhost-lambdas-design.md`, `docs/internals/drain-order-design.md`
- bundles: from `docs/internals/bundle-record-value-2026-11.md`, `docs/internals/bundle-map-union-2026-11.md`, `docs/internals/maker-bundle-record-2026-11.md`
