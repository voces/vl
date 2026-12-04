# Function-value representation (`fnrep`)

[Architecture](../README.md) › `fnrep`

**Status:** partial

**Invariant.** Every class of function-holding places joined by moves has exactly one
representation (Direct, Tag, Closure or Bundle), decided once over whole-program IR.

## How it works

A **place** is anything in built IR that holds a function value: a local or parameter of one
`IrFn` instance, a module global, a function's result, a capture cell, and the three container
rows (a record row's field, a list rep's element, a map rep's value). Container rows are keyed by
rep, not by value, so every value of one row shares one place.

The fact is `fnRep(class, S)`, decided after every function's IR is built and before any body is
lowered:

1. **Walk.** As each unit is built, the walk records its places and the moves between them: an
   argument and its parameter, a return and its call's result, a store or load and its field,
   element or map-value place, a capture and its cell, a global read or write. Each creation of a
   function value (a named function read as a value, a lambda, a closure) is recorded as a member
   entering a place.
2. **Unify.** Union-find joins the two ends of every move. A class's **members** are the
   declarations whose values flow into it; its signature set `S` is the sealed signatures of every
   call made through any of its places.
3. **Decide.** The rep is a pure function of the members and their reach: one member with no
   captures is `Direct`; a closed set with no captures is `Tag` (an `i32` member index); a class
   with a capturing member, or one that reaches an extern, is `Closure`. A class called at several
   signatures is a `Bundle`: one value holding one instance per signature, never a widened join.
   `Closure` is correct for any class, so every other choice is an optimisation, never a
   capability.
4. **Rebuild.** The units on either end of an edge into a decided class are built again reading
   the decision. Lowering then reads the rep: Direct is `call $m`, Tag an arm chain of direct calls
   keyed by member index, Closure a load of the table index and `call_indirect` at the call's
   signature (the closure struct is signature-free), Bundle a pick of the component whose sealed
   parameters equal the call's.

A move between two places of one class is the identity by construction: no id-to-closure
conversion, no per-position delivery arm. The two conversions that remain are at a class
boundary: projecting a Closure class onto an extern's parameter, and injecting into a union with
several function arms, where the arm is picked per member.

**The legacy path.** Today the check's tag decision and the late redecide still decide part of
storage. The checker decides which function sets are tagged over the AST, before instances exist;
after the elaboration, a redecide re-runs that decision in rounds until the elaboration mints no
new fact. The whole-program decision owns only classes whose every place is of a kind it already
covers (variables, parameters, results, tag callees, record fields and module globals). It writes
its answer back through the tag decision's own channels, so legacy readers agree. Every other class
is **held** and keeps the legacy storage, and the type still carries storage, read by the tag
query.

## Interface

- **Producers** (write the fact):
  - `compiler/ir_fnrep.vl:irFnrepDecide`: the class decision, over the walk's union-find.
  - `compiler/ir_fnrep.vl:irFnrepRetype`: writes each decided class's rep through the legacy tag
    channels.
  - `compiler/fnrep_state.vl:fnrepResultSet`: the decided storage of a function's result.
  - Legacy: `compiler/check_fn_tag.vl:fnTagDecide` (check time), `compiler/check_fn_tag.vl:fnTagRedecide`
    (after the elaboration, looped by `compiler/emit_sections.vl:elabPrepare`), and the
    elaboration's bundle signatures (`compiler/emit_elab.vl:bundleRecordTyOf`).
- **Readers** (consume it):
  - `compiler/fnrep_state.vl:fnrepResultTyOf`: the IR builder's result chain.
  - `compiler/check_fn_tag_facts.vl:fnTagTyIsTagged`: the legacy query, read across check, emit
    and the rep layer.
  - `compiler/wasmEmit.vl:tagDispatchArms` and `compiler/emit_bundle.vl:bundleFieldOfCall`: Tag
    dispatch and Bundle component choice at a call.

## Entry points

- `compiler/ir_build.vl:irFnrepDecideOnce`: runs the decision once over the prebuild, then drops
  the start bodies it touched so they build again.
- `compiler/ir_fnrep.vl:irFnrepUnit`: records one unit's places, moves and creations.
- `compiler/ir_fnrep.vl:irFnrepDecide`: unifies places into classes and decides each class's rep.
- `compiler/ir_fnrep.vl:irFnrepRetype`: makes legacy readers agree with the decision.
- `compiler/check_fn_tag.vl:fnTagDecide`: the legacy check-time tag decision.
- `compiler/check_fn_tag.vl:fnTagRedecide`: the legacy late decision after the elaboration.
- `compiler/emit_state.vl:fnrepSwitchOn`: whether the whole-program decision overrides legacy
  storage in this build.
- `compiler/fnrep_shadow.vl:setFnrepShadow`: arms the report-only shadow rows (tooling builds).

## How it is checked

- `compiler/ir_verify.vl:irVerifyFlips` (verifier rule 11): each dispatch over a decided Tag class
  tests every member but its final arm's, and each arm calls that member's unit at the call's
  signature.
- After the rebuild, every call site's expected type must equal its callee's, or the build fails
  as an internal compiler error. `tests/vl/fnrep_flip_verify.test.vl` injects faults that the rule
  and this assert must refuse.
- `scripts/fnrep-flip-check.sh` runs every `@run` case with the decision on and off and fails on
  any difference outside `scripts/fnrep-shadow/flip-allow.txt`.
- `scripts/fnrep-shadow.vl` (`--holds-compare`, with `tests/vl-heavy/fnrep_holds.test.vl`)
  ratchets held classes by reason; `scripts/late-demands.vl` ratchets late tag rows; and
  `scripts/arch-ratchets.vl` holds the frozen files' function counts so the legacy path may only
  shrink.

## Prevents by construction

Two places a function value moves between disagreeing on its storage.

## Status and gaps

Partial: the decision runs over whole-program IR, but the check's tag decision and the late
redecide still decide storage for every held class.
- A class with any place in a list element, map value or captured cell is held on legacy storage.
- A class called at several signatures is not decided as a Bundle; the elaboration's bundle record
  still decides it.
- A class with a member that has no instance at one of its call signatures is held, because
  instances are not yet demanded for the class's signatures.
- Storage is still a fact of the type (`fnTagTyIsTagged`), so a reader that asks the type gets the
  legacy answer.
- Direct is also decided outside the class: mono's callback bake and the builder's constant-lambda
  call path choose a direct call from the AST.
- No trap stub exists for a member and signature pair the checker never validated.
- The checker's set judges refuse from check-time set facts that no class analysis feeds; whether
  the class analysis also runs at check is unruled.

## Detail

Planned level-2 topics (pages arrive when the matching docs/internals pages move here):
- place-classes: from `docs/internals/fnrep-design-2026-11-30.md`, `docs/internals/fnrep-r1-plan-2026-11-30.md`, `docs/internals/fn-value-flow-design.md`, `docs/internals/fn-value-instance-set-design.md`
- reps-and-calls (the closure struct, `call_indirect`, Tag dispatch): from `docs/internals/fnrep-design-2026-11-30.md`, `docs/internals/selfhost-lambdas-design.md`, `docs/internals/drain-order-design.md`
- bundles: from `docs/internals/bundle-record-value-2026-11.md`, `docs/internals/bundle-map-union-2026-11.md`, `docs/internals/maker-bundle-record-2026-11.md`
