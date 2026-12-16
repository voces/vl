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
  name. `place_class.vl`'s step names govern; the elaboration's place layer spells them
  differently and goes in step 3. `pcJoin` merges two classes' slots pairwise at equal steps (Steensgaard's heap), as it
  already does for the IR's walk and the check's composition. This step adds no union of its own.
- **Moves are the carrier index's.** A value moves into or out of a slot at each node
  `compiler/check_write_scan.vl:cwIxBuild` indexes by its consuming position (`cwIxUp`,
  `cwIxUpKind`: an element, a field, an object, a spread, an iteration, an assignment's left
  side). An assignment's target shape is `compiler/check_write_effects.vl:weTargetShape`'s. These
  are the sites the elaboration's place layer reads; no reader keeps a list of method spellings.
- **Callbacks.** A built-in callback method moves the receiver's element slot into the callback's
  first parameter. Which built-ins run their arguments as callbacks is one table, in
  `compiler/write_sites.vl` beside the write kinds. `compiler/check_callee.vl:builtinMethodRunsArgs`
  and the elaboration's `eplCbMethod` disagree today; both read that table, and step 3 removes the
  second.
- **The hook.** The early decision's walk asks `fnrepSlotPlaceOf(pc, x, k)` for a node `x` in
  frame `k` before treating it as an unlisted move. The hook returns the slot place `x` reads or
  writes, or -1, in which case the walk's existing rule applies (the destination is external).
- **Container places.** A place is tracked when its type holds a function at itself or at any
  slot. A container local, parameter or result is then a place, and it joins classes by the
  moves the walk already draws. A container place is a new kind beside a function place: it has
  no rep of its own, and the census does not count it as composed; only its slots are decided.
- **Instances.** A container place in an instance's frame is keyed by that instance, as a
  function place is. Its slots still join the row slot below, so two instances' containers of one
  slot shape are one class.
- **External.** A container class reaching a place the decision does not choose is external, and
  so are its slots. Such places include a host call, a spread into an unknown arity, and a slot of
  a type the walk does not track. A function written into an untracked container makes the
  written value's class external as well as the destination of any read.
- **Reader.** A class joined to a slot stays external until the container's own build reads the
  class's storage (`compiler/ir_fnrep.vl`'s slot leaf, at the decided rep). Before that reader
  lands, this step changes which places are composed, not which storage any container is built
  at. The reader and the external rule's removal land together.
- **Granularity.** Each slot also joins a row slot, keyed by where the IR stores it, so the early
  decision never splits what the IR stores in one row:
  - a list element or map value by the container's shape: its sealed type with `| null` stripped
    and every function leaf reduced to its signature, with no member set or storage. This key
    reads no decision, so it is not circular, and it is at least as coarse as any rep the IR
    interns, which depends on the decided storage;
  - a record field by the record row the IR stores the record in (`compiler/record_rows.vl`, whose
    rows are final before the elaboration runs) and the field's name, since one row may hold
    several record types;
  - a container held in a union by that union's arm row.
- **Chosen cost.** Every container of one slot shape in the program is one class, so one capturing
  member makes all of them closures. This is the IR's granularity today, so it is no regression.
  Splitting per allocation site would key container rows by site, a change to the container
  representation, and is not this step.

## Legacy co-producers

- `compiler/emit_elab.vl`'s place layer (`eplUnion`, `eplChild`, `eplPlaceOf`) and the check's
  `fnTagSlotJoins` and `fnTagSlotReaches` decide slot classes of their own. R4-6 step 3 removes
  them, when the early decision's classes are the only storage source.

## Acceptance

- The early census's slot-external rows fall to zero once the reader lands. Its `differs` rows do
  not rise.
- r4-6.md's disjoint-set cells written to a list element, held in indexed list literals and held
  in a record field are composed, and no slot place is external for want of a slot.
- Once the reader lands, these run: two record types sharing one row with a function field, one
  holding a capturing lambda; `F[] | null` beside `F[]`, and an `F[] | string` arm; a generic
  `mk<T>(f: T) { return [f] }` at two sets of one signature; a `forEach`, `find`, `some` or
  `reduce` callback over a list of functions; a function written through `r.f = v` or
  `m.set(k, v)`; and `for f of fs`.
