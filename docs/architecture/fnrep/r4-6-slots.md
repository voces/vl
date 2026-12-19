# FNREP R4-6 step 2b: container slots in the early decision

[Architecture](../README.md) › [FNREP](README.md) › [R4-6](r4-6.md) › step 2b

Status: partial, in shadow. Step 2b of [R4-6](r4-6.md), built in
`compiler/fnrep_early_slots.vl`: the early decision decides container slots' classes. Mono compares
them in shadow and still delivers at the elaboration's signature. The decision uses two walk hooks
(`compiler/fnrep_early.vl`, which keeps the walk, the mono pin and the delivery switch).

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
- **Row slots, not container places.** A slot is the row slot its container is stored in, keyed
  by the container's type (`esShape`), so a container local, parameter or result needs no place
  of its own: every read and write of a slot reaches the same row slot through its container's
  type, in every frame, the module frame included. The early decision's `fnrepEarlyHoldsHook` stays
  at its default. The key is the container's sealed type with `| null` stripped and each function
  leaf reduced to its signature and its member set (`elabFnSetOf`). One row therefore holds one
  set, so every site types its slot alike, and a list built at another set is another row, as
  the IR keeps one element class per set. A record is keyed by its record row
  (`compiler/record_rows.vl:recordRowClassOf`) and the field's name, since one row may hold several
  record types.
- **Delivery in shadow.** For a nonempty path, `monoSlotDeliveryTy` reports its closed answer
  alongside the class that `fnrepDeliveredSlotNote` finds in the decision. A container holding
  another container need not have a function slot itself. The reader follows prefix types at
  the requested frame and looks up only the final slot in its immediate holder's row. It
  creates no place. A missing class stays unseen. [R4-7](r4-7.md) reader 3 owns the switch.
- **Nested aliases.** List elements, map values and record fields can reference lists or maps.
  A spread copies the outer elements and preserves these references too. When the
  destination's element type widens the set of possible functions, the same cell can
  be visible under two different shape keys. `esAliasCells` follows matching list
  elements and map values and unites the terminal function slots. It stops when the
  types coincide, the container kinds disagree or a destination repeats. The edge
  comes from an actual write. For record initializers and assignments, `esStore`
  first tries a direct function move, then passes the field, element or value
  type to `esStoredAlias`. List literals and storing methods use the same rule. A
  spread contributes its elements and a map's `set` contributes only the value.
  Returning a list or map binding exposes its cells at the declared result.
  At each returned list literal, descend into its elements at the next
  declared element type. Stop at a cast or binding. Each binding passed by a
  value arm shares its cells with that destination, even if the arm erased
  its member set.
  A wider list elsewhere creates no alias by itself. A written function slot
  also exposes each member through that binding. A hole pin can already have
  reached the member from the returning instance without a call site. For
  the unique real key on that edge matching the slot's parameters and result,
  `esReturnReach` records the binding as a reference. This lets `instSigDemands`
  find the callable unit without creating a new key or inventing a call.
  A signature returning a record, even within another type, stays outside
  this rule because its built row can depend on those same references.
- **The hooks.** `fnrepEarlySlotWriteHook` runs at each node the decision's walk visits and moves
  what the node writes into a slot (`fnrepEarlyMoveInto`): a list literal's elements, a record
  literal's fields, an element or field assignment, and a storing method's argument
  (`compiler/write_sites.vl:methodStores`). `fnrepEarlySlotReadHook` names the slot a moved value
  reads: an element or field read, a method returning one of its receiver's cells
  (`methodReturnsCell`), a list loop's element or a map loop's value. A map key
  does not read the value slot. Deviation, chosen: the write hook dispatches on
  these node kinds itself rather than reading `compiler/check_write_scan.vl:cwIxBuild`'s carrier
  index, because it is asked per node inside the decision's own walk, which already visits every
  node; a kind it does not name writes no slot, and a call is `esCallWrites`'.
- **Callbacks.** A body-less built-in callback method moves the receiver's element slot into its
  callback's element parameter, and where it maps, the callback's result into the call's result
  elements (`fnrepEarlyMoveSlot`, which marks both written). Which built-ins do so is one table,
  `compiler/write_sites.vl:methodCallbackElemArg` and `methodCallbackMaps`, which
  `compiler/check_callee.vl:builtinMethodRunsArgs` reads too. A std method with a body is not
  listed: the call reaches its instance, whose walked body moves the elements itself. A callback
  that is not a declared function makes the slots external.
- **External.** A call reaching no instance and not followed above (a host, or a built-in this
  producer does not know) leaves the decision's sight. Every function slot of a container it is
  handed is external, through unions too, and so is a slot read handed to it; its receiver's
  slots are external unless the method is a `write_sites.vl` kind. A spread of an untracked list,
  a function slot whose set the elaboration does not know or that holds a union with a function
  member, and a slot no move writes (the decision's rule) are external.
- **Remaining alias edges.** Matching keys share a row. The writes described above
  can connect different keys. The reader step must still account for narrower
  bindings and parameter handoffs that move a nested container to a wider set.
  A narrow map in a record initializer can still have a separate key when a
  later write widens the field. A join of two records containing maps can
  also lack a shape at emission.
- **Reader.** Nothing reads a slot's rep yet. The reader lands with R4-6 step 2, when the
  container's build reads the class's storage; until then this step changes which places are
  composed, not which storage any container is built at. A module cell holding a container with a
  function leaf is not read through its declared type alone. Its rows come from the held-rep
  stamps (`fnTagHeldNote`) and from the types of its initializer's literals and its reads, and each
  of those carries the check's set. The check types the leaf as a hole signature, so a type with a
  newly minted set at the leaf stays open (`listTyOpen`) and names no row. So the cell's reader
  decides the storage of the set those nodes already carry, as the tag mark does. It does not mint
  a set onto the cell's type, and it runs before rows are collected. That is the tag mark's move
  in step 3, not a separate reader.
- **Chosen cost.** Every container of one shape and set in the program is one class, so one
  capturing member makes all of them closures. The IR keeps a class per allocation; splitting per
  allocation site would key container rows by site, a change to the container representation, and
  is not this step.

## Legacy co-producers

- `compiler/emit_elab.vl`'s place layer (`eplUnion`, `eplChild`, `eplPlaceOf`, and its callback
  list `eplCbMethod`) and the check's `fnTagSlotJoins` and `fnTagSlotReaches` decide slot classes
  of their own. R4-6 step 3 removes them, when the early decision's classes are the only storage
  source.
- A record's row key (`recordRowClassOf`) reads the check's tag mark for its function fields, so
  a record row is not storage-free; it goes with that mark in step 3.

## Acceptance

- The early census's loss row (`mono differs early=closure mono=tag`, a parameter the early
  decision stores as a closure where mono pins an id) falls, and its slot-external rows fall to
  zero once the reader lands. A rise in `early=direct` or `early=tag` against `mono=closure` is
  id storage gained, which step 2 takes when mono reads the early decision (r4-6.md); it is safe
  only while each row's members are exact, which keying rows by set gives.
- r4-6.md's disjoint-set cells written to a list element, held in indexed list literals and held
  in a record field are composed, and no slot place is external for want of a slot.
- Once the reader lands, these run: two record types sharing one row with a function field, one
  holding a capturing lambda; `F[] | null` beside `F[]`, and an `F[] | string` arm; a generic
  `mk<T>(f: T) { return [f] }` at two sets of one signature; a `map` callback that is a
  parameter; `find`, `some` or `reduce` over a list of functions; `for f in m.values()`; a function
  written through `r.f = v` or `m.set(k, v)`; and `for f in fs`.
