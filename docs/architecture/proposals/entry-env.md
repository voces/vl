# A converting entry forwards its closure's environment (`entry-env`)

[Architecture](../README.md) › [Proposals](README.md) › `entry-env`

**Status:** planned.

**Spec:** [T8.3](../../spec/functions.md#t8-3) (a function used at another function type behaves
exactly as a hand-written wrapper would); no new rule.

**Invariant.** A unit called through a closure is reached through one entry shape, a converting
entry: it takes the closure's environment word and the call's arguments, calls the unit with that
environment where the unit has one, and converts the unit's decided result to the `$fnsig`'s
result, building any member's closure from that same environment. There is no second entry shape
for a unit with an environment, and no conversion that needs a frame other than the one the
closure carries.

## Prevents by construction

FNREP's `held-result` hold (`compiler/ir_fnrep.vl:valueResultsAgree`, `entryConverts`) keeps a
class's result at today's storage in two cases, both because an entry holds less than the
conversion needs. (a) The unit carries an environment: its table entry is the unit itself, typed at
the `$fnsig` (`compiler/emit_sections.vl:frameFunctionSection`), so its body must return the
`$fnsig`'s result, and no thunk sits between to convert a decided one. (b) A member of the class
captures: an id converts to that member's closure only with the member's environment
(`ir_fnrep.vl:creationUnitAt`, `sharesEnv`), which a thunk that drops its environment word does
not have. Each hold keeps a class at closure storage that could be decided at a tag, and each is
reasoned about one shape at a time.

## Interface

- `compiler/emit_sections.vl:collectCloThunks`: every address-taken unit whose result its closure
  converts (`ir_build.vl:thunkConverts`) gets a converting entry, with or without an environment.
  A unit with an environment is then declared at its own functype, not the `$fnsig`.
- `compiler/ir_build.vl:buildThunk`: parameter 0 is the closure's environment word; it is passed
  to the target as its environment where the target has one (`caEnv`), else dropped as today.
- `compiler/ir_build.vl:irConvert` from an id to a closure (`tagCrossInto`): a capturing member's
  closure takes the environment the entry forwards, which `sharesEnv` already proves is the
  member's.
- `compiler/ir_fnrep.vl:entryConverts`: holds only a unit whose capturing member does not share its
  environment (`sharesEnv` false), which no entry can convert.

## How it would be built

1. Entry: `buildThunk` forwards parameter 0 to a target with an environment; `collectCloThunks`
   admits such a target when `thunkConverts`; the target's own functype replaces the `$fnsig`
   in the function section. `entryConverts` drops its environment clause.
2. Member: `tagCrossInto`'s closure for a capturing member reads the entry's environment where
   `sharesEnv`; `entryConverts` narrows `capR` to members that do not share it.

Each step deletes a clause of `held-result` and its gap sentence. Acceptance: the
`held-result` controls in `scripts/fnrep-shadow/` and the rows the gap names.

## Open questions

- A unit with an environment is also called directly by its captured calls
  (`ir_build.vl:capturedCallRhs`), at its own functype after step 1. Those calls already deliver
  at the callee's parameter types (D19638) and read the unit's decided result, so no caller moves;
  this needs confirming against `cloLifted` units.
- Whether the converting entry can also serve the conversion thunks of
  [`member-at-signature`](member-at-signature.md), whose target carries an environment the same way.
