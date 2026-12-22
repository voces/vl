# The closed IR and its exhaustive lowering (`ir-closed`)

[Architecture](../README.md) › `ir-closed`

**Status:** partial

**Invariant.** The IR builder reads only types (through the instance reader) and registry rows,
never a legacy rep classifier, and lowering is an exhaustive match over op × rep kind with no
catch-all arm. A type test is decided by one plan over (value type, rep, tested type), after the
flow facts that already settle it. Every streamed trap reason ends at `__trap_flush__`, never at
`__print_str_flush__`. A heap value with no identity a program can observe, built of constants, is
one immutable module global whose initializer is the bytes its evaluation would execute, and a body
reads that global.

## How it works

The IR is the compiler's one mid-level language between the checked program and wasm bytes. It is
structured (the wasm control shapes: block, loop, if, branch, switch, return), typed and in ANF:
every operand is a variable, evaluated once. It is not SSA; a mutable local stays mutable and is
assigned. Coercions, casts, box and unbox, closure construction, bounds checks and temporaries are
nodes of their own. Every variable and every node carries a rep id from the closed `RepNode` set
([`rep`](../rep/README.md)); a change of rep is an explicit coercion into a new variable.
An operand (`OVar`, `OImm`) is an immutable value: no pass writes its fields, and
`compiler/ir.vl:ovOf`/`oiOf` hand out one shared object per variable index and per small
immediate, so a pass that rewrites an operand builds a new one.

**Inputs.** The builder runs after the arena is final (every instance decided, every registry row
reserved). Per unit (a function, an instance, the start body, a thunk, an equality helper, a
constant cell, a runtime helper) it reads:
- each node's type at the unit's instance, through `compiler/ir_rep.vl:repAt` and the instance
  reader it routes to ([`inst`](../inst/README.md));
- the rows the checker and elaboration recorded (struct rows, function-storage rows, coercion
  records), never an AST-keyed classifier of the legacy emitter.

**Pipeline.** `compiler/emit_sections.vl:buildCodePayload` drives every unit through the same
order:
1. **Build** (`compiler/emit_sections.vl:prebuildFns` → `compiler/ir_build.vl:irPrebuildFn`):
   the checked AST of one unit becomes an `IrFn`. A loop's shape is decided here, once, by
   `compiler/ir_unroll.vl:irLoopShape`, which both loop builders read: a block copy
   (`compiler/ir_loop_copy.vl:irCopyFact`), else a partial unroll
   (`compiler/ir_unroll.vl:irUnrollFact`), else rolled. A construct the builder has no case for
   is a named miss for that unit (`compiler/ir_build.vl:irBMiss`); legacy lowering never takes it
   over.

   A loop whose every trip moves one element of a list into a list of the same rep, at indices
   that step by one with its induction under a `<` or `>` test against a bound held in a variable
   or constant, is a block copy. Before the rolled loop the builder writes
   one checked `RListCopy`, whose list-shape helper (`compiler/ir_helper.vl:irListCopyFnCode`)
   copies only when the loop would write the same elements without trapping: both ranges in
   bounds by an unsigned test, so a wrapped count or start fails it, and over one backing an order
   a forward `array.copy` reproduces. When it copies, each stepped variable jumps by the trip count
   and the loop's first test leaves it; when it does not, the loop runs unchanged and traps where
   it would have. The copy is exact because a list read and store at the rep the element is read
   at move the stored bits (its own rep, or an i32 for a sub-word element, extended on read and
   truncated on store, which keeps the low bits) and every slot below a list's length holds a
   value ([`collections`](../collections/README.md)). A copy loop is not unrolled, since after the copy
   it runs no trip; one whose copy declines at run time runs rolled.

   Partial unroll is decided by the induction the IR proves, not by the loop's spelling, so a
   `while` with the same induction unrolls alike and a loop no copy would prove stays rolled. A
   cheap step-1 loop runs four copies per trip because, once the list is scalarised, its cost is
   per-trip overhead that V8 does not remove; four copies get most of eight's gain at half the code.
   Copy `k` reads `v + k` as an expression rather than a chained increment, so binaryen's
   `local-cse` can merge repeated reads of the same element. A constant range loop of 1 to 16 trips
   within a 640-node budget is fully unrolled, so each copy reads the loop variable as a constant
   and index arithmetic folds to fixed addresses. It stays rolled when the body writes the variable,
   holds a closure (per-iteration capture), or makes a call: a call outweighs the saved test and
   step, and unrolling a call in run-once code would make the callee run-once and stop it being
   inlined. Loops stay top-tested (`block { loop { br_if exit; body; br loop } }`): the
   bottom-tested form makes the back-edge conditional, which costs Cranelift a register shuffle and
   a spill per edge (up to 2.4x slower under wasmtime) and is neutral on V8, so emitting it would
   move that penalty into the default build. A constant range bound is written as an immediate in
   the test.
2. **Optimise**, IR to IR, in a fixed order: inlining of callees whose body holds at most a fixed
   statement budget, from the caller's module or as another module's unfolding (below)
   (`compiler/ir_inline.vl:irInlineCalls`), address folding into memory offsets
   (`compiler/ir_inline.vl:irMemFoldAdds`), scalar replacement of local records
   (`compiler/ir_rec_sroa.vl:irRecSroa`), scalar replacement of string views
   (`compiler/ir_str_view.vl:irStrViewSplit`), dead-code elimination (`compiler/ir_dce.vl:irDce`) and
   bounds-check elimination (`compiler/ir_bce.vl:irBce`). The deletable and movable classes
   come from the per-op effect class ([`effects`](../effects.md)).

   The inliner's budget is a statement count, 16, because a copy is lowered by the same exhaustive
   lowering as the callee, so its cost is its statements; 16 takes the small kernels the pass exists
   for, and a larger budget buys bigger copies at more compile cost. Wasm adds a memarg offset
   without wrapping, so folding an address's constant `C` into the offset changes only accesses
   whose effective address is below `C` plus the offset; under `--low-memory-unused=<N>` the fold is
   taken only when that sum is below `N`, which makes the two forms the same program. The fold is
   done before binaryen so that `(p + C) as% i32` and the explicit-offset spelling build
   identically, and so a promise larger than binaryen's fixed 1 KiB can be used.

   One more callee class is admitted at any size: an IR-minted operation helper (a map's find,
   delete, clear) with exactly one reference in the linked program. The count is taken over the
   final reachable IR plus every wasm-level reference to the helper; a helper that has a wasm-level
   reference, or whose one call sits in a function the inliner copies, is not admitted, so a helper
   is never both inlined and out of line. Inlining runs bottom-up, helpers last, over the
   linked program (a per-module build sees one module's sites and counts two). The raw ops such a
   body holds are copyable because each is a pure struct or array access, a `ref.null` or a call to
   another helper, none reads a frame or capture; the flag is on the op, and the verifier's raw-op
   rule (a raw op only in a helper) accepts a flagged op in any function.
   `compiler/ir_bce.vl:irBce` is the one proof site for bounds and runs at every rung, so plain
   builds get the same proofs.

   **Unfoldings.** Invariant: every IR node a caller holds from another module's body lies in an
   unfolding of that module, which the interface hash's reading 9 covers. One producer decides
   it, `compiler/unfold.vl:bodyUnfolds` (an exported function whose braced body is at most 96
   source tokens, read from tokens no pass rewrites); two readers agree on it, the inliner's
   `oneModule`, which also refuses a callee whose IR holds a copy of a body that does not unfold,
   and the hash (`compiler/iface_hash.vl`, which hashes the same token span). It prevents an
   importer's emit depending on a body no reading of its interface hash covers. A callee's
   field reads copy only at a noted row, so a closed function's record parameter is noted at the
   row its slot is declared at (`compiler/ir_build.vl:buildParams`).
3. **Verify** the unit ([`ir-verify`](../ir-verify.md)); a broken rule is the unit's internal error.
4. **Decide function storage** over every kept unit ([`fnrep`](../fnrep/README.md)) and rebuild
   the units it re-types.
5. **Lower** at the unit's claim (`compiler/ir_lower.vl:irLowerClaim`): a match over the
   statement and right-hand-side kinds writes one wasm code entry. A unit the IR did not claim is
   refused for the whole compile; nothing else lowers it.

**Exhaustiveness.** The lowering dispatches on the op with a `match` that names every variant
(`kind-ladder-incomplete` refuses a `_` arm or an unnamed fall-through), so a new op breaks the
self-compile at every dispatch rather than falling through. Per-rep work inside an arm is a match
over the rep kind in the same form, so a new rep breaks the self-compile the same way.

**Type tests.** Whether a value of type `V`, held at rep `R`, belongs to type `T` has one answer in
two halves. `compiler/check_type_test.vl:typeTest` reads types alone: for each member of `V`,
whether its values always, never or by their content belong to `T`, and the fields, elements or
values a content test visits. `compiler/ir_eq.vl:isPlan` maps those answers onto tags and reads:
never, always, or a run-time test. The type says what may be there and the rep says how to read it:
a map's rep does not hold its key type, closures of every signature share one rep, and narrowing
removes members from the type while the box keeps its arms.

The plan groups `V`'s members by storage class: a box tag, or the one rep of an unboxed value. A
record member brings every row of its arm set (`compiler/check_relate_core.vl:armSetRowsOf`), since
a box may hold a wider record under its own tag. The relation
`compiler/check_relate_core.vl:tyTestMemberFit` answers each member, and
`compiler/tyquery.vl:numLitByValueAmong` names the member a number literal is read at. A class whose
members are all covered passes on its tag alone. A class with a member that is not covered is tested
by content, against the union of its members' fields, elements or values: `{kind: "a"}` and
`{kind: "b"}` share a tag, so `kind` decides.

The plan also takes where the value stands. In an operand (`IS_ROOT`) the relation decides, and a
literal under its base is compared by value only where the two are stored alike. In a field,
element or value (`IS_PART`) it is compared by value whatever stores it. Where the arm reads the
value at the tested type and a member that may pass is stored apart (`IS_ARM`,
`compiler/ir_eq.vl:isRootMode`), a value stored apart from that type never passes; the checker's own
test of the one arm it then reads (a node marked `IS_FIT_ARM`) is lowered the same way.

The builder hands the plan the value, its type and the tested type (`compiler/ir_build.vl:planTest`,
one `RIs`). Before that it picks only what is no question of type fit: the open-mark or emptiness
test of an empty list, and a constant where the tested type is the one the checker reads the operand
at (unless the operand is read at its storage, which a write behind the narrowing may have changed),
the checker's flow never reaches the read or a brand is tested against another or its base
(`compiler/emit_plan_union.vl:isUnmet`). The value's type is its storage's where the checker
narrowed a boxed read, since the box keeps its arms, and the declared type where the test names a
number literal, which lands on a declared member whichever one an instance holds
(`compiler/emit_plan_union.vl:isOperandTyAt`). A value an instance holds as a scalar is judged at
that scalar, though a passed test of a wider union types its reads there. What the types alone
settle (`compiler/ir_eq.vl:isStaticAns`) is written as a constant, so an arm no value reaches is not
lowered. A function choice held as one tag is asked member by member (`isFnFit`).

A field several record types share is stored at each member's own type, so a test of `x.a.b` asks
its outermost holder that is a union, or a record a test narrowed, as it is stored: `x is {a: {b: T}}`
(`compiler/ir_build.vl:sharedFieldTest`), whose tag names the member the field belongs to. The records
on the way down and the parts of a value (`IS_PART`) are judged by their contents, so an empty list or
map in one belongs to a list or map of any element type (`compiler/ir_eq.vl:isContentPlan`). The field
itself, `IS_BELOW` per record under the holder, takes the mode its readers need: by contents where
nothing reads it after the test or every value that passes can be read, else as an operand, or refused
by name (`compiler/ir_eq.vl:isAskMode`).

A passed test hands its value to a reader. Where the arm reads it at a type
(`compiler/check_type_test.vl:typeArmReads`) that a passing member is stored apart from, at any
depth, and the `else` cannot take that member either, the test is refused by name
(`compiler/ir_eq.vl:isRootMode`). So is a test of a union of maps stored alike that differ in key or
in being a set (`compiler/check_type_test.vl:testWhy`). The arm counts as reading it where the
function, or the module's top level, reads the variable or a place in it at a type the checker
narrowed (`compiler/check_type_test.vl:readsName`), except in the `else` the test alone decides. A
place that is itself a type test's operand, a variable compared with `null` and a write's target
load what is stored (`compiler/check_type_test.vl:asksOnly`), so they read nothing apart. A read
that keeps the operand's type converts a field out of a box and reads a nested record a field at a
time, so neither is apart. A list or map field below the operand is still refused where it is stored
apart from the pattern's. A cast is the same test followed by the member's payload
(`compiler/ir_lower.vl:isDeliver`), and on a miss by `null`, the returned miss or the trap. It is
refused likewise (`isCastWhy`) where a passing member is stored apart from its result, or, in a
union, from the member it belongs to there.

A test that needs more than one null, tag or scalar compare is a call of the helper `$is`, minted per
member types, rep, tested types and mode as `$eq` is per rep ([`eq-plan`](../eq-plan.md)): its
function index is reserved before its body, so a recursive type calls itself, and the value is its
one argument, evaluated once. A key the plan has no answer for is an internal error naming it.

**Trap reasons.** Every streamed trap reason ([diagnostics.md D6.1](../../spec/diagnostics.md#d6-1))
ends at `__trap_flush__`, never at `__print_str_flush__`, and no streamer reads a fallback. The
print scan gives that import its index before any unit is built, over every node rather than the
reachable units: a `__trap__` with a reason, a checked `as!`, a guarded global, or a refused
instance's trap body. Over-reserving costs one unused import; under-reserving would be a call to a
missing index. A streamer is the `print` node `trapMessage` builds, or the `as!` or guarded-global
helper; the map-probe helper, an internal-invariant trap, streams a reason only when the import is
already reserved and reserves nothing itself.

**Module constants.** A value the program would rebuild identically at every evaluation, which
no reader can tell from a shared one, is built once as a synthetic global
(`compiler/emit_state.vl:synthConstRefIdx`, keyed by its initializer's bytes, so two of the same
bytes are one global): a list literal only a `for` reads, and a union box of constants
(`compiler/ir_lower.vl:constBoxOp`, for a `DBox` whose payload is an immediate, a string
literal or the plan's literal). Sharing is sound because the value has no identity (spec
[E3.4](../../spec/expressions.md#e3-4): a union is not an operand of `===`) and its heap is
immutable. The lowering writes the value's bytes aside and confirms they are a constant
initializer (`compiler/const_init.vl:constBoxInitHeap`, `isOneConstIns`) before it reads the
global; bytes that are not are written where they stand. Synthetic globals trail every other
global, so an initializer may read a pooled string, and their section is framed after the bodies,
so a body may add one.

## Interface

- **Trap reasons:** `compiler/trap_flush.vl:trapFlushAssign`, called by the print scan
  (`compiler/emit_sections.vl:scanPrintAssignImports`), assigns `gTrapFlushIdx`;
  `compiler/ir_build.vl:trapMessage` and `compiler/ir_helper.vl` (`irAsFailFnCode`,
  `irInitFailFnCode`, `probeBackEdge`) end their streams there; `trapFlushImport`, `trapFlushName`
  and `trapFlushDts` declare it; `runtime/loader.js:printImports`
  and `scripts/vl-host/src/main.rs` provide it.
- **Producers** (write the IR): `compiler/ir_build.vl:irPrebuildFn` builds and passes a unit;
  `compiler/ir.vl:irNodeNew` and `compiler/ir.vl:irVarNew` append nodes and variables with their
  reps; the passes above rewrite a unit in place.
- **Readers** (consume it): `compiler/ir_lower.vl:irLowerClaim` writes the code entry; the
  verifier; whole-program analyses over the kept units (call graph, def-use, function storage).
- **Type tests:** producers `compiler/check_type_test.vl:typeTest` (types) and
  `compiler/ir_eq.vl:isPlan` (tags and reads), handed `compiler/ir.vl:RIs` by
  `compiler/ir_build.vl:planTest`; readers `isStaticAns`, the `is` and `as` arms of
  `compiler/ir_lower.vl` (`isTail`, `isCast`) and the writer `compiler/ir_helper.vl:irIsFnCode`.
- **Deliveries** (a value at another rep than its own, `compiler/ir.vl:RDeliver`): the op's producer
  `compiler/ir_deliver.vl`, the node's `compiler/ir_build.vl:irDeliver`; reader
  `compiler/ir_lower.vl:deliverWrite`; check `compiler/ir_verify.vl:deliverCheck`.
- **Intrinsics:** `compiler/check_intrinsics.vl:intrinsicOf` gives the builder each memory, atomic,
  vector and numeric intrinsic its opcode, alignment and operand and result prims, and
  `compiler/wasmEmit.vl:hostCallPlan` a host call its import and prims. `compiler/ir_build.vl`
  writes them on the node with the address plan: `primOperands` delivers each operand at its prim
  before the next runs. Readers `compiler/ir_lower.vl` and `compiler/ir_verify.vl`.
- **Module constants:** producer `compiler/emit_state.vl:synthConstRefIdx`; readers
  `compiler/ir_lower.vl:constBoxOp` and `compiler/ir_lower.vl:forLitHoistClose`; the initializer
  checks `compiler/const_init.vl:constBoxInitHeap` and `isOneConstIns`.

## Entry points

- `compiler/ir.vl:IrFn`: one unit's IR: variables with reps, nodes, recorded facts.
- `compiler/ir.vl:Rhs`: the closed set of value-producing ops.
- `compiler/ir_rep.vl:repAt`: the builder's one question about a node's rep, by type.
- `compiler/ir_rep.vl:placeRepAt`: the builder's one question about a destination's rep, by place
  (a record or variant field today).
- `compiler/ir_build.vl:irPrebuildFn`: build, pass and verify one function.
- `compiler/ir_build.vl:irBMiss`: the builder's named miss for a unit.
- `compiler/ir_lower.vl:irLowerClaim`: lower a kept unit to its code entry.
- `compiler/ir_lower.vl:rhs`: the op dispatch, a `match` over `Rhs` with no `_` arm.
- `compiler/unfold.vl:bodyUnfolds`: whether a declaration's body is copied across modules.
- `compiler/emit_state.vl:synthConstRefIdx`: the module constant of an initializer's bytes.

## How it is checked

- The form: `kind-ladder-incomplete` and `kind-ladder-split` in `compiler/lint.vl`, gated at `info` by
  `scripts/lint-self.sh` and pinned by `tests/vl/kind_ladder.test.vl`.
- Module constants: `tests/vl/shared_constants.test.vl` pins each fixture's output and its
  allocation sites (`tests/fixtures/shared-constants/`).
- The closure, as ratchets that may only fall (`scripts/arch-ratchets.vl`, gate row "arch
  ratchets"): the names `ir_build.vl` imports from the legacy emitter, the distinct IR decline
  templates, and the operand-staging helper references.

## Prevents by construction

A combination of op and rep that nobody enumerated compiling silently to the answer of a different
case, or surfacing as a capability refusal after `vl check` accepted the program, or a value's type
read back from its rep, which names whichever type laid out alike first. A block copy that writes
other elements than its loop, or skips a trap its loop would hit: the copy runs only when one
checked helper proves the loop's ranges and order, and otherwise the loop runs as written. A lowered
type test that answers by a tag two members share. A value box, unbox, niche read, number widening or
atom decode written two ways: one node carries them all, and its op names what is written. An importer's emit depending on a body no reading
of its interface hash covers. A trap reason mixed into the program's output: a pipe or a test would
capture it as output, and no host could tell the two apart. An identity-free value of constants
rebuilt at every evaluation.

## Status

Partial. Every unit goes through the IR; the builder is not yet a closed language, and the
lowering is exhaustive over ops only.

Two type tests are decided without the plan: the checker's content tests
(`compiler/check_operators.vl:isFitMint`), until the checker hands the test over whole, and the
open-mark test of an unwritten empty list, which is a separate question and stays. A test's own
operand passes a member stored apart from the tested type only where the relation, which the narrowed
read follows, passes it; a field, element or map value passes by content alone. An empty list under a
tag two list members share passes a test of either. A function value held at a declared function type
is tested at that type.

A list or map stored apart from the tested type answers no where the arm reads it (`IS_ARM`) and by
its contents where it does not, though the contents decide both ([N2.2](../../spec/narrowing.md#n2-2)):
until a read of the arm converts it, the test of one program may flip as its arm gains a read.

Conversions outside `RDeliver`: a list or record copied at another layout (`RCoerce`,
`RRecCopyPure`, and the `recCopy` box, copied from its node) until a copy is keyed by its two reps;
the cast tails (`RAsTail`, `RAsUnion`, `RHoleOptBox`), `RRecover`, and the arms of
`compiler/ir_build.vl:deliverAt`, until every delivery site asks one function; and
`RNumCast`, `RNumUnionBin`, `RSharedRead` and a union field's unbox
(`compiler/ir_lower.vl:fieldUnbox`), which convert at lowering, until the builder writes each as a
delivery. The cast reads its target and domain from its node. A field read asks the legacy box plan
(`compiler/emit_classify.vl:memReadBoxPlan`) whether its box needs a re-tag, and leaves the stored
tag where the wide field has a member the read's type lacks.

Whether a range loop's end is a constant has two producers: `compiler/check_range_var.vl:constRangeParts`
decides the full unroll, and `compiler/emit_plan_list.vl:rangeConstIs` the rolled loop's bound, step and wrap test. They differ
on a local `const` and on one naming another `const`, until the rolled loop reads the first. A
vector lane's immediate reads `rangeConstIs` too.

The checker's signature of a vector, atomic or truncation intrinsic
(`compiler/check_decl_scan.vl:simdRowTy`, `atomicRowTy`, `declareTruncSatIntrinsics`) is a second
producer of its prims, until it is built from `intrinsicOf`'s row.

The open defects are the known cases that name this mechanism:
`grep -rl "^// Mechanism: ir-closed$" tests/cases/known`.
