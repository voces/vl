# A class's member is called at the call's signature (`member-at-signature`)

[Architecture](../README.md) › [Proposals](README.md) › `member-at-signature`

**Status:** planned

**Spec:** [T8.3](../../spec/types.md#t8-3) (a function used at another function type behaves
exactly as a hand-written wrapper would); no new rule.

**Invariant.** Every call through a class [`fnrep`](../fnrep/README.md) decides, at signature `s`,
reaches for each member `m` a unit whose sealed signature is `s`: `m`'s own unit when its
signature is `s`, a generic `m`'s instance keyed at `s`, else one conversion unit `m@s` the
decision demands, whose body delivers `s`'s parameters to `m`'s and `m`'s result to `s`'s result.
There is one `m@s` per member and signature, whatever site the value was delivered at.

## Prevents by construction

A call through a function place at its own signature reaching a member built at another one: an
indirect call whose type check fails, or a direct call whose result has another rep. Today the
conversion is a per-site adapter the check writes into the delivery's source; a site the check
cannot see as a delivery at a wider type (a value inside a generic body, a join's tail, an arm of
a union) gets none, and the call meets the member's own signature.

## Interface

- **Producer of the demand:** `compiler/ir_fnrep.vl:irFnrepDecide`. A class's members and its
  signature set `S` are known there (step 3 of the fnrep page). For each member `m` and each `s`
  in `S` where `creationUnitAt` finds no unit whose sealed signature is `s`, the decision records
  the demand `(m, s)`; `instOf` stops answering a non-generic member's own unit at a signature it
  does not have.
- **Producer of the unit:** the IR builder builds each demanded `m@s` before the rebuild, as an
  `IrFn` of `s`'s parameters whose body calls `m`'s unit and returns the result. Each parameter and
  the result cross by the delivery conversion every other move uses
  ([`built-ty`](built-ty.md)), so no conversion is written for this unit alone. `m@s` captures
  what `m` captures: for a capturing member it is built in `m`'s frame and shares its environment.
- **Readers:** `creationUnitAt` answers `m@s` for a demanded pair, so every consumer of a member's
  unit at a call's signature reads it unchanged: the Direct call (`singleUnitAt`), the Tag arm
  (`compiler/wasmEmit.vl:tagDispatchArms`), the table index a Closure creation stores, and each
  Bundle component (`compiler/emit_bundle.vl:bundleFieldOfCall`). A Closure class at one
  signature stores `m@s`'s index; one at several is a Bundle, as today.
- **Checked by:** verifier rule 11 (`compiler/ir_verify.vl:irVerifyFlips`) already requires each
  arm to call the member's unit at the call's signature; it gains the same check for a Direct call
  and a Closure creation's stored index, so a unit at another signature is refused at build.

## How it would be built

1. The walk records a check-built adapter (a site in `fvaBuilt`) as a move of the adapted value
   into the destination, not as a creation of the adapter lambda. The adapter's conversion is then
   the class's `m@s`, and its lambda is not built for a decided class.
2. `irFnrepDecide` records the demands; `instOf` returns the member's unit only at its own
   signature; `creationUnitAt` answers the demanded unit.
3. The IR builder builds the demanded units after the decision and before the rebuild, in the
   order the decision listed them.
4. Verifier rule 11 covers Direct calls and Closure creations.
5. A held class keeps today's storage and today's adapter; nothing changes for it.

It retires, for every class the decision owns:

- the per-site adapters `compiler/check_assignable.vl:fvaAdapt`, `fvaAdaptNullable` and
  `fvaAdaptCovRead`: their lambda is neither a member nor built, and their conversion is the
  class's `m@s`;
- `compiler/check_core_state.vl:fvaAdaptedFrom` (#12218, #12222), the type a value enters the
  adapter at, read by `compiler/emit_elab.vl:eplBoundOf`: it exists because the adapter rewrites
  the source node, and is redundant wherever no adapter is written.

The check cannot know which classes the decision will own, so it still writes the adapter for
every delivery until FNREP R4, which deletes `fvaAdapt`, its two helpers and `fvaAdaptedFrom`
with the last hold. Each step removes a reader of the adapter's output, never adds a producer
beside it.

Acceptance: D18771 and D18780, each spelling in their grading lists, run with the decision on;
the A/B over every `@run` program is unchanged except named improvements; no adapter lambda is a
member of a decided class (`scripts/fnrep-shadow.vl` counts them, and the count is zero).

## Open questions

- D18771's class is held today (`held-shared-set`: the member's set is held untagged elsewhere).
  A Direct class marks no set, so whether that hold should apply to it at all is measured first;
  if it must stay, D18771 stays open against this step.
- D18780's call place is a union with one function arm. Whether the walk records that arm as a
  place of the class, so its call signature joins `S`, is measured on the corpus before step 2.
- Whether `m@s` for a member whose parameters convert but whose result is the same (a narrower
  parameter type) is ever demanded, or every such delivery is refused at check by T8.3's
  parameter condition.
