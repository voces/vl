# IR verification (`ir-verify`)

[Architecture](README.md) › `ir-verify`

**Status:** partial

**Invariant.** Every IR move, every declared slot, and every decision a node carries for its
lowering is checked against the reps it reads, and every variable a side table the lowering
re-reads names is one the IR defines, so a disagreement is an internal error at the building
function, never an invalid wasm module.

## How it works

The verifier is the producer-side half of the soundness clause: an invalid module found by the
wasm engine names no function, while a broken IR rule names the unit, the node and the rule.

**When.** Each unit is verified once, after its last IR-to-IR pass and before it is kept, claimed
or lowered (`compiler/ir_build.vl:verifyIce`, through the builder's own wrapper for every unit
kind). A runtime helper's failure is raised when its claim scope closes and fails the compile.

**What it reads.** Only the `IrFn` and the reps on it. Every valtype it compares is a function of
the rep ([`rep`](rep/README.md)), so the verifier asks the emitter nothing.

**The rules**, one linear walk (`compiler/ir_verify.vl:irVerify`), answering the first broken rule:
- **Closed reps.** Every variable and node has a rep, and every variable's type is closed unless
  its open parts are functions held at a rep no instance changes.
- **Rep agreement.** For each `let`, the right-hand side's result rep is the destination's: a
  coercion's source and destination reps match its operand and destination, a cast's target
  matches, and every other op has an operand-rep signature. An assignment's source rep is the
  destination's. A mismatch is a missing coercion. A byte-free retag between two record reps is
  admitted only for the same struct (one heap, or the declared sub chain), because wasm struct types
  are nominal: two field-alike records on different heaps are two types. Identity is one compare and
  terminates on recursive types, where a field-by-field comparison does not.
- **Types against reps.** A plain value's rep is its type's rep; a function-holding place's rep
  is its storage row's. This catches a builder reading a template's type at an instance.
- **Definitions before uses**, by structured scoping. Every variable a read the lowering writes
  again by syntax node names (`irReadVar`, and the operands in `irReadAgain`, `irReadBoxed`,
  `irReadElem` and `irReadOpt`: how the loop prologue reads a receiver) is a parameter or a
  variable some statement of the unit writes (`compiler/ir_defuse.vl:irDuOf`, whose writes
  include `compiler/ir.vl:irRhsWrites` and `irRawWrites`), so an in-place pass that removes a
  variable cannot leave a re-read of one nothing writes. Whether that write reaches the re-read is
  not checked.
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
- **Node decisions against operands.** A decision a node carries for its lowering fits its
  operand's rep under the builder's own relation: a null test's arm (`RNulTest.ntArm`) by
  `compiler/ir.vl:nulTestArmFits`. A recovered read (`RRecover`), which the lowering writes as its
  operand and `ref.as_non_null`, lands a reference nullable in no scalar and recovers no scalar
  sentinel (the reference/scalar axis only; a heap-type mismatch between reference reps
  passes). The lowering reads such a decision off the node and never derives it again from the
  AST, because at its own function index (an instance header, an inlined copy) the AST can answer
  differently from the builder that built and checked the node.

**On failure.** The unit's refusal becomes "internal compiler error: the IR built for … breaks
verifier rule N (…)". It is never a fallback to another lowering and never reported through the
emitter's failure channel ([`refusals`](refusals.md)).

**Declared slots.** Every local variable's declared slot is held to its rep's valtype, so a slot
declared at one valtype and written at another is a broken rule at the unit.

## Interface

- **Producers** (write the facts checked): `compiler/ir_build.vl:irPrebuildFn` (reps on every
  variable and node); the builder's name and field reads write the re-read tables
  (`compiler/ir_build.vl`), which an in-place pass re-points or drops
  (`compiler/ir_rec_sroa.vl:splitTree`); `compiler/ir_defuse.vl:irDuOf` answers which statements
  write a variable.
- **Readers** (consume the verdict): `compiler/ir_build.vl:verifyIce` turns a broken rule into
  the unit's refusal; the claim and keep paths read that refusal.
- **Node decisions:** the builder's null-test sites write `ntArm` once
  (`compiler/ir_build.vl:nulTest`, `isNulTest`, `testNull`); `compiler/ir_lower.vl:nulTestOp`
  writes the tail `ntArm` names and re-reads nothing. The builder's `RRecover` constructions
  (`compiler/ir_build.vl`, `compiler/ir_build_ref.vl`) write `rcNn` and the destination rep;
  `compiler/ir_lower.vl:recoverRead` reads them.

## Entry points

- `compiler/ir_verify.vl:irVerify`: the rule walk over one unit.
- `compiler/ir_verify.vl:IrVerdict`: the first broken rule, its node and why.
- `compiler/ir_verify_bounds.vl:irBoundsRule`: the bounds rule.
- `compiler/ir_verify.vl:irVerifyFlips`: the storage-flip dispatch rule.
- `compiler/ir_build.vl:verifyIce`: verdict to internal error at the unit.
- `compiler/ir.vl:nulTestArmFits` and `compiler/ir.vl:repNulTestArm`: the null test's arm
  against its operand's rep.
- `compiler/ir_verify.vl:recoverFits`: a recovered read's destination against its operand.

## How it is checked

The verifier runs on every unit of every build, so the self-compile, the corpus, the distilled
corpus (`scripts/silent-sweep/distilled/regress.vl`), the rep fuzzer (`scripts/rep-fuzz-check.sh`)
and the typed generator (`scripts/oracle/typed-check.sh`) all exercise it. The flip rule
has its own fixture, `tests/vl/fnrep_flip_verify.test.vl`.

## Prevents by construction

A builder and a lowering disagreeing on a value's rep reaching the engine as an invalid module or a
wrong value, with no unit named; and a lowering choosing a node's encoding by a different
derivation, or in a different function context, than the builder that built and checked it; and
an IR-to-IR pass leaving a re-read keyed by syntax node that names a variable no statement writes.

## Status and gaps

Partial: the rules above run on every unit, but which moves they check is a subset.
- A re-read's variable is checked to be written somewhere in the unit, not written on every path
  to the re-read.
- Trap order is not checked: a pass that moves a bounds check, cast or trap past an effect is not
  caught.
- The bounds rule checks only the fused shape; a check a pass separates from its access is unchecked.
- Rep agreement at open types is permissive: a destination of open type takes any value whose
  stored valtype matches, so a heap-type mismatch at the same valtype passes.
- Types against reps admits any type whose rep is the variable's, so a value typed as another type
  of the same layout passes; only an untyped value is caught.
- Struct-row fit (a value built at one row delivered at another) is checked at lowering, and only
  under the shadow mode, not by the verifier.
- Legacy: facts only a legacy planner knows (a rep pair's stored-at valtype, held open parts) are
  noted on the unit and trusted, not re-derived from the type
  (`compiler/ir_verify_facts.vl:irNoteVerifyFacts`); removed by B1b.
- Legacy: a declared slot is checked against its rep only for fragments built inside a frame whose
  locals legacy declared (`compiler/ir_lower.vl:irSlotRunAgrees`); removed by B1b.
- Legacy: bytes written by legacy writers the lowering calls are not verified; removed by the TOTAL
  ratchets.
- The byte builder keeps no typed operand stack.
- The unit is verified once after all passes, so a pass that breaks a rule is not named.
- Most decisions a node implies are not carried on it: the lowering asks an AST-keyed planner
  again at its own function index (`lw.irAt`), so in an instance header or an inlined copy it can
  answer differently from the builder, and no rule sees it. Carried and checked today: the null
  test's arm, and the recovered read's destination on the reference/scalar axis only (a
  heap-type mismatch between reference reps passes). `ir_lower.vl:recoverRead` itself still asks
  `identListOverrideOf` at `lw.irAt`. Removed by carrying each such decision on its node.
- A value call (`RCallRef`, and a list method's callback call in `RMapFilter`) is checked for its
  operands' use and a closure rep only. Its dispatch is chosen at lowering from the decision's
  tables, keyed by unit position and source node (`compiler/ir_lower.vl:callRef`,
  `compiler/ir_lower_ref.vl:lowerMapFilter`). A recorded key that names another `$fnsig` lowers
  as the closure's own entry, and so does a value that is not `$closure_k` at run time, with no
  rule broken. No rule holds the selected entry to the members that reach the call, so two
  entries with one `$fnsig` swapped still validate. Removed by
  [`call-plan`](proposals/call-plan.md), which carries the plan on the call and widens rule 11 to
  every value call.

## Detail

Planned level-2 topics (pages arrive when the matching docs/internals pages move here):
- rules: from `docs/internals/ir-design-2026-11.md` (§2, the verifier)
