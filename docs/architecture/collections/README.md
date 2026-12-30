# Collection layout (`collections`)

[Architecture](../README.md) › `collections`

**Status:** partial

**Invariant.** A list is a header (backing, len, cap) over a backing array typed by its element
rep; a list delivered at a wider element type is a view of it, which every read and every identity
compare reads through to that list, or is refused where no view serves it (the gaps list the
deliveries not yet judged); a map or set is one struct per key storage, with one value row per value
storage, insertion-ordered; every list access that fails its bounds check stores its index and that
list's length before it traps; a map or set's shape (its struct and value row) is a
function of its checked type, read through one reader; a walk over a map has JS `Map` semantics
under any mutation.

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

**Lists.**

1. A list is a struct `{backing, len, cap}`. The backing is a mutable array whose element type is
   the element's rep: `i32` (also `boolean` and literal-union atoms), a packed `i8` for `u8[]`,
   `i64`, `f32`, `f64`, `v128`, a string reference, or a nullable reference to the element's heap.
   A nullable scalar element is a union box. Every slot below a list's length holds a value of its
   element type; only the slots from the length to the capacity are default.
2. Scalar and string lists have one fixed wrapper each (`lTy` and its siblings in
   `gen_state.vl`). A scalar or string list's read, `.length` and `get ?? d` take the wrapper and
   backing from the receiver's list rep (`ir_eq.vl:listRepHeaps`, a narrowed nullable's inner rep). A list of
   references has the wrapper and backing that its producer noted for the rep
   (`compiler/ir_rep_store.vl`).
3. A `push` at capacity calls the row's grow helper (`irListGrowFnCode`), which replaces the
   backing behind the same header with a larger one and copies the live prefix. A list built by a
   counted run of unconditional pushes is allocated at its final count up front, yet each push still
   tests its count against the reserve and grows past it: the count comes from an AST walk, and a
   wrong walk should cost a growth, not a wrong list.
4. A walk re-reads the length each step, so a write in the body is seen. Every element access is
   bounds-checked (verifier rule 8) unless a pass proves it in range. A copy loop's block copy
   (`irListCopyFnCode`) checks its whole range against both lengths and, out of range, copies
   nothing and answers 0, so the loop's own checks run. A failing check first stores its index and
   the length of the list or string through `__index_fail__`, and a check emitted in a module that reserved no
   helper is refused. A view getter stores them too, or nothing in a module that indexes no list,
   where only a walk calls it, with an index in range. The hosts read the
   two exported globals after the trap ([D6.5](../../spec/diagnostics.md#d6-5)).
5. An empty literal that nothing ever writes is marked open by a negative capacity
   (`LIST_OPEN_CAP`, every empty literal not fixed), so a later `is K[]` can still accept it. A read of
   an unwritten list, set or map narrowed to another type is a fresh empty
   one of that type, and a walk of it runs no iteration: nothing writes the stored
   one, so no program can tell them apart. Every map type of one kind shares a rep, so a reader of
   map storage asks that fact, never a rep mismatch.

**Maps and sets.**

1. The key type picks the struct, which `compiler/ir_unit_map.vl:unitMapType` names by the key's
   kind, or its rep, and by the heap types of its two lists: maps that agree in these share one
   struct. String keys, and `i32` and `boolean` keys, each have a layout of their own. A set is the
   map layout with its values never written. Every other key
   type ([records.md §T7.3](../../spec/records.md#t7-3)), `i64`, `f64`, `f32` and nullable keys
   included, takes the value-key layout: a struct whose keys backing
   is `K[]`'s list backing, holding each key at its own type, beside a (tag, entry) pair index, so
   `keys()` copies the backing with no conversion. A `null` key marks nothing: an index slot
   holds an entry number. A delete sets it to -1, which no probe hits, and the entry's `live` flag to 0, which the scan of
   a small map tests before the key.
   `compiler/ir_eq.vl:keyCompares` says which reps can be keys without functions of their own:
   any other one is an error, never a fallback. A key's tag is its `$hash`, and the probe
   confirms a tag match with the key type's key-mode `$eq`. The map stores the key as
   delivered, so a key mutated after insertion is lost and `keys()` yields the objects inserted;
   a bare float key is stored in its canonical spelling.
   A `set` or an `add` has one producer at every optimisation level, the shape's store helper
   `compiler/ir_helper.vl:irMapSetFnCode`, which also writes its functype: the probe, the overwrite
   or the append, the compaction an append triggers, the key's tag and stored spelling, the index
   entry and the resize. A `delete`, `clear`, find, `keys()` and `values()` each have one producer
   per flavor-blind shape, `compiler/ir_helper.vl:irMapOpFnCode`, one helper per (`MAP_OP_*`, map
   row): delete writes the probe, the tombstone, the cleared references and the size; clear resets
   in place; find answers the key's entry from the shared probe body (`search`),
   written inline, and every `has` takes its answer there; each probe helper
   (`mapProbeFnCode`) ends with the same `search` and answers the slot; keys and values copy the live entries. Each is an out-of-line call
   binaryen does not inline, a cost measured on `bench/collections/id-table`.
   A helper is one function per (op, row), named by that pair, so every module that needs the pair
   reaches the same function. A helper with one reference in the linked program is inlined
   ([`ir-loops`](../ir-loops.md)); otherwise it stays one out-of-line function.
2. A map holds its keys' and values' backings directly, in insertion order: `count` is their entry
   length and the keys backing's array length their capacity; a Set's values backing is the shared
   empty one. One writer lays the struct out (`compiler/gen_helpers.vl:tsMapStructBody`, its
   fields named `MF_*`). Its hash index is either empty or placed. An empty index (small mode, the shared empty array) means every probe
   scans entries `[0, count)`; a placed one holds every live entry at under 1/2 occupancy. The one
   transition, empty to placed, is the append's resize once `count` passes `SMALL_MAP` (8):
   allocation dominates a small map's cost (on JSC it is priced per byte), and an 8-entry scan
   costs no more than a probe. A string-keyed placed index holds entry numbers, and a string
   entry's hash is its key header's memo (`strings.md`, `irStrHashFnCode`), which every stored key has, never a second copy;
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
   maps have flags of live entries, a sequence per entry and a next-sequence counter, compact on insert
   (`irMapCompactFnCode`), and skip dead entries during a walk. A program with no `.delete` call
   gets maps with none of this. A map's two arrays stay empty until they say something: its first delete
   makes the flags, and its first compaction writes out the sequences, which run in a row up to the next
   one until then (`ir_helper.vl:rowSeq`). Beside the store,
   delete, `clear` and compaction helpers, only `isLive`, `irMapSeqFnCode` and `irMapResyncFnCode` of that file
   read them. A compaction runs only once a delete has made the flags, and a resync without sequences follows
   a `clear`.
4. **Walk semantics.** A walk reads its holder's backing and length fields each step: a list is its
   own wrapper, a map is its struct (its keys or values backing, and `count`). A map walk keeps a
   cursor into the entries and re-reads the count each step, so an entry inserted in the body is visited. With the delete family on, the walk skips a
   dead entry and saves the current entry's sequence; after the body,
   if a compaction moved the entry, `__map_resync__` (`irMapResyncFnCode`) moves the cursor to just
   before the first entry with a later sequence, where JS `Map` iteration goes next.
5. A `keys()` or `values()` head walks a copy of the entries taken at the call: the list the
   shape's keys or values helper (`compiler/ir_helper.vl:irMapOpFnCode`) materialises.

## Interface

- **Producers** (write the fact): `compiler/ir_index_trap.vl:idxFailCode` (the failed index and length),
  `compiler/ir_unit_map.vl:unitMapType` (the map structs), `compiler/gen_state.vl:lTy` (a
  scalar list wrapper), `compiler/ir_eq.vl:listRepHeaps` (a list rep's wrapper and backing),
  `compiler/gen_state.vl:mapDeleteMerge` (the delete family switch), `compiler/ir_unit_map.vl:unitMap` (a map rep's
  shape).
- `compiler/ir_helper.vl:irKeyHelpFnCode` produces a value key's hash, probe, resize and
  SameValueZero helpers, and `compiler/ir_helper.vl:irStrHashFnCode` the string hash memo a string-keyed map reads.
- **Readers** (consume it): `compiler/ir_index_trap.vl:emitListIdxTrapOf` (the failed index, stored before the trap),
  the runtime helpers in `compiler/ir_helper.vl` (`search`, which ends every probe and find and holds small mode's scan;
  the store, operation, resync, grow and copy helpers; resize and compaction, which place an entry where `search` looks).

A list, map or set read as another type is [`core`](../core/README.md)'s: [containers](../core/containers.md) and
[declared types](../core/declared.md) say which are read in place and which are refused.

## Entry points

- `compiler/ir_unit_map.vl:unitMapType`: a map's struct, one for each key and pair of lists.
- `compiler/gen_helpers.vl:tsMapStructBody`: the map struct's one layout.
- `compiler/ir_helper.vl:irListGrowFnCode`: the grow helper a full `push` calls.
- `compiler/ir_helper.vl:irListCopyFnCode`: the checked block copy a copy loop's prologue calls.
- `compiler/gen_state.vl:mapDeleteMerge`: switches the delete family on for the whole program.
- `compiler/ir_helper.vl:irMapCompactFnCode`: insert-time compaction of dead entries.
- `compiler/ir_helper.vl:irMapResyncFnCode`: the cursor resync after a compaction.
- `compiler/ir_helper.vl:irMapLiveFnCode`, `irMapSeqFnCode`: whether an entry is live, and its sequence.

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
call site: one operation helper per shape answers each. A store or `delete` that takes a key for absent where
a read finds it, or the reverse: one `search` ends every probe and find. A map or set tagged as a union member other than the one
its type selects, or by the order the members are written. A helper called for another shape, or
refused, because a map type was laid out after its row was numbered. An entry read as dead or without a
sequence because its map has not made that array yet: the helpers answer for both. A map read's value that differs by
optimisation level or call site: one find and one entry read answer each. A list access that traps
without its index because its lowering has a check of its own.

## Status

Partial. The layouts hold for every collection. What the core refuses of lists and maps read as other types is
in [containers](../core/containers.md#gaps).
