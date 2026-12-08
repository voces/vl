# Write effects and the narrowing kill (`effects`)

[Architecture](README.md) › `effects`

**Status:** partial

**Invariant.** A call's write effect is a summary of the functions it may run, and a narrowing is
killed only by a write that can reach it.

## How it works

**The fact.** For each function, which places a call to it may write: through each parameter, the
free variables and module bindings it assigns, and the write shapes it applies to what it is
handed. It is decided at check, on demand, once per strongly connected component of the call
graph, from the function's body and the summaries of what that body calls
(`compiler/check_write_effects.vl:fnWriteEffects`,
`compiler/check_write_effects.vl:fnWriteFreePaths`,
`compiler/check_write_effects.vl:fnWriteShapes`). A summary is a set of written parts, or
`opaque` ("writes anything") when it reaches something it cannot resolve.

**Which functions a call may run.** A call naming a declaration runs that declaration. A call
through a binding, or an element or field of one, runs every function stored into it, collected
from the binding's writes (`compiler/check_callee.vl:callFnValueDecls`, over
`compiler/check_write_scan.vl:cwFnValueTargets` and `compiler/check_write_scan.vl:cwPathFnTargets`).
When that set is not known, the call is opaque.

**The narrowing kill.** A narrowing (`if x is K`, a null test, a field or element fact) holds
until something may change what it observed. At each call while a narrowing is live, the checker
asks `compiler/check_narrow_flow.vl:callMayWrite` for the narrowed place: a `const` is never
reassigned; a path asks whether the call can write through it; a bare binding asks whether any
function the call may run assigns it (`compiler/check_narrow_paths.vl:crCallReaches`). A yes
retires the narrowing at the call: a read later in the same statement is refused, naming the
call, and later statements read the declared type. An unresolved callee keeps the refusal
rather than guessing. A module `let` is narrowed by its initializer, so each later call must ask
whether it may write the cell, which takes one linear writer analysis of the module; a `const` is
never narrowed this way and pays nothing.

**Deliveries of a narrowed value.** A value narrowed by `is` fits its narrowed type only by its
current contents, so delivering it at that type is refused only when a later write through its
wider type can reach the delivered value (`compiler/check_narrow_flow.vl:narListDeliveryErr` and
its record twin), asked of the same write summaries.

**Captures.** A nested function that may run outside the call that makes it, by being
returned, stored or handed on, loses every captured path narrowing
(`compiler/check_narrow_flow.vl:crPathCaptureLost`), since no write summary of its maker bounds
what runs before it (spec [N5.3](../spec/narrowing.md#n5-3)). A name narrowed by `is` from its
contents is lost when any of its own field, element or value entries
(`compiler/check_narrow_flow.vl:narFitCompanions`) is lost
(`compiler/check_narrow_flow.vl:crCaptureLosesNarrowing`), so the name rule reads the path rule
and cannot disagree with it.

**Other summaries.** The per-instance effect summary of the getter contract and hover
(`compiler/check_program.vl:esRowFor`) records first write, allocation, host calls and a step
cost. The IR passes use a local per-op effect class
(`compiler/ir_effect.vl:irRhsEffect`: may trap, writes, calls), which treats every call as a
write ([`ir-closed`](ir-closed/README.md)).

This mechanism may merge with the planned reach-writes mechanism once that has a design
([`reach-writes`](proposals/reach-writes.md)).

## Interface

- **Producers** (write the fact): `compiler/check_write_effects.vl:fnWriteEffects`,
  `compiler/check_write_effects.vl:fnWriteFreePaths` (per-function summaries);
  `compiler/check_callee.vl:callFnValueDecls` (the functions a call through a value may run);
  `compiler/ir_effect.vl:irRhsEffect` (the IR's per-op class).
- **Reads** the write sites of [`write-sites`](proposals/write-sites.md): an intrinsic's write is
  `compiler/check_write_effects.vl:weIntrinsicShape`, over
  `compiler/check_intrinsics.vl:intrinsicWrittenArg`.
- **Producer** of the capture loss: `compiler/check_narrow_flow.vl:crPathCaptureLost`; its
  readers are `compiler/check_narrow_flow.vl:crCaptureLosesNarrowing` and
  `compiler/check_narrow_paths.vl:crNoteLostName` (the note).
- **Readers** (consume it): `compiler/check_narrow_flow.vl:callMayWrite` (the narrowing kill);
  `compiler/check_narrow_flow.vl:narListDeliveryErr` (narrowed deliveries); `compiler/ir_dce.vl:irDce`,
  `compiler/ir_bce.vl:irBce` and the other IR passes (what may be deleted or moved).

## Entry points

- `compiler/check_write_effects.vl:fnWriteEffects`: what a call may write through a parameter.
- `compiler/check_write_effects.vl:fnWriteFreePaths`: the free names a function may assign.
- `compiler/check_callee.vl:callFnValueDecls`: the functions a call through a held value may run.
- `compiler/check_narrow_flow.vl:callMayWrite`: whether a call ends a narrowing.
- `compiler/check_narrow_paths.vl:crCallReaches`: the bare-name half of that question.
- `compiler/check_narrow_flow.vl:narListDeliveryErr`: the narrowed-delivery refusal.
- `compiler/ir_effect.vl:irRhsEffect`: the IR's per-op effect class.

## How it is checked

Not checked mechanically as an invariant. Pinned case by case: the narrowing and write-effect
cases under `tests/` and the distilled corpus (`scripts/silent-sweep/distilled/regress.vl`); a
narrowing killed too late shows up as a wrong value there, one killed too early as a refusal in
the capability probes (`scripts/capability-probes.vl`).

## Prevents by construction

A narrowing outliving a write that invalidates it (a wrong value), and a narrowing dying at a call
that cannot touch it (a refusal of a correct program).

## Status and gaps

Partial: summaries exist and the kill asks them, but they are coarse where function values are
involved and the delivery check does not ask them at all.
- A call through a function held in a list, field or call result is charged "writes anything"
  whenever the stored set is not known, which kills every live narrowing. The set comes from
  `compiler/check_callee.vl:callFnValueDecls`, a co-producer that
  [`place-sig`](proposals/place-sig.md)'s `setOf` replaces in its reader switch.
- A narrowed or widened delivery is refused for fear of a later write even when no write can
  reach it; there is no write-reachability fact to ask.
- Three summaries answer "what may this call write" (the narrowing-kill summaries, the
  per-instance effect rows and the IR's per-op class) and nothing ties them together.
- The IR passes do not read callee summaries, so every call ends a cached fact.
- Two capture rules decide names apart from `crPathCaptureLost`: the `crElemNarrowLive` arm of
  `compiler/check_narrow_flow.vl:crCaptureWiden` widens a list name's element narrowing in any
  closure that is not a callback, escaping or not; and
  `compiler/check_capture_widen.vl:crRootLoses` decides a module binding a top-level function
  reads without asking its entries. Each folds into the one rule, entries first.

## Detail

Planned level-2 topics (pages arrive when the matching docs/internals pages move here):
- summaries: from `docs/internals/function-effects-design.md`
- optimizer-consumers: from `docs/internals/effect-summaries-optimizer-design-2026-12.md`
