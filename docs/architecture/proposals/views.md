# Conversion views over stored-apart values (`views`)

[Architecture](../README.md) › [Proposals](README.md) › `views`

**Status:** planned

**Invariant.** A value stored at one row and read at another goes through a view (arrow adapter,
element or record view, per-site union-arm view), never a copy.

## How it works

- **The problem.** A value is built and stored at one row, then read or delivered at a type laid
  out at another: a joined result, a wider record, a union arm whose heap cannot extend the
  shape, or an `is K[]` arm over a list stored apart. Aliasing forbids a copy: a write through
  either name must be seen through the other.
- **The fact.** The delivery relation of [`built-ty`](built-ty.md),
  `irConvert(repOf(built), repOf(place))`, extended with three kinds of view:
  - an **arrow adapter**: a function value delivered at a wider arrow is wrapped in an adapter
    that converts its result (and its arguments, contravariantly);
  - an **element or record view**: a read-only or write-back view over a stored list or record
    row, which reads fields by name at the stored offsets and converts each element on read
    (for example string to atom);
  - a **per-site union-arm view**: where a union arm cannot extend a shape's heap, the arm is
    read through a view at that site instead of being re-laid out.
- **Who decides.** The relation, from the two reps alone. Which view applies is a function of
  (built rep, place rep); no site chooses.
- **Who reads.** Every delivery and read site through the converter; lowering emits the view's
  accessors. The union-arm half follows the arm layout of [`union-arms`](../union-arms/README.md).

## Interface

- **Producers** (write the fact): the delivery relation, choosing a view per rep pair.
- **Readers** (consume it): every IR delivery and read of a stored-apart value; lowering.

## Entry points

Today's code this reads or replaces:

- `compiler/ir_build.vl:irConvert`: the converter the views extend.
- `compiler/emit_arm_lead.vl:armLeadChains`: the reserved-slot chain for union arms; replaced.
- `compiler/emit_bytes.vl:vidResvSet`: reserved-slot bookkeeping; replaced.
- `compiler/check_program.vl:rcwErr`: the function-literal refusal at a record delivery; replaced.
- `compiler/check_fit_rules.vl:recCbTakesBuild`: a record callback's build-site special case; replaced.
- `compiler/check_narrow_flow.vl:pushArmElemReadFact`: the numeric-only element-arm read fact; generalized.

## Replaces

- The reserved-slot chain (`compiler/emit_arm_lead.vl:armLeadChains`,
  `compiler/emit_bytes.vl:vidResvSet`) and its refusal conditions.
- `compiler/check_program.vl:rcwErr`'s function-literal refusal.
- `compiler/check_fit_rules.vl:recCbTakesBuild`.
- `compiler/check_narrow_flow.vl:pushArmElemReadFact`'s numeric-only restriction.

## How it is checked

Not checked mechanically yet. When built, the verifier checks that every read of a stored-apart
value goes through a view whose rep pair matches, and a capability-probe family over joined,
widened and arm-narrowed deliveries with a write through the other name
(`scripts/capability-probes.vl`).

## Prevents by construction

A delivery that copies a stored value and loses a later write through the original, and a
refusal of a delivery whose two reps differ only in layout.

## Open questions

- How deep a record view may nest before it is a conversion the design should refuse instead.
- Whether a write-back view is allowed on a value the place class shows is shared.

## Status and gaps

planned: today the relation covers single moves of non-function values.

- Function values delivered at a wider arrow.
- Records and lists read at a row other than the one they are stored at.
- Union arms whose heap cannot extend the target shape.

## Detail

Planned level-2 topics (pages arrive when the matching docs/internals pages move here):
- Union arm layout and unboxing: from `docs/internals/union-unboxing-design-2026-11.md`
- Overlapping arms: from `docs/internals/overlapping-arm-defects.md`
