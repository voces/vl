# VL soundness architecture review, 2026-11-30

Read and measured at master `9ccbda8f3`. It answers the coordinator's brief of 2026-11-30: which
few structural causes produce most of the recent defects, what design removes each, and in what
order eight lanes should build those designs. It follows the reviews of
[2026-11-14](engineering-review-2026-11.md) and [2026-11-29](compiler-review-2026-11-29.md) and
does not repeat their performance findings.

Each claim is **[ran]** (measured here), **[read]** (read in the source, a row or a doc; the row
and PR readings were done by four survey agents and spot-checked) or **[inferred]**. Nothing in
the tree was changed and no gate was run. Method and limits are in §8.

---

## 0. Verdict

**The defect rate is not caused by 111 bugs. It is caused by five facts that have more than one
producer.** Of the 111 rows `D17930`–`D18042`, 89 (80%) are the same two questions asked of the
compiler in a place that could not answer them: *how is this function value stored?* (71 rows)
and *what is this node's type in this instance?* (18 rows). The remaining compiler rows are an
ordering discipline kept by hand at each IR site (5), union layout (4) and optimizer gaps (4).

| # | structural cause | rows in window | closed by construction by |
|---|---|--:|---|
| C1 | A function value's storage (direct, set id, closure) is a flow fact held beside the type, decided by the check, re-decided after the elaboration, and re-derived by mono and the IR builder | 71 | nothing planned. L2 S3.4d closes about a third (the late decision); §4.1 is the design for the rest |
| C2 | A node's type at an instance has three producers (the template's column, the elaboration's re-check, mono's clone re-check), and each reader picks one | 18, and it is the second ingredient of 29 of C1's | L2 S4/S5 for the checker half; the emit half needs §4.2 |
| C3 | "Built at" is a stamp beside the type, so a delivery's conversion is derived per position from two facts that can disagree | inside C1 (18 rows) | the converter ruling, partly; §4.3 |
| C4 | IR temps may live on the wasm stack, so evaluation order is proved per site | 5 (plus D18044–D18047, not on master) | nothing planned; §4.4 |
| C5 | The IR builder is not a closed language: it asks about 790 legacy classifiers and has 1,003 distinct ways to answer "cannot yet lower" | the surface every row above reaches | review item 6 does not; §4.5 |

**The process amplifies it.** In the window, 59% of the small defect fixes read were reader-local
(a guard, a case or a fallback at one reader), 47% of compiler fix commits filed at least one new
row, and open rows rose from 207 to 221 while 135 were closed **[read, PR survey, §2.3]**. The
compiler grew by 10,951 lines net in 37 hours **[ran]**.

**What to do, in one paragraph.** Stop adding arms to `check_fn_tag.vl` and `emit_elab.vl`. Finish
review item 6 (whole-program IR) because the fix for C1 needs it. Then decide function-value
storage once, over the whole-program IR, by equivalence class (§4.1), which makes the check's tag
decision, the late decision, the elaboration's mint facts and the id-to-closure conversions
unnecessary. In parallel, make an instance a substitution over a template checked once (§4.2,
L2's S4/S5 plus the IR building from the template), make the IR strict ANF with one stackify pass
(§4.4), and land union unboxing as designed. §5 is the eight-lane order; §6 says which open rows
to park.

---

## 1. Mechanism taxonomy

### 1.1 Population and method

- **Population:** every row file `D17930.md`–`D18042.md` on master: 111 rows **[ran]**. `D18044`–
  `D18047`, which the brief names, are not on master and are not counted.
- **Method:** each row was read in full and classified by its Mechanism and Ablation sections,
  not by its message. Each row has one **primary** family. Secondary ingredients are named in
  §1.3.
- **Check:** `check-filed-witnesses --strict` over both inventories on a seed self-compiled from
  this commit: 6,109 graded, 6,109 as filed, 0 moved, provenance match **[ran]**. `D18039`'s
  witness refuses and its two-field twin prints `2` `4` **[ran]**.

### 1.2 Families

| family | rows | count |
|---|---|--:|
| **F1a. Function storage decided late, provisionally, or by arrival order** (the check's `fnTagDecide`, the late `fnTagRedecide`, elaboration rounds and drain order) | D17934, D17935, D17945, D17946, D17948, D17956–D17963, D17965, D17966, D17975, D17981, D17982, D17984, D18018, D18021, D18029, D18031, D18033 | 24 |
| **F1b. Storage disagrees across a delivery** (a record, map or list of set ids meets a place holding closures; one PR per delivery position or per holder) | D17937, D17938, D17976, D17978, D17980, D17987, D17989–D17993, D17996, D18004–D18006, D18026, D18039, D18042 | 18 |
| **F1c. A function-holding place has no closed type at the reader** (a hole parameter, captured cell, list element or handed-back generic, typed `_` in the template, asked by mono, the tag decision or the IR) | D17933, D17939–D17941, D17952, D17953, D17964, D17969, D17970, D17974, D17983, D17985, D17997–D18000, D18007–D18009, D18011, D18012, D18016, D18017, D18025, D18030, D18034–D18036, D18041 | 29 |
| **F2. Template versus instance, non-function** (a per-node checker column read where the instance decides; an instance key that cannot tell two instances apart; the empty-list `is` group) | D17931, D17951, D17968, D17971–D17973, D18001–D18003, D18010, D18013, D18015, D18019, D18020, D18022, D18028, D18037, D18040 | 18 |
| **F4. Evaluation order kept per site** (operand staging in the IR builder and lowering) | D17943, D17944, D17947, D17979, D17988 | 5 |
| **F5. Union layout and heap identity** | D17954, D17955, D17977, D17994 | 4 |
| **F6. Optimizer gaps and prices** | D17930, D17936, D17949, D17967 | 4 |
| **F7. Tooling** (host, oracle, counters) | D17950, D17995, D18014, D18024, D18027, D18032, D18038 | 7 |
| **F8. Other checker semantics** | D17942, D17986 | 2 |
| | | **111** |

F1 is 71 rows, 64% of the window and 68% of its compiler rows. F1 and F2 together are 89.

### 1.3 The coordinator's seven shapes, checked

The shapes in the brief are real, but they are **symptoms of the families above, not families**.
Each appears as a tag on rows of several families **[read]**:

| shape in the brief | verified? | what it is a symptom of |
|---|---|---|
| Count splits (D18004, D18039, D17989) | yes, 23 rows carry one (one field or two, one call or two, one signature or two, one nesting level or two) | C1. No field-count test exists in the compiler (D18039's row). One member makes a set a singleton, so the decision takes a different branch. The count selects the storage, and the storage is what differs |
| Template versus instance (D18036, D18016, D18028(1)) | yes, 34 rows | C2 |
| Two facts that disagree | yes, 41 rows, the most common tag | C1 and C3: the set's id versus the built closure; the noted row versus the storage row |
| Per-kind branches re-deriving one fact | yes, 36 rows | C1 (holder walks, mint branches), C4 (per statement class), C2 (per-reader fallbacks) |
| Late or provisional decisions | yes, 30 rows | C1 (F1a) and the hole default settling before pins (F2) |
| Per-function IR in claim order | true of the tree; **no row in the window has it as its mechanism** | It blocks the fix for C1, which is why it matters |
| Layout by heap prefix (D18028(2)) | yes, 4 rows | F5; the adopted union-unboxing design covers it |

### 1.4 Outcomes

Of the 111: 26 are open defects (16 emit rejects, 5 check rejects, 2 wrong values, 1 runtime
trap, 2 other), 31 are pins (`runs today and must keep running`), and the rest are closed
**[read]**. The three open clause-1 rows are **D18020** (wrong value), **D18028** (wrong value)
and **D18037** (runtime trap), all in F2. The inventory has 180 open rows in all **[ran,
`inventory/ls.vl --status open`]**.

---

## 2. The structural causes, located

### 2.1 C1. Function-value storage has four deciders and is not in the type

**The fact.** A function value is stored one of three ways: called directly, as a small integer
naming a member of a closed set, or as a closure. `ARCHITECTURE.md` §3.4 states the contract "a
value's rep is a function of its checked type and of nothing else" and then lists the exception:
"a function-value-set row has no element type, so it is keyed by its set". That exception is 64%
of the window.

**Who decides it today [read, ran]:**

1. `fnTagDecide` (`check_fn_tag.vl`, 8,065 lines, 324 functions, 139 named `fnTag*`), at check.
   It is the most-edited function in the window: 8 fix commits.
2. `fnTagRedecide` (`check_fn_tag.vl:793`), after the elaboration. `elabPrepare`
   (`emit_sections.vl:4948`) runs the elaboration, asks `elabMintFacts`, re-decides, and repeats
   **up to 16 rounds** (`ELAB_TAG_ROUNDS`). Its return value encodes four internal-error states
   (10, 20, 40, and "did not settle").
3. The elaboration's own producers: 17 `elabMint*` functions and 14 `mint*Note` functions.
   `emit_elab.vl` (26,741 lines, 1,145 functions) was touched by 58 of the window's 187 compiler
   commits.
4. Readers that re-derive it: mono's callback baking and cell typing (`monoDeclIsAssigned`,
   `monoCellValueTakeAt`, `monoCellAliasListFail`), the eta adapters (122 `fva*` functions), and
   the IR builder's record conversions (`recFreshConvert`, `recFreshConvertAt`, 9 call sites).

**Why it produces rows.** The decision is a flow analysis: which functions reach which places.
It runs over the AST, before instances exist, so it cannot see an instance's calls. The late
decision exists to repair that. Every place that can hold a function (parameter, binding,
captured cell, record field, list element, map value, result) must be enumerated by every walk,
and the walks do not share the enumeration: D18042 names three (`elabMakerSlotSigs`,
`elabSlotRecordNote`, `elabResScanSlots`), and the PR survey found "a tagged set's `F | null` is
its nullable id" installed reader by reader over seven PRs (#10819–#10862), and "a fresh record
of ids converts" one delivery position per PR over seven more (#10976–#11052) **[read]**.

**What the plans close.**
- **L2 S3.4d** (the check's arrow facts reach every set, then `fnTagRedecide` is deleted) closes
  F1a's late decision: partly. It removes decider 2. It keeps storage as a side fact per
  (key, parameter) beside the type, so deciders 1, 3 and 4 remain, and F1b and F1c with them.
- **The four layers.** DECISIONS.md on master has no section titled "Delivery after I8: four
  layers" **[ran, grep]**. The four rulings it refers to are "One structural converter,
  `irConvert`", "A value's IR rep follows its storage", "A generic call's instance follows the
  rep its argument is built at" and "A fresh binding is built at the one destination type its
  uses name". They close F1b **partly**: there is one converter, but 31 call sites pass it reps
  that come from two different facts, and the window's seven position-by-position PRs landed
  after the ruling.
- **Review item 6** closes none of it, and is the precondition for the design that does (§4.1).

### 2.2 C2. Three producers of a node's type at an instance

**Who produces it [read, ran]:**

1. The template's check: `nodeTyIx`, one column per node. Per-node companions such as
   `isVarTyIxOf` (81 call sites in 16 files) are the same kind of column.
2. The elaboration: `emit_elab.vl` re-checks each instance and answers `elabNodeTyAt`
   (`emit_elab.vl:20407`).
3. Mono: `emit_mono.vl` (28,609 lines) clones the AST per instance and re-checks the clone under
   `monoRecheckDepth` (48 references) and `RB_MONO`. The pass table then re-runs five collect
   passes (`#2` rows) over what mono minted.

The emitter reads the per-node column 1,085 times and an `elab*TyAt` reader 125 times **[ran]**.
`nodeTyInstEnter` (`check_node_tys.vl:120`) switches the column to a frame, so which producer a
reader gets depends on a global set by its caller.

**Why it produces rows.** A reader that asks the template gets `_` or the wrong arm (D18016,
D18036, D17951). A reader that asks "every instance" over-approximates (D17939, D17953). The fix
each time is one more fallback at that reader, and each such close filed the next reader's row
(D17951→D17968, D17953→D17983, D18016→D18036, D18013→D18022→D18037). The empty-list `is` group
(9 rows) adds an instance key that cannot tell a defaulted type parameter from a bound one
(D18003, D18037).

**What the plans close.** L2 as designed says "the body is checked once, generically", which is
the right fact. Its own §10 caveat says the per-instance records still come from mono's re-check
"until L1 builds from the template (phase B)", and phase B is not scheduled. L2 S4 closes the
hole half of F2 **partly** (4 of its 8 acceptance rows are still open); nothing planned closes
the emit half. Meanwhile the thing L2 retires is growing: `hole*` judges are 168 in
`check_relate_core.vl` and 327 across `check_*.vl` (145 and 293 at design), and `inferQuiet` has
272 reads (214 at design) **[ran]**.

### 2.3 C3 and the process: a stamp beside the type, and fixes that follow the stamp

`nodeRepTyIxOf` (`check_core_state.vl:1362`) is "the destination type recorded at an adoption
site, else the naive type". It and the `repStamp*` family have 163 call sites in 20 files
**[ran]**. The IR adds its own: `irVarRow`, `rowlessRecordRep`, a noted row and a storage row
(D17990). So a value has a type, a built type and a storage row, each from a different writer.

The process finding, from the PR survey **[read]**:

| reading | value |
|---|--:|
| commits in the window (2026-11-28 13:00Z on) | 301 |
| defect-fix commits touching `compiler/` | 123 |
| small fixes judged from their hunks (n = 80, biased to diffs under 60 lines) | 47 reader-local (59%), 19 at the deciding function (24%), 7 deletions, 4 refusals, 3 new parallel paths |
| compiler fix commits that file at least one new row | 58 of 123 (47%) |
| rows filed / closed in the window | 189 / 135 |
| open defect rows, start → end | 207 → 221 |
| `compiler/` lines, added / removed | 14,183 / 3,232 **[ran]** |

The fixes at the deciding function filed few follow-on rows; the reader-local ones filed several
each. The inventory's unit (one row, one witness, one close) is the wrong unit for C1 and C2: it
pays for the arm and does not charge for the sibling.

### 2.4 C4. The IR is ANF except where it is not

`ir-design` and the 2026-11-29 review call the IR "ANF operands". In the tree a temp may be left
on the wasm value stack, and each construct that takes operands must prove the order holds:
`irBStageLeads` (27 references), `irBStageOperands` (17), `ifBelowLead*` (30), `stageLeadBelow`
(8) in `ir_build.vl`; `takeThenSpill` and seven "out of order" misses in `ir_lower.vl` **[ran]**.
`ifBelowLead`'s comment states the cause: "Legacy writes such an `if` in place, which the IR's
statement-level `if` cannot reorder." Each of the five F4 rows is one construct's staging rule
(`floatRem`, `numUnionBin`, a map read's default, `pushRhs` twice). Nothing planned removes the
per-site proof.

### 2.5 C5. The IR builder is a second emitter, not a closed language

- `ir_build.vl` (23,558 lines) imports about 480 names from `emit_*.vl` and 310 from
  `wasmEmit.vl` **[ran, import count]**; the lowering calls 309 legacy writers
  (`ir-legacy-tails.md`) **[read]**.
- 97 of about 128 `Rhs` kinds carry an AST index the lowering re-reads (2026-11-29 review)
  **[read]**.
- `emit-refusal-sites.vl`: 632 `irBMiss` sites, 166 `missRhs`, 199 through a wrapper, **1,003
  distinct refusal templates** **[ran]**.

The engineering review's L1 asked for "the emitter becomes a total function from (IR op × rep) to
instructions". I8 delivered the IR's position in the pipeline but not that property: the builder
still asks legacy classifiers what a node is, and has a miss for each answer it has no case for.
A program the checker accepts reaches a miss whenever C1, C2 or C3 hands the builder a
combination no one enumerated. C5 is why those causes surface as emit rejects, not why they exist.

---

## 3. How other compilers avoid each cause

| cause | what a mature compiler does | the property VL lacks |
|---|---|---|
| C1 | **MLton** monomorphizes first, then closure-converts the whole program in one pass driven by a control-flow analysis; each lambda's representation is chosen once and coercions are inserted where flows meet. **Roc** puts the lambda set in the function type, so representation is a function of the type and unification keeps every connected place equal | one decider, after instances exist, over one program representation |
| C2 | **rustc** type-checks a generic body once; MIR stays generic and an instance is `(DefId, substs)`, substituted at codegen. No instance is re-checked. **Swift** specializes SIL by substitution the same way | an instance's types are `subst(template)`, never a second inference |
| C3 | **rustc** records each implicit conversion as an *adjustment* during type checking; THIR construction makes every one an explicit node. **GHC** elaborates to Core with explicit coercions; **OCaml**'s typedtree does the same before Lambda. No later phase asks "what was this built as" | the checker's output is explicit; conversions are data, not re-derivation |
| C4 | **LLVM's WebAssembly backend** emits everything through virtual registers and runs one pass (`RegStackify`) that moves a single-use definition onto the value stack when nothing between it and its use can interfere. **Binaryen** has Flatten and its inverse. Order is proved in one place | staging is an optimization over a form in which order is already explicit |
| C5 | **Cranelift**, **Go SSA**: a verifier defines the IR's legal forms, and lowering is exhaustive over opcode × type. A missing case is a build failure of the compiler, not a diagnostic to the user | a closed IR whose every well-formed program lowers |

One further lesson is from **Crystal**, which the 2026-11-29 review names as VL's closest
analogue: whole-program inference with no stable function interface makes every local fact
depend on every caller. L2 is VL's answer and is the right one; §5 keeps it on the critical path.

---

## 4. Designs for what nothing planned closes

Each sketch is at the level of L2's §2: the one fact, who decides it, when, and who reads it.

### 4.1 FNREP: function-value representation decided once, over whole-program IR

- **The one fact.** `fnRep(class)`: for each equivalence class of function-holding places, one
  of `Direct(f)`, `Tag(members)`, `Closure(sig)`, or `Bundle(sig…)` for a class used at several
  signatures (today's bundle record, DECISIONS "A maker's returned hole lambda held at two
  signatures…").
- **Who decides.** One pass, `ir_fnrep`, after every function's IR is built (review item 6) and
  before any is lowered.
- **How.** The builder gives every function value one abstract rep, `RFn(sig)`, and decides
  nothing. The pass unifies places connected by a move: an argument with its parameter, a result
  with its call, a store with its field, element or map-value row, a capture with its cell. Each
  resulting class collects the function references that flow into it. The class's rep is a pure
  function of that set: one member with no captures is `Direct`; a closed set is `Tag`; a class
  that reaches an extern or is ruled open is `Closure`.
- **Who reads.** Lowering, and the type section: a struct row's function field is laid out at
  its class's rep, so layouts are final after this pass.
- **Why it closes the class by construction.** Two places a value moves between are in one class
  and so have one rep. There is no id-to-closure conversion to forget, no delivery position to
  enumerate, no holder walk, no singleton branch (the count split), no second decision, and no
  round limit. `Closure` is always a correct rep for any class, so every other choice is an
  optimization the fuel gate grades, never a capability.
- **What it costs.** Unification is less precise than today's per-site decision, so some sets
  that are tagged today become closures. That is a fuel price, measured per step.
  Callback specialization stays, as an IR optimization over a `Direct` class.
- **What L2 still owns.** The *types*: a hole function parameter's `BK_ARROW` bounds and the
  solved instantiation. L2's scheme is already storage-free (§10 of its design); this design
  takes that to its end and removes storage from the instance key as well.
- **Deletes.** `fnTagRedecide` and the round loop in `elabPrepare`; `fnTagDecide`'s storage
  half and most of `check_fn_tag.vl`; the `elabMint*` and `mint*Note` producers; the `fva*`
  adapters; `recFreshConvert*`'s id arms; mono's `monoCell*` storage arms; the DECISIONS
  sections on tag retries, eta re-checks and late deciders (about 15 since 2026-11-16).

### 4.2 INST: an instance is a substitution

- **The one fact.** `tyAt(node, inst) = subst(templateTy(node), inst.args)`.
- **Who decides.** The check of the template, once (L2 for un-annotated functions; already true
  of declared `<T>`). The instance key is the solved `TyId` vector and nothing else.
- **Who reads.** One reader. `nodeTyIxOf` under a frame, `isVarTyIxOf` and its sibling columns,
  `elabNodeTyAt` and mono's clone types all become calls to it.
- **Consequences.** Mono stops cloning the AST: an instance is `(decl, TyId[])` and the IR
  builder builds from the template under the substitution (L1 phase B). The elaboration's
  instance re-check and `RB_MONO` go, and so do the `#2` pass rows.
- **The empty-list group.** An unwritten `[]` has the element type "none yet", distinct from
  any `K`. A type parameter bound by such a list is bound to that, not to the default. Then the
  key separates a defaulted parameter from a bound one (D18003, D18037), and `is K[]` on an
  empty list is decided by the value's type in every instance alike (D18013, D18020, D18022).
  This is one rule in place of the three 2026-11-29 rulings on vacuity.
- **Narrowing in a width-generic instance (D18028).** `is A` tests the declared type. Under
  substitution the template's narrowing is the instance's, so the instance cannot narrow by the
  delivered row.
- **Deletes.** `emit_mono.vl`'s clone and re-check; most of `emit_elab.vl`'s typing readers;
  the per-node narrowing columns; `monoRecheckDepth`; five `#2` rows.

### 4.3 BUILT: one built type, one conversion relation

- **The one fact.** `builtTy(node, inst)`: the type a value-producing node is built at. It is
  the node's type, not a stamp beside it.
- **Who decides.** The check's delivery relation, where fresh-literal adoption is already ruled
  (F2 ruling (A), `bindDestAnnots`). It writes the adopted type as the node's type.
- **Who reads.** `repOf(builtTy)` is the only rep producer. A delivery's conversion is
  `irConvert(repOf(builtTy(src)), repOf(placeTy(dst)))`, a function of two types.
- **The verifier owns the relation.** `ir_verify`'s rule 2 (#10995, #11007) checks one join and
  one copy today. Generalize it: every IR move is checked against the destination row's layout.
  Then a disagreement is an internal error at the building function, never an invalid module.
- **Deletes.** `nodeRepTyIx` and the `repStamp*` family (163 sites), `rowlessRecordRep`, the
  noted-row and storage-row pair, `recordRepTyAdopt`'s side table.

After §4.1 most of F1b is gone without this; BUILT closes what remains (records adopted at a
destination, D18026's shape) and is the smallest of the five.

### 4.4 STACK: strict ANF, then one stackify pass

- **The one fact.** Evaluation order is the order of `let`s in a block.
- **Who decides.** The builder, by construction: every operand is a variable or an immediate,
  and a valued `if` is the right-hand side of a `let`.
- **The pass.** After the optimizer, one pass marks a `let` stack-carried when it has one use,
  the use is the next operand consumed in order, and no statement between has an effect the
  value could observe. `ir_effect` already classifies a right-hand side. The existing set→tee
  peephole is the same idea at the byte level.
- **Who reads.** Lowering reads the mark. It has no order to prove.
- **Deletes.** `irBStageLeads`, `irBStageOperands`, `ifBelowLead*`, `stageLeadBelow`,
  `takeThenSpill`, `stageLeadOf`, the seven "out of order" misses, and each construct's staging
  arm.

### 4.5 TOTAL: the IR is closed and lowering is exhaustive

Not a new pass; a ratchet and a rule, applied as the designs above land.

- **The rule.** The builder reads types (through §4.2's reader) and rows. It imports no rep
  classifier from `emit_*.vl` or `wasmEmit.vl`. Lowering is a `match` over op × rep kind with no
  `_` arm (`kind-ladder-incomplete` already enforces the form).
- **The ratchets**, each a count that may only fall, in the style of the comment and ladder
  budgets: distinct refusal templates (1,003 today), names `ir_build.vl` imports from legacy
  (about 790), `Rhs` kinds carrying an AST index (97).
- **The gate that replaces rows.** A random well-typed-program generator already exists (the
  arithmetic oracle, the rep fuzzer). Point one at function values and generic instances and
  gate on "check accepts ⇒ builds and matches the oracle". It finds siblings before a user does.

---

## 5. Plan for eight lanes

Dependency order. Each step is graded by what it retires (review item 25). "Identical" means the
step reproduces its predecessor's behaviour on every gate; "graded" means it reports the rows it
closes and the runs it moves.

### 5.0 Now, before any design lands (all small)

| step | what | why |
|---|---|---|
| P1 | **Freeze the arms.** No new holder-position, delivery-position or per-reader fallback arm in `check_fn_tag.vl`, `emit_elab.vl`, `emit_mono.vl` or `recFreshConvert*`, unless the row is clause 1 and §6 says fix now. A merge (D18042's one holder enumeration) is allowed | each arm is code the designs delete, and 47% of them file a row |
| P2 | **Ratchets**, may only fall: `hole*` function count (327), `inferQuiet` reads (272), refusal templates (1,003), legacy names imported by `ir_build.vl`, staging-helper references | the migrations are losing to growth; a ratchet makes that visible per PR |
| P3 | **The all-closure measurement.** Build a seed in which every function set is untagged and run `regress.vl`, `tests/cases` and the self-compile fuel reading | it is FNREP's go/no-go: if every program runs with closures only, tagging is provably an optimization. If some do not, those programs are the list of closure-path gaps to fix first |
| P4 | **The substitution census.** For every (node, instance) in the corpus compare `subst(template type)` with the elaboration's answer and with mono's clone. Shadow, identical | it is INST's go/no-go and names the population by measurement |
| P5 | Add a `family:` line to the row template (F1a…F8 above) | counts by mechanism without re-reading 111 rows |

### 5.1 The lanes

| lane | step | closes by construction | gate (acceptance set) | retires |
|---|---|---|---|---|
| **1. IR-WHOLE** (COV-START, has item 6) | W1 build all IR, then lower all; function and type indices assigned after | none directly; unblocks lane 2 and review item 7 | identical output; self-compile peak heap and fuel reported; `regress.vl` 0 runs→not-runs | `claimFn`'s interleaving; the "build minted a synthetic global" decline |
| **2. FNREP** (COV-CLOS-3 and COV-UNION, after W1 and P3) | R1 shadow: compute classes over IR, print disagreements with today's tags, identical | | 0 classes where today's answer is unsound under the class rule | |
| | R2 lowering reads `fnRep(class)`; builder emits `RFn` | **F1b (18), most of F1c (29)** | the open F1b/F1c rows run; `distilled/named/` sets for d3204, d17997; fuel within the +1% rule or a ledger line | `recFreshConvert*` id arms, `fva*` adapters, `monoCell*` storage arms |
| | R3 delete the late decision | **F1a (24)** | the 13 F1a pins still run; late demands and late tag rows at 0 with the baselines deleted | `fnTagRedecide`, the 16-round loop, `elabMint*`, `mint*Note`, `late-tags-baseline.txt` |
| | R4 delete the check's storage decision | | `check_fn_tag.vl` under 1,500 lines | `fnTagDecide`'s storage half, ~15 DECISIONS sections |
| **3. L2** (CENSUS) | S3.4d **without** its storage half (types and arrow facts only), S3.4e, S4, then S5 one judge family per PR | the hole half of **F2**; the typed half of F1c | L2 §6.1's 13 open rows; the 224 hole and inferred matrices | the `hole*` judges, `callFtyPinCstrs`'s fixed steps, `paramSolveProbe`, `cstrProbe` |
| **4. INST** (COV-CALL, after P4) | I1 one reader `tyAt(node, inst)` over today's producers, identical | | 0 disagreements against P4's census outside its named population | 81 `isVarTyIxOf` sites, the `nodeTyInstEnter` global |
| | I2 declared `<T>` generics by substitution (no L2 dependency) | **F2's generic half** | `mono-tyaram-grid.sh`; D18003, D18037, D18020, D18028 | clone and re-check for `<T>` |
| | I3 hole functions by substitution, after lane 3's S4 | **the rest of F2 and F1c** | D17968, D17972, D18002, D18010, D18040 | `emit_mono.vl`'s clone, `RB_MONO`, the elaboration's instance re-check, five `#2` rows |
| **5. STACK** (START-2) | K1 strict ANF in the builder with a naive lowering (every temp a local), behind a flag, graded on fuel | **F4 (5), D18044–D18047** | the `eval-order/` fixtures; arithmetic oracle seeds 1–100 at 0 misses; `plumb-shape-cost` | |
| | K2 the stackify pass; flag on by default | | fuel back within +1% of K0; seed size within +3% | `irBStage*`, `ifBelowLead*`, `takeThenSpill`, the out-of-order misses |
| **6. UNION** (COV-IS) | union unboxing with a hidden variant id, as adopted | **F5 (4)** | its design's acceptance; `rep-fuzz-check.sh` | `emitWideRetagChain`, the heap-prefix admission |
| **7. BUILT + VERIFY** (I8-PREP) | V1 generalize verifier rule 2 to every IR move, now | turns F1b's invalid-wasm outcomes into internal errors at once | fault-injection controls; 0 new verifier refusals on the corpus | |
| | B1 `builtTy` as the node type, after lane 4's I1 | **the rest of F1b** | D18026's shape; the F2-ruling fixtures | the `nodeRepTyIx` stamps (163 sites), `rowlessRecordRep` |
| **8. CLAUSE-1 + ORACLE** (the eighth lane) | fix §6's fix-now rows; build §4.5's generator for function values and instances; keep the ratchets | finds siblings before rows do | the generator in `gate.sh` or nightly, by its CPU cost | per-row grids that the generator subsumes |

**Order.** P1–P5 at once. Lanes 1, 3, 5, 6, 7 (V1) and 8 start immediately and touch disjoint
files. Lane 2 starts R1 when W1 lands. Lane 4 starts I1 at once and I3 after L2's S4. Review item
7 (DFE, SCC inlining, effects) follows W1 on lane 1 and does not conflict with lane 2.

**One conflict with a standing ruling, to be ruled.** "Storage is decided per (KeyId, parameter),
and the written-binding join moves to check" (2026-11-17, STORE B0–B3) moves the storage decision
*earlier*, into the check. This review recommends moving it *later*, onto the IR. Both remove the
second decider; they differ in whether the check must ever know storage. The argument for later:
at check time instances do not exist, so the check's decision needs the per-instance key, the
arrow facts and a retry, which is the machinery F1a's rows are filed against; on the IR every
instance exists and the analysis is one unification. P3 is the measurement that decides it. If
the ruling stands, lane 2 becomes "finish B1–B3" and closes F1a only.

### 5.2 Mechanisms from the family census

The [family census](family-census-2026-12-04.md) mapped the 262 open rows of 2026-12-04 to the
§5.1 steps. 181 close by a step and 2 no longer reproduce (D18412 and D18435, since closed). The
mechanisms below cover the rows no step closes; 17 diagnostics rows are not listed here. Owners
and parkings are **(coordinator ruling, 2026-12-04)**. Each acceptance set is the row ids: a step
that claims a mechanism re-grades every row in its set.

| | mechanism | rows | clause 1 | owner | acceptance set |
| --- | --- | --: | --: | --- | --- |
| M1 | check-time function place classes (`placeSig` / `setOf(class)` on types, at check) | 11 | 0 | ruling pending a design note from FNREP-9 comparing check-time `placeSig` with emit-only FNREP against these rows | D2101, D3470, D5018, D15197, D16095, D16453, D16836, D16860, D18300, D18328, D18353 |
| M2 | reaching-write narrowing at check (`reach(read)`) | 3 | 0 | parked against its nearest step, L2 | D16096, D16180, D16552 |
| M3 | unwritten-list element fact (`elemOf(listClass)`: "none yet" or the joined written element) | 13 | 9 | ISSUES-7, built as the second client of FNREP's class analysis, with FNREP-9 | D18040, D18396, D18423, D18425, D18428, D18434, D18437, D18438, D18439, D18441, D18447, D18451, D18452 |
| M4 | equality as one derived plan (`eqPlan(ty)`) | 5 | 1 | ISSUES-8, its equality plan as ruled (DECISIONS, "Equality is one IR op lowered by recursion on the operands' reps") | D18436, D18461, D18480, D18481, D18482 |
| M5 | structural operation admission (`supports(ty, op)`) | 8 | 0 | ISSUES-9. Its string-literal-union Rule A is the first row. ISSUES-8's `isEquatable` and UNION-1's U7b checker change consume it | D18054, D18147, D18179, D18214, D18483, D18484, D18486, D18487 |
| M6 | conversion views over stored-apart values (arrow adapters, element and record views, a per-site union arm view) | 8 | 0 | UNION-1, after U7 | D12454, D16331, D16706, D16786, D17003, D17004, D18103, D18106 |
| M7 | solved types for every un-annotated place (L2's scheme beyond hole parameters) | 4 | 0 | parked on L2 | D4150, D16650, D18167, D18477 |
| M8 | comparison operands as a literal-adoption delivery | 2 | 1 | folds into VERIFY-1's B1 | D18462, D18469 |
| M9 | exact constant trees evaluated at the destination | 1 | 1 | parked against its nearest step, INST I3 (D18472 is its instance face) | D18473 |
| M10 | one value join and one contextual-typing rule | 2 | 0 | parked against its nearest step, L2 | D17032, D17912 |
| M11 | write-reachability for narrowed deliveries (`writtenAfter(place, at)`) | 1 | 0 | parked against its nearest step, FNREP R2 (place classes with `ir_effect`) | D14827 |

The census's §3 gives each mechanism's one fact, who decides it, who reads it and what it would
delete. The nearest steps for M2, M9, M10 and M11 are the census's reading of the
coordinator's "parked against their nearest step".

---

## 6. Row policy

**Fix now (clause 1 cannot wait).** Three open rows in the window, all F2:

| row | outcome | fix now by |
|---|---|---|
| D18037 (and D18003, its check-reject face) | runtime trap | keying a type parameter's default apart from a bound one, as the row proposes. It is the shared fact, and INST I2 keeps it |
| D18020 | wrong value | the same rule (§4.2's empty-list bullet); if it does not reach it, close to a loud check refusal under the 2026-11-16 ruling and leave the row open |
| D18028 | wrong value | a ruling first: `is A` tests the declared union. Then the narrowest change that makes the instance's `is` read the declared type |

The same applies to any clause-1 row among the 180 open that this review did not read: wrong
value, trap and invalid module are fixed now, at the shared fact where one exists, else closed to
a loud refusal with the row left open.

**Park as acceptance witnesses.** Do not fix these one at a time; each is listed against the
step that closes it and must be re-graded by that step:

| step | parked rows |
|---|---|
| FNREP R2 | D17933, D17941, D17989, D18007, D18009, D18011, D18030, D18034, D18035, D18036, D18039, D18041, and pins D18005, D18006, D18042 |
| FNREP R3 | D18031, D18033, and pins D17956–D17963, D17966, D17982, D18018, D18021 |
| INST I2/I3 and L2 S4 | D17968, D17972, D18002, D18010, D18040, and pins D17931, D17971 |
| STACK | D17988 |
| UNION | D17994, D17954 |

**Unpark rule.** A parked row is fixed now if it is reached by `compiler/`, `std/`, `scripts/`
or a user program (emoji-sheep-tag), or if its step slips past two weeks.

**Not parked.** F6 and F7 rows proceed as they do today; they are not architecture.

**Filing.** Keep filing; the witnesses are the acceptance sets. A new row names its family (P5)
and, for F1 and F2, is filed parked against its step unless it is clause 1.

---

## 7. Risks and staging

| step | where it could lose `runs` cells | how each PR proves itself |
|---|---|---|
| W1 | none in behaviour; memory. The self-compile's live set is 1.3 GiB and the IR for the program is held at once | measure peak heap on the self-compile before the flip; free each function's AST-side scratch as its IR completes |
| FNREP R2 | a class that is tagged today becomes a closure and meets a closure-path gap (P3 finds these first). A unified class that mixes signatures needs `Bundle` | shadow first (R1). Flip one place kind per PR (parameters, then fields, then elements, then cells), each with `regress.vl` and the named sets. The one-layout attempt of 2026-11-29 lost 22 cases and 230 classes by changing a producer before its readers; the order here is reader, then producer |
| FNREP R2 | fuel. More closures cost `call_ref` and an allocation | graded per PR on self-compile L2 and the bench fuel ratchet; `Tag` and `Direct` are restored class by class as optimizations |
| L2 S5 | a deleted judge was accepting a program the solver refuses | one judge family per PR, identical where possible (L2 §8) |
| INST I3 | polymorphic recursion through an un-annotated function (L2 choice 3); programs whose instance re-check found a type the template cannot express | P4 names them before any code moves; an inexpressible type is a missing bound kind and goes to L2 |
| STACK K1 | none in behaviour; fuel and seed size rise until K2 | K1 lands behind a flag, default off, so the fuel gate is not spent; K2 flips it |
| UNION | layouts move for every record in a union | its own design's staging; `rep-fuzz-check.sh` is mandatory |
| BUILT B1 | a stamp some reader depended on that the type does not carry. Measured 2026-12-01 (I8-PREP), each foldable `repStamp` site folded alone: 7 moved nothing, of which B1a folds 5 (a null site and a record-literal site stay stamps). The rest are named: (a) an instance's adoption written into the template column every instance shares waits on INST; (b) a `null`'s built type is `null`, a rep fact by ruling (DECISIONS.md); (c) function values, and records at a destination, wait on FNREP R2 (D18077, D18243) | I1's single reader makes the stamp's readers countable; a stamp's presence is read as "adopted at a destination" (24 `nodeRepStamped` callers), so a site's readers move to that fact before its stamp is deleted (B1b) |
| all | two lanes editing `emit_elab.vl`, the hottest file | P1's freeze is what makes lanes 2, 3 and 4 able to share it: with no new arms, their edits are deletions |

Every step keeps the standing vetoes: a `runs` cell lost, a new compiler trap, a corpus module
that stops building. Loud→silent is measured and named. No step relies on byte identity with
legacy.

---

## 8. Method and limits

- **Seed and host.** Native `vl` built from `9ccbda8f3`; `seed-latest`, then one
  `refresh-compiler.sh` (96 s). The seed's provenance matched `compiler/*.vl` in the witness run.
  It was not proven a fixpoint.
- **Rows.** Three survey agents each read 37 rows in full and recorded stage, mechanism, needed
  ingredients, the fix and its placement. The primary-family assignment in §1.2 is this
  review's, made from those records and from six rows read directly (D17944, D18011, D18019,
  D18028, D18036, D18039, D18042). A row with several ingredients was placed by the fact its
  ablation says decides the outcome; 4 rows carry a "not traced" mechanism in the row itself
  (D17933, D17936, D17940, D18011) and were placed by their ablation.
- **PRs.** One agent classified 301 commits by subject and read the hunks of 80 small fixes.
  The 59% reader-local figure is over that sample, which is biased to diffs under 60 lines; the
  43 larger fixes were not read.
- **Counts** marked [ran] are greps and instrument runs at this commit; the import count is an
  approximation from import statements. Function counts match `^(export )?function <prefix>`.
- **Not done.** No gate was run. P3 and P4 are proposed measurements, not results: the claims
  that an all-closure build runs the corpus, and that substitution reproduces the elaboration's
  types, are **[inferred]** and are the two go/no-go readings of this plan. The fuel cost of
  FNREP and STACK is unmeasured. `D18044`–`D18047` were not read.
- **Other compilers** (§3) are described from memory of their public designs, not re-read here.

### Reproducing

```sh
scripts/fetch-seed.sh && cargo build --release --manifest-path scripts/vl-host/Cargo.toml
export PATH="$PWD/scripts/vl-host/target/release:$PATH"
scripts/refresh-compiler.sh
vl run scripts/check-filed-witnesses.vl -- --strict docs/internals/inventory docs/internals/inventory-2
vl run scripts/inventory/ls.vl -- --status open | wc -l
vl run scripts/emit-refusal-sites.vl
git log origin/master --since=2026-11-28T13:00:00Z --shortstat --format= -- compiler
grep -cE "^(export )?function hole" compiler/check_relate_core.vl
grep -ow inferQuiet compiler/*.vl | wc -l
```
