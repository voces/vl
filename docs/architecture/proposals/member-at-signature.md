# A class's member is called at the call's signature (`member-at-signature`)

[Architecture](../README.md) › [Proposals](README.md) › `member-at-signature`

**Status:** partial

**Spec:** [T8.3](../../spec/functions.md#t8-3) (a function used at another function type behaves
exactly as a hand-written wrapper would); no new rule.

**Invariant.** Every call through a class [`fnrep`](../fnrep/README.md) decides, at signature `s`,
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
`??`.

## Interface

- **Direct and Tag classes:** the invariant holds today by the decided call path. `flipArmsOf`
  records each member's unit at the call's signature (`creationUnitAt`), and the builder's arm
  (`compiler/ir_build.vl:flipArm`) calls that unit through `directCallAt`, which delivers each
  argument at the unit's parameter rep, and converts the unit's result to the call's rep
  (`tagArmConverted`), so the conversion is made per arm, at the call.
- **Closure classes:** a decided Closure class stores a table index, called through
  `call_indirect` at the call's signature, so a member at another signature needs a conversion
  unit `u@s`: an `IrFn` of `s`'s parameters calling `u`, one per member unit and signature,
  sharing a capturing member's environment, with a table entry of its own that the Closure
  creation's stored index reads. `compiler/ir_fnrep.vl:irFnrepConvNote` demands one
  (`compiler/fnrep_state.vl:fnrepConvSet`) per member unit and call signature `s` its unit does
  not have, that the member's own type is assignable to (T8.3); the entries take table slots after every function's
  (`compiler/fnrep_conv.vl`), the IR builds each unit (`compiler/ir_build.vl:irClaimConvThunk`),
  and the creation stores its entry's id (`compiler/ir_lower.vl:closureIdsAt`). A function's own
  entry is unchanged, so every other reader of it (a builtin's callback, a direct call of a
  captured function) still meets the member's own signature.
- **Legacy co-readers:** `compiler/wasmEmit.vl:tagDispatchArms` (the check-time tag set) and
  `compiler/emit_bundle.vl:bundleFieldOfCall` (the legacy bundle record) serve held classes; the
  decision does not decide Bundle, so a decided Closure class called at several signatures stays
  held until FNREP R2's bundle step.
- **Checked by:** a Direct or Tag arm is checked today by verifier rule 2, which checks each arm
  call against its callee's signature and the `let`'s rep. Verifier rule 11
  (`compiler/ir_verify.vl:irVerifyFlips`) gains a check that does not read the producer: a
  Closure creation's stored unit, legacy-built or rebuilt, has the sealed signature of every call
  through its class, so a unit at another signature is refused at build.

## How it would be built

1. Verifier rule 11 gains the Closure-signature check, which turns the Closure gap above from a
   trap into a build refusal until step 3 lands.
2. A union with one function arm is recorded as a place of the class, so a call through the arm
   joins `S`; measured on the corpus before it lands.
3. The conversion unit for a decided Closure class, demanded by
   `compiler/ir_fnrep.vl:irFnrepConvNote` after the decision for each member unit and call
   signature its unit does not have, and read by the Closure creation's stored index.
4. Then, as its own change, the retirement: the check records, at each site its adapter rewrites,
   the value node the adapter delivers, one column generalising the eta sites' value
   (`compiler/check_elab_cap.vl:fnTagEtaValueAt`). The walk reads that column to record the site
   as a move of the value into the destination, not a creation of the adapter lambda, and the
   builder, for a decided class, builds the value, not the lambda. Neither reads the adapter's
   shape. It retires, for every class the decision owns, the walk's creation record of the
   adapter lambda built by `compiler/check_assignable.vl:fvaAdapt` (with its per-instance rule at
   an enclosing generic's open destination, `compiler/check_assignable.vl:fvaGenAtDiffers`),
   `fvaAdaptNullable` and `fvaAdaptCovRead`, and its rebuild.

A held class keeps today's storage and today's adapter, which a delivery inside a generic body
gets only for the sources named above. The classes held because their storage is a fact of the type close at FNREP R4,
which moves storage out of the type: `held-shared-set` (a Direct or Tag class's set is marked
tagged, and every node typed with that set, places or not, would read it so; a hold narrowed to
the class's places loses runs) and `held-keyed-plain`.

Left until FNREP R4, which deletes them with the last hold: the check still writes the adapter for
every delivery, since it runs before the decision; `compiler/check_core_state.vl:fvaAdaptedFrom`
and its reader `compiler/emit_elab.vl:eplBoundOf`, which the elaboration reads before the decision
exists; and the check's own readers of the rewrite (`fvaBuilt`, the eta notes). When R4 deletes
them, the slot walk's bound (`eplBoundOf`) still needs the type a value enters its conversion at:
it then reads the conversion's source type through one reader, or a hole maker's lambda delivered at a
wider result loses its own result and traps.

Acceptance: a call through a one-function-arm union whose class is decided runs (step 2); a
capturing closure delivered through a generic's function parameter or result and called at a
wider result, a wider parameter or a numeric widening runs (step 3); the A/B over every `@run`
program is unchanged except named improvements. The pins of the adapter's
bound, `tests/cases/generics/generic-maker-lambda-delivered-at-wider-numeric-result.vl` and
`tests/cases/closures/hole-maker-value-used-at-two-results.vl`, keep running at every step.

## Status and gaps

Step 3 is built for capturing creations; the gaps, each removed by the step named:
- A creation whose class calls it at two signatures keeps its function's own entry and traps at
  the other; its demand is one unit per signature, which a creation storing one id cannot read
  until the class is a Bundle (FNREP R2's bundle step).
- A class with a call inside a keyed instance demands nothing: that call's key is read from the
  template's node (FNREP R4, which keys the call by the instance).
- A creation written by `compiler/wasmEmit.vl:emitClosureValueCore` (a capture-free closure) or by
  `compiler/ir_lower.vl:makeCloCell` (a function-value cell) stores its function's own id; the
  demand is filtered to the environment path (`crCapturing`) to match. Removed when those writers
  read `fnrepConvAt` (step 3, one id writer).
- A demand is made only for a class the decision decided Closure and holds nothing of, every call
  through which is at one signature (the gaps above remove the rest).

## Open questions

- Whether step 2's union arm place joins classes that today decide apart, measured on the corpus.
