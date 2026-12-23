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
2. **Unify & Reach.** `compiler/place_class.vl:pcJoin` symmetrically unifies storage layout across
   moves, aliases, and equalities; equality (`RIdentityEq`) defers storage-only
   `pcJoin` (`applyEqJoins`) until after reachability closes so comparing values or containers
   never emits value-flow or `PC_KID` edges. Value reachability is **directional** (`dirReach` /
   `dirReachTc` over `eFrom -> eTo`): `closeOverMembers`, `flipArmsOf`, `irFnrepConvNote`, and
   `convRefuse` pair calls and bundle entries only with forward-reaching creations/conversions.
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
   refuses a Tag when the walk met none. A box plan taken from a box's rep
   (`compiler/ir_build.vl:boxPlanInRep`) answers that box's `i32`, whichever type named the rep. Its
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
   signature (the closure struct is signature-free), or a direct call where [`clo-copy`](../clo-copy.md)
   traces the closure to the place that made it, Bundle the entry at the call's key, which the
   decision records per call: a Closure class called at several signatures stores one entry per
   key in `$closure_k` (member-at-signature).
   A member's instance at each call key of its class is demanded once, from the class's composed
   calls, before the elaboration round that reads it; no instance is demanded from a binding's set
   or an argument's spelling. The check-time composition unites the parameter places whose
   elaboration keys (`elabKeyStrFor`) agree once a parameter bound to one function called at one
   signature is re-bound to that closed signature (`acClassKey`, the composition's rule), and the places a caller hands its own parameter on whole into, and demands each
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
instances, which are called at different signatures. A class with no re-typed container (unless it
carries a prebuild-only `RCloTag`), or with a keyed container, whose members' set has a type is held
(`held-shared-set`, a gap below); a class that took a decided set is undone where a class of the
same members is held, so the two never carry one member list at two storages. A place of another
decided class that carries the members' set needs no hold: the class takes a set minted for it,
and the set that place carries keeps its storage. A place in no decided class that carries it is a
flow the walk did not follow, and holds the class (`compiler/ir_fnrep.vl:setCarriedUndecided`).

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
(`compiler/ir_build.vl:buildConvThunk`, member-at-signature).

Functions stored in one place need not return one type: a call through the place dispatches on the
member, and its result is the join of theirs; requiring one result type would be a guard for a
missing lowering, not a language rule. Two closures share a functype exactly when their rendered
signatures are byte-identical, and that is decided where the bytes exist: the type section renders
each signature-pool entry once and points a later identical entry at the first, since heap indices
are not assigned when signatures are interned. Units with one env layout take one env struct type
(`compiler/env_share.vl:envTypeFor`, by `envShareKey`): types
in one rec group are nominal, so a creation's env must be the type its unit's body casts to. A slot token's kind letter is a coercion contract
read at the call, so two kinds that share a heap type still keep distinct tokens.

## The functions a place may hold, at the check

`compiler/check_place_sig.vl` closes, over every module's moves, the set of functions each place may
hold: a call, a read and a write across a module line are moves as they are inside one.

An export keeps the type its own module gives it ([modules.md M7.1](../../spec/modules.md#m7-1)). So
each container carries whose it is to every place it reaches (`psFromAt`). A module keeps a container
it reads from its own top-level binding, one of its own it reads from a binding a closure captures,
and every container read out of a kept one. A kept container is an import where another module reads
the binding or receives the container from a call of the keeping module's function, and is the
module's own again where it comes back. A write through an import (`psImportMisfits`) is judged
against every slot it may reach together. It adds a function of a closed type one of them holds, or
one of an open type the checker accepts at that type, and is refused for any other. Where none of
them holds a function of a closed type, only a function they already hold fits. Every other write
joins the slot's set, whichever module's function makes it.

What a function takes is open only to a caller the program cannot see. That caller is the host, and
`compiler/check_exp_obs.vl:declHostExported` is the one answer to what it may call: a function the
entry module exports or re-exports. An `export` in any other module offers a function to the program.
An exported binding is open in every module.

## Interface

- **Producers** (write the fact):
  - `compiler/ir_fnrep.vl:irFnrepDecide`: the class decision, over the walk's union-find.
  - `compiler/check_elab_cap.vl:elabFnValNote`: each declaration a standing pass reads as a
    function value, the source `compiler/emit_collect.vl:collectCloSigs` reads for a declared
    function's own `$fnsig`.
  - `compiler/fnrep_state.vl:fnrepResultSet`, `fnrepParamSet`, `fnrepLocalSet` and `fnrepLeafSet`:
    the decided storage of a function's result, a parameter, each re-typed node, and the id leaf of
    each creation.
  - `compiler/ir_fnrep.vl:irFnrepConvNote`: the conversions a decided class needs, crossed at
    `compiler/ir_build.vl:irConvert`.
  - `compiler/ir_fnrep.vl:irFnrepRebuildUnits`: the units built again after the decision.
  - `compiler/arrow_compose.vl:arrowComposeBuild`: the composed facts of each instance, at the check.
    An instance is keyed by its bindings' structure and the function set at each place (`acTyKey`),
    never by the row that minted a type, so a recursion that mints its types again is one instance.
  - `compiler/tag_open_rows.vl:tagOpenInstRowsMint`: the tag rows of open instances.
  - `compiler/emit_classify.vl:capWalk`: a lifted function's captures, the declarations its body
    reads, directly or through a nested function it names, that neither it nor the module makes.
    A capture's kind, row, loop and owning frame are read from that declaration (`capRefOf`). The
    env field of a read is found by name (`captureSlotOf`), since `shadowRespell` gives a
    captured `let` or loop variable a name of its own.
  - `compiler/ir_lift_scan.vl:cloUnboxPick`: the captured `let`s that stay plain locals: those
    where every function capturing one is lifted, and no function around it is instanced or emptied.
  - `compiler/check_exp_obs.vl:declHostExported`: whether the host may call a function.
  - `compiler/check_place_sig.vl:psFromAt`: whose a container is at a place, which `psReach` reads.
- **Readers** (consume it):
  - `compiler/check_place_sig.vl:psWalkFn`, `compiler/check_demands.vl:wsCandidateAt`,
    `compiler/check_exp_obs.vl:expObsBegin`, `compiler/check_pins.vl:expUncalledExports`,
    `compiler/check_assignable.vl:fvaRelayDeadReads`, `compiler/value_reach.vl:vrReadsInert` and
    `compiler/emit_elab.vl:elabRetRecordShape`: whether a caller they cannot see may run a function.
  - `compiler/ir_lower.vl:unitParamDeclValtype` and `unitResultDecl`: a kept unit's function type.
  - `compiler/fnrep_state.vl:fnrepResultTyOf`, `fnrepParamTyOf` and `fnrepLocalTyOf`: the IR
    builder's result, parameter and node types.
  - `compiler/emit_capture_frames.vl:scopeTyAt`: the one node-type reader the IR builder takes.
  - `compiler/fnrep_decided.vl:fnrepTyIsId`, `fnrepStoredTyAt` and `fnrepLeafIdAt`: whether a type
    is stored as a member id, a node's decided type, and the id a creation is built as.
  - `compiler/ir_fnrep.vl:irFnrepCallPlans`: the one producer of call plans.
  - `compiler/tag_set_at.vl:tagSetAt` and `tagCallArms`: the set a call dispatches through and the
    member each arm calls.
  - `compiler/ir_fnrep.vl:irFnrepPlaceStorage`: a place's storage answer.

## Entry points

- `compiler/place_class.vl:pcJoin`: the union-find this analysis and the check-time classes share.
- `compiler/emit_sections.vl:buildCodePayload`: the order: every prebuild, the decision, then the
  global section's entries; `emitGlobalSection` has minted the cells' rows before it.
- `compiler/ir_build.vl:irFnrepDecideOnce`: runs the decision once over the prebuild, then drops
  the start bodies it touched so they build again.
- `compiler/ir_fnrep.vl:irFnrepUnit`: records one unit's places, moves and creations.
- `compiler/ir_fnrep.vl:irFnrepDecide`: unifies places into classes and decides each class's rep;
  `irFnrepRetype` groups closed function-signature places by interned structural+branded type id
  (`compiler/emit_ty_seal.vl:tyCanonBranded`), never user-facing type spellings.

## How it is checked

- During prebuild (`!irPrebuildDone`), `compiler/ir_build.vl:tagCrossTakes` admits a speculative
  empty-member `RCloTag` so `irFnrepUnit` sees closure-to-tag moves over complete IR;
  `compiler/ir_fnrep.vl` records those units (`prebuildCloTagUnits`) and forces them into rebuild
  once `irFnrepDecideOnce` disables it, with held switched headers declining cleanly via
  `compiler/ir_build.vl:irRebuildDecline`.
- `compiler/ir_verify.vl:irVerifyFlips` and `irVerifyCallPlans` (verifier rule 11): each dispatch
  over a decided Tag/Direct class tests every member but its final arm's, and each arm calls that
  member's unit at the call's signature, or is a trap stub (`RDeadNever`) where the decision
  recorded one (`IR_STUB_UNIT`). Every `RCallRef` and `RMapFilter` with a sealed `CallPlan` is
  verified (in `irVerify` and before lowering untouched prebuilt units in `claimKept`): a closure
  call never carries `PLAN_TAG`, a `PLAN_BUNDLE` names a valid key index, `$closure_k` type, and
  matching `$fnsig`, and `PLAN_CLOSURE` carries a valid `$fnsig`.
- After the rebuild, every call site's expected type must equal its callee's, or the build fails
  as an internal compiler error. `tests/vl/fnrep_flip_verify.test.vl` injects faults that rule 11,
  call-plan sealing, and this assert must refuse.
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
- `scripts/late-demands.vl` ratchets late tag rows; and `scripts/arch-ratchets.vl` holds the
  frozen files' function counts so they may only shrink.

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
A function whose type differs between a program split into modules and the same program in one file.

## Status

Partial. The IR decision runs over whole-program IR, and the check-time tag decision
(`compiler/check_fn_tag.vl:fnTagDecide`) decides storage for every held class before it, so
a held class has two producers. The open defects are the known cases that name this mechanism:
`grep -rl "^// Mechanism: fnrep$" tests/cases/known`.

`compiler/value_reach.vl:monoNameIsExported` answers which functions the host may call by name (`vrHostCalls`
adds a file checked alone), and
`compiler/check_typaram_bare.vl:tpbNoteCand` reads the `export` keyword of every module,
beside `declHostExported`, until the emitter's passes keep each declaration. An importer's
assignment to an exported `let` is not judged against the type its module gives it.
A module that hands its own container to a callback, or returns one from the function that both
makes and stores it, lets its importers write any function into it. An importer may
write no other function where every slot the write may reach is empty or holds only open functions,
though the program runs in one file. Where a slot holds an open function beside a closed one, an importer's
un-annotated function of another result is admitted, and the build fails in the exporting module.
A function an importer's write adds joins the slot's set but is no move the pins walk back over, so a
record an importer builds and hands to a function that stores it may be refused, though the program
runs in one file.

Two written parameters of one name in one frame share an env field and a box, because
`captureSlotOf` and the box plan ask by name. A parameter keeps its spelling, so
one that shares a name with a nested function, its own included, is confused with it too. Asking by
declaration removes both, and the need for `shadowRespell`.

## R4 invariants
- **Single post-build decision:** every function-typed parameter, local, result, and container slot has one storage class decided by `compiler/ir_fnrep.vl` over the prebuilt IR, with touched units rebuilt once at their decided storage.
- **Delivery reads the decision:** every delivery of a function value reads source and destination rep and signature from the IR decision, converting by those two classes' reps and delivered types alone.
- **Storage-free instance keys (R4-4):** an instance key binds a function value by the type its call solves (closed arrow or reachable declarations), never by its storage; storage belongs to the parameter's class.
