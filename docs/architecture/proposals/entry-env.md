# A converting entry forwards its closure's environment (`entry-env`)

[Architecture](../README.md) › [Proposals](README.md) › `entry-env`

**Status:** planned.

**Spec:** [T8.3](../../spec/functions.md#t8-3) (a function used at another function type behaves
exactly as a hand-written wrapper would) and [T8.4](../../spec/functions.md#t8-4) (it keeps its
identity through every conversion and move); no new rule.

**Invariant.** Every address-taken unit is reached from the table only through its entry, which
takes the closure's environment word, passes it to the unit where the unit has one, and converts
the unit's decided result to the `$fnsig`'s result.

## Prevents by construction

FNREP's `held-result` hold (`compiler/ir_fnrep.vl:valueResultsAgree`, `entryConverts`) keeps a
class's result at today's storage where a unit carries an environment: its table entry is the unit
itself, typed at the `$fnsig` (`compiler/emit_sections.vl:frameFunctionSection`), so its body must
return the `$fnsig`'s result and nothing sits between to convert a decided one. A unit without an
environment already has an entry (`compiler/ir_build.vl:buildThunk`); the two kinds of unit are
reached through two shapes, and only one of them converts.

## Interface

- `compiler/emit_sections.vl:collectCloThunks`: every address-taken unit gets an entry, with or
  without an environment; every unit is declared at its own functype, never the `$fnsig`.
- `compiler/ir_build.vl:buildThunk`: parameter 0 is the closure's environment word, passed to the
  target as its environment where the target has one (`caEnv`), else dropped as today.
- `compiler/ir_build.vl:thunkMembersTaken`: a converting entry's members are taken whether or not
  they carry an environment.
- `compiler/ir_fnrep.vl:entryConverts`: no environment clause.

## How it would be built

1. One entry: drop `!fnHasEnvParam` from `collectCloThunks` and `thunkMembersTaken`, delete the
   `$fnsig` arm of `frameFunctionSection`, and let `buildThunk` forward parameter 0 to a target
   with an environment. A `cloLifted` unit takes its captures as parameters and is never
   address-taken, so it keeps its own functype as today. `entryConverts` drops its environment
   clause, and `held-result`'s gap sentence for it goes. Cost: one `return_call` per closure call
   into a capturing unit, measured on the generated-code and fuel ratchets.

Acceptance: the `held-result` controls in `scripts/fnrep-shadow/` and the rows the gap names.

## Status and gaps

- A class with a capturing member stays held: the entry forwards its own unit's environment, and
  nothing proves that word is the one a capturing member's id was made with. `sharesEnv` relates
  two units of one declaration and shows equal environment layouts only, not provenance across
  declarations, so a member made in one invocation of a parent can reach a unit entered with
  another's environment.
- `member-at-signature`'s conversion thunks (`buildConvThunk`) are a second entry shape, reached
  from the table for a member at another signature; folding them into this entry is open.

## Open questions

- (a) Is each captured call (`compiler/ir_build.vl:capturedCallRhs`, a fresh closure of the unit
  called through the table at its `$fnsig`) a value call the builder lets (`irBLetTempTy`), so
  `valueResultsAgree` counts it converted back? If not, `held-result` still applies there.
  (b) Should a captured call become a direct `call` of the unit at its own functype with the
  fresh environment, dropping the closure allocation and the entry hop?
- A capturing member's closure made in the entry: what fact, and which producer, proves the
  forwarded environment is the member's own (for example, the member is created in the unit's
  body from the unit's environment alone), and what builds that closure in an entry with no named
  locals (`compiler/ir_lower.vl`'s closure maker reads a frame).
