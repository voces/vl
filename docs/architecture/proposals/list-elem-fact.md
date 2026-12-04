# The unwritten-list element fact (`list-elem-fact`)

[Architecture](../README.md) › [Proposals](README.md) › `list-elem-fact`

**Status:** planned

**Invariant.** Every class of list allocations joined by moves has one element fact, "none yet"
or the join of its writes, decided once by FNREP-style class analysis.

## How it works

- **The fact.** `elemOf(listClass)`. A list class is the set of list allocation sites joined by
  the moves between them: alias, copy, field store, element store, return, argument and capture.
  Its element fact is either "none yet" (no write reaches any member of the class anywhere in the
  program) or the join of every element type written into it.
- **"None yet" is a type.** It is a real `TyId`, distinct from every `K`. A type parameter bound
  by a list of that class is bound to "none yet", not to a default, so an instance key separates
  a defaulted parameter from a bound one.
- **Who decides.** One whole-program pass that unifies list allocation sites the way the function
  representation analysis unifies function-holding places, with writes as the class's members.
  It is that analysis's second client: the same union-find over moves, a different payload.
- **Who reads.** Each reader asks the class of the list in front of it:
  - `is K[]`, which is decided by the class's element fact in every instance alike;
  - defaulting, which defaults only a class that is "none yet";
  - loop-variable binding, which binds the loop variable at the class's element;
  - hole joins, which join a list argument at its class's element;
  - capture typing, which types a captured list at its class's element.
- **What goes.** With one fact per class there is no hand-built approximation of "is this list
  ever written", no runtime open mark, and no whitelist of reads and escapes that each new
  holder, alias, context, reassignment or loop shape must extend.

The class analysis itself is [`fnrep`](../fnrep/README.md).

## Interface

- **Producers** (write the fact): the class pass, after every function's IR is built.
- **Readers** (consume it): the `is K[]` test, defaulting, `for` binding, hole joins, capture typing.

## Entry points

Today's code this reads or replaces:

- `compiler/ir_fnrep.vl:irFnrepUnit`: the place-class walk this pass reuses.
- `compiler/ir_fnrep.vl:find`: the union-find over places.
- `compiler/wasmEmit.vl:listLitIsFixed`: whether a list literal is closed; replaced.
- `compiler/wasmEmit.vl:listLitIsOpen`: whether a list literal is open; replaced.
- `compiler/check_operators.vl:listTestReturnOpen`: an `is K[]` test's open-return whitelist; replaced.
- `compiler/check_operators.vl:isListFitsWhenEmpty`: an `is K[]` answer for an empty list; reads the fact.
- `compiler/check_narrow_flow.vl:defaultReadOnlyContainer`: the eager settle of an unwritten container; replaced.

## Replaces

- `compiler/wasmEmit.vl:listLitIsFixed`, `compiler/wasmEmit.vl:listLitIsOpen` and
  `compiler/check_operators.vl:listTestReturnOpen`.
- The runtime open mark and its capacity encoding.
- `compiler/check_narrow_flow.vl:defaultReadOnlyContainer`'s eager settle.
- The read and escape whitelists for holders, aliases, contexts, reassignments and `for`.

## How it is checked

Not checked mechanically yet. When built, a capability-probe family over empty lists reaching
`is K[]` through each move kind (`scripts/capability-probes.vl`), graded against the oracle.

## Prevents by construction

Two readers of one list disagreeing on whether it has been written, so one defaults it and the
other binds it.

## Open questions

- Whether the class pass runs at check (type-only, as the function place classes may) or the
  check reads a conservative answer and emit reads the exact one.
- Whether a map's value and key classes join this pass or wait.

## Status and gaps

planned: today the type half ("none yet" as an element type) belongs to the instance mechanism,
and the flow half is a hand-built approximation.

- A write reaching a list through a move kind the whitelist does not list.
- Defaulting settled before a later write in another function is seen.
- `is K[]` answered differently in two instances of one generic.

## Detail

Planned level-2 topics (pages arrive when the matching docs/internals pages move here):
- List kinds and their readers: from `docs/internals/list-kind-audit-2026-09.md`
- The empty-list instance key: from `docs/internals/inst-substitution-census-2026-11-30.md`
