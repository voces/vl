# Check-time function place classes (`place-sig`)

[Architecture](../README.md) › [Proposals](README.md) › `place-sig`

**Status:** partial: the producer runs at every check that has a call through a set or holds any
function set, before the set decision; the check's set-call rows, the type of a call's callee and of the containers that
read reaches (the `judge` phase's pins), and the set-call argument and cross-module write judges
read it, and the elaboration's set source for a plain binding's read reads the class the decision
build gives it. The slot and `let` judges, effects and emit do not. The judges, set-call rows,
decision and audit use the same `psBuild` rules for open calls.

**Invariant.** Every function-holding place, a place being per instance (per call signature for a
hole or generic parameter, never per template), has one member set, `setOf`, decided at check once
every move in the module is recorded: the members that flow into it along moves, never what only
flows out of it. A container, one per allocation site and instance, has one set per slot (element,
field, map value), and a read through a place takes the union over the containers that reach it,
so every alias of one container writes one set.

## Prevents by construction

A judge refusing, or a call typed by, a member that never reaches the read.

A held function's result type, write effect or freshness known at one holder kind and unknown at
another. A call's result type is part of the program's static meaning, so the set is decided at
check: deferring it to emit would let the check accept a consumer it has not typed, and a set of
every fitting function would let an unrelated declaration change a call's type. There is one
producer, because a type-fitting set beside it for effects would be a second producer of one fact.

## Interface

- **Shared module** (`compiler/place_class.vl`): place interning, shared with
  [`fnrep`](../fnrep/README.md). Its state is a value
  (`PlaceClasses`), so the check and emit instances coexist; place-sig uses only `pcNew`,
  `pcNewPlace` and `pcKeyed`/`pcKeySet`, with its own key tags. The union-find
  (`compiler/place_class.vl:pcJoin`, `pcFind`) is FNREP's, which needs classes, not sets.
- **Producer.** The judges and `placeSigSetCallRows`, including `placeSigDecisionReach`,
  run `compiler/check_place_sig.vl:psBuild()` before the set decision.
  The audit (`placeSigAfterCheck`) runs it again as the
  check's last step, on inputs the rest of the check has since added to. It reads no set-call
  row, its own output. A walker over the checked program adds bindings, parameters, results and holder paths as
  places; every move as an edge (the rule is Orientation, below); declarations and lambdas as
  members. A place's instance is the key
  `compiler/check_inst_keys.vl:ikKeyIn` closes its call to, read inside the walking instance or
  an instance enclosing it when the call's row is relative to a frame that instance walks, where
  substitution closes the row under the walking instance's binding composed with each parent's
  (`psChain`; the `$VL_INST_KEYS` shadow still reads each enclosing instance alone). A nested declaration's instance is per instance
  of its enclosing frame, so a capture reads the frame that declares it; that refines INST's key
  by the enclosing instance, and a reader keyed by INST joins a nested declaration's sets over its
  parents. A move between modules is cut: an
  imported or exported binding, an exported function's parameter, and what an imported function is
  handed and returns are opaque (its body is not walked), and so is what an opaque class holds.
  A value no move gives a place is opaque, never empty. A
  method call, `.` or `?.`, takes its callee from the checker's member order on the receiver's
  type as the walking instance's binding closes it (`compiler/check_demands.vl:memberRungAt`),
  whose `self`-function rung takes the candidate that instance picked
  (`compiler/ast.vl:ovInstPickDeclAt`), else the site's (a site with no per-instance pick has one
  candidate in scope, which the checker has shown admits every instance type; a `self`-function
  found only in the receiver type's home module is not picked per instance and reads as
  `method-unresolved`, opaque); the rung the checker banked at the call
  (`compiler/ast.vl:memberCallRungOf`) is read only where no binding changes the receiver. A
  built-in's signature is read on the same instance type. A built-in moves values by its declared
  signature (`builtinSigOf`), and an argument or result that is not its element is opaque; a
  `map` or `filter` callback takes one element. A spread delivers its
  argument's elements; a rest argument reaches the walk packed as a list literal. No reader falls back to a type-fitting set.
- **Orientation** (inclusion-based, field-sensitive, after Andersen): every move (initialiser,
  assignment, argument, return, field, element and map-value store, `for` binding, a valued `if`,
  `match`, `??` or `||` arm, a block or loop value, a default, a spread, a built-in's copied
  element) is an edge from its source to its destination, and `setOf(p)` is every function whose
  place reaches `p` along edges. A container (a literal, or a container a built-in makes) is a
  member as a function is, one per instance its node is walked in, and owns a place per slot: a
  read of a slot moves each slot of every container reaching the read's receiver into the read, and
  a write moves into each, so two aliases of one container write one slot, and a binding re-pointed
  from one container to another reads only the slots of the containers that reach it. A call
  through a value is resolved the same way: each function reaching the callee moves the arguments
  into its parameters and its result into the call's value, so a result or parameter holds only
  what flows into it. A value handed to a callee the walk does not see escapes: each container it
  holds may be written anything, and each function it holds may run with any arguments and its
  result escapes; so does a value written into a container an unknown supplier provides, and what
  an exported function returns. A capture
  is the captured binding's own place, not a move. The edges live in the check analysis;
  `compiler/place_class.vl` only interns places here, and stays a symmetric union-find for FNREP's
  storage, which needs classes, not sets.
- **Audit:** `$VL_PLACE_SIG=1` prints `setOf` against today's per-binding sets at every call
  through a value, beside a control that walks every function at one instance. The control
  separates an instance split from a missed move only where today's answer is known. A move both
  walks miss shows as an empty set (counted apart, and apart again inside an uncalled function), or,
  where its class has another member and today's answer is open, not at all; and a call the callee
  producer reads as a direct call is not audited. Each opaque call is counted by the reason its
  class is opaque, and a reason that is a spelling the walk reads no move for is counted apart.
- **Open calls.** An in-module call moves arguments to parameters and the result back to the
  caller even when no closed instance key exists. At final wiring, `psPendRetry` separates
  direct open walks by the argument origins in `psOpenOrigins`. Each argument contributes
  the sorted set of its function and container source sites, including the unknown supplier.
  This keeps two maps passed to a helper from sharing a result solely because both calls
  stayed open. The partition is finite, even under recursion, because it contains no caller
  chain. Different instances of the same allocation site can still share a partition.
  New members continue along the wired edges. The partition supplies no INST key.
  An escaped function takes opaque parameters and its result escapes.
  When a built-in's receiver remains a type variable, `psBuiltinCall` conservatively
  moves its arguments into the receiver's elements and reads the result from them.
  A plain binding fed by an instance's
  result holds the union over that instance's callers, so its class can be wider than the set the
  elaboration's key for that call holds; the elaboration states such a class only where its set is
  tagged.
- **Class keys** (`placeSigClassKeys`, from the build before the set decision): each function
  member a call through a value resolves, at the instance that call's row closes it to in the
  caller's instance (step 3), with the caller's composed binding and the call's argument types
  read there (the reader takes the result from the call it joins). A caller instance, signature or
  member instance left open is marked open, an opaque supplier is a member row of its own, open,
  and a built-in's callback has none. A reader joins a row by call node and caller binding, over a
  nested caller's parents, and refuses a class with no row, with any open row, or with two rows
  for one member at one call; it never falls back to a type read later. Module-private until its
  reader, [`bundle-at-creation`](bundle-at-creation.md) step 2, exports it.
- **Readers:** the tag decision, per container slot (`fnTagSlotReaches`) and its slot joins
  (`placeSigDecisionReach` → `psDecisionJoins` → `fnTagSlotJoins`); the
  check's set-call rows (`placeSigSetCallRows`); the type of a call's callee and
  of each container whose slot reaches it, the elaboration's callee rungs where an aliased write
  reaches that container, the set-call argument judge and the cross-module write judge
  (`placeSigJudgeSets`, step 4); the elaboration's set source for a read of a binding walked at the
  plain instance (`placeSigDecisionReach` → `psBindSetNote` → `fnTagBindSetOf`); to come: the result of a lambda written after a call it may run
  at, typed each pass,
  the slot, set, choice and `let` judges, write effects (`compiler/check_write_effects.vl:fnWriteEffects`),
  and the sharing check's freshness question, all through `setOf`.
- **Order independence:** walk and closure alternate until no closure queues a walk; each closure
  only adds, and a deferred open walk is queued only when a round queues none, so the set of walks
  and the sets they give are the same in every order; a call no function reaches is answered
  opaque on the drained state until nothing grows. A control permutes declaration order and must give the same verdicts.
- **Cost:** inclusion-based closure is cubic in the places in the worst case (Andersen); per module
  and per check it runs once, over function-holding places and container slots. Unifying storage
  or call ports instead (Das, "Unification-based pointer analysis with directional assignments",
  PLDI 2000) is near-linear, but conflates two containers that flow into one place, and VL
  closures pass functions through function results and parameters, where a unified port holds a
  member only another member's call returns.

## How it would be built

1. Built: the check walker, its member tables, `setOf`, the boundary cut and the order control.
   Left for steps 3 and 4, each costing precision only (the audit counts them as opaque by
   spelling, and each is explained before a reader switches):
   - a built-in's argument or result that is not the receiver's element (up to `| null`) or a
     list of it is opaque, and a built-in with no stated signature also makes the receiver's
     elements opaque (`builtin-unsigned`); so is what a bare built-in is handed or returns
     (`builtin-bare`);
   - a call through a value whose class holds no function returns an opaque value
     (`value-call-empty`);
   - a method call neither the banked rung nor the member order resolves (for example a
     type-parameter receiver) makes every method of that name take opaque parameters (`method-unresolved`);
   - a generic function reached as a value is walked at the instance each call through it
     closes it to (step 3); a call whose key stays open runs it at its open instance (per
     creating instance for a nested one).
2. Built: the oriented moves, containers as members with their slots, and the closure above; it
   switches no reader. **Acceptance,** on the audit: at every audited call `setOf` is a subset of
   what a symmetric join of the moves holds, the opaque supplier counted as a member, and a call
   the join leaves opaque stays opaque unless no route by which unknown code reaches it survives; `wider` is zero, except a call each of whose extra
   members is written through what may alias one container (the set is flow-insensitive, so a
   field re-pointed after a write through it is still such an alias); `narrower` and `differ` do
   not rise, except an instance split the control shows; and no program changes outcome, since no
   reader switches. `tests/vl/place_sig.test.vl` pins a copy's later writes, a record re-pointed at
   another list and another function's result as staying out of a set.
3. Built in part: a function with an instance per binding, reached as a value, takes at each call
   through the value the instance that call's own row closes it to (`ikKeyIn`'s arrow rule), and
   is walked at the open instance only when no call closes it, its open value reaches unknown
   code (its result then escapes), or a direct or value call cannot close it; another module's
   function is never re-keyed, and stays cut. A nested declaration's open walks retain the
   instance that created it as their lexical parent. Direct calls also distinguish argument
   origins as described above. A lambda is a declaration like any other: one with an open
   parameter of its own takes an instance per call signature, as the elaboration instances it,
   bound at each call through it (a built-in's callback at the receiver's element type); a nested
   function or lambda with none shares its encloser's instance
   (`compiler/check_inst_keys.vl:ikSharesEncloser`), and the walk places and walks it once there.
   A call inside any nested frame is read in each enclosing instance up the walking one's parents
   (`ikReadIn`), under that instance's binding composed with each parent's, innermost first
   (`compiler/check_place_sig.vl:psChain`, which `psInstTy` substitutes through for a member
   call's receiver type and a value call's argument types), and substitution decides which closes
   it, so a row naming both a nested frame's own holes and an encloser's closes. The
   `$VL_INST_KEYS` shadow still reads each enclosing instance alone. A call through a nested member takes
   as its parent the instance walking its enclosing frame, read from its member key, so an open
   walk writes its captures into its creator's frame. The deferred open walk is gated per
   declaration: every route that runs it under another parent (a direct or value call, an escape,
   a callback) queues that instance itself, so the gate costs only an uncalled function's walk.
   A direct call's row, as a value call's, is closed when its types are closed outside the
   function sets they hold (`ikClosedOutsideSets`), so a function handed a list of hole functions
   is walked at the instance its call closes. The
   shadow (`instKeys`) moves onto the composed chain, and the audit counts the walk's keys the
   elaboration does not mint.
4. Switch the readers. Built: a call through a value binds each open member that reaches it at the
   parameter types of the function type the call's callee is typed at, closed by substitution; an
   argument type stands in only for a parameter that type leaves open
   (`compiler/check_elab_cap.vl:ikSlotArgs`, `ikKeyAtArgs`), read in the walking instance under
   its composed chain, so `setOf` reads no set-call row; a built-in's callback binds at the
   receiver's element type. An argument that is another value call in the same instance (directly or
   through an unannotated `const`), typed open there, stands in at the join of its members' results
   at their instances (T9.14, `retWitnessJoin`), and stays open while any member is open or opaque
   (`psArgTys`); when that call resolves a member, the calls it feeds resolve again. This
   terminates: a call's members only grow within a closure, the join is monotone in them, and each
   (call, member, instance) resolves once per closure. A member re-resolved at another instance
   retires its earlier row and one resolved back revives it, so the rows a reader takes are the
   final closure's; a retired row's edges and any opaque value it added stay, which only
   over-approximates, so a call resolved before its argument's call may stay refused. Left: the
   call an argument is is read from its spelling (the call itself, or one unannotated `const`
   hop, `psArgCall`); it is replaced by the calls whose result place reaches the argument's place
   in the instance, which also covers `let`, chains, conditionals and `!`. A type whose open parts all sit inside function sets (a record, list,
   union or nullable of sets) is closed, as a bare set is, since the elaboration instances a set's
   members at their own calls (`ikClosedOutsideSets`). A slot's set is the union of what flows into
   it, so a member is also closed at a call it never reaches at run time, and a reader types such
   an instance too. A direct call's hole parameter is bound at its argument's type, the
   receiver first, each function leaf with a type variable carrying the members `setOf` gives the
   argument place at that leaf's slot, never a set the type carried, and a leaf with no type
   variable keying at its type (`psDirectArgTys`, the binder `ikKeyIn` takes); a hole parameter with no such binding leaves the call open, so the key spells the set
   the call hands. Every such call is keyed again after each closure and wired again when its key
   changes; one still open waits, and only when a round wires nothing and queues no walk, deferred
   functions included, is it wired open, with its arguments flowing to its parameters.
   This converges, and at the fixpoint each direct call's key outside Left spells its
   arguments' sets: sets
   only grow, so a key only widens and changes finitely often, a call wired open stays so, and
   each round either wires a call or queues a walk. A superseded wiring's edges stay, so the
   instance it left keeps receiving its arguments: that instance, and any live call that shares
   its key, holds the wider sets, so `setOf` there over-approximates the key, and `psAgreed` may
   pin a read at that wider set rather than leave it to the instance's binding. Left: a
   map stays open as an argument, since the elaboration does not foresee its members
   (`holeArgOpenOutsideSets`); a type parameter bound to a function type keys at the set that
   type carries; and a root call's row keys at `elabCallSetSolved` (`ikRootSolved`), which also
   solves the argument's signature; and a call through a value keys its member at its argument
   types under the instance's binding (`psArgInst`, `psArgTys`), not at the argument place's
   `setOf`. Built: the check's
   set-call rows come from `setOf`: `compiler/check_place_sig.vl:placeSigSetCallRows` runs before
   the set decision and notes one row per named member `setOf` gives a call through a set, over
   every instance, bound by `ikMemberBinding`. The rows still cover only the calls and arguments
   the set decision names; that enumeration goes with its set half. Until the elaboration instances
   a set call's members from `setOf`, a member `fnTagMembers` lists that `setOf` lacks has no
   set-call row, and its hole calls take no fact from that call while the arrow facts still count
   the call covered (`covered` is kept per call and set): keying it per member makes such a
   member's facts open by construction. Built: a pass's types stand, then the `judge` phase
   (`compiler/check_place_sig.vl:placeSigJudgeSets`) pins each callee read of a call through a set,
   and every field, element and `?.` read of a set-holding place, to the function members `setOf`
   gives it where every instance that walks the read agrees on them (`psAgreed`), unioned with those
   the pass typed it at (`fnTagMembers` and the literal-index callee rung, the co-producers a pin
   still unions with, so a round never narrows), and checks again while a pin moves a type. A place
   with no named-function member (an opaque supplier, or lambdas only) neither cancels a pin nor
   joins it. A name's value read reads its binding's storage, and a read a flow narrowing types
   keeps that type ([narrowing.md §N4.1](../../spec/narrowing.md#n4-1)); either is pinned only as a
   callee, since T9.14 counts every write for the set a call runs. A read whose instances give
   different members takes no pin: it reads an instance's binding, which each instance types (the
   set of the argument's type the key's binding carries, `compiler/fn_param_key.vl:elabCallSetSolved`), and
   a field or element argument read at the caller is itself pinned; that entry stays a co-producer
   where the argument is a name, a call result or a literal, and goes when the binding reads the
   argument place's `setOf`. Each container
   whose slot moves into the callee is pinned at that slot's path (`[]` an element or map value,
   `f:<name>` a field) to the union of the sets its reads are called at; `psPinReaching` follows
   the closure's moves backwards with the path still to read, a read pushing its slot onto the
   path at its receiver, and containers that share a place share their pins, since that place
   has one type. It does so where a write through a place that may hold two or more containers
   reaches one (the alias a binding's own write scan cannot give to one container), or where
   the call's known members differ from the pass's set. A callee with no set, such as a loop
   variable in an open function, can still require a wider set on the container it reads.
   In that case `psReadsSetSlots` follows copies to the supplying slots. A known supplier
   must exist, no opaque supplier may intervene and each such slot must carry an inferred
   set. A written signature keeps its own storage. Widening requires both a member missing
   from a supplying set and a store on the reverse path from a body with no closed binding.
   For a built-in method only the value argument of a storing method (`methodStores`) is
   such a store. A call through a generic function with no set supplies no storage evidence
   on its own. A recursive read can prepend the same field indefinitely, so `psPinReaching`
   stops on a place already active on that path. Different acyclic paths may still reach
   the same place.
   That choice between `setOf` and the binding's own write scan, and the callee rungs' below,
   go when the write scan's co-producers (`cwSlotWrittenValues`, the `holeSlot*` lifts) are
   deleted. A place whose type its own writes give (a container's slot, an annotated binding,
   or a binding written after its initialiser) holds a copy of a function moved into it, so the
   walk stops at one reached with no path left: the container the function was read out of keeps
   its own set. A literal pinned at a one-slot path types
   the functions it stores there at that set too, as the pass types a literal's elements at its
   element type. A container whose type a declaration writes (`psWrittenTy`, below) is stored at that
   type and takes no pin. Where an aliased write reaches a callee's container, the elaboration's callee rungs
   (`compiler/elab_reads.vl:elabReadFns`) read the pin, not the literal's element. An open callee
   is keyed at its call's own signature, where each member is instanced, only where the set
   decision found no split and the call's result is no union or nullable
   (`compiler/check_elab_cap.vl:fnTagSiteKeyed`); that shape test stands in for a split the
   decision does not record, and goes with the call-result reader. The pins live in a side table of member declarations
   (`compiler/check_set_pins.vl`), never in the tree and never as a type, and the checker's
   writers of a node's type apply them (`compiler/check_elab_cap.vl:setPinApply`). A pin moves the
   members of a set the pass typed and never makes a set of a function type that carries none,
   since an instance types a callee at the call's closed signature as a plain function. A pin is
   rewritten only with a superset, since it unions the pass's set. A member
   whose annotated parameter cannot take the call's argument refuses the call, judged at each
   closed instance whose set holds two or more functions, at that instance's argument types
   (`psArgMisfits`, T9.14's one owner); a set of one is the call's own callee, which the
   instance's re-check judges with the call's contextual types. A write from another module into
   a container is not moved into its slot: it is judged against that slot's own set
   (`psImportWrites`, M7.1), except in a container whose type a declaration writes (one reaching
   an annotated binding's place, or a slot of such a container, `psWrittenTy`), where the checker
   checks the write against that type. Gaps: a list or record held in a literal and written through an
   alias is pinned at its path, but its set, whose members' results split, is left untagged, so
   the call refuses at emit (the set decision's tag rule, FNREP). A map's value
   set comes from its stores (`elabFnMapLetTy`), which a pin does not reach. A container pin is one per node, unioned over the instances
   that read it, until the elaboration's callee rungs (`elabReadFns`) and the container read key
   their pins by instance; a demand a template call recorded at the pass's narrower set (a
   lambda checked at the binding's first signature, `compiler/check_shape_discharge.vl`) refuses
   before the pin widens it, until the demand pin below; a nested or
   multi-slot container pin is dropped where the literal-element widener re-typed that literal
   (`compiler/check_set_pins.vl:setPinWidenedAt`), so the widener alone decides that literal's
   set, and the slot judge and write leaves read a slot as widened wherever its set already holds
   its writes (`elabFnListLetTy`, `elabFnFieldTy`), and a nested literal's stored functions keep
   the widener's set (`psNested`); all go when the widener is deleted and the
   slot and `let` judges read `setOf`; and a value
   join (`??`, `||`, a valued `if` or `match`) as a callee takes no pin of its own and keeps the
   pass's join of its operands, though the containers its operands read are pinned, because the
   map read and `??` lowering deliver no function set into a wider one (FNREP). The judge
   phase's budget refuses where one more round would still move a pin, naming the node
   (`placeSigJudgeUnsettled`). The
   walk gives no place to a value whose checked type holds no function and no open part
   (`psInert`): no move through it can carry a member or a container that holds one, so every set
   is the same and the walk's size follows the function-holding values, not the program. The slot and `let` judges switch only after steps 2 and 3, since a judge
   that requires one signature per written place refuses a program whose set is wider than what
   flows into the read. This deletes the co-producers and the
   arms that replace a set:
   - the co-producers `compiler/check_callee.vl:callFnValueDecls` and its target walks, the set
     half of `compiler/check_fn_tag.vl:fnTagDecide`, and `compiler/check_elab_cap.vl:elabFnSetOf`
     and its readers in the emitter and instance keys, and the elaboration's instancing of a set
     call's members;
   - the `holeSlot*` lifts and judges, `compiler/check_relate_core.vl:holeLetJudge`'s capture
     deferral, and `compiler/check_write_scan.vl:cwFvAddValue`'s value-shape whitelist;
   - the "must return one type" refusal (`compiler/check_relate_core.vl:holeLetDisagreeMsg`).

   **Judges read `setOf`: the late judge and its restart.** The slot, set, choice and `let`
   judges run as one pin phase, `judge` (`compiler/check_pins.vl:pinRun`), after the late
   `typeof` run and before the set decision, not inside the pass that types the program: `setOf`
   needs that pass's types, so a judge in the pass would read a set the pass has not decided.
   Each round builds the sets (`psBuild`) after its re-check, and a round that writes re-runs the
   `literal` and `typeof` phases. A later re-check of the driver (a `wsDecline` re-check, or the
   `etaAgain` re-entry, which runs every phase again) recomputes the demands from scratch, by the
   no-table rule, and the set decision's rows read the sets the last build left. The post-pass replay of the slot judge
   (`compiler/check_relate_core.vl:holeSlotLateRun`) folds into this phase and is deleted.
   - What a judge reads: only the members `setOf` gives the read's place, over every instance it
     is walked in; a capped instance (`compiler/emit_mono.vl:MONO_NEST_MAX`) reads opaque
     and is neither demanded nor refused. The duplicate computation of which functions reach a
     read (`holeLetReadsOf`, the `holeSlot*` lifts and paths) is deleted with the judge that read
     it, not kept beside it.
   - What a judge writes: a refusal the design owes, raised only in the round after which no
     re-check runs (`pinLate`'s rule); or a demand, a member's parameter checked at a call's
     argument types, which the round recomputes from that round's `setOf` and writes as a pin
     into the tree. A `judge` pin is never removed (unlike a literal adoption, which the
     `literal` phase's settle may undo, and which no demand reads); no demand table survives a
     restart (`pinsRestart` empties the arena). Two instances that demand different types at one
     template hole cannot both be pinned there: that is a refusal the design owes, naming both
     instances.
   - Why the restart ends: each round that re-checks writes at least one pin, and the measure that
     falls is the number of hole positions in the tree with no `judge` pin. No round raises it: a
     pin is never removed and a restart adds no position. Instance nesting is capped, so the
     instances a round judges are finite too. The phase's budget is a guard: the `judge` arm of
     `pinUnsettled` refuses at the first pending demand, naming the read. (That several existing
     phases drop at a spent budget is a gap of the pin driver, not of this mechanism.)
   - Cost: the phase runs only where some read a judge reads exists, so a program with none
     restarts nothing; `placeSigSetCallRows` builds the sets once more wherever a function set is
     held, for the class keys, beside the decision build. A
     slice that moves a judge reports the `pin:judge` pass causes (`ckPassCause`) on the
     self-compile and its guest fuel against its base (the L2 fuel comparison).
   - Order: the refusal-only judges move first and need no restart; the judges that note demands
     move with it; the set half of `fnTagDecide` goes last, once nothing reads `fnTagMembers`.
     Until then the elaboration instances every member `fnTagMembers` lists, so a judge slice that
     turns a refusal into an acceptance lands only where every member `fnTagMembers` adds beyond
     `setOf` at that read is shown unreachable at run time; otherwise it keeps the refusal for
     that read and files the row against the set-half step, and each newly accepted program is
     added as a running probe.
   **The call-result reader.** Today a call through a set is typed at the join of its members'
   results (`compiler/check_relate_core.vl:holeSetCallRet`, `holeSetCallRetOf`), over the set the
   callee's read is typed at, which its pin moves to `setOf`'s members; this reader keeps that
   producer and moves its source to `setOf`, so every reader of the call's type reads one fact, the join over the
   members `setOf` gives the callee. It is the join a function returning each member's call would
   have ([types.md §T3.6](../../spec/types.md#t3-6) for numbers,
   [expressions.md §E13.2](../../spec/expressions.md#e13-2) for the rest): each member's result is
   a typed value, so a literal one member returns does not adopt another's type. Built: the
   checker keeps typed numeric members apart at that join (`holeSetCallRetOf`); at a template's
   open arguments the call is typed at a derived hole (`HD_SETR`) that each pin answers with that
   join at its own arguments, minted again off the hole a pin leaves open, so the template's
   result is each instance's (the pin reads the callee node's set, the judge-phase pin
   `setPinApply` writes, which is the fact an instance's re-check reads there too); and a
   member's result is converted to the join at the call, the caller-side form of "each member
   adapted to return the join" (`compiler/ir_build.vl`'s Call fallback, `irConvert`), its union
   registered so its boxes exist (`compiler/emit_collect.vl:collectU`); the literal-element join
   keeps two function types' results apart through its own join
   (`compiler/check_relate_core.vl:fnSetResultJoin`), a co-producer until it reads the member-result
   join. A member's result at the call's argument types is joined as a function's inferred result
   joins its returns (`compiler/check_relate_core.vl:retWitnessJoin`); within one member's body
   (`holeRetJoin`) only where the results that differ are all scalars, since the template's hole join
   keeps a record's or list's parts apart. Left: where `holeSetCallRetOf` declines (a member whose
   results differ in a non-scalar part, an open function-typed argument, a member it cannot type),
   the call keeps its callee's own result (`compiler/check_calls.vl`'s set-call branch), a
   co-producer deleted when every decline answers; a function-valued
   result is the set `setOf` gives the call's value place, so the set `holeSetCallRetOf` takes
   from `joinRetTys` (minted by `compiler/check_elab_cap.vl:elabFnJoinDeepTy` and
   `elabFnJoinMapTy`) is a co-producer, deleted at this read; the arm, literal-element and
   generic-binding joins (`compiler/check_relate_core.vl:joinArmTys`, the container literals, the
   generic-argument rebind) keep minting until their own places read `setOf`. The spec PR that lands it states the rule beside the function-value rules, with
   spec-reviewer, and checks it against S2.3's [planned] refusal of two typed values of different
   types at one un-annotated `let`. This prevents a call typed at fewer members, or other
   members, than may run at it.
   - The refusal is not the typing's: `fnTagDecide` raises "every function a call through it may
     run must return one type" only where the call's set stays a closure
     (`compiler/check_elab_cap.vl:fnTagCallRefusal`), because a closure has one signature and
     members of different results through it trap. A split call runs only if its set is
     dispatched per member or lowered as a closure at the joined result, each member adapted to
     return the join. Until that lowering exists (the set decision or emit FNREP, step 5), the
     refusal stays at each split call the decision leaves a closure, and the judges that compute
     it are not deleted. Where the judge has no call to defer to (a set handed to a hole callee at
     a template's open argument, whose demand names no call) or the call is not typed at
     the join (a re-pointed `let` called at a pin), `holeSetJudge` and `holeLetJudge`
     refuse at once; each moves to the decision when its call is: a hand when its demand names
     the callee's call, a `let` when the call-result reader types its call at the join.
   - A member that returns nothing and one that returns a value: a `let` seeded with the value
     member refuses the void write; a `let` seeded with the void member takes the value write,
     its calls' result dropped and a read of it refused; a slot holding both is called at `void`
     in statement position. The seed is the initialiser's member, a property of the place, not
     of the order-free set.
   - Where the judges read: the `judge` phase takes its reads from the place-sig walk, which sees
     every call through a value and every delivery into a function type, not from the sites
     that consult the judges in the pass today (`compiler/check_calls.vl:callFtyPinCstrs`,
     `judgeFnArgHoleCalls`, `checkCallNodeGo`; `compiler/check_member_call.vl:memberCallMapFilterTy`;
     `compiler/check_relate_core.vl:holeFnArgRetAt`; `compiler/check_assignable.vl:genFnValueCstrsAt`,
     `validateChoiceCstr`), which only delete their judge calls. The delivery site
     (`genFnValueCstrsAt`) runs after a delivered hole function's instance is resolved: removing
     its judge call keeps that resolution's record (`compiler/check_core_state.vl:fvaAdaptedFrom`)
     written before the emitter's slot walk (`compiler/emit_elab.vl:eplBoundOf`) reads it;
     `tests/cases/generics/generic-maker-lambda-delivered-at-wider-numeric-result.vl` and
     `tests/cases/closures/hole-maker-value-used-at-two-results.vl` pin that order.
   - Call-scoped state: a read made under a quiet or held probe (`holePinHeld`, a destination
     probe whose tables do not stand) is not judged, and the flag stays for its other note sites;
     whether a split call defers to the set decision (`holeSetCallAt`) and whether the judge runs
     for a call at its pin (`holeJudgingCall`) become the phase's question to that decision,
     which runs after the phase, so these refusals stay the decision's until the lowering above.
   - A demand from the join is written on the place the call's value flows into (a binding, a
     parameter, a return of an un-annotated function, a field or element of a literal);
     the restart's measure extends to the calls through a value whose type is not yet the join,
     which only widens over a finite set of result types per instance, nesting being capped; the
     phase refuses at its budget, naming the call.
   - Acceptance, once the lowering exists: the programs the refusal rejects today whose members
     return values of different numeric types run at the join (`tests/cases/closures/error-hole-fn-records-*`,
     `error-field-read-of-written-list-into-wider-annotation.vl`, and the refused cells of the
     distilled named sets for split direct writes, annotated cells and design refusals);
     `error-written-let-of-hole-fns-handed-to-generic-param-misfit.vl` keeps refusing, at the
     delivery to `T`, and its numeric twin is an open question for T9.6 (whether `T` binds to a
     union). Records of different shapes are refused by the binding's own arrow type, a reader
     this change does not reach.
   - Order: this reader's source switch; the lowering of
     a split closure at the join; then the slot, set, choice and `let` judges move into the
     phase; then the set half of `fnTagDecide`.
5. Target: emit FNREP seeds its IR classes from the check's classes (the union-find with every
   edge taken as a join), by source place, never from `setOf`, so that a copy's storage is its
   source's and only per-instance refinement and storage remain emit work.

**Acceptance:** the `tests/cases/closures/place-sig-*.vl` programs keep running with their output
(per-instance places at a hole parameter, a field holder, a map value, an `if` result, a
re-pointed capture, and a narrowing kept beside an unrelated writer), and
`error-place-sig-imported-closure-writes-narrowed.vl` keeps refusing: a boundary place is opaque.

## Legacy co-producers

- The elaboration's own key readers (`compiler/check_shape_discharge.vl` and the
  `$VL_INST_KEYS` shadow in `compiler/check_inst_keys.vl`) call `ikKeyIn` with no argument
  places, so they bind a function-typed argument at the identity set its type carries
  (`ikClosed`'s `elabFnSetOf` exemption, `ikRootSolved`). They are acceptance items of step 4's
  deletion of `elabFnSetOf` and its readers, and are given no binder of their own.

## Open questions

None. The set is a check-time type fact, and storage stays the emit decision.
