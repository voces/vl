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

**Which functions a call may run.** A call naming a declaration runs that declaration. A `.`
call in a checked body runs what the checker recorded for it (`compiler/check_callee.vl:memberCalleeFn`, over
[`member-call`](member-call.md)'s rung): a `self`-function, a built-in method, or the value a
field holds. A call
through a binding, or an element or field of one, runs every function stored into it, collected
from the binding's writes (`compiler/check_callee.vl:callFnValueDecls`, over
`compiler/check_write_scan.vl:cwFnValueTargets` and `compiler/check_write_scan.vl:cwPathFnTargets`).
A `.` call one of several overloads takes, on a receiver whose type is still open, runs any of them
(`compiler/check_callee.vl:memberOverloads`), and is opaque when a built-in method shares the name,
since an instance may take that instead. When that set is not known, the call is opaque.
The writer index files a call by name under the declaration the name resolves to, a function or a
binding, so two of one spelling keep separate callers (`compiler/check_write_scan.vl:cwIxRowKey`);
a method call is filed under the function the checker picked
(`compiler/check_write_scan.vl:cwMethodCalls`). A call resolving to neither is shared by spelling.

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

**Deliveries of a narrowed value.** A record, list or map that `is` narrowed by its contents is
read at the narrowed type and never delivered at it (spec [N1.2](../spec/narrowing.md#n1-2)),
whether or not a later write can reach it. `compiler/check_narrow_flow.vl:narWideDecl` answers the
declared type of such a place, or of a field, element or value of one, while the test is in force
(`compiler/check_node_tys.vl:isTestLiveOf`), and
`compiler/check_narrow_flow.vl:narHandedParts` lists the places an expression hands on (arms,
`break` values, `??`, `!`, list `+`). Two readers share them. A delivery with a destination type is
refused where the declared type does not fit it
(`compiler/check_narrow_flow.vl:narListDeliveryErr`). Where no type is written, in an un-annotated
binding, result or first store, each place is asked for at its declared type before it is checked
(`compiler/check_narrow_flow.vl:narAskDeclared`), so the joins and literals around it are typed over
that type.

**Captures.** A nested function that may run outside the call that makes it, by being
returned, stored or handed on, loses every captured path narrowing
(`compiler/check_narrow_flow.vl:crPathCaptureLost`), since no write summary of its maker bounds
what runs before it (spec [N5.3](../spec/narrowing.md#n5-3)). A name narrowed by `is` from its
contents is lost when any of its own field, element or value entries
(`compiler/check_narrow_flow.vl:narFitCompanions`) is lost
(`compiler/check_narrow_flow.vl:crCaptureLosesNarrowing`), so the name rule reads the path rule
and cannot disagree with it.

**Other summaries.** The per-instance effect summary of the getter contract
(`compiler/check_program.vl:esRowFor`) records first write, allocation, host calls and a step
cost; [start order](init-order.md) reads it to decide whether an initializer may move. A row is one
instance, so an overloaded call is charged with the overload its receiver's type selects
(`compiler/check_program.vl:gcOverloads`). A built-in method that runs its argument charges the
row with that function (`compiler/check_program.vl:gcCallback`); a parameter handed to one is
charged at each call, with the argument passed there. A write below a literal the body built is no
effect unless it lands in, or below, a place where the body stores an object from elsewhere (`compiler/check_getter_effects.vl:esFreshWrite`). The IR passes use a local per-op effect class
(`compiler/ir_effect.vl:irRhsEffect`: may trap, writes, calls), which treats every call as a
write ([`ir-closed`](ir-closed/README.md)). Where a list's length is followed, a call of a calm function is none: one
that writes nothing but its own variables and calls only calm functions (`compiler/ir_effect.vl:irIsCalm`).

This mechanism may merge with the planned reach-writes mechanism once that has a design
(`reach-writes`).

## Interface

- **Producers** (write the fact): `compiler/check_write_effects.vl:fnWriteEffects`,
  `compiler/check_write_effects.vl:fnWriteFreePaths` (per-function summaries);
  `compiler/check_callee.vl:callFnValueDecls` (the functions a call through a value may run);
  `compiler/check_program.vl:esRowFor` (the per-instance row);
  `compiler/ir_effect.vl:irRhsEffect` (the IR's per-op class); `compiler/ir_effect.vl:irIsCalm` (a unit's), which
  `compiler/core/unit.vl` puts in the `IrFn.irCalm` of each caller.
- **Reads** the write sites of `write-sites`: an intrinsic's write is
  `compiler/check_write_effects.vl:weIntrinsicShape`, over
  `compiler/check_intrinsics.vl:intrinsicWrittenArg`.
- **Producer** of the capture loss: `compiler/check_narrow_flow.vl:crPathCaptureLost`; its
  readers are `compiler/check_narrow_flow.vl:crCaptureLosesNarrowing` and
  `compiler/check_narrow_paths.vl:crNoteLostName` (the note).
- **Producer** of a narrowed place's declared type: `compiler/check_narrow_flow.vl:narWideDecl`;
  its readers are `compiler/check_narrow_flow.vl:narListDeliveryErr` and
  `compiler/check_narrow_flow.vl:narDeclaredRead`.
- **Readers** (consume it): `compiler/check_narrow_flow.vl:callMayWrite` (the narrowing kill);
  `compiler/check_program.vl:checkInitOrder` (may an initializer move, from the row); `compiler/ir_dce.vl:irDce`,
  `compiler/ir_bce.vl:irBce` and the other IR passes (what may be deleted or moved).

## Entry points

- `compiler/check_write_effects.vl:fnWriteEffects`: what a call may write through a parameter.
- `compiler/check_write_effects.vl:fnWriteFreePaths`: the free names a function may assign.
- `compiler/check_callee.vl:memberCalleeFn`: what a member call runs ([`member-call`](member-call.md)).
- `compiler/check_callee.vl:callFnValueDecls`: the functions a call through a held value may run.
- `compiler/check_callee.vl:memberOverloads`: the overloads a `.` call on an open receiver may run.
- `compiler/check_narrow_flow.vl:callMayWrite`: whether a call ends a narrowing.
- `compiler/check_narrow_paths.vl:crCallReaches`: the bare-name half of that question.
- `compiler/check_narrow_flow.vl:narListDeliveryErr`: the narrowed-delivery refusal.
- `compiler/ir_effect.vl:irRhsEffect`: the IR's per-op effect class.

## How it is checked

Not checked mechanically as an invariant. Pinned case by case: the narrowing and write-effect
cases under `tests/cases/`, the distilled cases (`tests/cases/distilled/`) among them; a
narrowing killed too late shows up as a wrong value there, one killed too early as a refusal in
the known cases (`tests/cases/known/`).

## Prevents by construction

A narrowing outliving a write that invalidates it (a wrong value), an initializer moved above a
change it makes or runs (a wrong value), a narrowed value handed on at a type a later write through
its declared type can break (a wrong value), and a narrowing dying at a call
that cannot touch it (a refusal of a correct program).

## Status

Partial. Summaries exist and the kill asks them; they are coarse where function values are
involved. A loop variable, a place read back out of a literal or through a method, a type
parameter's place, an open list's first element and a place a null test narrows further after `is`
are delivered at their narrowed type; asking
`narWideDecl` for them removes the gap. A delivered list still has a second answer by its live
element key (`compiler/check_narrow_flow.vl:narListSlotDecl`), which goes once `narWideDecl` keeps
the levels a test covered. A `?.` call has an unknown callee, so it ends
every narrowing of a path. A narrowing of a module `let` in a top-level statement outlives a write
reached through a method call or a user operator. A built-in operator in a called function
counts as every user operator of its symbol. Two `.` calls have no recorded rung to read, and are charged with the one
declaration the binder recorded for the name, or with nothing where there is none. So the
kill misses a field's writes in a body not yet checked when its caller is, and, for a name that is no
built-in, on an un-annotated or type-parameter receiver. The row knows the receiver's type at each instance, and
charges such a call as one of an unknown function (`compiler/check_program.vl:gcRunsField`). The
kill reads a function's summary once
for all its instances, so an overloaded call there ends what any overload writes. The row refuses some initializers that have no effect. A stored value counts as from
elsewhere unless it is a scalar, a string or a literal of those, so a copy, a concatenation, a
conditional, a call's result and another local's object do. A function handed to a built-in method is known only as a lambda, a
named function or an unassigned parameter outside a recursion, and its body is charged as if written
in its caller, so a write to a `Map()`, a `let` list or a second name of a local, or a call of a
local lambda, counts. The kill (`callFnValueDecls`) and the row (`gcCallback`) resolve a function
value separately; nothing merges them. A function's own declaration is filed under its spelling, so a function anywhere in the program
counts as a use of every binding of that name (`compiler/check_write_scan.vl:cwIxNote`).
The open defects are the known cases that name this mechanism:
`grep -rl "^// Mechanism: effects$" tests/cases/known`.
