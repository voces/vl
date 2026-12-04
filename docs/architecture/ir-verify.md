# IR verification (`ir-verify`)

[Architecture](README.md) › `ir-verify`

**Status:** partial

**Invariant.** Every IR move and every declared slot is checked against the destination's rep,
so a disagreement is an internal error at the building function, never an invalid wasm module.

## How it works

The verifier is the producer-side half of the soundness clause: an invalid module found by the
wasm engine names no function, while a broken IR rule names the unit, the node and the rule.

**When.** Each unit is verified once, after its last IR-to-IR pass and before it is kept, claimed
or lowered (`compiler/ir_build.vl:verifyIce`, through the builder's own wrapper for every unit
kind). A runtime helper's failure is raised when its claim scope closes and fails the compile.

**What it reads.** Only the `IrFn` and facts recorded on it. Facts only a legacy planner knows (the
valtype a rep pair is stored at, whether an open variable's open parts are held functions) are
noted on the unit by node before the walk (`compiler/ir_verify_facts.vl:irNoteVerifyFacts`), so
the verifier itself asks the emitter nothing.

**The rules**, one linear walk (`compiler/ir_verify.vl:irVerify`), answering the first broken rule:
- **Closed reps.** Every variable and node has a rep, and every variable's type is closed unless
  its open parts are functions held at a rep no instance changes.
- **Rep agreement.** For each `let`, the right-hand side's result rep is the destination's: a
  coercion's source and destination reps match its operand and destination, a cast's target
  matches, and every other op has an operand-rep signature. An assignment's source rep is the
  destination's. A mismatch is a missing coercion.
- **Types against reps.** A plain value's rep is its type's rep; a function-holding place's rep
  is its storage row's. This catches a builder reading a template's type at an instance.
- **Definitions before uses**, by structured scoping.
- **Control and joins.** A branch targets an enclosing label; every value reaching a label, and
  every arm of a valued `if` or switch, has the label's rep.
- **Calls and globals.** Arguments match the callee's parameter reps and the destination its
  result rep; a global read or write matches the global's rep.
- **Switch coverage.** Arms cover the scrutinee's union arms once each, or a default names what it
  excludes.
- **Bounds** (`compiler/ir_verify_bounds.vl:irBoundsRule`): every element read or write follows a
  bounds check of the same list and index, fused into it.
- **Raw helper code.** Inside a runtime helper, raw ops keep reference operands at their op's
  heap type and pushes in order.
- **Flip dispatch** (`compiler/ir_verify.vl:irVerifyFlips`): a storage flip's dispatch tests every
  member of its class and calls each member's unit at the call's signature.

**On failure.** The unit's refusal becomes "internal compiler error: the IR built for … breaks
verifier rule N (…)". It is never a fallback to another lowering and never reported through the
emitter's failure channel ([`refusals`](refusals.md)).

**Declared slots.** Where the IR builds a fragment inside a frame whose wasm locals legacy
declared, each local variable's rep is held to its slot's declared valtype
(`compiler/ir_lower.vl:irSlotRunAgrees`); a disagreement declines the fragment.

## Interface

- **Producers** (write the facts checked): `compiler/ir_build.vl:irPrebuildFn` (reps on every
  variable and node), `compiler/ir_verify_facts.vl:irNoteVerifyFacts` (stored-as facts).
- **Readers** (consume the verdict): `compiler/ir_build.vl:verifyIce` turns a broken rule into
  the unit's refusal; the claim and keep paths read that refusal.

## Entry points

- `compiler/ir_verify.vl:irVerify`: the rule walk over one unit.
- `compiler/ir_verify.vl:IrVerdict`: the first broken rule, its node and why.
- `compiler/ir_verify_bounds.vl:irBoundsRule`: the bounds rule.
- `compiler/ir_verify_facts.vl:irNoteVerifyFacts`: notes legacy-only facts on the unit.
- `compiler/ir_verify.vl:irVerifyFlips`: the storage-flip dispatch rule.
- `compiler/ir_build.vl:verifyIce`: verdict to internal error at the unit.

## How it is checked

The verifier runs on every unit of every build, so the self-compile, the corpus, the distilled
corpus (`scripts/silent-sweep/distilled/regress.vl`), the rep fuzzer (`scripts/rep-fuzz-check.sh`)
and the function-value generator (`scripts/oracle/fnval-check.sh`) all exercise it. The flip rule
has its own fixture, `tests/vl/fnrep_flip_verify.test.vl`.

## Prevents by construction

A builder and a lowering disagreeing on a value's rep reaching the engine as an invalid module or a
wrong value, with no unit named.

## Status and gaps

Partial: the rules above run on every unit, but which moves they check is a subset.
- Trap order is not checked: a pass that moves a bounds check, cast or trap past an effect is not
  caught.
- The bounds rule checks only the fused shape; a check a pass separates from its access is unchecked.
- Rep agreement at open types is permissive: a destination of open type takes any value whose
  stored valtype matches, so a heap-type mismatch at the same valtype passes.
- Struct-row fit (a value built at one row delivered at another) is checked at lowering, and only
  under the shadow mode, not by the verifier.
- A declared slot is checked against its rep only for fragments built inside a legacy frame.
- Bytes written by legacy writers the lowering calls are not verified; the byte builder keeps no
  typed operand stack.
- The unit is verified once after all passes, so a pass that breaks a rule is not named.
- Facts noted from legacy planners are trusted, not re-derived from the type.

## Detail

Planned level-2 topics (pages arrive when the matching docs/internals pages move here):
- rules: from `docs/internals/ir-design-2026-11.md` (§2, the verifier)
