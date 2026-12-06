# Check-time function place classes (`place-sig`)

[Architecture](../README.md) › [Proposals](README.md) › `place-sig`

**Status:** partial: the producer runs at every check that has a call through a set, before the
set decision; the check's set-call rows read it; the judges, effects and emit do not.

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
  [`list-elem-fact`](list-elem-fact.md) and [`fnrep`](../fnrep/README.md). Its state is a value
  (`PlaceClasses`), so the check and emit instances coexist; place-sig uses only `pcNew`,
  `pcNewPlace` and `pcKeyed`/`pcKeySet`, with its own key tags. The union-find
  (`compiler/place_class.vl:pcJoin`, `pcFind`) is FNREP's and list-elem-fact's, which need
  classes, not sets.
- **Producer:** the only one, `compiler/check_place_sig.vl:psBuild`, run before the set decision
  (`placeSigSetCallRows`), which readers see; the audit (`placeSigAfterCheck`) runs it again as the
  check's last step, on inputs the rest of the check has since added to. It reads no set-call
  row, its own output. A walker over the checked program adds bindings, parameters, results and holder paths as
  places; every move as an edge (the rule is Orientation, below); declarations and lambdas as
  members. A place's instance is the key
  `compiler/check_inst_keys.vl:ikKeyIn` closes its call to, read inside the walking instance or
  an instance enclosing it when the call's row is relative to a frame that instance walks, where
  substitution closes the row: the shadow's own composition, enclosing-instance test and depth. A nested declaration's instance is per instance
  of its enclosing frame, so a capture reads the frame that declares it; that refines INST's key
  by the enclosing instance, and a reader keyed by INST joins a nested declaration's sets over its
  parents. A move between modules is cut: an
  imported or exported binding, an exported function's parameter, and what an imported function is
  handed and returns are opaque (its body is not walked), and so is what an opaque class holds or an
  open instance is handed or returns. A value no move gives a place is opaque, never empty. A
  method call, `.` or `?.`, takes its callee from the rung the checker banked at the call
  (`compiler/ast.vl:memberCallRungOf`), else from the checker's member order on the receiver
  (`compiler/check_builtin_methods.vl:memberRungOnTy`): a built-in, a call through the field's
  value, or the `self`-function the checker chose. A built-in moves values by its declared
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
  storage and [`list-elem-fact`](list-elem-fact.md), which need classes, not sets.
- **Audit:** `$VL_PLACE_SIG=1` prints `setOf` against today's per-binding sets at every call
  through a value, beside a control that walks every function at one instance. The control
  separates an instance split from a missed move only where today's answer is known. A move both
  walks miss shows as an empty set (counted apart, and apart again inside an uncalled function), or,
  where its class has another member and today's answer is open, not at all; and a call the callee
  producer reads as a direct call is not audited. Each opaque call is counted by the reason its
  class is opaque, and a reason that is a spelling the walk reads no move for is counted apart.
- **Readers:** the check's set-call rows (`placeSigSetCallRows`); to come: call-result typing (the join of each member's result at the call's argument types),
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
     creating instance for a nested one), its parameters opaque; a lambda is walked with its
     frame (below);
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
   function is never re-keyed, and stays cut. A nested declaration's open instance is per
   instance that created it. A lambda, and a nested function with no open parameter of its own,
   share their encloser's instance (`compiler/check_inst_keys.vl:ikSharesEncloser`): the walk
   places and walks one once in that instance. A call inside any nested frame is read in each
   enclosing instance up the walking one's parents (`ikReadIn`), and substitution decides which
   closes it, so a row naming the frame's own holes stays open. A call through a nested member takes
   as its parent the instance walking its enclosing frame, read from its member key, so an open
   walk writes its captures into its creator's frame. The deferred open walk is gated per
   declaration: every route that runs it under another parent (a direct or value call, an escape,
   a callback) queues that instance itself, so the gate costs only an uncalled function's walk.
   Left: a direct call whose key stays open because an argument
   is itself an open arrow (a list of hole functions handed to a hole parameter), which closes
   with the arrow facts the instance keys take from call sites; and a hole lambda's parameters,
   which are per instance of its frame while the elaboration instances it per call signature, so
   a lambda called or handed on at two signatures joins them where a named function splits. It
   needs a row per call through the lambda (the check records none) and closes before the
   call-result reader switches (step 4). Also left: a row naming both a nested function's own
   holes and an encloser's stays open, since each enclosing instance is read alone; it closes by
   substituting through the composed chain, the walking instance's binding and then each
   parent's, with substitution deciding once, in the walk and the shadow alike.
4. Switch the readers. Built: a call through a value binds each open member that reaches it at the
   parameter types of the function type the call's callee is typed at, closed by substitution; an
   argument type stands in only for a parameter that type leaves open
   (`compiler/check_inst_keys.vl:ikSlotArgs`, `ikKeyAtArgs`), read in the walking instance and each
   one enclosing it, so `setOf` reads no set-call row. A slot's set is the union of what flows into
   it, so a member is also closed at a call it never reaches at run time, and a reader types such
   an instance too. Left: a function-typed argument is still bound at the identity set its type
   carries (`elabFnSetOf`, the set half's table), so the closure is not yet its own fixpoint; it
   closes when that binding is read from the argument place's `setOf`. Built: the check's
   set-call rows come from `setOf`: `compiler/check_place_sig.vl:placeSigSetCallRows` runs before
   the set decision and notes one row per named member `setOf` gives a call through a set, over
   every instance, bound by `ikMemberBinding`. The rows still cover only the calls and arguments
   the set decision names; that enumeration goes with its set half. Until the elaboration instances
   a set call's members from `setOf`, a member `fnTagMembers` lists that `setOf` lacks has no
   set-call row, and its hole calls take no fact from that call while the arrow facts still count
   the call covered (`covered` is kept per call and set): keying it per member makes such a
   member's facts open by construction. The slot and `let` judges switch only after steps 2 and 3, since a judge
   that requires one signature per written place refuses a program whose set is wider than what
   flows into the read. This deletes the co-producers and the
   arms that replace a set:
   - the co-producers `compiler/check_callee.vl:callFnValueDecls` and its target walks, the set
     half of `compiler/check_fn_tag.vl:fnTagDecide`, and `compiler/check_elab_cap.vl:elabFnSetOf`
     and its readers in the emitter and instance keys, the elaboration's instancing of a set call's
     members, and `compiler/check_arrow_facts.vl:arrowRowFacts`'s list-element members;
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
   - Cost: the phase runs only where some read a judge reads exists, gated as
     `placeSigSetCallRows` is, so a program with none builds no sets and restarts nothing. A
     slice that moves a judge reports the `pin:judge` pass causes (`ckPassCause`) on the
     self-compile and its guest fuel against its base (the L2 fuel comparison).
   - Order: the refusal-only judges move first and need no restart; the judges that note demands
     move with it; the set half of `fnTagDecide` goes last, once nothing reads `fnTagMembers`.
     Until then the elaboration instances every member `fnTagMembers` lists, so a judge slice that
     turns a refusal into an acceptance lands only where every member `fnTagMembers` adds beyond
     `setOf` at that read is shown unreachable at run time; otherwise it keeps the refusal for
     that read and files the row against the set-half step, and each newly accepted program is
     added as a running probe.
   **The call-result reader.** The judges' refusals are deleted only after this reader, since the
   "must return one type" refusal exists because a call through a value is typed from one member.
   A call through a value is typed as the join of the results of the members `setOf` gives its
   callee, each at the call's argument types, read in the `judge` phase. Where the join differs
   from the type the pass gave the call, the difference is a demand, written as a pin, and the
   phase's restart re-checks (above). Numeric results join as T3.6 joins them, to the union of
   their types; that rule lists the joins it covers, so the PR that builds this reader adds a call
   through a value with several members to that list ([types.md §T3.6](../../spec/types.md#t3-6)),
   with spec-reviewer. A member that returns nothing and one that returns a value do not join:
   owner ruling B2 refuses that pair, and the judge phase keeps that refusal.
   - The consulting sites, each checking a function value at parameter types while the pass types
     a call, an argument or a delivery, stop judging in the pass and record the read for the
     `judge` phase, which reads `setOf` at its place: `compiler/check_calls.vl:callFtyPinCstrs`
     (a call's own parameter types), `judgeFnArgHoleCalls` (a hole argument's calls at each
     instance), `checkCallNodeGo` (a call through a parameter or a slot read from it);
     `compiler/check_member_call.vl:memberCallMapFilterTy` (a `map` or `filter` callback at the
     element type); `compiler/check_relate_core.vl:holeFnArgRetAt` (a hole argument's result at a
     generic parameter's types); `compiler/check_assignable.vl:genFnValueCstrsAt` (a delivery
     into a function type) and `validateChoiceCstr` (a choice argument's bind row); and the
     wrappers `holeLetWritesDisagree`, `holeLetWritesDisagreeCall` and
     `holeLetWritesDisagreeAtCall` that route them, deleted with the judges.
   - The call-scoped state the pass sets around a judge is replaced by what the phase reads: the
     call a refusal belongs to (`holeSetCallAt`) is the read's own call node, recorded with it;
     whether the judge runs for a call or a delivery (`holeJudgingCall`) is the recorded site's
     kind; the pin the pass is holding (`holePinHeld`) is the phase's own round, so no judge
     raises inside a held pin; and a refusal handed to the set decision (`fnTagCallRefusal`) is
     raised by the phase itself, in its last round, since the set decision no longer judges.
   - Acceptance: the programs the refusal rejects today whose members' results are values run,
     typed at the join: `tests/cases/closures/error-hole-fn-records-*` and
     `error-field-read-of-written-list-into-wider-annotation.vl`,
     `error-written-let-of-hole-fns-handed-to-generic-param-misfit.vl`, and the distilled cells
     of the same families (d15199, d15201), each becoming a running case. The void-against-value
     program (`error-value-seeded-let-written-void-fn-called-at-two-types.vl`) keeps refusing.
   - Order: this reader, with the restart, lands before any judge is deleted; then the slot, set,
     choice and `let` judges move into the phase; then the set half of `fnTagDecide`. The two
     `check_assignable.vl` sites are edited in the order agreed with the lane editing that file.
5. Target: emit FNREP seeds its IR classes from the check's classes (the union-find with every
   edge taken as a join), by source place, never from `setOf`, so that a copy's storage is its
   source's and only per-instance refinement and storage remain emit work.

**Acceptance:** the `tests/cases/closures/place-sig-*.vl` programs keep running with their output
(per-instance places at a hole parameter, a field holder, a map value, an `if` result, a
re-pointed capture, and a narrowing kept beside an unrelated writer), and
`error-place-sig-imported-closure-writes-narrowed.vl` keeps refusing: a boundary place is opaque.

## Open questions

None. The set is a check-time type fact, and storage stays the emit decision.
