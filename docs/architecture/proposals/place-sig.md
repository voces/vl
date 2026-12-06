# Check-time function place classes (`place-sig`)

[Architecture](../README.md) › [Proposals](README.md) › `place-sig`

**Status:** partial: the producer is built and armed only by the audit; no reader is switched

**Invariant.** Every class of function-holding places, a place being per instance (per call
signature for a hole or generic parameter, never per template), has one member set, `setOf`,
decided at check once every move in the module is joined.

## Prevents by construction

A held function's result type, write effect or freshness known at one holder kind and unknown at
another. A call's result type is part of the program's static meaning, so the set is decided at
check: deferring it to emit would let the check accept a consumer it has not typed, and a set of
every fitting function would let an unrelated declaration change a call's type. There is one
producer, because a type-fitting set beside it for effects would be a second producer of one fact.

## Interface

- **Shared module** (`compiler/place_class.vl`): one union-find of places, generic over the member
  kind, shared with [`list-elem-fact`](list-elem-fact.md) and [`fnrep`](../fnrep/README.md). Its
  state is a value (`PlaceClasses`), so the check and emit instances coexist. Its union-find is
  `pcNewPlace`, `pcKeyed`/`pcKeySet` (key interning), `compiler/place_class.vl:pcJoin` (which reports
  each slot and pointee pair it merges, for the caller's edges) and `pcFind`; each analysis keeps its
  own key tags. Its member tables (`PlaceMembers`: `memberAdd`, `freeze`, `members(root, kind)`) group
  members by class only once every join is made; `membersByKind(kind)` arrives with its first
  reader.
- **Producer:** the only one, `compiler/check_place_sig.vl:placeSigAfterCheck`, the check's last
  step. A walker over the checked program adds bindings, parameters, results and holder paths as
  places; initialiser, assignment, argument, return, field, element, map value and capture as
  moves; declarations and lambdas as members. A place's instance is the key
  `compiler/check_inst_keys.vl:ikKeyIn` closes its call to, read inside the walking instance when
  the call's row is relative to the declaration that instance instances: the shadow's own
  composition, enclosing-instance test and depth. A nested declaration's instance is per instance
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
- **Audit:** `$VL_PLACE_SIG=1` prints `setOf` against today's per-binding sets at every call
  through a value, beside a control that walks every function at one instance. The control
  separates an instance split from a missed move only where today's answer is known. A move both
  walks miss shows as an empty set (counted apart, and apart again inside an uncalled function), or,
  where its class has another member and today's answer is open, not at all; and a call the callee
  producer reads as a direct call is not audited. Each opaque call is counted by the reason its
  class is opaque, and a reason that is a spelling the walk reads no move for is counted apart.
- **Readers:** call-result typing (the join of each member's result at the call's argument types),
  the slot, set, choice and `let` judges, write effects (`compiler/check_write_effects.vl:fnWriteEffects`),
  and the sharing check's freshness question, all through `setOf`.
- **Order independence:** every move is joined before any read. A control permutes declaration
  order and must give the same verdicts.

## How it would be built

1. Built: the check walker, its member tables, `setOf`, the boundary cut and the order control.
   Left for step 2, each costing precision only (the audit counts them as opaque by spelling, and
   step 2 explains each before a reader switches):
   - a built-in's argument or result that is not the receiver's element (up to `| null`) or a
     list of it is opaque, and a built-in with no stated signature also makes the receiver's
     elements opaque (`builtin-unsigned`); so is what a bare built-in is handed or returns
     (`builtin-bare`);
   - a call through a value whose class holds no function returns an opaque value
     (`value-call-empty`);
   - a method call neither the banked rung nor the member order resolves (for example a
     type-parameter receiver) makes every method of that name take opaque parameters (`method-unresolved`);
   - a generic function or hole lambda reached as a value (a generic named as a value, one held
     in a list) is walked at an open instance, its parameters opaque, until each call through the
     value closes its members at the call's argument types, as the instance-key arrow rule does;
     step 2 closes it before the first reader switches;
   - a call relative to a lambda's own enclosing instance, inside a generic, stays open, as the
     instance-key shadow leaves it; step 2 closes it in the shadow, and so in `ikKeyIn`, before the
     first reader switches.
2. Switch the readers. Precondition for the slot and `let` judges: a class's set is no wider than
   the directional set a judged read sees today. Today a class joins its moves in both directions,
   so `setOf` can hold a member no write reaches the read from: the audit over `tests/cases`
   closures, functions, lists and records (3,559 programs, 13,908 calls through a value) finds 217
   calls in 95 programs where `setOf` is wider, e.g. `d2: today={c} setOf={c,g}` in
   `tests/cases/closures/binding-copied-from-uncalled-alias.vl`, which runs. A judge that requires
   one signature per written place would refuse such a program, so those readers switch only once
   classes are directional (coordinator ruling, 2026-12-06). This deletes the co-producers and the
   arms that replace a set:
   - the co-producers `compiler/check_callee.vl:callFnValueDecls` and its target walks, the set
     half of `compiler/check_fn_tag.vl:fnTagDecide`, and `compiler/check_elab_cap.vl:elabFnSetOf`
     and its readers in the emitter and instance keys;
   - the `holeSlot*` lifts and judges, `compiler/check_relate_core.vl:holeLetJudge`'s capture
     deferral, and `compiler/check_write_scan.vl:cwFvAddValue`'s value-shape whitelist;
   - the "must return one type" refusal (`compiler/check_relate_core.vl:holeLetDisagreeMsg`).
3. Target: emit FNREP seeds its IR classes from the check's, by source place, so that only
   per-instance refinement and storage remain emit work.

**Acceptance:** the `tests/cases/closures/place-sig-*.vl` programs keep running with their output
(per-instance places at a hole parameter, a field holder, a map value, an `if` result, a
re-pointed capture, and a narrowing kept beside an unrelated writer), and
`error-place-sig-imported-closure-writes-narrowed.vl` keeps refusing: a boundary place is opaque.

## Open questions

None. The set is a check-time type fact, and storage stays the emit decision.
