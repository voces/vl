# Representation (`rep`)

[Architecture](../README.md) › `rep`

**Status:** partial

**Invariant.** Representation is decided from the rep alone: a rep names the heap its value is
held at, so one function of the rep gives every value's wasm valtype, and
the verifier checks every move and every declared slot against it. A function leaf's storage is
its set's, fixed before any rep reads it.

## How it works

A rep is how a value of a checked instance type is laid out in wasm. It is decided once per type
and read everywhere a value is built, moved or declared.

1. **The rep tree.** `RepNode` (`compiler/rep_node.vl`) is the closed set: a primitive, a list,
   a map, a box, a record, a nullable, no value (`never` and `void`), records of several
   layouts, a raw helper heap, and `RUnsup` for a type with no rep. `repMint` hash-conses a node, so one
   structure is one id. A type that holds itself takes its id first (`repReserve`) and its node after
   (`repSet`).
2. **The storage is noted.** The core decides how each type is stored (`compiler/core/storage.vl`), and
   notes for each rep the heap type a value is a reference to and, for a list, its backing
   (`compiler/ir_rep_store.vl:repStoreNote`). A rep names no checker type.
3. **The IR holds rep ids.** Each IR variable's rep is decided at its definition and never
   changes; a change of rep is an explicit `RDeliver` into a new variable.
4. **Rep to valtype.** A list, record or map rep has the one heap its storage note names. Two reps on one heap
   are allowed, and a delivery between them is a retag that writes no bytes, admitted only where the
   source's heap is the destination's or extends it (`compiler/ir_verify.vl:retagFits`). One
   function (`compiler/ir_rep_store.vl:repValtype`) answers each rep's valtype from its node and its storage note,
   and every record field, local, parameter, result and block the IR has is declared from that answer. A
   helper's function type comes from the reps of its own IR (`compiler/ir_unit.vl:unitHelper`).
5. **The verifier.** `irVerify` checks closed reps, rep agreement on every definition, assignment
   and declared slot against that one answer (a retag admits heap subtyping). A unit that breaks a
   rule is an internal compiler error at that unit, never a fallback.

## Interface

- **Producers** (write the fact): `compiler/core/storage.vl:storageOf` (how the core stores a type) and
  `compiler/core/unit.vl:minted` (its rep, with its heap type).
- **Readers** (consume it): `compiler/ir_rep_store.vl:repValtype` (a value's valtype), its
  `repSlotValtype` (that of a slot that may be null) and `compiler/ir_verify.vl:irVerify` (the checks).

## Entry points

- `compiler/rep_node.vl:RepNode`: the closed set of reps.
- `compiler/rep_table.vl:repMint`: hash-conses a rep node.
- `compiler/ir_rep_store.vl:repValtype`: how a value of a rep is declared.
- `compiler/ir_verify.vl:irVerify`: checks reps and their agreement on every unit.

## How it is checked

- `compiler/ir_verify.vl:irVerify` (rules on closed reps, rep agreement and types against reps),
  run on every unit after its last IR pass; a break is an internal error at the unit.
- `scripts/rep-fuzz-check.vl` (a gate row): rep-composition fuzz, with only loud refusals
  baselineable.

## Prevents by construction

A value written at one valtype and declared or read at another, which surfaces as an invalid
module or a silent re-read on the way. A classifier answering a read's
kind differently from the storage it reads: a string or a number routed at the other's valtype.
A cell's declared type, its null and its field storage naming different heaps for one kind.

## Status

Partial. The rep tree is the one producer for the IR, and one function turns a rep into a valtype. Code written
without IR spells its own types: the helpers of flat lists (`compiler/ir_flat_help.vl:flatHelpType`) and of a failed
index (`compiler/ir_index_trap.vl:idxFailFuncType`), the types a host calls with
(`compiler/core/unit.vl:helperSig`), and the headers of lists and maps (`compiler/core/unit.vl:mintedList`,
`compiler/gen_helpers.vl:tsMapStructBody`). Each goes when its code is built as IR or its header has a rep.
The open defects are the known cases that name this mechanism:
`grep -rl "^// Mechanism: rep$" tests/cases/known`.
