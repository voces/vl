# Reaching-write narrowing at check (`reach-writes`)

[Architecture](../README.md) › [Proposals](README.md) › `reach-writes`

**Status:** planned

**Invariant.** A read of a re-pointed binding sees only the writes that reach it, computed by
reaching definitions before calls are typed.

## How it works

- **The fact.** `reach(read)`: for a read of a binding that is assigned more than once (a
  re-pointed `let`, including one holding a function), the set of writes that can reach that read
  along some path through the function body.
- **Who decides.** A reaching-definitions pass over each function body at check, run before the
  calls in that body are typed. It walks the body's control flow (blocks, `if`, `match`, loops,
  early exits) and propagates the set of live writes per binding.
- **Who reads.**
  - the typing of a read, which takes the join of the reaching writes' types, not of every write;
  - the typing of a call through a re-pointed binding, which asks only the members whose writes
    reach the call, so a member written later or overwritten earlier is never re-asked;
  - narrowing, which applies to any binding with a known reaching set, not only to one named
    generic shape.
- **Why at check.** The IR already has this shape once strict ANF lands (see
  [`stackify`](stackify.md)), but that is after typing. The typing question needs the answer
  first.
- **Effects.** A call between a write and a read may write the binding through a capture; the
  pass reads the call's write-effect summary to kill or add writes. This may merge with
  [`effects`](../effects.md), which owns those summaries.

## Interface

- **Producers** (write the fact): the reaching-definitions pass, per function body.
- **Readers** (consume it): read typing, call typing through a binding, narrowing.

## Entry points

Today's code this reads or replaces:

- `compiler/check_relate_core.vl:setMemberUnchecked`: a set member not yet checked; its order dependence goes.
- `compiler/check_program.vl:fsbRecheckCalls`: re-asks every written member at each call; replaced.
- `compiler/check_write_effects.vl:fnWriteEffects`: a callee's write summary; read to kill writes.
- `compiler/ir_defuse.vl:irDuOf`: the IR's def-use chains, the same fact after typing.

## Replaces

- The narrowing that applies only to a named generic shape.
- `compiler/check_relate_core.vl:setMemberUnchecked`'s dependence on check order.
- `compiler/check_program.vl:fsbRecheckCalls`' re-asking of members whose writes are dead at the call.

## How it is checked

Not checked mechanically yet. When built, a capability-probe family over a binding re-pointed on
each control-flow shape and read before, between and after its writes
(`scripts/capability-probes.vl`).

## Prevents by construction

A read typed by a write that cannot reach it, so a dead member's signature refuses or widens a
live call.

## Open questions

- Whether this pass and the write-effect summaries are one mechanism.
- How a loop's back edge is handled when a write's type depends on the read it reaches.

## Status and gaps

planned: today a read of a re-pointed binding is typed from all of its writes.

- Calls through a binding re-asking members that are overwritten before the call.
- Narrowing limited to one generic shape.
- Outcomes that depend on the order members were checked.

## Detail

Planned level-2 topics (pages arrive when the matching docs/internals pages move here):
- Function write effects: from `docs/internals/function-effects-design.md`
