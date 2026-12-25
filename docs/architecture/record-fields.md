# Records passed, returned and held as their fields (`record-fields`)

[Architecture](README.md) › `record-fields`

**Status:** partial. Built in `compiler/ir_rec_value.vl`; the records it leaves whole are below.

**Spec:** none new. A program prints the same and traps the same whether a record travels whole or
as its fields.

**Invariant.** Under `-O`, a record crosses a call, a return or a module variable as its fields
only where no function that can run while it is held writes a field of a record of its heap, nothing
compares one by identity or hands one to a host, and only in a function whose every caller is a direct call the plan sees.
`compiler/ir_rec_value.vl:recValuePlan` answers it once, over the IR of every function and start
body, and a missing body leaves every record whole.

**Class.** A small record that is only read costs no object. A copy of its fields cannot be told
from the record, since telling takes a write, an identity compare or a host.

## Prevents by construction

A write the copy would miss. `compiler/ir_rec_writes.vl:recWritesNote` notes the two nodes that
write a field and the calls of every body, and closes the writes over the calls: `recWrites`
answers for a body and everything it may run. The scan runs even where the plan cannot, since
[`flat-lists`](flat-lists.md) asks it too, and before it has run every record counts as written.
What may run a function no node names comes from
`compiler/ir_effect.vl:irRhsEffect`, an exhaustive `match`, so a new kind must be classified. Only
a record its one definition makes may be split where its heap is written, since no other name
reaches it. A type and those it extends count as one heap, since a write through one reaches a
record of the other.

Two halves that disagree on a signature. A function's type, its parameters' slots, its body and
every call of it read one table (`recValueParam`, `recValueResult`). Each rewritten body is
verified again (`ir-verify`), so a call that hands over the wrong number of values, or values of
other reps, is an internal error and never a module. One rule is not asked again, the row a record or
list `if` opens at, since rows are decided after the body is built.

A value read out of order. In a rewritten body every value that would wait on the wasm stack below
another statement waits in a local (`irFieldsHeld`), so the added statements need no order of their
own. A bare `null` can hold none, and is written at its use in no order with the others
(`compiler/ir_stackify.vl:skUnordered`); a `null` that code produces takes the slotless local of
[`stackify`](stackify.md). The local an `if`'s or a `match`'s value waits in has the
type its frame opens at (`compiler/ir_lower.vl:outOpenedAt`), which for a map of functions its rep
need not name. An arm site's frame has a type with no row, so its rep names it.

## Relation to other pages

- [`ir-closed`](ir-closed/README.md): the plan reads built IR once no unit is built again, and
  before any body is lowered.
- [`flat-lists`](flat-lists.md) decides after this plan, over the rewritten bodies, and asks the
  same scan of writes, which `compiler/ir_build.vl:irRecValuePlan` runs for both.
- [`records`](records/README.md): `compiler/ir_rec_sroa.vl` splits a record that stays within one
  function; this plan splits those that cross one.
- [`stackify`](stackify.md): `irFieldsHeld` moves the pending values to locals.

## Interface

- **Facts.** What the plan and the scan ask beside the IR is one record,
  `compiler/ir_rec_writes.vl:RecFacts`: which functions only direct calls reach, which heap extends
  which, where each record rep keeps its fields, and which module variables may be split.
  `compiler/ir_rec_facts.vl:recFactsOf` fills it for a checked program,
  `compiler/ir_unit_store.vl:unitFacts` for a module of units ([`ir-unit`](ir-unit.md)). A rep, function or
  variable it does not name stays whole.
- **What reaches a host.** The arguments and result of a host call, of a direct call of an import and, where
  the table holds an import, of any call of a function value; the parameters and result of an exported
  function; and what the globals a host shares hold.
- **A unit's local** is held as fields only where it is set before every read: a whole record traps where
  nothing set it.
- **A parameter** takes the fields when every use of it reads a field, or passes it to a parameter
  that does. A function takes at most 128 parameters this way.
- **A result** is up to 8 numbers. A caller that needs the whole record makes it from the fields.
- **Tail calls.** A function that returns fields hands over a record made in it, a parameter's, or
  what another such function returns, so a chain of tail calls that comes back to a function stays
  one.
- **A module variable** is up to 8 numbers of any width: one global per field. In a module of units it is
  one that the producer names in `UnitModule.umCells`: code sets it before any code reads it.
- **Cost.** The plan starts from every candidate and rules out until nothing changes. A parameter
  no caller makes a record for stays whole, and so does one of more than 4 fields that some caller
  reads out of a whole record for a callee that may not read them all. A result stays whole when no
  other function takes it apart, or when it may be a record that exists already, unless it has at
  most 4 fields and every caller takes it apart. Functions that only call each other do not vouch
  for one another, since the origins of the fields start empty and grow.

## How it is checked

- `tests/vl-opt/release_multivalue.test.vl` holds what the fixture programs print at `-O` and
  `-O3`, and how many allocations are left. The `start-closure` ones have a closure at top level,
  whose types each build of the start body mints again.
- `tests/vl/ir_unit/plan.vl` runs random modules of units both ways, and one module for each way a
  program or a host can tell a record from a copy.
- `tests/node/addr2line.ts` holds the line of a trap in a function that returns fields.

## Status and gaps

- A plain build passes every record whole.
- So does a program with a start body whose last build makes a new rep or a synthetic global: its
  claim builds that body again, so the plan cannot rewrite it.
- A function used as a value, exported, or capturing a variable takes and returns records whole.
- A build with `-O` takes longer the longer its longest chain of calls handing one record on: each
  round of the plan crosses one call where the functions are declared in no order. 3,000 such
  functions take 6 times as long as with whole records.
- An assignment between two module variables held as fields copies every field.
- A record handed back through a closure call or a union stays whole, and so does a module variable
  whose type extends another.
