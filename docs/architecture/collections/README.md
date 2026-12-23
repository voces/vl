# Collection layout (`collections`)

[Architecture](../README.md) › `collections`

**Status:** partial

**Invariant.** A list is a header (backing, len, cap) over a backing array typed by its element
rep; a list delivered at a wider element type is a view of it, which every read and every identity
compare reads through to that list, or is refused where no view serves it (the gaps list the
deliveries not yet judged); a map or set is one struct per key code, with one value row per value
storage, insertion-ordered; a map or set's shape (its struct and value row) is a
function of its checked type, read through one reader; a walk over a map has JS `Map` semantics
under any mutation. A collection has one element type, fixed by its uses wherever they stand, and
one nothing fixes has an element row of its own, apart from every written one's.

## How it works

The layout of a collection is decided from its checked type when its heap types are minted, and
one runtime helper per operation and shape (`ir_helper.vl`) is the only code that touches its
internals. A collection value is a reference to its header, so every alias sees every write and
every growth.

A map operation's receiver is always an IR operand: a global map is read once into a temp (at the row the
global is stored at) and the operation takes that temp, so no operation node names a global.

The operations that call a shape's helper (find, delete, clear, keys, values) are one node, `RMapHelperOp`,
carrying the operation, the receiver node (which fixes the shape's row) and its operands; that node is
the one call site of the helper for its (op, row). A map read's probe is the shape's find, and
its value is read only by `RMapEntryRead`: the find's entry (1-based, 0 a miss) into a local, then
the value at that entry or the read's miss. The read takes the receiver again, so a receiver no
slot holds is first held in a local, below the key by the lead rule. A read of a map whose values
are union boxes, delivered into a union, is the entry's box (`mapGetAt`), whatever member the
read is narrowed to, retagged by `unionRetagged` from the map's value union, never the type the read
is narrowed to, where the destination holds a member under another tag; delivered anywhere else it is that member, unboxed.

One rule decides the row of an un-annotated list or map: every store into it (a `Map()` store, a
list-literal element, an index store through its binding) contributes the stored value's build.
Agreeing builds are the container's row, and builds that land apart refuse at their own row; a
map-only rule beside a list rule would be two producers of one fact.

**Lists.**

1. A list is a struct `{backing, len, cap}`. The backing is a mutable array whose element type is
   the element's rep: `i32` (also `boolean` and literal-union atoms), a packed `i8` for `u8[]`,
   `i64`, `f32`, `f64`, `v128`, a string reference, or a nullable reference to the element's heap.
   A nullable scalar element is a union box. Every slot below a list's length holds a value of its
   element type; only the slots from the length to the capacity are default.
2. Scalar and string lists have one fixed wrapper each (`lTy` and its siblings in
   `emit_state.vl`). A scalar or string list's read, `.length` and `get ?? d` take the wrapper and
   backing from the receiver's list rep (`ir_eq.vl:listRepHeaps`, a narrowed nullable's inner rep);
   its push, store and pop still take them from the per-storage tables (`scalarListWrap`). A list of
   references takes a ref-list slot keyed by its element type (`rlSlotOfTyOrTwin`); slots whose
   element heaps share a layout share one backing and wrapper pair. Ref-list access stays on that
   storage slot, because a rep's slot can name a layout twin other than the one the list is stored
   at.
3. A `push` at capacity calls the row's grow helper (`irListGrowFnCode`), which replaces the
   backing behind the same header with a larger one and copies the live prefix. A list built by a
   counted run of unconditional pushes is allocated at its final count up front, yet each push still
   tests its count against the reserve and grows past it: the count comes from an AST walk, and a
   wrong walk should cost a growth, not a wrong list.
4. A walk re-reads the length each step, so a write in the body is seen. Every element access is
   bounds-checked (verifier rule 8) unless a pass proves it in range. A copy loop's block copy
   (`irListCopyFnCode`) checks its whole range against both lengths and, out of range, copies
   nothing and answers 0, so the loop's own checks run.
5. An empty literal's element is a hole its uses pin: a write, a typed place, or a join, `+` or
   `==` beside a typed list (`compiler/check_relate_core.vl:constrainEmpty`). A later write fixes
   it too, also after a read defaulted it (`compiler/check_types.vl:tyReachesUnwritten`): a value a
   push, a map `set`, an index store or an assignment puts in the same slot
   (`compiler/check_assignable.vl:storeFillSlot`), one a called function puts there
   (`compiler/check_demands.vl:cnhPinBmElem`), and one that meets it at a call's type parameter
   (`compiler/check_relate_core.vl:fillDefaultedArgs`). One nothing pins is pinned to the open element
   (`compiler/check_types.vl:openElemTy`): a binding only read where it is declared, any other at
   the program's end, and a call's argument nothing else binds there
   (`compiler/check_narrow_flow.vl:defaultCallRow`, whose open map key is a string, as the
   elaboration closes a hole's). The open element lays out and prints as `i32`; `tyElemOf`,
   `tyKeyOf` and `tyValOf` read it as `i32`, and only `tyElemRaw`, `tyKeyRaw` and `tyValRaw` tell
   it apart. Their readers are the `is` rules (`isOpenMemberOf`, `isTestedAt`), the instance key
   (`unwrittenMark`, `bindGenWalk`), the copies of an element between linked rows, and a write or
   typed use after the default, which fixes the element at `i32` (`noteRowWritten`,
   `constrainEmpty`).
6. An empty literal that nothing ever writes is marked open by a negative capacity
   (`LIST_OPEN_CAP`, every empty literal not fixed), so a later `is K[]` can still accept it. A read of
   an unwritten list, set or map narrowed to another type (`unwrittenCollReadRow`, asked per unit
   through `unwrittenReadRowIn`) is a fresh empty
   one of that type (`RFreshEmpty`), and a walk of it runs no iteration: nothing writes the stored
   one, so no program can tell them apart. Every map type of one kind shares a rep, so a reader of
   map storage asks that fact, never a rep mismatch.

**Maps and sets.**

1. The key type picks the struct (`mapKeyKindOfTy`): string and `i32` keys each have their own
   map struct (`mapTy`, `mapI32Ty`), with one value row per value storage. A set is the map
   layout with its values never written. A `boolean` key takes the `i32` struct. Every other key
   type ([records.md §T7.3](../../spec/records.md#t7-3)), `i64`, `f64`, `f32` and nullable keys
   included, takes the value-key kind (`MAP_KEY_VAL`): one struct per key code, whose keys backing
   is `K[]`'s list backing, holding each key at its own type, beside a (tag, entry) pair index, so
   `keys()` copies the backing with no conversion. The key code names the key
   type: `mapKeyKindOfTy` answers `MAP_KEY_VAL` plus the key type's index in a check-side table
   that `tyEq` interns (`mapValKeyTyOf` reads it back), coded only at emit, after every pin, so
   equal key types share one code and every
   identity keyed on the key code (the value slot, the struct, the list kind, the mono shape) is a
   function of it. Every map and set type's key is coded before the emit passes
   (`compiler/check_ty_rep.vl:mapValKeyMintAll`), and a code minted later is an `emitFail`, so the
   union code bands above the integer-keyed monos are laid out at the final count; the helper rows
   pair each kind's mono map with its Set, so no row depends on the count. Every switch on the key code is exhaustive and fails on a code it does not know,
   never answering the string kind. `mapKeyRepTy` admits a value key only for the type classes
   `eqPairPlan` claims for the self pair, and an emit-side decline at an admitted key is an
   `emitFail`, never a fallback; a check sweeps the two for agreement. A key's tag is its `$hash`, and the probe
   confirms a tag match with the key type's key-mode `$eq`. Both come from the equality plan
   (key relation and hash). The map stores the key as
   delivered, so a key mutated after insertion is lost and `keys()` yields the objects inserted;
   a bare float key is stored in its canonical spelling (eq-plan, "Key relation and hash").
   A `set` or an `add` has one producer at every optimisation level, the shape's store helper
   `compiler/ir_helper.vl:irMapSetFnCode`, which also writes its functype: the probe, the overwrite
   or the append, the compaction an append triggers, the key's tag and stored spelling, the index
   entry and the resize. A `delete`, `clear`, find, `keys()` and `values()` each have one producer
   per flavor-blind shape, `compiler/ir_helper.vl:irMapOpFnCode`, one helper per (`MAP_OP_*`, map
   row): delete writes the probe, the tombstone, the cleared references and the size; clear resets
   in place; find answers the key's entry from the shared probe body (`probeStr`, `probeI32`, `probeVal`),
   written inline, and every `has` takes its answer there; the per-row probe helpers wrap the same
   bodies; keys and values copy the live entries. Each is an out-of-line call
   binaryen does not inline, a cost measured on `bench/collections/id-table`.
   A helper is one function per (op, row), named by that pair, so every module that needs the pair
   reaches the same function. A helper with one reference in the linked program is inlined
   (`ir-closed`, "Optimise"); otherwise it stays one out-of-line function.
   The map writers read the key only through one key-side enumeration, reached from a shape only by
   `mapShapeKeyKind`: `compiler/emit_classify.vl:cmKeyKind` and its accessors, and the dispatch on the
   key code in the probe, the append's tag, the resize, the slot position,
   and a key walk's one producer `compiler/map_shapes.vl:valKeyWalkCode`, read by
   `forInVarStructIdx`, `declareForInLocals` and the IR walk gate;
   the value side is key-blind. A value key joins that
   enumeration, and each point only dispatches to an `ir_helper` function per key code that holds
   the logic: `$hash`, the probe, the resize's re-place and compaction. A key is read back at its
   own type, so no reader widens it.
2. A map holds its keys' and values' backings directly, in insertion order: `count` is their entry
   length and the keys backing's array length their capacity; a Set's values backing is the shared
   empty one. One writer lays the struct out (`compiler/emit_sections.vl:tsMapStructBody`, its
   fields named `MF_*`). Its hash index is either empty or placed. An empty index (small mode, the shared empty array) means every probe
   scans entries `[0, count)`; a placed one holds every live entry at under 1/2 occupancy. The one
   transition, empty to placed, is the append's resize once `count` passes `SMALL_MAP` (8):
   allocation dominates a small map's cost (on JSC it is priced per byte), and an 8-entry scan
   costs no more than a probe. A string-keyed placed index holds entry numbers, and a string
   entry's hash is its key header's memo (`strings.md`, `irStrHashFnCode`), never a second copy;
   an `i32`-keyed one holds `(key, entry)` pairs. Iteration walks the entry lists, so order is insertion order whatever the
   index does. An integer key is hashed with an integer mix, not formatted as a string (formatting
   is the cost an integer-keyed table exists to avoid) and not by identity (keys that share their
   high bytes, such as fourCCs, would cluster an open-addressing table). An `i64` key is placed
   through a 32-bit tag, the high 32 bits of the key times the 64-bit Fibonacci constant: every key bit
   reaches the tag, and a 32-bit tag lets the `i32` map's pair index, resize and compaction serve
   the `i64` map unchanged. Tags can collide, so the probe still confirms against the stored key.
   Iteration follows insertion order for every key kind because replay depends on it, so no scheme
   that reorders entries on rehash is admissible.
3. **The delete family is whole-program.** `mapDeleteNote` records each `.delete(...)` call by its
   property name, and `mapDeleteMerge` sets `gMapDeletes` when any module has one. Only then do
   maps carry a `live` array, a per-entry sequence and a next-sequence counter, compact on insert
   (`irMapCompactFnCode`), and skip dead entries during a walk. A program with no `.delete` call
   gets maps with none of this.
4. **Walk semantics.** A walk reads its holder's backing and length fields each step: a list is its
   own wrapper, a map is its struct (its keys or values backing, and `count`). A map walk keeps a
   cursor into the entries and re-reads the count each step, so an entry inserted in the body is visited. With the delete family on, the walk skips a
   dead entry and saves the current entry's sequence; after the body,
   if a compaction moved the entry, `__map_resync__` (`irMapResyncFnCode`) moves the cursor to just
   before the first entry with a later sequence, where JS `Map` iteration goes next.
5. A `keys()` or `values()` head walks a copy of the entries taken at the call: the list the
   shape's keys or values helper (`compiler/ir_helper.vl:irMapOpFnCode`) materialises, or, for a map whose value slot stores another type, a clone of its entry arrays
   (`compiler/ir_lower.vl:mapWalkClone`). The clone is read at the slot's rep through its own
   variable rather than typed at that rep, which would put a type the checker never gave into
   every consumer.

## Interface

- **Producers** (write the fact): `compiler/check_ty_rep.vl:mapKeyKindOfTy` (the key kind),
  `compiler/emit_state.vl:mapTy` and siblings (the map structs), `compiler/emit_state.vl:lTy` (a
  scalar list wrapper), `compiler/ir_eq.vl:listRepHeaps` (a list rep's wrapper and backing), `compiler/emit_shape_rows.vl:rlSlotOfTyOrTwin` (a ref-list slot),
  `compiler/emit_state.vl:mapDeleteMerge` (the delete family switch),
  `compiler/check_types.vl:openElemTy` (the element nothing fixed), with co-producers of the same
  fact: `compiler/check_hole_links.vl:instOpenTy` (a row per closed type, in instance keys), the
  checker's `settledRows` and `writtenRows` tables in that module, and the run-time open mark
  (`LIST_OPEN_CAP`), all of which the element row replaces ([empty literals](#how-it-works)),
  `compiler/emit_plan_map.vl:mapShapeAt` (a node's map shape, off its checked type) and
  `compiler/emit_plan_map.vl:mapShapeOfMapAt` (the same read, refusing a node whose type names no
  map), `compiler/ir_build.vl:mapFind` and `compiler/ir_build.vl:listFind` (the entry a map
  read, a list `.get` or a `.pop` finds) and `compiler/ir_build.vl:entryVal` (the value at it), `compiler/ir_lower.vl:walkOpen` (a walk's cursor, bound and backing, by its rep),
  and for a value key `compiler/check_ty_rep.vl:mapValKeyTyOf` (the key type of a code),
  `compiler/ir_val_key.vl:mapValTy` (its map struct) and `compiler/ir_helper.vl:mapValKeyListOf`
  (its key list, from the eq rep catalog).
- `compiler/ir_helper.vl:irKeyHelpFnCode` produces a value key's hash, probe, resize and
  SameValueZero helpers.
- `compiler/ir_helper.vl:irStrHashFnCode` produces the string hash memo a string-keyed map reads.
- `compiler/check_fit_rules.vl:listMemberViewArm` (through `listArmAt`) produces the `readonly`
  list arm a list lands in and whether a view serves it; `unionListMemberViews`,
  `listCopyRefused` and `compiler/emit_plan_coerce.vl` read it. `listCopyRefused` produces the
  refusal of a named list's delivery that would need a converting copy.
- `compiler/check_fit_rules.vl:deliveryFresh` produces the copy decision (`copySafeAt`: 1 copies,
  0 views), which `compiler/wasmEmit.vl:emitRefListCopy` reads, and
  `compiler/ir_helper.vl:irViewRootFnCode` the list a view of any family reads through; `compiler/ir_helper.vl:identFnCode` reads the second for every `===` and `!==`.
- **Readers** (consume it): the runtime helpers in `compiler/ir_helper.vl`
  (`compiler/ir_helper.vl:probeStr`, `compiler/ir_helper.vl:probeI32`,
  `compiler/ir_helper.vl:probeVal`, the small-mode scan
  `compiler/ir_helper.vl:scanBegin`, `compiler/ir_helper.vl:irMapResizeFnCode`,
  `compiler/ir_helper.vl:irMapResizeIntFnCode`),
  (`compiler/ir_helper.vl:irMapSetFnCode`,
  `compiler/ir_helper.vl:irMapOpFnCode`,
  `compiler/ir_helper.vl:irMapCompactFnCode`,
  `compiler/ir_helper.vl:irMapResyncFnCode`, `compiler/ir_helper.vl:irListGrowFnCode`,
  `compiler/ir_helper.vl:irListCopyFnCode`), the IR walk
  (`compiler/ir_lower.vl:forIn`), and `RArmElem`, the element or length read of one arm of a union
  of lists.

**Views.** A list delivered as a list of a wider element (a `readonly` scalar or nested list, a
list into a `readonly` list arm of a union element, or a record list as a list of a union holding
it) is a view `{back, len, cap, src}`, a final subtype
of the destination's wrapper. Its element and length helpers read `src`, and `__view_root__` reads
any view as its `src` for `===` and `!==` (`identFnCode`). A converting copy stands in for
the view only where no other handle holds the source and the delivery runs at most once per
binding of it (`deliveryFresh`). Running once is decided syntactically: no loop and no function
lies between the delivery and the block that binds it (`cwRunsOncePerBind`), so a function called
once or a labelled block still views, and adoption (`heldListElemAdopt`) shares the same gate to
keep one producer. A scalar list delivered from a named source is always a view
([T6.2](../../spec/records.md#t6-2), [E3.4](../../spec/expressions.md#e3-4)).

A scalar view's `back` is a snapshot of `src` that whole reads (a walk, `join`) read; element and
length reads read `src`. `__sv_sync_d__` refills it before each whole read.

## Entry points

- `compiler/check_ty_rep.vl:mapKeyKindOfTy`: the key kind that picks a map's struct and probe.
- `compiler/emit_state.vl:mapTy`: the string-keyed map struct, minted after the types it names.
- `compiler/emit_sections.vl:tsMapStructBody`: the map struct's one layout.
- `compiler/emit_shape_rows.vl:rlSlotOfTyOrTwin`: the ref-list slot of an element type.
- `compiler/ir_helper.vl:irListGrowFnCode`: the grow helper a full `push` calls.
- `compiler/ir_helper.vl:irListCopyFnCode`: the checked block copy a copy loop's prologue calls.
- `compiler/check_fit_rules.vl:deliveryFresh`: whether a delivery may copy instead of viewing.
- `compiler/check_fit_rules.vl:listCopyRefused`: whether a named list's delivery would need a copy, and is refused.
- `compiler/check_write_scan.vl:cwRunsOncePerBind`: whether a read runs at most once per binding.
- `compiler/ir_helper.vl:irViewRootFnCode`: the list a view of any family reads through.
- `compiler/emit_state.vl:mapDeleteMerge`: switches the delete family on for the whole program.
- `compiler/emit_plan_map.vl:mapShapeAt`: the shape a map operation reads, by its operand's type.
- `compiler/ir_helper.vl:irMapCompactFnCode`: insert-time compaction of dead entries.
- `compiler/ir_helper.vl:irMapResyncFnCode`: the cursor resync after a compaction.

## How it is checked

- Pinned programs compared against a reference walk:
  `tests/cases/maps/forin-walk-mutation-against-reference.vl`,
  `tests/cases/maps/i64-keyed-walk-mutation-against-reference.vl`,
  `tests/cases/maps/forin-walk-resync-past-an-old-entry.vl`,
  `tests/cases/maps/iteration-order.vl`, and the rest of `tests/cases/maps/`, `tests/cases/sets/`
  and `tests/cases/lists/`.
- A view's identity: `tests/cases/arrays/readonly-view-identity.vl`, each view family against its
  source and another view, written and unwritten.
- `compiler/ir_verify.vl:irVerify`: rep agreement on every element read and write, and a bounds
  check before every element access (`compiler/ir_verify_bounds.vl`).
- `scripts/rep-fuzz-check.vl` (a gate row): rep-composition fuzz over list and map shapes.
- The `value-key-grid` named set (`tests/cases/distilled/`): each T7.3 key
  constructor at each map position, the checker's admission against the emitter's claim; and
  `tests/cases/maps/value-key-*.vl`.
- Not checked mechanically yet: that every cursor-invalidating operation switches the resync on.

## Prevents by construction

Two names for one list or map seeing different contents or comparing unequal by `===`, a map walk visiting entries in an order
other than insertion order, and a map operation reading a struct other than the one its operand
was built at because a reader with no rule for the operand fell through to a real shape. A map's
entry count or capacity disagreeing between the map and a list it holds: it holds none. A map key
compared or hashed by a relation other than `==`'s key mode, and two equal key types holding
different structs. A map entry stored differently by optimisation level or shape, such as a
tag, canonical key, compaction or growth one writer has and another lacks: one store helper per
shape writes every append. A find, or a keys or values copy, that differs by optimisation level or
call site: one operation helper per shape answers each. A map read's value that differs by
optimisation level or call site: one find and one entry read answer each. A test of a
list joined with a typed one whose answer depends on where the join stands: both sides share one
element.

## Status

Partial. The layouts hold for every collection; the element row and its co-producers can disagree
on whether a list is written. A generic write misses an
empty list that a second name defaulted where the call is method-style, the value is a record literal
or the list also holds null, and misses the second name itself two calls away: the default is made
at that name's declaration (`compiler/check_statements.vl:letDeclInferredBound`), before the write.
`compiler/emit_bytes.vl:emitForInMapResync` writes a map walk's resync outside the IR, until the
walk's cursor is an IR variable. `print` decides a call's printed kind twice, by its value's rep
and by its node (`compiler/ir_build.vl:callHeldApart`), and refuses where they differ: a call in a
generic instance can be typed apart from the value it returns, until `inst` types it once.
The open defects are the known cases that name this mechanism:
`grep -rl "^// Mechanism: collections$" tests/cases/known`.
