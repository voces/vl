# List and string headers read once a loop (`held-headers`)

[Architecture](README.md) › `held-headers`

**Status:** built, `compiler/ir_hold.vl:irHoldHeaders`.

**Spec:** none new. A program answers and traps the same whether a header is held or not.

**Invariant.** A loop reads a list's or string's header (its backing, start and length) once, before the
loop, only where nothing in the loop can change the header or the variable or path naming it, and
only by reads that cannot trap or cast.

**Class.** A loop that uses a stale length or backing, or that fails on a value its own test keeps it from
reading.

## Prevents by construction

A header held across a change. `compiler/ir_bce.vl:irWritesOnly` answers for the loop, from its IR:
false for a call of a function not known to be calm (`compiler/ir_effect.vl:irIsCalm`: it writes nothing
but its own variables, and calls only calm functions), a pop, and any right side the effect class (`compiler/ir_effect.vl`) says may
write a list or run a function; else every variable, global and field the loop writes. The proof
of an index in bounds reads the same answer, so the two cannot differ. A push passes only onto a list
that nothing but its own variable reaches (`unshared`): that list is not held, and the others are.

A read ahead of its test. A receiver that is a temp is read again before the loop only where each step of
its path is `compiler/ir_effect.vl:irReadTotal`: a global or a record field read at the rep the cell
itself has. A field narrowed past `null`, or to one member of a union, is read at another rep than its
cell's, so it is read where the source reads it, under the test. A local that the loop sets once,
before each read of it, and to such a path, stands for the path (`compiler/ir_bce.vl:irNamedIn`): the loop writes nothing
that the path reads, so both are one list in every turn. In the bounds
proofs a local set to a list shares its facts until either is written (`compiler/ir_bce.vl:noteName`). A unit may read
a local or a global that nothing set ([`ir-unit`](ir-unit.md)): its local is held only where a statement before the
loop sets it. A path from a global is held only where the read says that the global holds a value from before any
code runs (`RGlobalGet.ggHolds`), which the core says where it starts the variable as an object (`compiler/core/unit.vl:emptyOf`).

## Relation to other pages

- [`ir-loops`](ir-loops.md): the last pass over a unit, after the loop copier has written its
  copies and `irBce` has marked its accesses. Built functions and units take it alike.
- [`strings`](strings.md): a held string is a split view whose definition is the whole string.

## Interface

- **Input:** `IrFn.irCalm`, the functions a unit calls that are calm, from the unit's producer. And `RGlobalGet.ggHolds`, from
  `compiler/core/unit.vl:rhsOf` and, for a variable that is never set again, `compiler/core/fixed_records.vl:thereAlready`.
- **Producer:** `irHoldHeaders` copies each held receiver to a new local, assigned right before the loop
  and marked in `irStrViews`, and makes each index read, store and length in the loop name it. Every
  list is one the rep names a storage for.
- **Readers:** `compiler/ir_lower.vl:heldAssign` keeps the backing and
  length in locals; `irLHeldList` hands them to the reads and stores of
  `compiler/ir_lower_ref.vl`. Where a list is stored is
  `compiler/ir_eq.vl:listRepHeaps`'s answer in each.

## How it is checked

- `tests/vl-opt/list_walk_hoist.test.vl` counts the header reads left inside loops, in both directions.
- `tests/cases/loops/null-checked-list-in-loop.vl` and `list-field-of-two-types-in-loop.vl` hold the
  reads a test guards; `bounded` and `moving` in `tests/vl/ir_unit/unit.vl` hold units.

## Status and gaps

- A call of a function not known to be calm keeps every header of its loop read each turn. One that makes or
  pushes onto a list of its own, or is in a cycle of calls, is not known to be. So does a push onto a list
  something else reaches.
- So does a statement `irWritesOnly` does not model: a list literal, a union arm's site or store, an
  integer switch.
- A module variable that begins as null is read each turn: a map, a function, a union without null, or a record with one of
  these or of more than 24 parts (`EMPTY_PARTS`, since the file holds each part).
- A list in a module record that `-O` holds as its fields (`compiler/ir_rec_value.vl:splitDef`) is read each turn.
- A nullable list or string is not held, tested or not.
