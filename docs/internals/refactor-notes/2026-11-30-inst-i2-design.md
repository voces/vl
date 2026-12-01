# INST I2: design — declared `<T>` instances read by substitution (2026-11-30)

**Superseded by `2026-11-30-inst-b-design.md` (coordinator ruling 2026-11-30, recorded in the I2-0
note).** With every reader family flipped, and the owner-frame, no-column and function-value
classes removed on top, 23 of the 31 acceptance programs still broke
(`2026-11-30-inst-i2-0-attribution.md`). The per-reader flip this note designs is not the route;
INST is option (b), B0 to B3. Its frame-read order (`tyAtWouldIn`) is deleted; its `is` order
(`tyAtIsWould`) stays as B0's shadow `is` reader.

Review §4.2 says I2 makes a declared generic's instance a substitution: a node's type at an
instance is the template's type with the instance's arguments substituted, and every reader takes
it. I1 (#11106, #11125, #11135, #11156) routed the three reader families through one installed
reader each, all still answering today's producer: frame reads (`tyAtIn`), `is` tests (`tyAtIsIn`)
and the elaboration's per-frame read (`tyAtElabIn`). I2 flips them, for every family at once
(coordinator ruling 2026-11-30, option 1). This note says how, and what is not yet known. The coordinator's rulings on it are at the end.

## What the flip experiment showed

Flipping the frame family alone, with I1b's draft order (a closed frame read stands; otherwise the
elaboration's closed record; otherwise its derivation), broke 34 `tests/cases`
(`2026-11-30-inst-i2-acceptance.md`). A probe seed with that flip reproduces them. Three mechanisms
show so far:

**Correction (I2-0, `2026-11-30-inst-i2-0-attribution.md`):** mechanism 1's cause is wrong. A frame
flip without the closed-read exception breaks exactly the same cases. The three I1 families
flipped together still break 32 of the 34, so the breaking readers lie outside them: mono's
instance signature and the rep decisions at conversions and call arguments.

1. **A closed template type the instance does not share.** In `as-type-param-boolean-pin.vl`,
   `g3<T>(x: T) { return x as? i32 }` at `T = boolean`: only the operand `x` moves (`T` to
   `boolean`). The cast's template type `i32 | null` is closed, so "a closed read stands" kept it.
   The cast lowers from its operand (a boolean converts to a number, never null) and builds an
   `i32`, while the node's type asks for the union box: an invalid module. **So I2 cannot let a
   closed template read stand over the instance's.** The census group for this is C5 (the template
   column holds a settled type, the instance differs). The flip must read the instance's type at
   every node of a declared instance, closed or not.
2. **A call argument converted between two instances' types** (`convert str -> i32`, in
   `recursion-at-same-type-runs.vl` at `calls(u, n - 1)`, and the `captured-cell-shared-writer-*`
   cases). Not yet attributed. The hypothesis: the call's callee instance is chosen by a reader
   the flip does not route (the argument-callee key, `INST_ARG_CALLEE`, or mono's call-site
   instance choice), so the argument is built at one instance's type and delivered at another's.
3. **A callee signature refused** (`nested-generic-bound-per-declaration.vl`, `callee signature`).
   Not yet attributed. The likely reader is mono's signature for a nested generic's instance.

The 7 runtime `function signature mismatch` traps are hole lambdas handed to generics
(`hole-fn-list-in-generic-*`). Their reads under a hole function's frame are `TYAT_HOLE_FN`'s, which
makes them I3's. I2 must not move them.

## The proposal

**I2-0, an attribution instrument, first.** Flip each family separately, and each reader inside
the frame family, on probe seeds (never refreshed into `build/`). Attribute every one of the 34
cases to the reader whose flip breaks it, and every guard cell (the 25 marked in the acceptance
note) to the reader whose flip would break it. The output is a table: reader family × case.
Mechanisms 2 and 3 are hypotheses until it exists.

**I2-1, the flip.** For a node in a declared instance's frame, every family answers the
instance's type:
- **Frame reads:** the elaboration's closed record where it has one, else its derivation, else
  today's read. No closed-template exception (mechanism 1). `ELAB_HOLES` (a function value closed
  only as its own signature) still answers through the frame, because it is FNREP's rep, not a type.
- **`is` tests:** unchanged. 0 would move (I1c).
- **The elaboration's per-frame read:** the frame's own instance where both it and the argument's
  callee instance answer. That is settled by measurement: preferring the callee key breaks 25 of
  37 programs.
- **Readers outside I1's three families,** named by I2-0, route through the same reader in I2-1:
  the cast lowering's result type, the call-site instance choice and the nested signature, as far
  as it attributes them.

  The rule: no reader of a declared instance's node answers from the template once I2 lands.
  A reader I2-0 finds that cannot take the instance's type is a stop-and-report, not a guard.

**I2-2, deletions.** The closed-template rule and `TYAT_FRAME`'s template fallback for declared
instances, and the interim refusals of the CENSUS cases I2 closes (below).

## CENSUS's five cases ("instance types read from the template")

| case | function kind | I2 closes it? |
| --- | --- | --- |
| D9073's step: `mk<T>(): T[]` keyed at the call-site hole | declared `<T>` | **yes, if** the key itself settles before the read. I2 changes which type a node reads, not which key the elaboration makes. If the key stays at the unresolved hole (#11136), the flip reads that key's type, so this needs the key fix first |
| S4-2 step (i), the record-held exclusion (`recordHeldInto`, D16976's witness) | the allocation's encloser | yes, where the encloser is declared `<T>`: the emitter builds the held allocation from the template column, and that is the read I2 flips. Its hole-function form is I3's |
| D18098a, a plain maker's returned `[]` | hole function (`mk()` un-annotated) | **no, I3.** Its reads are `TYAT_HOLE_FN`'s |
| D18101, an allocation through one call node shared by a hole function's instances | hole function | **no, I3** |
| D18070, a hole lambda a maker returns, boxed at a function type | hole function | **no, I3** |

So I2 closes two of the five, one of them only after D9073's key settles. The other three are
I3's, since hole functions' frames are excluded from I2 by `TYAT_HOLE_FN`. Each one's interim
refusal stays until its step lands.

## Acceptance

- **Must reach the oracle's output:** the 34 cases (19 loud rejects, 7 runtime traps, 6 invalid
  modules, 1 output change, 1 refusal-now-compiles), less the 7 hole-lambda traps, which are I3's.
  Also D18078 (declared `g<T>`, `-l[0]`) and the two CENSUS cases above.
- **Must keep running:** the 25 guard cells, D18094, and the corpus (`regress.vl`: 0 runs →
  not-runs, 0 → silent).
- **Hole-function cases I3 takes:** D18062, D18098 (and D18098a), D18101 and D18070.
- **Graded by:** pinned outputs plus the oracle's existing grading of `tests/cases`. The instance
  oracle CENSUS is designing would grade per instance directly. I2's acceptance does not wait on
  it: every case on this list already has an oracle-checked pinned output, or an oracle answer in
  its row. It should gate I3, whose hole-function instances the current oracle grades only through
  the whole program's output.

## Rulings (coordinator, 2026-11-30)

1. **I2-0 lands first:** an instrument with no behaviour change, with the reader × case table for
   the 34 cases and the 25 guard cells. A reader that cannot take the instance's type stops the
   work and is reported.
2. **D9073's key is part of I2**, a step after I2-1, unless I2-0's table shows it must come first.
   CENSUS keeps the oracle.
3. **D18098 (D18098a), D18101, D18070 and the 7 hole-lambda traps move to INST I3** under
   `TYAT_HOLE_FN`. Their rows' parked-on lines say so. The acceptance note marks them when
   #11156, which edits that note, has landed.
4. **The instance-typed oracle gates I3, not I2.**
5. Removing "a closed frame read stands" for declared instances moves B2 and the C groups, not only
   S0 (about 27,896 frame reads by I1b's census). I2-0 measures the new population.
