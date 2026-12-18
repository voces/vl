# The closed IR and its exhaustive lowering (`ir-closed`)

[Architecture](../README.md) › `ir-closed`

**Status:** partial

**Invariant.** The IR builder reads only types (through the instance reader) and registry rows,
never a legacy rep classifier, and lowering is an exhaustive match over op × rep kind with no
catch-all arm. Every streamed trap reason ends at `__trap_flush__`, never at `__print_str_flush__`. A
heap value with no identity a program can observe, built of constants, is one immutable module
global whose initializer is the bytes its evaluation would execute, and a body reads that global.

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
   (`compiler/ir_str_view.vl:irStrViewSplit`), loop-invariant motion and block-local value
   numbering (`compiler/ir_licm.vl:irLicm`), dead-code elimination (`compiler/ir_dce.vl:irDce`) and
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
   `compiler/ir_bce.vl:irBce` is the one proof site for bounds and runs at every rung, so plain
   builds get the same proofs.

   **Loop-invariant motion and value numbering.** Invariant: a node `irLicm` moves or merges is an
   `RPrimOp` whose effect class (`compiler/ir_effect.vl:irRhsEffect`, the one producer of what
   traps) is pure, and which reads no mutable state, so running it earlier, later or once instead
   of twice changes no value, no trap and no write. One producer decides it,
   `compiler/ir_licm.vl:irLicm`, which runs after the rewrites above and before `irDce`, `irBce`
   and the lowering's staging, and writes three things. A moved node's id leaves the loop's body
   array for the body array that holds the loop, just before it. A node that repeats an earlier
   one of the same block is recorded in `IrFn.irSame` as equal to that one's variable, and its own
   node stays. Every variable of a moved node is recorded in `IrFn.irHeld`, which the staging reads to
   keep it in a local and the lowering reads to keep that local from a later temp, since its one
   textual read may now run a loop trip after its definition.
   Both records are valid for the function `irLicm` ran on: the inliner copies only loop-free
   bodies (`compiler/ir_inline.vl:genNodeCost`), which hold no moved node, and drops `irSame`,
   which only withholds a proof. A node moves when its variable has
   one definition of any kind (`compiler/ir_defuse.vl:DuDefKind`), every use of it lies in the
   loop, and every operand is a constant, a variable with no definition inside the loop, or the
   variable of a node already moved. A node merges when an earlier node of the same block has the
   same op and operands (each operand read through `irSame`), that node's variable has one
   definition, and no operand is written between the two. No node or variable is created and a
   moved node keeps its id, so a table keyed by node id stays right. `irBce` reads an index through
   `irSame`, so a check on the repeat is held by the fact of the original and the access after it
   is proven; both checks stay in the body. It prevents a pure value recomputed on every trip of a
   loop that cannot change it, and a bounds check on an index already checked in the block. A loop
   that runs no trip pays the one moved operation. A value is not merged across blocks.

   Why: a pure operation whose operands the loop never writes gives the same value on every trip,
   so computing it per trip is cost with no effect. A division or remainder traps on a zero
   divisor, and a loop that runs no trip must not trap, so those stay.

   **Unfoldings.** Invariant: every IR node a caller holds from another module's body lies in an
   unfolding of that module, which the interface hash's reading 9 covers. One producer decides
   it, `compiler/unfold.vl:bodyUnfolds` (an exported function whose braced body is at most 96
   source tokens, read from tokens no pass rewrites); two readers agree on it, the inliner's
   `oneModule`, which also refuses a callee whose IR holds a copy of a body that does not unfold,
   and the hash (`compiler/iface_hash.vl`, which hashes the same token span). It prevents an
   importer's emit depending on a body no reading of its interface hash covers; the emit promise
   it gives an artifact cache is in `docs/internals/s5-per-module-artifacts.md` §6. A callee's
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
(`compiler/ir_lower.vl:constBoxOp`, for an `RToBox` whose payload is an immediate, a string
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
- **Module constants:** producer `compiler/emit_state.vl:synthConstRefIdx`; readers
  `compiler/ir_lower.vl:constBoxOp` and `compiler/wasmEmit.vl:forLitHoistClose`; the initializer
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

- The form: `kind-ladder-incomplete` and `kind-ladder-split` in `compiler/lint.vl`, ratcheted by
  `scripts/ladder-budget-baseline.json` and pinned by `tests/vl/kind_ladder.test.vl`.
- Module constants: `tests/vl/shared_constants.test.vl` pins each fixture's output and its
  allocation sites (`tests/fixtures/shared-constants/`).
- The closure, as ratchets that may only fall (`scripts/arch-ratchets.vl`, gate row "arch
  ratchets"): the names `ir_build.vl` imports from the legacy emitter, the distinct IR decline
  templates, and the operand-staging helper references.

## Prevents by construction

A combination of op and rep that nobody enumerated compiling silently to the answer of a
different case, or surfacing as a capability refusal after `vl check` accepted the program, or a
value's type read back from its rep, which names whichever type laid out alike first. A block
copy that writes other elements than its loop, or skips a trap its loop would hit: the copy runs
only when one checked helper proves the loop's ranges and order, and otherwise the loop runs as
written. An importer's emit depending on a body no reading of its interface hash covers. A trap
reason mixed into the program's output: a pipe or a test would capture it as output, and no host
could tell the two apart. An identity-free value of constants rebuilt at every evaluation.

## Status and gaps

Partial: every unit goes through the IR, but the builder is not yet a closed language and the
lowering is exhaustive over ops only.
- A box whose payload the builder does not hand over as an immediate (a constant local, a module
  `const`, a cast of a literal such as `9 as i64`, a string-literal union's member read as its
  string) is built at every evaluation; removed by folding a constant operand in the builder.
- The map probe's full-table trap carries a reason only in a program that already reserves the
  trap-reason import.
- Copy loops not matched yet, each left rolled: a bound re-read each test (`i < xs.length`),
  inclusive tests, a list read through a field, an element bound to a name, a body with
  `continue`, and loops that appear only after inlining; removed by deciding the loop shape after
  the optimise passes.
- The checked block copy is `RListCopy` with the sentinel `lcAt` -1, not an op of its own.
- Legacy: the builder imports rep classifiers and planners from `wasmEmit.vl` and `emit_*.vl`;
  removed by the TOTAL ratchets.
- Legacy: the builder types a value by `compiler/emit_rep.vl:repTyOf`, the type that first minted
  its hash-consed rep node, which is any type of that layout, or none where an untyped mint came
  first (`compiler/emit_rep.vl:repAtomNode`, a literal-set field or nullable literal set's atom in
  `compiler/emit_rep.vl:rtOfUnion`); removed by typing every value from its operand, its node's
  instance type or its destination's declared type, after which no IR reader calls `repTyOf`.
- Legacy: a field store whose place answers `PLACE_REP_UNDECIDED` (its value can hold a function
  the FNREP decision does not serve yet) takes its value arm from
  `compiler/wasmEmit.vl:fieldStoreValueArmOf`; removed by FNREP R4.
- Legacy: an object-literal field whose place answers `PLACE_REP_UNDECIDED` takes its arm from
  `compiler/wasmEmit.vl:structFieldArmOf` or `compiler/wasmEmit.vl:variantFieldArmOf` (the null owner,
  the holder pick); removed by FNREP R4. A decided field the literal gives, struct or variant, is
  delivered at `placeRepAt`'s rep.
- Legacy: a decided object-literal struct field still asks
  `compiler/emit_value_sites.vl:nulNicheRecoverOwed` of its row's store kind; a variant field asks
  nothing, its delivery recovering a narrowed nullable record; removed by the TOTAL ratchets.
- Legacy: an object-literal struct field the literal omits, where its place answers
  `PLACE_REP_UNDECIDED`, takes its null from `compiler/wasmEmit.vl:emitOmittedFieldNull` by row
  (`RFieldNull`), and an undecided variant field takes `compiler/ir_build.vl:nullOwnOfRep` or its
  check-minted `null` as written; removed by FNREP R4. A decided omitted field, struct or variant,
  holds its rep's null from `compiler/ir_build.vl:placeNullOwn`, the one rep-to-null table
  `nullOwnRepFits` and `deliver` read.
- Legacy: the row an object literal is built at and the order its initialisers run in are picked
  by legacy predicates over its spelling (`compiler/wasmEmit.vl:objLitLayoutRowOf`,
  `compiler/wasmEmit.vl:objLitStashRowOf`, `compiler/wasmEmit.vl:objLitDropStashRowAt`,
  `compiler/wasmEmit.vl:objLitStashes`, `compiler/wasmEmit.vl:objLitVariantLayoutOf`,
  `compiler/wasmEmit.vl:objLitVariantStashAt`, `compiler/wasmEmit.vl:objLitVariantDropStashAt`,
  `compiler/wasmEmit.vl:objLitVariantOmitAt`) ahead of `compiler/ir_build.vl:objLitAt`'s step for a
  literal that omits fields (its row from `compiler/ir_build.vl:objLitOmitRow`; its order from
  `compiler/ir_build.vl:omittedLast`: source order, a dropped initialiser in place, then each
  omitted null), and the lowering re-derives a row where none was built
  (`compiler/ir_lower.vl:lwRowRecord`); removed by one built-row-and-order producer that `objLit`,
  `objLitAt` and the lowering read.
- Legacy: the builder's map iteration reads a map's shape through the AST-keyed
  `compiler/emit_classify.vl:mapShapeOfExpr` (`compiler/ir_build.vl:mapIterRhs`), not the
  type-keyed `compiler/emit_plan_map.vl:mapShapeAt`; removed by TOTAL step 2.
- Legacy: per-rep cases in the lowering are `is` tests and calls into legacy writers (work list
  derived in `docs/internals/ir-legacy-tails.md`); removed by the TOTAL ratchets.
- Both the builder and the lowering keep a decline channel (`compiler/ir_lower.vl:irLMiss`), so an
  unhandled combination is a refusal rather than an unrepresentable state.
- Many ops carry an AST index the lowering re-reads instead of operands alone.
- The IR is not strict ANF: the lowering reads [`stackify`](../proposals/stackify.md)'s marks,
  but the builder still stages leads per construct.
- Legacy: the inliner proves its own stack order (`compiler/ir_inline.vl:heldAcross`, argument
  spills last first); removed by stackify.
- Legacy: the function index a copied node lowers under has three maps (`irInlTemp` by temp,
  `irInlEff` by effect, `irInlStmt` by node) with a fallback between them; removed by folding the
  first two into `irInlStmt`, read by node everywhere.
- The inliner admits right-hand-side kinds by list (the leaf's, a copy, a field read at a row),
  not every kind. An open function's record parameter, which may hold a hole instance stored at a
  wider row, takes its row from the frame's reads (`rowlessReadTyOfVar`), not a note, so a callee
  that reads one stays a call, even beside a concrete record parameter; removed by a per-instance
  parameter row both read.
- The stack-order rule refuses a copy at a mid-expression call site with staged operands, so a
  forwarder such as std:buffer's `"[]"` stays a call there and only its own callee is copied into
  it; removed by stackify.
- Legacy: under `--low-memory-unused` the leaf rule copies accessors across modules whatever
  `bodyUnfolds` answers (PL-061), a second producer of cross-module copies the hash does not
  cover; removed by routing it through `oneModule`.

## Detail

Planned level-2 topics (pages arrive when the matching docs/internals pages move here):
- ir-language: from `docs/internals/ir-design-2026-11.md`
- lowering: from `docs/internals/ir-design-2026-11.md` and `docs/internals/codegen-architecture.md`
- optimisation-passes: from `docs/internals/ir-design-2026-11.md`
- legacy-tails: from `docs/internals/ir-legacy-tails.md` and `docs/internals/ir-i8-cutover-2026-11.md`
