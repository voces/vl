# The unwritten-list element fact (`list-elem-fact`)

[Architecture](../README.md) › [Proposals](README.md) › `list-elem-fact`

**Status:** planned

**Invariant.** Every class of list allocations joined by moves has one element fact, "none yet"
or the join of its writes, decided once by FNREP-style class analysis.

## Prevents by construction

Two readers of one list disagreeing on whether it has been written.

## Interface

- **Producer:** one whole-program pass over list allocation sites joined by moves (alias, copy,
  field or element store, return, argument, capture), reusing the union-find of
  `compiler/ir_fnrep.vl:irFnrepUnit` ([`fnrep`](../fnrep/README.md)) with writes as the payload.
- **"None yet" is a type:** a real `TyId` distinct from every `K`, so an instance key separates a
  defaulted parameter from a bound one.
- **Readers:** `is K[]` (`compiler/check_operators.vl:isListFitsWhenEmpty`), defaulting, `for`
  binding, hole joins and capture typing, each asking the class of the list in front of it.

## How it would be built

It is built as the second client of FNREP's class analysis. It deletes
`compiler/wasmEmit.vl:listLitIsFixed`, `compiler/wasmEmit.vl:listLitIsOpen`,
`compiler/check_operators.vl:listTestReturnOpen`, the runtime open mark and its capacity encoding,
`compiler/check_narrow_flow.vl:defaultReadOnlyContainer`'s eager settle, and the read and escape
whitelists for holders, aliases, contexts, reassignments and `for`.

## Open questions

- Whether the class pass runs at check (type-only, as the function place classes may) or the
  check reads a conservative answer and emit reads the exact one.
- Whether a map's value and key classes join this pass or wait.
