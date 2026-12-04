# Reaching-write narrowing at check (`reach-writes`)

[Architecture](../README.md) › [Proposals](README.md) › `reach-writes`

**Status:** planned

**Invariant.** A read of a re-pointed binding sees only the writes that reach it, computed by
reaching definitions before calls are typed.

## Prevents by construction

A read typed by a write that cannot reach it, so a dead member refuses or widens a live call.

## Interface

- **Producer:** a reaching-definitions pass over each function body at check, before its calls
  are typed, through blocks, `if`, `match`, loops and early exits. A call between write and read
  kills or adds writes by its summary (`compiler/check_write_effects.vl:fnWriteEffects`).
- **Readers:** read typing (the join of the reaching writes only); call typing through a binding,
  which asks only members whose writes reach the call; narrowing of any binding with a known set.
- The IR's `compiler/ir_defuse.vl:irDuOf` is the same fact after typing; this is needed before.

## How it would be built

Parked against L2; it may merge with [`effects`](../effects.md), which owns write-effect summaries,
once it has a design. It deletes the narrowing that applies only to a named generic shape,
`compiler/check_relate_core.vl:setMemberUnchecked`'s dependence on check order, and
`compiler/check_program.vl:fsbRecheckCalls`' re-asking of members whose writes are dead at the call.
[`stackify`](stackify.md)'s strict ANF gives the IR this shape, but only after typing.

## Open questions

- Whether this pass and the write-effect summaries are one mechanism.
- How a loop's back edge is handled when a write's type depends on the read it reaches.
