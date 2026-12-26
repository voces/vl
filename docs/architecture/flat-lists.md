# Lists of small records stored flat (`flat-lists`)

[Architecture](README.md) › `flat-lists`

**Status:** partial. Built in `compiler/ir_flat.vl`, `compiler/ir_flat_rows.vl`,
`compiler/ir_flat_late.vl` and `compiler/ir_flat_help.vl`; the lists it leaves boxed are below.

**Spec:** none new. A program prints the same and traps the same whether a list is flat or boxed.

**Invariant.** Under `-O`, a list's backing holds its records' fields side by side only where the
record is 1 to 8 numbers of one type and no function of the module writes a field of such a record,
compares one by identity, or takes or returns one across the module's boundary.
`compiler/ir_flat.vl:flatDecide` answers it once, over the IR of every function and start body, and
a missing body leaves every list boxed. `flatDecideUnits` answers it for a module of units
([`ir-unit`](ir-unit.md)), by the reps of the list and its record.

**Class.** The cost of a list of small records does not include one object per record. A read makes
a new record, a store copies the fields, and nothing in the program can tell a copy from the
original, since telling takes a write, an identity compare or a host.

## Prevents by construction

A wrong layout. Every instruction that names a list's backing goes through the array writers in
`compiler/emit_bytes.vl` (`fbArrayGet`, `fbArraySet`, `fbArrayNew`, `fbArrayNewDefault`,
`fbArrayNewFixed`, `fbArrayFill`, `fbArrayCopy`), and each asks the one table for that backing, as the type
section does. Two lowerings, the indexed read (`lowerGet`) and the for-in walk (`walkElem`), ask the
same table and write a flat read out in place (`flatReadAt`); through the array writers it would call
a helper. The index trap reads the backing raw at -1, which traps in either layout.

A missed write or compare. `compiler/ir_rec_writes.vl:recWritesNote` notes the nodes that
write a field or compare a record. One it missed is an internal error at
`fbStructSet`, `fbArrayNew`, `fbArrayFill` or the identity lowering, not a wrong answer. A record
that is also a union's arm has its own tag, so its lists stay boxed; that covers a write or a
compare through a union.

## Relation to other pages

- [`ir-closed`](ir-closed/README.md): the decision reads built IR once no unit is built again, and
  writes only the slots a read needs (`lgSlots`, `xfSlots`).
- [`clo-copy`](clo-copy.md) copies functions after the decision, so a copy reads the same table.
- [`record-fields`](record-fields.md) decides first. Both ask one scan of writes
  (`compiler/ir_rec_writes.vl`), which `compiler/ir_build.vl:irRecValuePlan` runs.
- [`loop-chunk`](loop-chunk.md) works on the emitted module.

## Interface

- **Reasons a list stays boxed** (`compiler/ir_flat.vl:flatDecide`), keyed by the record's heap: a
  field write, an identity compare, an exported signature that reaches the record, one value filling
  the list, a null element, a backing shared with a map or another element, a record with a
  supertype, a subtype or its own tag, a constant initializer that already wrote the backing, and
  the two cost rules. In a module of units, a list whose array a map, a raw operation or a raw
  reference names stays boxed as well.
- **Cost.** A list some read takes a whole record from stays boxed, since a boxed list hands over one
  reference there: a record kept in a variable set more than once, stored, pushed, returned, given to
  a callback, or passed to a parameter its function does more with than read fields. Any other list
  stays boxed when its reads load more than 6 times the fields its writes store, counted over the
  source.
- **Reads** (`compiler/ir_flat_help.vl:flatReadAt`): an indexed read or a walk loads the fields and
  makes the record where it stands. Binaryen leaves a helper called from several loops as a call,
  and a loop the chunk step copies calls it more than once.
- **Helpers** (`compiler/ir_flat_help.vl`): one function per other operation and backing. The read
  helper returns the fields as several results, and the record is made at the call.
- **Read slots** (`compiler/ir_flat.vl:flatMarkReads`): an indexed read or a walk loads only the
  slots its element is read at, since binaryen cannot remove a load that may trap. A slot is found
  by the field's name over every struct row of the heap: record types that list the same fields in
  different orders share one.
- **Late reads** (`compiler/ir_flat_late.vl:irLateRead`), in a unit: a field that one arm of a later `if`
  alone reads is loaded at the start of that arm, and one that only what follows an `if` that goes
  elsewhere reads, after that `if`. The element is read again there, unguarded. Nothing between
  the two reads may write a list, call, or set the list's or the index's variable.

## How it is checked

- `tests/vl-opt/release_inline.test.vl` holds which fixture lists are flat, what the programs print
  and how many allocations are left; `flat-field-orders` holds record types in two field orders.
- `tests/vl/core/linked/optimized.vl` holds which reads move, and the writes that keep one in place.
- `tests/vl-opt/release_bounds.test.vl` holds the trap of an index out of range.

## Status and gaps

- A plain build stores every list boxed: without binaryen to inline the helpers a flat list is slower.
- Records of mixed number types, of more than 8 fields, or holding a reference stay boxed.
- A record read whole anywhere keeps every list of that record boxed, in cold code too.
