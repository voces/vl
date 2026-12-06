# A class's member is called at the call's signature (`member-at-signature`)

[Architecture](../README.md) › [Proposals](README.md) › `member-at-signature`

**Status:** planned

**Spec:** [T8.3](../../spec/types.md#t8-3) (a function used at another function type behaves
exactly as a hand-written wrapper would); no new rule.

**Invariant.** Every call through a class [`fnrep`](../fnrep/README.md) decides, at signature `s`,
reaches for each member unit `u` a unit whose sealed signature, parameters and result, is `s`:
`u` itself, or the generic member's instance, when its sealed signature is `s`; else one
conversion unit `u@s` over `u` (or over the member's instance at `s`'s parameters), which delivers
`s`'s parameters to the callee's and the callee's result to `s`'s result. There is one `u@s` per
member unit and signature, whatever site the value was delivered at.

## Prevents by construction

A call through a decided class at its own signature reaching a member built at another one, in its
parameters, its result or both: an indirect call whose type check fails, or a direct call whose
result has another rep. Today the conversion is a per-site adapter the check writes into the
delivery's source; a site the check does not adapt (a value inside a generic body, a join's tail,
an arm of a union) gets none, and the call meets the member's own signature.

## Interface

- **Producer of the demand:** `compiler/ir_fnrep.vl:irFnrepDecide`. A class's member units and its
  signature set `S` are known there (step 3 of the fnrep page). For each member unit `u` and each
  `s` in `S` where `creationUnitAt` finds no unit whose full sealed signature is `s`, the decision
  records the demand `(u, s)`. `instOf` keys a generic member's instance by the call's parameters,
  so the demand compares the instance's result with `s`'s too.
- **Producer of the unit:** the IR builder builds each demanded `u@s` before the rebuild, as an
  `IrFn` of `s`'s parameters whose body calls `u` and returns the result. Each parameter and the
  result cross by the delivery conversion every other move uses ([`built-ty`](built-ty.md)), so no
  conversion is written for this unit alone; it converts parameters, the result, or both. A
  capturing member's `u@s` is built in `u`'s frame and shares its environment.
- **Readers:** `creationUnitAt` answers `u@s` for a demanded pair, so the decided call path reads it
  unchanged: `flipArmsOf`, read by the builder through `irFnrepFlipArms` for a Direct or Tag call,
  and the table index a Closure creation stores for its class's one signature. The legacy
  co-readers `compiler/wasmEmit.vl:tagDispatchArms` (the check-time tag set) and
  `compiler/emit_bundle.vl:bundleFieldOfCall` (the legacy bundle record) serve held classes and are
  not changed; the decision does not decide Bundle, so a decided Closure class called at several
  signatures stays held until FNREP R2's bundle step.
- **The adapted value (step 6):** the check writes, at each site its adapter rewrites
  (`fvaAdapt`, `fvaAdaptNullable`, `fvaAdaptCovRead`), the value node the adapter delivers; the
  walk reads it to record a move, and the builder reads it to build the value for a decided class.
  It is deleted with the adapter at FNREP R4.
- **Checked by:** verifier rule 11 (`compiler/ir_verify.vl:irVerifyFlips`) gains a check that does
  not read the producer: each arm's callee unit's sealed signature equals the call's signature, and
  so does the unit a Closure creation stores. A unit at another signature is refused at build.

## How it would be built

1. `irFnrepDecide` records the demands on the full sealed signature; `creationUnitAt` answers the
   demanded unit.
2. The IR builder builds the demanded units after the decision and before the rebuild, in the
   order the decision listed them.
3. Verifier rule 11 gains the signature check.
4. The hold that keeps a Direct class whose member's set legacy holds untagged elsewhere
   (`held-shared-set`) is measured on the corpus: a Direct class marks no set, so the hold is
   lifted for it unless the measurement shows a reader that needs it.
5. A union with one function arm is recorded as a place of the class, so a call through the arm
   joins `S`; measured on the corpus before it lands.
6. Then, as its own change, the retirement: the check records, at each site its adapter rewrites,
   the value node the adapter delivers, one column generalising the eta sites' value
   (`compiler/check_elab_cap.vl:fnTagEtaValueAt`). The walk reads that column to record the site
   as a move of the value into the destination, not a creation of the adapter lambda, and the
   builder, for a decided class, builds the value, not the lambda. Neither reads the adapter's
   shape.

A held class keeps today's storage and today's adapter. Steps 1 to 3 alone make the invariant hold
for every decided Direct and Tag class; a site the check adapted is already a member at `s`, so no
demand is made there and the two producers never act on one pair.

Step 6 retires, for every class the decision owns, the walk's creation record of the adapter
lambda built by `compiler/check_assignable.vl:fvaAdapt`, `fvaAdaptNullable` and `fvaAdaptCovRead`,
and its rebuild: the class's `u@s` is the conversion.

Left until FNREP R4, which deletes them with the last hold: the check still writes the adapter for
every delivery, since it runs before the decision; `compiler/check_core_state.vl:fvaAdaptedFrom`
and its reader `compiler/emit_elab.vl:eplBoundOf`, which the elaboration reads before the decision
exists; and the check's own readers of the rewrite (`fvaBuilt`, the eta notes). When R4 deletes
them, the slot walk's bound (`eplBoundOf`) still needs the type a value enters its conversion at:
it then reads `u@s`'s source type through one reader, or a hole maker's lambda delivered at a
wider result loses its own result and traps.

Acceptance: once steps 1 to 5 land, the class's neighbours run with the decision on: a generic
member at a wider result, a parameter-only widening, a Tag class of two members, a result
position and an alias inside the generic. A container place stays held. The A/B over every `@run`
program is unchanged except named improvements. The pins of the adapter's bound,
`tests/cases/generics/generic-maker-lambda-delivered-at-wider-numeric-result.vl` and
`tests/cases/closures/hole-maker-value-used-at-two-results.vl`, keep running at every step.

## Open questions

- Whether step 4's measurement finds a reader of `held-shared-set` that a Direct class needs.
- Whether step 5's union arm place joins classes that today decide apart, measured on the corpus.
