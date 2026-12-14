# A value call carries one finished plan, checked against what reaches it (`call-plan`)

[Architecture](../README.md) › [Proposals](README.md) › `call-plan`

**Status:** planned

**Spec:** [T8.3](../../spec/functions.md#t8-3) (a function used at another function type behaves
exactly as a hand-written wrapper would) and [T9.14](../../spec/functions.md#t9-14) (a call through
a value that may hold several functions yields the result of the function the value holds, at the
call's argument types); no new rule.

**Invariant.** Every value call in a unit the IR builds (a call through a function-holding place,
and a list method's callback call) lowers from one plan that the storage decision finishes before
lowering and that nothing after it re-derives; the verifier holds that plan to the call's
obligation, which is every (creation, enclosing instance) the call's directed reach delivers over
the walk's recorded moves, each run at the call's sealed signature.

## Prevents by construction

Relative to the moves the walk records:
- A call that runs a function other than the one its place holds, through code that is valid wasm.
  Examples: an entry, an arm or a direct target picked for one member and reached by another
  member with the same `$fnsig`, or a body shared by two callers with one caller's callee built
  into it.
- A call whose plan was missing a piece and that was lowered silently as something else: a bundle
  field whose key named another `$fnsig`, lowered as the closure's own entry, or a `$closure_k` the
  lowering tested for at run time and, when it was absent, called through its own entry.
- A closure call that runs the right code with another closure's environment.
- A member demanded at every signature its class is called at when no value of it reaches a call
  at that signature, so that units and adapters that are never called get built. A member that
  does reach a call and that the class-wide demand missed is the same failure the other way round.

Whether the walk records every move is not this mechanism's fact. A move the walk does not record
drops a member from the class and from the obligation alike, so rule 11 cannot see it. Walk
completeness is [`write-sites`](write-sites.md)'s invariant.

## The facts

- **The obligation** of value call `c`, `O(c)`: the set of (creation, enclosing instance) pairs
  that reach `c`'s callee place along the walk's directed moves. The moves are argument to
  parameter, return to result, store to slot and slot to load, capture to cell, and assignment. A
  container slot is keyed by allocation site (`compiler/ir_fnrep.vl:reachSets`, `reachSites`). A
  class that an unrecorded call or place may reach (`compiler/ir_fnrep.vl:unseenCallClasses`: an
  extern's call, a declined unit, a declined caller), and a siteless or escaping slot access,
  widen `O(c)` to every creation of `c`'s class.

  `O(c)` is computed from the walk's edges, not from the class decision or the plan. If the
  coverage check derived the expected members from the plan, it would always pass. A member is
  keyed by its creation and that creation's enclosing instance, not by its source declaration
  (`compiler/ir_fnrep.vl:srcKey`), because two instances of one generic are two implementations.
- **The plan** of `c`, one of:
  - `Direct(unit)`: `O(c)` is one pair, with no environment;
  - `Tag(arms)`: one unit per member index. A pair not in `O(c)` takes a trap stub. A pair in
    `O(c)` that `compiler/ir_fnrep.vl:memberFitsAt` rejects is an internal compiler error,
    because the checker admitted no such value;
  - `Closure(sig)`: the creation's own entry, where every creation in `O(c)` has `sig` as its own
    sealed signature;
  - `Entry(k, i, sig)`: field `i` of `$closure_k`, where every creation in `O(c)` stores entries.
    A field that no creation reaching a call at that key fills holds a trap stub;
  - `EntryOrOwn(k, i, sig)`, **legacy**: field `i` where the creation stores entries, else its own
    entry. It is allowed only where every creation in `O(c)` that stores no entries has `sig` as
    its own signature. It exists only because a function-value cell stores its function's own id
    ([`member-at-signature`](member-at-signature.md)'s cell gap), which puts two encodings in one
    class against "one class, one storage". It goes with that gap. Its run-time test is the one the
    plan names, never a default of the lowering.

  A plan names a sealed signature (an interned `TyId`). The `$fnsig` type index is derived from it
  at lowering, because a heap index is a WasmGC answer, not a fact about the call. A plan also
  names how arguments and the result are delivered (the adapters
  [`member-at-signature`](member-at-signature.md) builds), whether the environment is passed, and
  whether the result is dropped or the call never returns. A class the decision holds at today's
  storage (`held-*`) still gets a plan, the one describing that storage, so every value call in a
  built unit has one.

  There is no separate table of dispatch entries: which unit runs is the plan's choice for a
  (call, pair), so an entry table keyed apart from the call would be a second producer of it.
- **Shared code.** A unit is a declaration at an instance key ([`inst`](../inst/README.md)), and
  every caller of that key shares it. A plan built into a unit's body reads only the unit's own
  places, whose class every caller shares, never the caller that first demanded the key. A unit
  whose callee differs per caller makes a value call, or is split on a fact the key holds.

## Interface

- **Producer:** the storage decision (`compiler/ir_fnrep.vl:irFnrepDecide`) writes one plan per
  value call. The plan's home is the IR call: the builder mints a plan id on `RCallRef` and
  `RMapFilter` when it builds the call, and the decision fills it. A cloned call either keeps its
  template's plan or is given a new one deliberately. The plan is not keyed by (unit position,
  source node): that key already merges two value calls copied from one source
  (`held-shared-node`).
- **Readers:** lowering only: `compiler/ir_lower.vl:callRef` and
  `compiler/ir_lower_ref.vl:lowerMapFilter`, through `compiler/fnrep_conv.vl:callRefBundleTail`,
  and the Tag arms the builder makes from the plan's arm list. No reader compares a recorded key's
  `$fnsig` with the call's to decide whether a field applies, and none tests for `$closure_k`
  unless the plan says `EntryOrOwn`.
- **Checked by:** verifier rule 11 (`compiler/ir_verify.vl:irVerifyFlips`), widened from Tag
  dispatches to every value call:
  1. **Coverage:** every pair in `O(c)` is covered by the plan. Its arm, field or entry selects the
     member's unit at `c`'s sealed signature in the pair's enclosing instance, with that
     creation's environment.
  2. **Calling convention:** the arguments, the hidden environment, the result, a dropped result
     and a call that never returns agree with the selected unit's signature.
  3. **Finished:** a plan id the decision left unfilled is an internal compiler error at the unit,
     never a lowering choice.

## How it would be built

**Co-producers today**, each removed at the step named:
- the bundle-field condition and the run-time `$closure_k` default in `callRef` and
  `lowerMapFilter`: step 2;
- the Tag arms read from the check's arm list (`compiler/check_elab_cap.vl:fnTagArmsAt`, through
  `tagSetAtPos`) rather than from a plan: step 2;
- the plan table keyed by (unit position, source node) (`compiler/fnrep_state.vl:fnrepCallField`
  and its siblings): step 2. The minted id replaces it, and `held-shared-node`'s call half goes
  with it;
- `compiler/ir_fnrep.vl:lostGuard`, which judges coverage by source declaration and only for calls
  through a class the decision did not build: step 4;
- `compiler/ir_fnrep.vl:convRefuse`, which reads reach per creation and refuses at a call keyed by
  a `$fnsig` index: step 4, where its refusal becomes rule 11's coverage;
- the check-time class union's demands (`compiler/arrow_compose.vl:acClassDemands`, over
  `acClassKey`'s classes): step 5;
- the legacy dispatch of units the IR does not build (`compiler/wasmEmit.vl:emitFnCloDispatch`,
  `compiler/tag_set_at.vl:tagSetAt`'s fallback): outside this invariant's scope, removed when no
  unit is emitted by legacy ([`ir-closed`](../ir-closed/README.md)).

The steps:

1. **Find where two obligations become one key.** Trace a generic whose type-parameter value is
   called and which is handed a named generic and then a lambda, from the solved call through
   member reach, instancing and entry selection to the dispatch. Do it once through a value call
   and once through a list method's callback. Name the first table whose key cannot tell the two
   obligations apart, and key it by what differs at the place that writes it. No reader changes.
   Acceptance: the program prints both results, the hole and three-call spellings run, the
   identity-masked variants with an observable side effect print it, and reversing the call order
   changes nothing.
2. **The plan on the call.** The builder mints the plan id, the decision fills it, and lowering
   reads it. The `fnrepCallSig == crSig` comparison in `callRef` and `lowerMapFilter` is deleted.
   The run-time `$closure_k` test stays only where the plan says `EntryOrOwn`. Acceptance: the A/B
   over every `@run` program is unchanged except for named improvements. A fault that leaves a
   plan id unfilled is refused by rule 11's finished clause, through
   `tests/vl/fnrep_flip_verify.test.vl`'s fault channel.
3. **Rule 11 over every value call.** Coverage and calling convention as above. This is the check
   that does not read the producer, which
   [`bundle-at-creation`](bundle-at-creation.md) step 2 and
   [`member-at-signature`](member-at-signature.md) step 1 left owed. It lands as one check, not
   two. Fault injections it must refuse, each through the existing fault channel:
   - two entries with one `$fnsig` and different results swapped;
   - a Tag arm missing;
   - a field index of another `$closure_k` arity;
   - two closures sharing a unit with different captured values, one called through the other's
     environment;
   - one nested generic's instance under two enclosing keys, swapped;
   - an argument that writes the callee's variable, staged after the head.
4. **Reach keyed by creation.** `reachSets` and `reachSites` key a member by (creation, enclosing
   instance) and keep `srcKey` as a projection of that key. `lostGuard` and `convRefuse` read the
   verifier's obligation, and are deleted once no Tag call is built outside a plan.
5. **Demands from reach.** A member's instance at a signature is demanded where some call at that
   signature has the member in its obligation. Demands read the IR walk's reach. An instance first
   demanded after the build is built in a further round, and that round's new edges are walked
   until no demand is added. No reach is computed in the check-time composition, which would be a
   second producer of it. This replaces the class-wide product of `acClassDemands`. Storage stays
   class-wide (one class, one storage), so a field no reaching creation fills holds a trap stub.
   Measured before and after: demanded pairs, units built, adapters and bundle fields, rounds, and
   the self-compile fuel. Acceptance:
   - a parameter copied into a second place that is reassigned and called at one type, while the
     parameter itself is called at another, runs;
   - a real shared cell, written through one alias and called through the other, runs;
   - a function stored at a siteless or escaping slot, and one passed through an extern, keeps its
     instance at every signature its class is called at.
6. **The spelled entry key.** The hold that keeps a class at today's storage while another class
   holds a place with the same rendered function type (`held-higher`, keyed by `tyToStrUser`) is
   replaced: the shared entry it protects is found, and both the entry's producer and its users are
   keyed by the interned sealed signature and the class. Changing only the guard's comparison would
   not be enough. Acceptance: adding an unrelated higher-order function with the same rendered open
   signature, or changing how a type is printed, moves no class and no entry.

## Open questions

- Whether the fixpoint rounds of step 5 settle in one or two rounds on the corpus and the
  self-compile, or whether demands need the check-time classes
  ([`place-sig`](place-sig.md)) as a seed that the IR walk then only narrows.
