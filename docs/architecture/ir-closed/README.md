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
   inlined. A walk over a module `const` list of 1 to 16 `i32` constants, with no index name, is
   unrolled the same way (`compiler/const_walk.vl:forInConstList`) within a 160-node budget, since
   such walks sit in ordinary code. Each trip's value is the literal's because nothing writes the
   list (`compiler/check_write_scan.vl:cwBindingOnlyReadInCalls`): each use is a walk, an index
   read, a `length`, or an argument whose parameter is used only so. An argument is followed into
   the declared function its call names, through every arena call that holds it; a call that picks
   its function at run time, one in a generic body, or one that names no declared function keeps the
   walk rolled. So does another unroll's copy around it, which keeps the two budgets from
   multiplying. Loops stay top-tested (`block { loop { br_if exit; body; br loop } }`): the
   bottom-tested form makes the back-edge conditional, which costs Cranelift a register shuffle and
   a spill per edge (up to 2.4x slower under wasmtime) and is neutral on V8, so emitting it would
   move that penalty into the default build. A constant range bound is written as an immediate in
   the test.
2. **Optimise**, IR to IR, in a fixed order: inlining of callees whose body holds at most a fixed
   statement budget, from the caller's module or as another module's unfolding (below)
   (`compiler/ir_inline.vl:irInlineCalls`), address folding into memory offsets
   (`compiler/ir_inline.vl:irMemFoldAdds`), scalar replacement of local records
   (`compiler/ir_rec_sroa.vl:irRecSroa`), scalar replacement of string views
   (`compiler/ir_str_view.vl:irStrViewSplit`), one division for a quotient and a remainder of the
   same variables later in its block (`compiler/ir_divrem.vl:irDivRem`), dead-code elimination
   (`compiler/ir_dce.vl:irDce`) and bounds-check elimination (`compiler/ir_bce.vl:irBce`). The
   deletable and movable classes come from the per-op effect class ([`effects`](../effects.md)).

   The inliner's budget is a statement count, 16, because a copy is lowered by the same exhaustive
   lowering as the callee, so its cost is its statements; 16 takes the small kernels the pass exists
   for, and a larger budget buys bigger copies at more compile cost. A copied right side is one
   whose lowering reads only its operands and its own fields: a primitive op, a numeric intrinsic, a
   widening, a cast with no miss value, a memory access, a copy, a field read at a noted row, or a
   record literal of numbers. A callee that builds a record of numbers may hold 26, a cross
   product's 23 among them, because its copy is mostly field reads that splitting the record
   deletes; where the result escapes, the copy is only larger. A copy may stand while an earlier
   value waits for its reader only where the callee is lets, sets of its own locals and a last
   `return`: each let is written where it is read, a set first writes every value held before it,
   and a value the lowering cannot take in that order waits in a local (`stackify.md`), so neither a
   trap nor an effect moves past another. Wasm adds a memarg offset without wrapping, so folding an
   address's constant `C` into the offset changes only accesses whose effective address is below `C`
   plus the offset; under `--low-memory-unused=<N>` the fold is taken only when that sum is below
   `N`, which makes the two forms the same program. The fold is done before binaryen so that `(p +
   C) as% i32` and the explicit-offset spelling build identically, and so a promise larger than
   binaryen's fixed 1 KiB can be used.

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
   unfolding of that module. One producer decides it, `compiler/unfold.vl:bodyUnfolds` (an
   exported function whose braced body is at most 96 source tokens, read from tokens no pass
   rewrites); its reader is the inliner's `oneModule`, which also refuses a callee whose IR holds
   a copy of a body that does not unfold. It prevents an importer's emit depending on a body
   outside the module's emit interface. A callee's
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
`compiler/check_relate_core.vl:tyTestMemberFit` answers each member, a record by its fields and a
field, element or map value by the values it can hold (`tyTestPartFit` there): an `f32` widens into
`f64 | i64` and is still no value of it. `is`, `match`, the member a test names and the failing
side's remainder ask that relation (`tyTestIsMember`), so a member it covers only partly stays.
`compiler/tyquery.vl:numLitByValueAmong` names the member a number literal is read at. A class whose
members are all covered passes on its tag alone. A class with a member that is not covered is tested
by content, against the union of its members' fields, elements or values: `{kind: "a"}` and
`{kind: "b"}` share a tag, so `kind` decides.

The plan also takes where the value stands. In an operand (`IS_ROOT`) the relation decides, and a
literal under its base is compared by value only where the two are stored alike. In a field,
element or value (`IS_PART`) it is compared by value whatever stores it. In the checker's own test
of the one arm it then reads (`IS_ARM`, a node marked `IS_FIT_ARM`) a value stored apart from that
arm never passes.

A passed test hands its value to a reader. Where the arm reads it at a type
(`compiler/check_type_test.vl:typeArmReads`) that a passing member is stored apart from, at any
depth, the test is refused by name (`compiler/ir_eq.vl:isWhyNot`). The arm counts as reading it
where the function, or the module's top level, names the value anywhere but bare as a type test's operand
or in the `else` the test alone decides. A read that keeps the operand's type converts a field out
of a box and reads a nested record a field at a time, so neither is apart. A list or
map field below the operand is still refused where it is stored apart from the pattern's. A cast is the same test
followed by the member's payload (`compiler/ir_lower.vl:isDeliver`), and on a miss by `null`, the
returned miss or the trap. It is refused likewise (`isCastWhy`) where a passing member is stored
apart from its result, or, in a union, from the member it belongs to there.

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
- **Lists nothing writes:** producer `compiler/check_write_scan.vl:cwBindingOnlyReadInCalls`; reader
  `compiler/ir_build.vl:forInStmtAt`.
- **Type tests:** producers `compiler/check_relate_core.vl:tyTestMemberFit` (the relation, a part's
  by `tyTestPartFit`), `compiler/check_type_test.vl:typeTest` (types) and
  `compiler/ir_eq.vl:isPlan` (tags and reads); readers the `is` and `as` arms of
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
  `compiler/ir_lower.vl:constBoxOp` and `compiler/ir_lower.vl:forIterConst`; the initializer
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
  ratchets"): the names `ir_build.vl` and `ir_deliver.vl` import from the legacy emitter,
  the distinct IR decline templates, and the operand-staging helper references.

## Prevents by construction

A combination of op and rep that nobody enumerated compiling silently to the answer of a different
case, or surfacing as a capability refusal after `vl check` accepted the program, or a value's type
read back from its rep, which names whichever type laid out alike first. A block copy that writes
other elements than its loop, or skips a trap its loop would hit: the copy runs only when one
checked helper proves the loop's ranges and order, and otherwise the loop runs as written. A lowered
type test that answers by a tag two members share. A value box, unbox, niche read, number widening or
atom decode, or a copy or view of a list or record between two reps, written two ways: one node
carries them all, and its op names what is written; Status lists the copies not yet on it. An atom id
read as a string, or a string as an id, because a reader judged the storage by its narrowed type. An
importer's emit depending on a body outside its module's emit interface. A trap reason mixed into
the program's output: a pipe or a test would capture it as output, and no host could tell the two
apart. An identity-free value of constants rebuilt at every evaluation. A walk over a constant list that reads a value the list no longer
holds: it is unrolled only when every use only reads, through every function a call may run.

## Status

Partial. Every unit goes through the IR; the builder is not yet a closed language, and the
lowering is exhaustive over ops only.

Three type tests are decided without the plan. The builder's ladder of rungs and its decided answers
(`compiler/ir_build.vl:isRung`, `compiler/emit_plan_union.vl:isDecidedPlanOf`, `numLitDeclNever`)
go when the builder dispatches on the plan; until then a union test it settles by a tag may pass a
value whose content does not fit, or miss one whose content does. A test's own operand passes a
member stored apart from the tested type only where the relation, which the narrowed read follows,
passes it; a field, element or map value passes by content alone. A list or map that holds some
numbers only a conversion takes to the tested type, beside values it takes as they are, is covered
whole, and one of several lists that fit in part is told by its tag, until every such test reads the
elements. The checker's content tests
(`compiler/check_operators.vl:isFitMint`) go when the checker hands the test over whole. The
open-mark test of an unwritten empty list is a separate question and stays. An empty list under a tag
two list members share passes a test of either.

A list, a record or a box of them delivered at another layout is one op, `DConv`, for its two reps:
`compiler/ir_eq.vl:convTakes` says which pairs it converts, for the builder and the verifier both, and
`compiler/ir_helper.vl:irConvFnCode` writes one helper per pair, a fresh copy or a view of a list. A
record read at a declared prefix of its fields is shared (`ir_eq.vl:convRecFits`), and a list join
(`RListJoin`) copies such a source without converting it (`convSpine`). Decided elsewhere:

- A value passed as it stands is a retag, licensed by `compiler/ir_eq.vl:convAlike` or by a noted row
  of `compiler/ir_build.vl:convertRetag`. The noted rows go when a hole's rep is settled before the IR.
- A record that carries an id for a function value, or a list of them, is copied in the unit's own
  body (`recFieldsConvert`, `recFreshConvertAt`), because the set an id names is in the type and not
  in the rep. These go when a function value has one storage (`docs/architecture/fnrep/`).
- A list, bare or in a box, lands in the member of a box the checker's types name
  (`ir_build.vl:listMoves`, the op's `dcList`), a list's records in the variant they name (`dcArm`).
  Elsewhere `ir_eq.vl:convArm` picks by rep, which names no literal type or field order, so it refuses
  a wider record, and a list or record two members would hold, but for one a box tags already.
- A record converted where the checker noted no copy (a value a generic's body stores) is refused when
  a field changes storage, not only number width, and a spread source when any record is made
  (`ir_eq.vl:convSplits`), unless nothing else holds it, until the checker decides each instance's copies.
- The checker records one conversion per list node, shared by every instance of a generic. An instance
  converts to the rep the value is delivered at (`compiler/ir_build.vl:listIntoRep`), but copies or
  views per node (`compiler/ir_deliver.vl:listCopyOp`), until the record is made per instance.
- A value `if` takes its row from the legacy join plan (`compiler/emit_plan_if_join.vl:ifRefJoinOf`),
  and from its rep only where the two differ, until the join opens at its rep alone.

Conversions outside `RDeliver`: the cast tails (`RAsUnion`, `RHoleOptBox`), `RRecover`, and the arms of
`ir_build.vl:deliverAt`, until every delivery site asks one function; and `RNumCast`, `RNumUnionBin`,
`RSharedRead` and `ir_lower.vl:fieldUnbox`, which convert at lowering, until the builder writes each as a
delivery. The cast reads its target and domain from its node. A field read asks the legacy box plan
(`compiler/emit_classify.vl:memReadBoxPlan`) whether its box needs a re-tag.

A ref list's stored row is not in its rep: `compiler/ir_build.vl:listRowAt` reads it from the receiver
expression, and each list op and its variable (`irListRow`) carries it, until a list rep names its
row. A local laid out at another row than its rep is refused where it is indexed
(`ir_build_ref.vl`) or converted (`ir_build.vl:listLocalStray`). Lowering, which first knows the
fitted empty lists, asks whether a push writes into a stand-in (`wasmEmit.vl:listPushLost`).

A list element or map entry held at an atom is read as its id, and each consumer decodes it
(`compiler/emit_classify.vl:idxReadIsLitAtom` names the storage); a local and a captured name yield
the id only under `cell` (`compiler/ir_build.vl:capturedAtom`). Refused by name until they follow it:
a `K | null` capture or map entry tested equal to one member, and a capture of a loop variable or of
a `const` bound under such a test.

A read of an un-annotated map above its first write keeps the type `null`. The builder reads it at the
type of the destination it is delivered to directly, and refuses it by name elsewhere: a bare
statement, an un-annotated binding, an `if` joined before its delivery, a record stored into another
map, and a string or list read into a wider union, until the solve types the read from the map's
values.

Whether a range loop's end is a constant has two producers: `compiler/check_range_var.vl:constRangeParts`
decides the full unroll, and `compiler/emit_plan_list.vl:rangeConstIs` the rolled loop's bound, step and wrap test. They differ
on a local `const` and on one naming another `const`, until the rolled loop reads the first. A
vector lane's immediate and a constant list's elements (`compiler/const_walk.vl:constListVals`) read
`rangeConstIs` too. That module's shape and size tests (`globalLetOfRead`, `stmtAssignsName`,
`unrollCost`) are the legacy emitters', until the builder owns them.

A constant list's unroll reads the bodies the list is handed to in any module, so it is the one
emit that depends on another module's body, until the emit interface records which parameters are
only read.

The checker's signature of a vector, atomic or truncation intrinsic
(`compiler/check_decl_scan.vl:simdRowTy`, `atomicRowTy`, `declareTruncSatIntrinsics`) is a second
producer of its prims, until it is built from `intrinsicOf`'s row.

The open defects are the known cases that name this mechanism:
`grep -rl "^// Mechanism: ir-closed$" tests/cases/known`.
