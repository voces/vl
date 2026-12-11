# Conversion views over stored-apart values (`views`)

[Architecture](../README.md) › [Proposals](README.md) › `views`

**Status:** planned

**Invariant.** A value stored at one row and read at another goes through a view (arrow adapter,
element or record view, per-site union-arm view), never a copy.

## Prevents by construction

A delivery that copies a stored value and loses a later write through the original name.
A function-holding container is not this page's: its element places are one
[`fnrep`](../fnrep/README.md) class, so its delivery is the identity and a call converts per member.

## Interface

- **Producer:** the delivery relation of [`built-ty`](built-ty.md), extended through
  `compiler/ir_build.vl:irConvert`, chooses the view from (built rep, place rep) alone: an arrow
  adapter for a function at a wider arrow; an element or record view (read-only or write-back,
  converting on read) over a stored row; a per-site union-arm view where an arm's heap cannot
  extend the shape, following [`union-arms`](../union-arms/README.md). A nested read-only list
  delivery reads through views composed per element, to any depth, because a copy is sound only
  where no inner list is written later; an inner view is minted per read, not cached, since
  structural `==` makes list identity unobservable.
- **Readers:** every IR delivery and read of a stored-apart value; lowering emits the accessors.

## How it would be built

It is built after union unboxing's arm views. It deletes the reserved-slot chain
(`compiler/emit_plan_arm_lead.vl:armLeadChains`, `compiler/emit_bytes.vl:vidResvSet`) and its refusal
conditions, `compiler/check_program.vl:rcwErr`'s function-literal refusal and
`compiler/check_fit_rules.vl:recCbTakesBuild`, and generalizes
`compiler/check_narrow_flow.vl:pushArmElemReadFact` past its numeric-only restriction. The verifier
then checks that every read of a stored-apart value goes through a view whose rep pair matches.

## Open questions

- How deep a record view may nest before it is a conversion the design should refuse instead.
- Whether a write-back view is allowed on a value the place class shows is shared.
