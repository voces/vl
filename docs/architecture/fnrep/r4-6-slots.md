# FNREP R4-6 step 2b: container slots in the early decision

[Architecture](../README.md) › [FNREP](README.md) › [R4-6](r4-6.md) › step 2b

Status: design. Step 2b of [R4-6](r4-6.md). It is built in its own file
(`compiler/fnrep_early_slots.vl`), against a hook in the early decision's walk
(`compiler/fnrep_early.vl`), which keeps the walk, the mono pin and the delivery switch.

**Invariant.** A function value stored in a container slot is in one class with every place it
moves to or from, decided by the early decision like any other place.

## Prevents by construction

- A list element, a map value or a record field that holds a function and is read into a
  parameter is never a second storage decision beside the parameter's. The slot and the parameter
  are one class, so they have one storage.
- A built-in callback method's callback parameter is never decided apart from the receiver's
  elements. The receiver's element slot moves into it.

## Interface

- **Classes are `place_class.vl`'s.** The early decision's union is a
  `compiler/place_class.vl:PlaceClasses`. A slot is `pcKid(pc, root, step)`, with one step per
  kid (`e` for an element, `m` for a map value, `f:<name>` for a field), so a nested slot has one
  name. `pcJoin` merges two classes' slots pairwise at equal steps (Steensgaard's heap), as it
  already does for the IR's walk and the check's composition. This step adds no union of its own.
- **Moves are the write-site enumeration's.** A value moves into a slot at each write site, and out
  of a slot at each carrier, that `compiler/check_write_scan.vl` enumerates (`cwWriteSiteList`,
  `cwCarriers`). Those are the same sites the elaboration's place layer reads; no reader keeps a
  list of method spellings. A built-in callback method moves the receiver's element slot into the
  callback's first parameter.
- **The hook.** The early decision's walk asks `fnrepSlotPlaceOf(pc, x, k)` for a node `x` in
  frame `k` before treating it as an unlisted move. The hook returns the slot place `x` reads or
  writes, or -1, in which case the walk's existing rule applies (the destination is external).
- **Container places.** A place is tracked when its type holds a function at itself or at any
  slot. A container local, parameter or result is then a place, and it joins classes by the
  moves the walk already draws.
- **Instances.** A container place in an instance's frame is keyed by that instance, as a
  function place is. A generic maker instanced at two sets therefore keeps two classes.
  Allocation sites do not join instances.
- **External.** A container class reaching a place the decision does not choose is external, and
  so are its slots. Such places include a host call, a spread into an unknown arity, and a slot of
  a type the walk does not track. A function written into an untracked container makes the
  written value's class external as well as the destination of any read.
- **Reader.** A class joined to a slot stays external until the container's own build reads the
  class's storage (`compiler/ir_fnrep.vl`'s slot leaf, at the decided rep). Before that reader
  lands, this step changes which places are composed, not which storage any container is built
  at. The reader and the external rule's removal land together.
- **Granularity.** Containers are stored in rows keyed by rep (fnrep/README.md), so the IR stores
  every container of one rep type in one row. The early decision matches that: a container class's
  slot is also united with its row's slot place, keyed by the container's rep type. Two unlinked
  containers of one element type are then one early class, so the early decision never splits what
  the IR stores in one row, and the IR's no-re-decision error cannot fire on such a split. This is
  coarser than per allocation site. Splitting per allocation site would key container rows by site,
  which is a change to the container representation and is not this step.

## Legacy co-producers

- `compiler/emit_elab.vl`'s place layer (`eplUnion`, `eplChild`, `eplPlaceOf`) and the check's
  `fnTagSlotJoins` and `fnTagSlotReaches` decide slot classes of their own. R4-6 step 3 removes
  them, when the early decision's classes are the only storage source.

## Acceptance

- The early census's slot-external rows fall to zero once the reader lands. Its `differs` rows do
  not rise.
- r4-6.md's disjoint-set cells written to a list element, held in indexed list literals and held
  in a record field are composed, and no slot place is external for want of a slot.
