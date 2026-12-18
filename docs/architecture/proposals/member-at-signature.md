# A class's member is called at the call's signature (`member-at-signature`)

[Architecture](../README.md) › [Proposals](README.md) › `member-at-signature`

**Status:** partial

**Spec:** [T8.3](../../spec/functions.md#t8-3) (a function used at another function type behaves
exactly as a hand-written wrapper would) and [T8.4](../../spec/functions.md#t8-4) (it keeps its
identity through every conversion and move); no new rule.

**Invariant.** Every call through a class [`fnrep`](../fnrep/README.md) decides, holds, or leaves
undecided at closure storage, at signature `s`,
reaches each member at `s`: its unit, or the generic member's instance, when that unit's sealed
signature (parameters and result) is `s`; else that unit with `s`'s parameters delivered to it and
its result delivered to `s`'s result, by the delivery conversion every other move uses
([`built-ty`](built-ty.md)). Whatever site the value was delivered at, the conversion is the
class's, made at the call, never the delivery site's.

## Prevents by construction

A call through a decided class at its own signature reaching a member built at another one, in its
parameters, its result or both: an indirect call whose type check fails, or a direct call whose
result has another rep. Today the conversion is a per-site adapter the check writes into the
delivery's source; a site the check does not adapt gets none, and the call meets the member's own
signature. Inside a generic body the check adapts a set's value and a named generic per instance,
but not a hole function, a `const` naming a generic, a field read of one, or the left operand of
`??`. A call through a class whose members return different types (T9.14's join) has no member's
signature to borrow: written at one member's, it reaches the others at their own result.

## Interface

- **Direct and Tag classes:** the invariant holds today by the decided call path. `flipArmsOf`
  records each member's unit at the call's signature (`creationUnitAt`), and the builder's arm
  (`compiler/ir_build.vl:flipArm`) calls that unit through `directCallAt`, which delivers each
  argument at the unit's parameter rep, and converts the unit's result to the call's rep
  (`tagArmConverted`), so the conversion is made per arm, at the call.
- **Closure classes:** a class stored as closures (decided Closure, or held or left undecided at
  today's closure storage) stores a table index, called through
  `call_indirect` at the call's signature, so a member at another signature needs a conversion
  unit `u@s`: an `IrFn` of `s`'s parameters calling `u`, one per member unit and signature,
  sharing a capturing member's environment, with a table entry of its own that the Closure
  creation stores beside its own. `compiler/ir_fnrep.vl:irFnrepConvNote` is the one producer:
  for a class every call through which the walk recorded (`unseenCallClasses`: no
  extern's call, no place in a declined unit, no declined caller of its result, and none of these in a
  class whose slot it is), with no call node another class's call shares, it takes the class's call keys
  `s₀ … sₖ₋₁`, each the `$fnsig` type the builder wrote the call at (`RCallRef.crSig`, which the
  walk records as `vcFnsig`; a list's `map` or `filter` calling its callback, the loop's
  `RMapFilter.hfSig`), whatever path wrote it, with one type per key. Where the callee's type names
  no one signature and it is stored as closures (`compiler/fnrep_call_key.vl:callKeyedOwn`: the
  check notes its set's results split, an instance's fact for the call or the template call it
  copies finds them split, or the check left the callee's type open), the key is the call's own
  signature, which
  `compiler/emit_classify.vl:cloCallSigKey`, the one key producer, answers first from
  `callOwnSigKey`: each parameter the
  callee's type closes, else the argument's type (`ikSlotArgs`), and the call's checked result,
  T9.14's join; the walk records its type (`callOwnSigTy`, `vcKeyTy`). Any other key's type is the
  callee operand's type as the builder typed it in the unit's own frame
  (a keyed instance's included), and only where that type names the call's `$fnsig`; never a
  place's type, since a shared container row may join unrelated record types. It gives each
  recorded creation, a set id's conversion's member closure included
  (`compiler/ir_fnrep.vl:tagCloCreations`), one entry per key (`compiler/fnrep_state.vl:fnrepBundleSet`): its unit's own where `sᵢ` is its
  key, else a conversion entry (`fnrepConvSet`) where its own type is assignable to `sᵢ`'s (T8.3),
  else, for a member whose declaration has no environment, a conversion entry to its unit at `sᵢ`,
  or, for a capturing member, to its lambda's unit at `sᵢ` that shares the creation's environment
  (`compiler/ir_fnrep.vl:keyUnitIn`, `memberUnitAtTy`, `sharesEnv`), else its own. A conversion entry whose unit returns a tagged set's id converts it to the
  closure of the member's unit at the entry's result: a generic member's is the unit keyed at
  that result's parameters (`compiler/ir_fnrep.vl:memberUnitAtTy`, through `instOf`'s key lookup),
  which mono builds for each maker the check notes converted there (`fnTagConvNote`). The decision reads a class's outcome through its live root, since the walk joins
  after it. The entries take table slots after every function's (`compiler/fnrep_conv.vl`), and
  the IR builds each unit (`compiler/ir_build.vl:irClaimConvThunk`). A creation given entries,
  with or without an environment (`compiler/ir_lower.vl:makeClo` through `closureIdsAt`), stores
  `$closure_k`: `env`, its unit's own `id`, `decl`, then the `k` entries, the final WasmGC
  subtype of `$closure` (declared open only then), one heap type per `k` minted by the decision.
  Every place keeps `(ref $closure)` storage, so a move is the identity and a union box, a cell, a
  container row and `==` (`env`, `decl`) are unchanged. A call through the class reads its key's
  field (its call plan, `fnrepCallPlan`, whose id the call takes when it is built and whose
  contents the decision writes after, since a unit's IR is built before the decision; a plan whose
  key is not at the `$fnsig` type the call was built at is an internal error; a list method's
  loop, `compiler/ir_lower_ref.vl:mfLoopTail`, reads it the same way):
  `compiler/fnrep_conv.vl:callRefBundleTail` tests the
  closure for `$closure_k` and reads entry `i`, else its `id`. A value no recorded creation made
  (a cell's, legacy's `emitClosureValueCore`, a named function's id) is the plain `$closure`, so
  the call meets its own entry, as before this step. A call reads field `i` of any `$closure_k`
  (one heap type per `k`, which WasmGC canonicalises across classes anyway); that is correct
  because every `$closure_k` value reaching the call was created in its class, which the producer
  shows closed under moves (`unseenCallClasses`, the live-root and shared-call-node exclusions). `id` is never a conversion entry, so a
  reader outside the class (a union unbox, a direct call of a captured function) meets the
  member's own signature. A class called at several signatures is the
  Bundle of [`fnrep`](../fnrep/README.md) "Decide"; `k = 1` is the single-signature case.
- **Legacy co-readers:** `compiler/tag_set_at.vl:tagCallArms` (the decided call storage, else the check-time tag set) and
  `compiler/emit_bundle.vl:bundleFieldOfCall` (the legacy bundle record, which splits its value
  per signature before a call) serve held classes. They write no `$closure_k`, and a call they
  build reads a field only where its key's type is the one the decision recorded.
- **Checked by:** a Direct or Tag arm is checked today by verifier rule 2, which checks each arm
  call against its callee's signature and the `let`'s rep. Verifier rule 11
  (`compiler/ir_verify.vl:irVerifyFlips`) gains a check that does not read the producer: a
  Closure creation's stored unit, legacy-built or rebuilt, has the sealed signature of every call
  through its class, so a unit at another signature is refused at build.

## How it would be built

1. Verifier rule 11 gains the Closure-signature check, which turns the Closure gap above from a
   trap into a build refusal until step 3 lands. Built first in the producer for generic and
   hole members; the independent rule-11 check, which does not read the producer, still lands
   with [`bundle-at-creation`](bundle-at-creation.md) step 2.
2. A union's function arm is a place of the class, and the walk reads every read out of the box,
   its narrowed read (`RBoxNarrow`) included, as a move out of the arm, so a call through the arm
   joins `S`.
3. The conversion unit for a decided Closure class, demanded by
   `compiler/ir_fnrep.vl:irFnrepConvNote` after the decision for each member unit and call
   signature its unit does not have, and read by the Closure creation's stored index.
   A class called at several signatures stores an entry per key (the Bundle, FNREP R2's bundle
   step), in the same producer.
4. Then, as its own change, the retirement: the check records, at each site its adapter rewrites,
   the value node the adapter delivers, one column generalising the eta sites' value
   (`compiler/check_elab_cap.vl:fnTagEtaValueAt`). The walk reads that column to record the site
   as a move of the value into the destination, not a creation of the adapter lambda, and the
   builder, for a decided class, builds the value, not the lambda. Neither reads the adapter's
   shape. It retires, for every class the decision owns, the walk's creation record of the
   adapter lambda built by `compiler/check_assignable.vl:fvaAdapt` (with its per-instance rule at
   an enclosing generic's open destination, `compiler/check_assignable.vl:fvaGenAtDiffers`),
   `fvaAdaptNullable` and `fvaAdaptCovRead`, and its rebuild.

A held class, and a class the decision leaves undecided, keeps today's storage and today's adapter, which a delivery inside a generic body
gets only for the sources named above; at a closure creation that storage is a closure, so such a
class every call through which the walk recorded takes conversion entries like a decided Closure
class. The classes held because their storage is a fact of the type (`held-shared-set`: a Direct
or Tag class's set is marked tagged, and every node typed with that set, places or not, would read
it so) keep the hold itself until FNREP R4, which moves storage out of the type.

Left until FNREP R4, which deletes them with the last hold: the check still writes the adapter for
every delivery, since it runs before the decision; `compiler/check_core_state.vl:fvaAdaptedFrom`
and its reader `compiler/emit_elab.vl:eplBoundOf`, which the elaboration reads before the decision
exists; and the check's own readers of the rewrite (`fvaBuilt`, the eta notes). When R4 deletes
them, the slot walk's bound (`eplBoundOf`) still needs the type a value enters its conversion at:
it then reads the conversion's source type through one reader, or a hole maker's lambda delivered at a
wider result loses its own result and traps.

Acceptance: a call through a one-function-arm union whose class is decided runs (step 2); a
closure creation delivered through a generic's function parameter or result and called at a
wider result, a wider parameter or a numeric widening runs (step 3); the A/B over every `@run`
program is unchanged except named improvements. The pins of the adapter's
bound, `tests/cases/generics/generic-maker-lambda-delivered-at-wider-numeric-result.vl` and
`tests/cases/closures/hole-maker-value-used-at-two-results.vl`, keep running at every step.

## Status and gaps

Step 1 is built only as the refusal below, for every member at a call keyed at its own signature
and for generic and hole members at any other; the verifier check lands
with [`bundle-at-creation`](bundle-at-creation.md) step 2. Step 2 is built. Step 3 is built, for
one key and for several (the Bundle), for closure creations in a class stored as closures whose
calls the walk all recorded; the gaps, each removed by the step named:
- A class with a place in a list element, a map value or a captured cell is not decided (FNREP
  R2c and R2d); it keeps today's closure storage and takes entries as a held class does.
- A callback a list method's loop builds is a recorded creation with no creation node, so it
  stores its own entry. Its place has no move and no call, because the loop's moves reach the unit
  at its slot directly. It goes when the loop builds its closure through `RMakeClo`.
- A value call the decision finds no unit for (`noInstCall`) records no move for its arguments or
  result and marks their classes unseen nowhere. It goes with FNREP R4, when a callee's type is its
  instance's.
- A member with no entry at a key (its own type not assignable to the key's and no unit there
  that takes its environment, or a lifted member
  or one with no closure signature of its own) stores its own entry there, and a call at that
  key meets its own signature.
- Where that member is not a maker's lambda (adapted at each delivery the check adapts) and its
  creation reaches the call by sites or no creation does, the build is refused at the call, after
  the decision (`compiler/ir_fnrep.vl:convRefuse`), in a class taking no entries too: at a call
  keyed at its own signature for any member of its class, whatever the class's places or decision,
  which is step 1's signature check run in the producer, so the builder writes such a call without
  asking whether its class will take entries; at any other call only for a generic or hole member,
  until reach is per instance (FNREP R4), since two instances sharing a call node share its class.
  A member with no closure signature of its own is not refused at either. A class with a list
  element place is judged at its element's storage signature where that type is closed: today's
  list storage stores a declared member at its place's element type, not at its recorded creation's,
  so a call at any other signature is refused there. At an open element type the storage is not
  known, and the member is judged only where no unit of it is built at the call's own closed
  signature; storage at the creation's own closes with FNREP R2c. A
  class left out of the producer (unseen, met after the walk, a creation with no closure node) and
  a member with no closure signature are not refused either; they close when those calls are
  walked. The refusal goes with [`bundle-at-creation`](bundle-at-creation.md) step 2, which
  demands the member's instance at each key.
- A call whose key type (its own signature's, else its callee operand's) names another `$fnsig`
  than the one it was built at, or has no type, demands nothing; its class takes no entries. That guard is load-bearing: a hole or
  generic member read through a place the builder types from the template has a callee type
  naming another `$fnsig`, or none, in programs that run (FNREP R4). Verifier rule 11's key check
  ([`bundle-at-creation`](bundle-at-creation.md) step 1) waits for that member's type.
- A member's own type is its creating slot's instance signature (`elabKeySig`) where the slot is an
  instance of the member's declaration whose signature its closure key names, else its declaration's
  type in its unit's frame; a member created in a keyed instance whose template type is open there
  takes its own entry. The instance-signature read is staged: it closes when the producer reads the
  creation's built type, which the walk does not record yet.
- The call's own signature is the key only where `callKeyedOwn` holds; every other call keeps a
  callee-typed key. `cloCallSigKey`'s late open-callee arm (`calleeHoleKeyed`) answers the own
  signature only for an open callee with no set, or one its set dispatches by tag: its key is
  neither interned at collection nor recorded by the walk, so it answers only where that key is
  interned for another reason, and its class demands nothing (the guard below); an open callee an
  earlier arm keys at the template's signature inside an instance meets a member at another
  signature. That remainder joins `callKeyedOwn` with FNREP R4.
- A call an instance's split fact keys at its own signature is judged only by `convRefuse`, so its
  exemptions (above) apply to it.
- An instance's set type binds each member's result variable to the join of the members' results
  (`compiler/emit_elab.vl:elabOutTyVia`, by `tyOfMembers` over the members it reaches), so the
  instance's key reads the set's joined signature; it is built apart from the check's join for the
  call (`holeSetCallRet`), and reading that one join closes with FNREP R4.
- `compiler/wasmEmit.vl:callRefPlainArgsTail` and `callRefSplitKind` still read
  `closureCallSetSplits` and decline a call it splits; an instance's split fact already keys the
  call at its own signature (`callKeyedOwn`). Keying every call at its own signature would move calls
  whose callee's key reads storage a type does not name (a bundle parameter's record token) or a
  frame the builder leaves open; it closes with FNREP R4, when a callee's type is its instance's.
- `compiler/fnrep_state.vl:fnrepConvSet` keeps one entry per slot, key and parameter and result
  types: a key names no closure result's type, so a maker read at `() => (x: i32) => i32` and at
  `() => (x: string) => string` takes two entries at one key.
- A creation through a function-value cell (`compiler/ir_lower.vl:makeCloCell`, and
  `compiler/wasmEmit.vl:emitClosureValueOf`'s cell branch) stores its function's own id: one cell
  serves every read of the function in its frame, so a per-creation id cannot be stored there.
  Unscheduled: it closes when a cell is keyed by the entry it holds.
- A class a call the walk did not record may go through (an extern, a declined unit or a declined
  caller) demands nothing: such a call could hand a `$closure_k` to another class's call, so the
  class is not shown closed under moves; it closes when those calls are walked.
- A declined unit's read of a global or a field the class reaches, and its call of the value, is
  a call the walk did not see that `unseenCallClasses` does not yet mark; latent while no unit the
  decision's classes reach is declined. A start body whose prebuild declines is neither walked
  nor recorded as declined, so a wider-key call in it demands no entry and meets its member's own
  (a module-scope list literal stored at a union element type it was not built at).
- `compiler/ir_fnrep.vl:irFnrepRetype`'s hold for a builtin's callback call (`builtinCallOf`)
  holds a Direct or Tag class this producer serves; its holds for a declined unit and a declined
  caller compute the facts `unseenCallClasses` gives, and read it when the holds go (FNREP R4).
- A member that is a generic or hole function is reached at the call's signature through its
  instance; the demand reads its own type from the template unless its creating slot is an instance
  of it, and demands nothing until the instance's type is read (FNREP R4).
- A call through a function value is keyed at its arguments' types by two producers: the
  elaboration's per-member binding inside an instance (`compiler/emit_elab.vl:elabSetCallRows`,
  which binds each member of a set or open parameter at the arguments' own types), and the IR's
  call key (`compiler/fnrep_call_key.vl:callOwnParts` through `ikSlotArgs`, each parameter type
  the callee closes, else the argument's). Both are removed together by keying such a call at the
  member's delivered arrow: the arrow its creation is delivered at, which is its class's signature.
  A call through a place whose arrow takes a wider parameter (function subtyping: a creation
  delivered at `(x: i32 | string) => …` and called through `(x: i32) => …`) converts at the call,
  through this page's conversion entry. It does not re-key the member, so one creation keeps one
  code entry. The elaboration and the IR must move in one step, because an instance keyed at the
  arrow and called at the arguments' `$fnsig` finds no unit.
  The step waits on [FNREP R4-6](../fnrep/r4-6.md) step 2, which gives the class's signature before
  mono: deleting either producer before it stops programs that run today. Deleting the
  elaboration's alone stops `closures/hole-fn-choices-handed-a-set-at-two-instances.vl`,
  `closures/shared-type-param-generic-and-union-fn-called-at-two-types.vl`,
  `eval-order/stackify-valued-if-arguments-no-temps.vl` and the distilled classes
  `d15068_mix_first_let`, `d15068_mix_first_literal`, `d15068_mix_first_param` and
  `lt_r2a_053` to `lt_r2a_055`; that set keeps running through the step.
