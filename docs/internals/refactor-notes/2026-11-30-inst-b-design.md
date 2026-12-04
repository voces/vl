# INST (b): a declared generic's instance built from its template under a substitution (2026-11-30)

The coordinator ruled on 2026-11-30 that INST moves to option (b), after I2-0
(`2026-11-30-inst-i2-0-attribution.md`) measured the per-reader flip as not sufficient. With every
reader family flipped, and classes 1 to 3 named and removed, 23 of 31 acceptance programs still
break. Each per-site flip trades one inconsistency for another.

(b) replaces "clone the template's AST per instance, then patch each reader" with "build the
instance's IR from the template's AST, with one function answering every node's type at the
instance". This note is the design. No code is written until it is reviewed, and the code waits
on W1b (#11141). Reference tree: `cov-start-w1b` at 06b74b5f4.

## 1. What exists today

- **One pipeline for both generic kinds.** `monoIsGenericDecl` (`emit_base.vl:2565`) is true for a
  declared `<T>` and for a hole function (an un-annotated parameter). Both go through
  `monoInstantiate` → `monoMakeInstance` → `monoMakeInstanceGo` (`emit_mono.vl:10018`), which clones
  the body per instance. The first instance takes the template's `fnStmts` slot
  (`monoMakeInstanceFirst`); each later one appends a slot named `name$N`
  (`monoMakeInstanceLater`).
- **The IR builds only clones.** `build()` refuses a FuncDecl with type parameters
  (`ir_build.vl:21948`, `"template"`). `ibFnIx` is always an instance clone.
- **Readers name an instance by its FuncDecl.**
  - `elabKeyAt(fnIx)` = `elabKeyAtPos(fnStmtsPosOf(fnIx))` (`emit_elab.vl:21881`).
  - The memos `readRep`, `readTypeVerdict` and `structIndexOfObjCtx` key on (node, `fnIx`), and so
    does `ibCalleeParamAt`/`Fn`.
  - So a FuncDecl node per instance is what keeps instances apart.
- **The substitution environment already exists:** the elaboration key. `ekDecl`, `ekNames` and
  `ekTys` (`emit_elab.vl:531`) hold a declaration and its type-parameter bindings, deduplicated by
  substitution when the key is minted.
- **I1's hooks already route every frame read through one installed reader:**
  - `nodeTyInstReadFn` for `nodeTyIxOf`;
  - `nodeTyIsReadFn` for `isVarTyIxOf`;
  - `instReadFn` for `elabNodeTyAt`.

## 2. The shape

**An instance is a header plus an environment, not a copy.**

- Each declared instance keeps its own `fnStmts` slot (COV-START constraint 1) and its own
  **header** FuncDecl node: minted, with no type parameters, sharing the template's parameter and
  body nodes. Its name is the one mono mints today (`name$N`).
- `nodeSrc[header]` is the template.
- `slotKey[pos]` is the instance's elaboration key.
- `fnIx` still names exactly one instance, so every (node, `fnIx`) key, `fnStmtsPosOf`, `LocalFrame`
  and the lazy-frame rows stay correct as they are.

**One function answers a node's type in an instance:** `instTy(ix, pos)`, in `inst_ty.vl` beside
`tyAt`.
1. The elaboration's closed record of `ix` at `slotKey[pos]` (`tyAtElab`).
2. Otherwise, the template's checked type of `ix` with `ekNames`/`ekTys` substituted, when that
   closes.
3. Otherwise -1.

It **never answers the template column's open type** (I2-0 class 2). A -1 must reach the caller's
own fallbacks.

**How the builder reads it.** The builder opens the instance's frame (`nodeTyInstEnter`) for the
whole build and installs `instTy` as the frame's reader. Every read that goes through
`nodeTyIxOf`, `isVarTyIxOf` or `elabNodeTyAt` under the frame, including legacy helpers the
builder calls, then answers the instance's type. That is "one function" in practice. The readers
that bypass the hooks are listed in §3 and are wired to `instTy` by name.

**Class 1: a read keeps its owner's frame.** A read of a node owned by another function (a
callee's parameter, `scopeTyAt(ix, fnIx)` with `fnIx` ≠ the frame) enters `fnIx`'s frame for that
read. The callee's instance is the slot the call resolves to (§3, call targets).

**Class 3: a function value delivered to a hole callee** takes its signature from the callee's
parameter place, not from the generic frame's instance. That is FNREP R2a's rule (COV-CLOS-3's
`inst-x-fnrep` family, #11163). Until R2a lands, `instTy` leaves a function-typed answer at the
frame's read, which I2-0 measured as keeping those 6 programs running.

## 3. What it replaces in the emitter

These are the per-site readers that mix template and instance today. I2-0's unexplained 23 sit on
them.

| decision | today's reader | under (b) |
| --- | --- | --- |
| a node's type | `nodeTyIxOf` on the clone (mono recorded each clone node's type: `monoPinnedTyOf`, `monoExprMake`) | `instTy` through the frame hook |
| `is` target | `isVarTyIxOf` on a reminted `is` (`monoReIsExpr`, `monoSubstIsExpr`) | `instTy` on the template's `is` through `nodeTyIsReadFn` |
| the cast arm | `asCastArmOf(ix, ibFnIx)` and `numCastKindOf` over the clone's operand | the same functions, with the operand read through `instTy` |
| result signature | `resultTy`: `fRecRetTy[pos]` / `fnCheckedRetTy(pos)`, recorded per slot from the clone; for an un-annotated result, the return annotation mono mints from `elabRetOf` (`monoInstanceRet`) | the instance's own closed values (`elabValuesResultOf`) where they contradict a closed substituted template result, the same rule `instTy` follows for nodes; else the key's settled result (`elabKeyResultOf(slotKey[pos])`); else the substituted declared result. D18078 is this row: the template's `-l[0]` over `(T \| i32)` is a closed `i32`, and the `f64` instance's own values are refused against it |
| parameter types | `calleeParamTy` → `paramCheckedTy` → `scopeTyAt` | `instTy(p, calleePos)`, class 1's owner frame |
| argument and print conversions | the plan reads both sides' clone types | both sides through `instTy` at their own slots |
| call targets | `monoCloneGenericCalls`, `monoCallInstByName`: each instance's own `Call` node renamed to `f$N` | a call in a template body resolves to the slot of the instance its elaboration key names (`elabWalkKeyOf` at the call, mapped by a new `slotOfKey`, the inverse of `slotKey`); no node is renamed |
| operator and member re-dispatch | `monoPinBinOps`, `monoPinMemberCall`, `monoPinBin`: AST rewrites of the clone | **moved, not deleted:** the builder dispatches an operator on `instTy`'s operand types |
| `T.size` / `T.field` layout folds | `monoFoldLayoutAt` and the rest (rewrites of the clone) | moved: the builder folds on `instTy` |
| explicit type arguments in calls | `monoSubstTyArgNodes` | read from the environment |

Three groups are semantic decisions today made as AST rewrites, and their logic moves into the
builder: operator re-dispatch (about 450 lines), layout folds (about 280) and lambda pinning (§6).
This is the largest single piece of (b), and the staging (§7) keeps it measurable.

A template type that is wider than the instance's own values is not a contradiction. The instance
keeps the header's type there, and the header does not narrow it. `u as? N` over a type parameter
is `N | null` at every pin (D2754), so a narrower clone row at an `as?` or a `??` is consistent. The
instance's own values win only where they contradict a closed template type, and the B0 shadow
grades the wider case as `template-wider (consistent)` (coordinator ruling, 2026-12-01).

## 4. Node-keyed state on the build path (COV-START constraint 2)

The headers keep `fnIx` per instance, so state keyed by (node, `fnIx`) stays instance-correct.
These are the readRep memo (`rrStamp`/`rrFn`, `emit_classify.vl:15774`), the `readTypeVerdict`
memo (`rtv*`, `:2292`), the `structIndexOfObjCtx` memo (`sio*`, `emit_atom_kinds.vl:1199`),
`ibCalleeParamAt`/`Fn` (`ir_build.vl:22054`), the elaboration banks and `cellHeapMemo`.

The audit of the build path, with verdicts for the header design:

| state | key | verdict |
| --- | --- | --- |
| `ibDeclVar`, `ibAsgCap*`, `ibLinkIfTy`, `ibOwnDecls`/`ibOwnByOrig`, `ibLiftCapDecl`, `ibRangeImm*`, `lbPlanned`, IR-owned side tables, `rrQ*`, `luOv*`, `nodeTyInst*`, `envCache*`, `nfd*` | node, but reset per build; or slot | safe |
| readRep, rtv and sio memos, `ibCalleeParamAt/Fn`, `cellHeapMemo` | (node, `fnIx`) | safe with headers; each needs an instance key without them |
| `olTagFieldTy` (`emit_atom_kinds.vl:1203`, written at `emit_classify.vl:4929` from `nodeTyAt(objIx, emitCurFnIx)`) | node alone | **needs an instance key** |
| `litKeptMemo` (`emit_elab.vl:22074`), `elabSpreadInner` (`~22072`), `builtAtKey` (`check_bind_rows.vl:650`) | node alone | **unsure**. The B0 shadow decides |
| `ibOwnByOrig`'s twin lookup in `liftCapDecl` (`ir_build.vl:8722`) | clone → template | goes quiet on shared nodes. B0 confirms |
| `arrLitMintDone`, `heldRepOf`'s memo, `nodeMintOnRead` (literal minting in `fnFrameFirst`) | node alone, minted frameless | **B0 list**. B1 mints per slot under its frame |

The audit covered the build path and the readers it calls by name, not every transitive legacy
callee. **B0 (§7) is the instrument that finds the rest:** a table keyed by node alone shows up as
an IR difference between the clone build and the template build of the same instance.

**Frame layout on the shared body** (COV-START, checked against W1b):
- A header is a real FuncDecl in `fnStmts`, so `fnFrameFirst`/`fnFrameLayout` take it as they take
  any slot. `nodeTyInstEnter(fnIx)` in `fnFrameCursor` is the seam: `nodeTyInstKeyFn(header)`
  answers `slotKey[pos]`.
- **Literal minting.** `fnFrameFirst` calls `arrLitMintTrees([fnIx], true)`, which mints frameless
  and once per node (`arrLitMintDone`, through `nodeMintOnRead` and `heldRepOf`'s memo,
  `emit_collect.vl` ~2300). Today a literal an instance shares reads its template's types. Under
  (b) every generic body is shared, so a literal whose element type depends on `T` would get the
  template's rows for every instance. These three are on B0's list. B1 mints such a literal per
  slot, under the slot's frame.
- **Nested functions** get headers too, one per enclosing instance. Its `fnParent` is the enclosing
  instance's header slot, and its `slotKey` is the nested key the elaboration makes under the
  enclosing one (`ekParent`). This is what mono's lambda clones give today, one slot per enclosing
  instance, without the copy. `envCacheOpen` and `envCacheKids` stay keyed by slot.
- **`fnUses` and sink predictions** (`letIfInitSinks`, `fnUnionLetSinkOk`) are keyed by `fnIx`. A
  header gets its own row, computed by walking the shared body under the header's frame. The pass
  that computes them runs per `fnStmts` entry, not once per body node; B1 checks this.

### §4 addendum: the re-check write census (B1 item 3, 2026-12-01)

**The mechanism.** The elaboration re-checks the template declaration once per instance key
(`monoRecheckBegin`). `checkRollback(em, RB_ALL)` puts back the constraint, hole, infer, lint and
diagnostic rows and the declared node banks, so any other node-keyed side column a re-check writes
stays on the template's node. Whichever instance wrote last (or first) wins.

**The census.** It is measured, not grepped. A scratch seed fingerprints every top-level
int, bool and string array or map: 3,486 tables in 189 modules. It takes a fingerprint at both
re-check sites (the elaboration's, and `check_assignable`'s instance check), before each re-check
and after its rollback, and flushes at every IR prebuild, so there is no blind tail. The failing
control is `callNever` on `functions/never-function-value.vl`, marked inside a re-check at the
template's `f()`. Over the 2,060-program instance corpus, 337 tables survive a re-check's rollback.
Reading every one gives 287 by design (instance-keyed banks, type-keyed memos, journals and arena
growth), 22 leaks and 28 unsure. Of the 22 leaks, the 19 below are rolled back in stage 1,
`cbExpRetGuess` is fixed apart (D18142), and `nodeTyIx` and `callNever` go to stage 2. The
write-site log moved `nodeTyIx` from unsure to leak.

**Stage 1: rolled back** (`checkRollback` under `RB_NODE_BANKS`, bounded by `CheckMark.nodes` so
the nodes a re-check minted keep what it wrote). The tables are `ufcsSiteTo`,
`isVarTyIx`, `isPatTyIx`, `asgStoreTys`, `ifNoValueAt`, `ifValTyAt`, `discardValTyAt`, `callDstTy`,
`nodeAtomSrcHeld`, `asMissNull`, `elabCallDecl`, `fnLetReadTy`, `joinHead` (with the `join*` rows it
heads), `optCallRetTy` and `optCallRetName` (`callNever` excepted, below). Each goes through the
undo log under its own `UM_` code, logged only while a mono re-check is live. This moves 0 outputs
in the 2,060. One program outside them moves from invalid wasm to a loud refusal: an optional call
`p?.f()` in a generic.

**Stage 2's entry list.** Readers take (node, key) through one seam. In order:

- First, `optCallRetTy` / `optCallRetName`: the optional-call desugar reads the (call, key) row
  (D18181, clause 1 before stage 1). It is the first item through the seam: `optCallRetByKey`
  banks each instance's result by (call, key) and `tyAtIn` (inst_ty.vl) answers it before the
  frame. D18181 closed on its two live instances, in both call orders and both settle orders. The
  `o(null)` instance is D18183, a `never`-result optional call outside INST. Then D18161: a
  maker's escaping lambda keyed by (producing maker instance × its bindings). Parked: the keying
  is built (branch `cov-call-d18161`), but the check side it stands on moves 20 programs from
  runs to not-runs (D18161 §Parked).

- `nodeTyIx`'s regrow stamp. Parked (D18180 §Parked). With every `nodeTySetGrow` inside a
  re-check logged and banked per instance (branch `cov-call-d18180`), the frame reads all find
  their instance's stamp, but the readers that need it read the template node with no frame.
- `callNever`. A hole instance's re-check marks its template call never, and mono's clone carry
  (`callMarksCarry`) copies the template's mark onto the clone. Rolling it back moves
  `closures/dead-field-call-returned-results.vl` from runs to not-runs. The carry needs the
  instance's own mark.
- The tables no re-check writes in any of the 2,060 programs, each labelled by what was run
  (coordinator ruling 2026-12-01). "Instance-safe" names a two-instance cell that ran in both
  call orders; "unwitnessed" means read-only, no cell built or none that reaches the table.
  - `narrowedFromTyIx` / `narrowedArmTyIx`: already per-instance via `elabCapNarrowNote` /
    `elabNarrowedFromAt`. D18132 is an `is`-arm binder gap outside the seam, COV-UNION's.
  - `ulTaken`: instance-safe (witness:
    `tests/cases/generics/list-literal-union-destination-per-instance{,-reversed}.vl`, both
    orders; a scratch probe counts 3 deliveries into the table).
  - `listRetagAt` / `listRetagN`: instance-safe (witness:
    `tests/cases/generics/readonly-list-widen-retag-per-instance{,-reversed}.vl`, both orders;
    one node, two rows).
  - `widenRetagAt` / `mapRetagAt`: banked per instance (D18185, closed): each instance's re-check
    records its own rows, and `emitMapRetagTail` reads them at its function's instance key.
    Instance-safe for the widen rows (witness:
    `tests/cases/generics/scalar-box-widen-retag-per-instance{,-reversed}.vl`, both orders); the
    map rows share the bank and stay unwitnessed.
  - `nodeRepTyIx`: already per-instance via `elabCapRep` / `elabNodeReps`, read by `nodeRepTyAt`
    for an open stamp (read-only, no cell built).
  - `nodeCtxTyIx`: unwitnessed (written only for synthesized nodes).
  - `recCopyTyIx` / `recCopyFrom`, `listCopyTyIx`: refused by contract (witness: `g<T>`
    delivering `{a: T}` into `{a: f64}`, and `T[]` into `f64[]`, at T = i32 and T = f64: "a record
    is shared, not copied", "a container never widens implicitly").
  - `mapUnboxTyIx`: unwitnessed. A generic union-of-maps cell runs in both orders but reaches the
    table zero times.
  - `fnCloCoerceTyIx`, `monoCloCoerceFe`, `fnTagHeldRep`: unwitnessed, read-only. They sit beside
    the function-storage freeze, so any fix there takes the coordinator's ruling first.
  - The object-literal layout inputs (`olTagFieldTy`, `sLitMintRow` / `sLitMintFn`, `sLitIdRow`,
    `rsRecRow`): unwitnessed. `sLitMintFn` records the instance that mints a row.
  - `builtAtKey`, `callBuiltRow`, `recCovRep`: unwitnessed. `builtAtKey` is keyed by the delivered
    key, and `callBuiltRow` collapses to -2 where two calls differ.

**Still unsure.** Each needs a verdict before stage 2 starts: the `fnTagCall*` family and
`fnTagArms`, `arrLitWantAt`, `joinWantAt`, `recPend*`, `recOwnSrc*`, `copySafeAsked*`,
`memberCallRung`, `efLeaf`, `efSteps`, `nolTaken`, `cexWideFloatOk`, `joinByWant`, `wsBodyErr`,
`isListArmNodes`, `isFnArmNodes` and `tpIfOkAt`.

## 5. COV-START's other constraints

1. **One `fnStmts` slot per instance:** adopted. `preKept`, `preDecl`, `preFrames`, the decline
   replay, `irLeafNote` and `claimFn` stay keyed by slot.
3. **`LocalFrame` and the lazy-frame rows stay per slot:** this holds by 1. A header's frame is
   laid out by `fnFrameFirst`/`fnFrameLayout` like any slot's.
4. **The inliner per instance:** this holds by 1. A call to an instance inlines that slot's kept
   IR. The shared template nodes are never the inliner's key.
5. **Memory.**
   - The self-compile declares **no** generics: every `function f<` in `compiler/` is in a
     comment. So (b) adds no instance there, and the 67 MiB headroom is not touched.
   - Over `tests/cases` (10,287 programs, `$VL_TY_CENSUS` key rows):
     - 8,744 declared-instance keys in 2,060 programs, at most 42 in one program;
     - 14,700 hole-function keys, at most 134 in one program.
   - Keys are already deduplicated by substitution when minted, and no body is built per call
     site.
   - (b) removes each declared instance's AST copy and adds one header node and a slot key, so
     peak memory falls. It is measured at B2 on `plumb-shape-cost`'s peak RSS.

## 6. What it deletes

**Measured on `cov-start-w1b`.** Line counts run from a function's start to the next function's
start, so they read 10–20% high.

- **(b) for declared generics alone deletes little.** The declared-only part of mono's clone path
  is about 380 lines, and even that is marked unsure, because each piece is reachable from a hole
  function nested in a `<T>` frame:
  - `monoFoldLayout*` and `monoLayoutConstOf`, about 280 lines, which move (§3);
  - `monoSubstIsExpr` (38);
  - `monoSubstTyArgNodes` (17);
  - `monoLamSlotIsTyParamTemplate`, `monoLamNodeIsTemplate` and `monoEnclosingTyParams` (47).
- **The shared clone path is about 3,040 lines in `emit_mono.vl`, plus about 83 in helpers that
  copy side tables onto clones.** It serves hole functions too, so it stays until hole instances
  are built the same way. Its parts, with approximate lines:

  | part | lines |
  | --- | --- |
  | body spine clone | 288 |
  | if-chain rebuild | 126 |
  | expression remint and retype | 335 |
  | clone → template maps | 39 |
  | lambda clones | 962 |
  | per-instance generic-call copies | 496 |
  | `is` remint | 42 |
  | operator re-dispatch, which moves | 453 |
  | orchestration | 143 |
  | clone-identity lookups | 154 |

  The helpers outside `emit_mono.vl` are `recordClonedCallRetire`, `elabNarrowedCarry`,
  `callMarksCarry`, `ufcsSiteCarry`, `fnTagLeafCarry`, `fnTagCallCopy`, `voidCtxLambdaCarry` and
  `instTemplateNote`.
- **`nodeSrc` has 95 read sites in 17 files** (`emit_elab.vl` 31, `wasmEmit.vl` 14,
  `emit_classify.vl` 10, `ir_build.vl` 9). Most have the shape `t[x] ?? t[nodeSrc[x]]`.
  `emit_rewrite.vl` writes it as well, so only mono's share goes.

**Recommendation:** make I3 the same mechanism. A hole function's instance is also a header plus
an elaboration key, and `instTy` already answers a hole key's substitution. Only then does the
deletion that justifies (b) happen: about 3,100 lines of clone path, most of the `nodeSrc` reads,
and `monoCallTpl` with its 46 uses, less the roughly 730 lines (operator dispatch, layout, lambda
pinning) that move into the builder. Done this way, I3's oracle (CENSUS, #11165) grades the same
`instTy` that I2's cases do.

## 7. Staging

- **B0: shadow, no behaviour change.**
  - For each declared instance slot, build its IR twice: from the clone, as today, and from a
    header plus `instTy`.
  - Compare in `irPrebuildFn` after `verifyIce`, before `irLeafNote`/`irCompact`. Compaction
    drops what an instance difference shows up in first: the fact tables, `irSigParams`, and
    `irNodeRep`/`irNodeTy` on non-leaf units. Reuse W1a's digest (`cov-start-w1a` 42cf15d3a,
    `ir_build.vl`), extended with `irNodeTy`. It hashes node and variable counts, reps, source
    positions, variable kinds and the body. Because it hashes positions rather than node ids, a
    clone build (fresh ids) and a header build (shared ids) compare structurally.
  - Also compare each slot's lowered code bytes, which catches a divergence in lowering at no
    extra build cost.
  - A mismatch prints the slot, the IR node and the first differing fact. It also prints which
    reader answered, through I1's `instSrc` source.
  - Graded on the corpus: the list of mismatching slots, grouped by reader. Every row in §4 marked
    "needs an instance key" or "unsure" is decided here.
  - Off by default, like W1a's shadow (`$VL_INST_SHADOW=1`).
  - B0 also counts the declared instances the IR declines today under `$VL_IR_REQUIRE_CLAIM=1`. Of
    the 72 programs in `cases.txt`, 70 are fully claimed; the other 2 are refused on master
    anyway. A declined instance still needs its clone for legacy's fallback, so B2 waits for that
    count to reach 0 on the corpus.
- **B1: switch the build of declared instances to header plus `instTy`.**
  - Clones are still minted, because the elaboration, the census and legacy's fallback read them.
  - §3's decisions are wired, and the operator, layout and type-argument logic moves into the
    builder.
  - Acceptance is §8.
- **B2: stop cloning declared instances.**
  - Only headers are minted. Delete the declared-only rows of §6 and those generics' `nodeSrc`
    writes.
  - Gated on B0's decline count being 0, and on the elaboration keying everything B1 reads.
- **B3 (= I3): hole functions by the same mechanism.**
  - Delete the shared clone path (§6), less what moved.
  - Graded by CENSUS's instance oracle (`2026-11-30-oracle-instance-typing.md`): matrix templates
    first, then the `$VL_INSTANCES=1` dump in CENSUS's line format.

### §7 addendum: B3's order and when the frozen ratchet moves (coordinator ruling, 2026-12-02)

B3-2 builds a `closed` hole slot's IR from its header, but the slot is still minted as a clone.
The clone keeps the slot's name and signature, and it is the fallback when the header declines.
So B3-2 deletes nothing. Every function that copies a template's body is shared by declared
instances and by all three hole families (`fnvalued`, `fnfree`, `closed`), so skipping the clone
for one family leaves none of them unreachable. A decline is known only at prebuild, after mono's
state is gone, so the clone cannot be minted lazily on decline.

The coordinator ruled that there is no standalone skip: a skip arm in `emit_mono.vl` that deletes
nothing grows a frozen file and moves no ratchet. The order:

1. **The INST shadow moves to `entry_shadow.vl`** (`inst_shadow.vl`), as FNREP's did in #11451.
2. **`closed`'s 14 header declines are closed in the builder** (string operand coercion 7, convert
   record → record 7), so `closed` needs no fallback. Graded on the hole programs' production
   bytes.
3. **B3-2b: `fnvalued`** (START-2) and **`fnfree`** (COV-CALL), in parallel, until each builds
   from headers with no fallback.
4. **One PR** decides the family at mono time (`instFamily` moves to `inst_ty.vl`; it needs only
   the template and the elaboration key, both fixed at `elabDemand`), skips the clone for hole
   slots, and deletes the hole-only plumbing, each function named: `monoMakeInstanceHoles`,
   `monoCgcHoleN`, `monoPinHoleN`/`monoPinHoleT`, the `holeNamesTpJoin` branch, and
   `monoCloneKeepsHoles`. **This is the first PR that lowers the frozen-functions ratchet.**
5. **The shared body functions** (`monoCloneBody`, `monoMakeInstanceBodyPinned`/`BodyRewrite`,
   `monoCloneGenericCalls`, `monoFoldTyParamLayout`, `monoPinBinOps` and the lambda pinning) are
   deleted only when declared instances also build from headers: B1, then B2. This is the larger
   deletion, after step 4.

Each stage proves on its own: identity where it claims identity (B0, B2), and the corpus
`regress.vl` (0 runs → not-runs) and the capability probes everywhere.

### §7 addendum: what (b) does with `monoRecheckDepth` (coordinator asked, 2026-12-01)

The review (§4.2) lists `monoRecheckDepth` as mono's clone re-check and deletes it with I2; §8 here
says (b) keeps `monoRecheck`. The tree settles it: `monoRecheckDepth` (`check_list_union.vl:345`) is
the depth of the pinned per-instance re-check, `monoRecheckBegin`/`monoRecheckEnd`. That re-check
has two callers, the elaboration's once per instance key (`emit_elab.vl:4734`) and the checker's
instance check of a generic call (`check_assignable.vl:1100`). `emit_mono.vl` never reads the depth
or calls the re-check, so the review's attribution is wrong. Its 46 readers, all in `check_*.vl`,
stop a check-time arena rewrite from running under a body every instance shares.

(b) keeps it through B3. B2 and B3 read the elaboration's per-instance records, which that re-check
writes. B3 deletes mono's shared clone path, not the re-check. The instances still share one body,
so the 46 guards stay true. The `type-producer:monoRecheck` row (51) does not fall under (b). If it
is to fall, it falls with a change that keys those guards by the elaboration's instance
(`elabCapKey`) instead of a depth. That is not (b)'s, and is not scheduled.

## 8. Acceptance

- **Must run with the oracle's output (B1):** the 31 acceptance programs in
  `scripts/inst-attrib/cases.txt`, graded by `scripts/inst-attrib.ts` (removed in #11801; in git history). This includes the 23 no
  reader family explains, and the 8 that classes 1 and 3 explain must stay running.
- **Must keep running:**
  - the 37 guards in `cases.txt` (the 25 guard cells among them);
  - D18094;
  - every `tests/cases` program;
  - the corpus: `regress.vl` 0 runs → not-runs, 0 → silent.
- **D18078 (B1):** the result-signature row of §3 (C5 at the result reader; coordinator ruling 2026-11-30, option (c)). It must print `-2.5`, and its grading list keeps running.
- **Not (b)'s, though it rides its sweep:** a constant shift count at or above the width in a generic
  body (`(x & 0x7FFFFFFF) >>> 33` in `h<T>`, at `T = i32`) must refuse as the `x: i32` spelling
  does (coordinator ruling 2026-11-30; COV-CALL's F11 row). The demand at the instantiation owns
  that refusal (an `OP_SHIFTFIT` row each pin judges), not the IR build; the per-instance re-check
  (`monoRecheck`, which (b) keeps: §7 addendum) cannot, because it rolls its diagnostics back.
- **I3's, marked I3, not B1's:**
  - D18062, D18098 and D18098a;
  - CENSUS's `maker-row-per-call.matrix.vl`: the `one_instance` cell flips with the two-instance
    positions, and the `guard_annotated_maker` and `guard_list_here` guards keep running;
  - D18101 and CENSUS's `call-node-shared-allocation.matrix.vl`: the `direct_calls` cell, and the
    `guard_one_parent_instance` guard keeps running;
  - D18070 (5 matrix positions);
  - the 7 hole-lambda traps;
  - the 5 `closures/hole-fn-list-in-generic-*` programs and `generics/hole-call-generic-lambda-arg`
    (class 3, `inst-x-fnrep`).
- **Cost:** self-compile L2 fuel within +1% (no declared generics, so about zero). Plumb-shape
  guest fuel and peak RSS within their gates, expected to fall at B2.

## 9. Open questions for review

1. **Headers versus a per-instance key on every (node, `fnIx`) table.** Headers keep §4's tables
   as they are, and cost one node per instance. The alternative re-keys about 6 memos and every
   `fnStmtsPosOf` caller by slot. Headers are recommended.
2. **The elaboration as the only source of instance facts.** B2 needs the elaboration to key
   everything the builder reads (narrowings, fn-tag rows, call marks). These are the `*Carry`
   helpers, whose copies the clones carry today. B0 lists which ones the builder reads.
3. **Whether I3 rides (b).** That is §6's recommendation. If it is ruled out, (b)'s deletion is the
   unsure ~380 lines, and the shared clone path stays for hole functions.

## Rulings (coordinator, 2026-11-30)

1. **I3 rides the same mechanism.** Hole instances also become a header plus a key. The deletion
   happens only if both kinds go, and one mechanism for both is the class fix. Every report counts
   the roughly 730 lines that move into the builder as moved, not deleted.
2. **Headers, not re-keying.** `olTagFieldTy` gets its instance key. B0's shadow decides
   `litKeptMemo`, `elabSpreadInner` and `builtAtKey`.
3. **`instTy` is the single reader,** installed through I1's hooks, and never answers the open
   column.
4. **Staging B0 → B1 → B2 → B3,** with B0 a shadow that changes no behaviour, like W1a. Each stage
   reports peak live memory against the 67 MiB headroom, and the self-compile's own cost, which
   should barely move. B0's code starts after W1b lands.

## 10. B0's reading (2026-11-30)

**What B0 is.** `$VL_INST_SHADOW=1`, with rows printed under `$VL_IR_SHADOW=1`. After each
declared instance's prebuild:
- a header sharing its template's parameters and body is built again in the same slot, under
  `instTyIn`;
- its IR is compared with the clone's before compaction, node by node, keyed by source position;
- a differing slot's row names what the closed record, the derivation and the column answer at
  the instance (`instTyWhy`).

With the shadow on, the module can change (a header's frame registers types), and no program's
outcome does. With it off, the compiler is byte-identical.

**Coverage.** Over the 2,051 `tests/cases` programs with a declared instance, after B1 item 1 in
the shadow (calls by key, and template lambdas to the copies mono lifted):

| slots | count |
| --- | --- |
| same | 7,059 |
| differ | 432 |
| header declines | 588 |
| both decline | 2 |

The first B0 reading, before item 1 and with function values excluded, was 6,678 same, 434 differ
and 967 declines.

**The differences, by attribution.** Each counts the first difference in its slot, on the first
reading (384 slots); the B1 work list follows these rows:

| group | slots | cause | B1 item |
| --- | --- | --- | --- |
| the readers close to another type | 140 | the elaboration's record is the template's at a cast or join (`as?` over `T = boolean`: `i32 \| null` against the clone's `i32`) | 2: the instance's own values over a contradicted closed template type, at nodes as at results (D18078) |
| a different node, or no type | 141 | mono's AST rewrites: operator and member re-dispatch, calls the clone rewrote | 3: moved into the builder |
| no reader closes it | 74 | a generic function value or call in the body takes its instance by node (`[id]`) | 1: the instance by key (`elabCallInstFrom` → slot) |
| a variable or body shape | 16 | bundle-record parameters | 3 |
| a reader answers, the build took another | 13 | builder paths past the frame hook (`for-in` variables) | 5 |

**The header declines.**
- **191 at the frame:** a type parameter bound to a hole function value (`take<F>(f: F)` at `t5`),
  which mono pins with a signature annotation on the clone's parameter. This is B1 item 4, which
  carries that pin. Any new typing for hole-function values is I3's (coordinator ruling
  2026-11-30).
- **The rest:** conversions, bundle arguments, tag-dispatch lambda arms and closure captures.
  They are re-attributed after each item lands.

**Function values open in their own type parameters (coordinator ruling 2026-11-30).** B1 item 1's
value half was read with the read's binder. Of the 81 differing rows in the "no reader closes it"
group, 37 are open in the VALUE's own type parameter (`id`'s `T` read as `[id]` inside `pUnion<T>`),
36 in a hole (I3's), 7 in a list or record shape, and 1 in the enclosing instance's own parameter.
- A value open only in its own parameters is instanced downstream, by flow: `[...src]` meeting
  `nU<T>`'s parameter decides `id`'s instance, not the read. The clone closes it only by mono's
  substitution by name (`T` against `T`); with `id<U>` the clone leaves it open too. The shadow
  counts such a slot as "flow-instanced (unverified)", its own column and never "same": D18116
  shows a flow-instanced read can emit an invalid module today.
- A read open in a hole (36 rows, un-annotated lambda parameters) is counted "I3 (hole binder)".
- Flow-based value instancing is the checker's inference, and the input of B2/B3, where the IR reads
  the checker's instantiation facts directly; not B1's. Its witness is D18116, which emits an
  invalid module today: `const f = inc` in a generic body, then read at `(x: i64) => i64`.
- B1 drops item 1's value half (coordinator ruling 2026-11-30): one row in 81, a read open in the
  enclosing instance's own parameter (`nested-generic-tail-recursion-void.vl`, `inner`), does not
  pay for a rule. It is fixed in B1 only if substitution handles it with no new arm, else in B2.
- The hazard of mono's substitution by name is pinned by D18117 (runs today and must keep running);
  the hunt for it found the checker's own capture, D18115.

**Type parameters keyed by binder (coordinator ruling 2026-12-01).** By-name type-parameter
substitution retires in every layer at once: the checker, the elaboration's `ek` lists, and mono's
`substTyDeep`. A checker made binder-strict alone leaves a callee's `T` open where the elaboration
still closes it by name at the caller's instance, and the two disagree at emit (D18121, a
refutation pin). The family is D18115 (the checker, closed for nested generics), D18117 (mono, pinned),
D18120 (the elaboration) and D18121. Route (b)'s per-instance build keys type parameters by
binder, and the step that retires mono's substitution closes D18120 and D18121 together.

**FNREP's held-keyed hold (measured 2026-12-02).** Held-keyed is first-match masking: no INST
reader is needed so far. Re-test when R2b-1 lands.

## 11. I2's production switch and the shadow's remaining differs (2026-12-02)

**What switched (#11497).** A declared instance builds from its header in production when it holds
no function value (`instFnFree`) and mono copied its clone without a rewrite (`instCloneShape`:
same node kinds, operators, child counts and annotation spellings). Over the 10,460 `tests/cases`
programs: 5,205 declared slots switched, 608 kept their clone for a mono rewrite, and 72 fell back
on a header decline. The production A/B against master showed 0 build or output changes.

**The declared shadow's remaining differs, with owners.** The shadow (`VL_INST_SHADOW=1`, the tooling
entry) over the 2,384 programs with a declared generic: 7,132 same, 395 header declines, 391
structure differs, 5 sig differs, 4 type differs, 12 flow-instanced, 3 I3, 2 both declined.

| group | slots | built from in production | owner |
| --- | --: | --- | --- |
| a function value in the body (`kind function`, closure and record-of-function types) | 75 | clone (`instFnFree`) | INST fnvalued; a function value's own type is FNREP R2 (class 3) |
| mono rewrites: variable sets, reads, minted indexes, members, calls, `if`, `==`, arrays, `let` | 303 | clone (`instCloneShape`) | INST: §3's rewrites move into the builder, one family per PR |
| a block only in the header | 10 | clone | INST, with the rewrite it sits under |
| switched slots whose rows differ (5 sig, 4 read, 2 call, 1 `is`) | 12 | header | INST; behaviour identical in the A/B, compared again when each rewrite moves |

A group's count is a count of shadow rows (the first difference per slot), not an ablation.
The shadow builds a header for every slot, so its 395 declines include slots production never admits; production saw 72.

### §11 addendum: the annotation family reads at the instance (2026-12-02)

Mono's clone respells an annotation over type parameters (`(i32 | T)[]` becomes `(i32 | f64)[]`), and
the clone's own node is collected at that spelling. A header shares the template's node, which was
collected once, with no frame, at its open type. Two per-node readers kept the template's answer:

- **The mint.** `nodeMintOnRead` collects a header's annotation over type parameters once per
  instance, in the header's frame, and banks its row per (node, key) (`annAtKeyName`, `annRlAtKey`).
- **The canon type.** `canonTyIxOf` reads through a hook (`canonReadOn`). The header installs
  `instCanonRead`, which answers the frame's closed type where the template spelled the node over
  type parameters.

`instCloneShape` then drops its `annotation` arm and names a respelled `is` target, which the
annotation arm had held back by accident: the receiver of a list-union rewrite's later arm reads
narrowed at the header, and the lowering's across plan refuses it. That is §3's `is` row, its own PR.

Over the 2,385 `tests/cases` programs with a declared generic, the 374 annotation slots become 242
switched, 128 `is target` and 4 header declines (which build their clone). The A/B against master
over every `tests/cases` program shows 0 build or output changes.

### §11 addendum: member re-dispatch (2026-12-02)

Mono rewrites a method call whose receiver is a type parameter into the `self`-function the instance
picks (`x.push(1)` at `T = boolean` becomes `push(x, 1)`). The builder already dispatches a header's
member call on the receiver's instance type (`instHeaderMemberSlot`), so `instCloneShape` pairs such
a call's receiver and arguments with the clone's and reads on. The 88 `call children` slots become
86 switched and 2 header declines; the A/B over the 2,385 declared programs against the annotation
PR's compiler shows 0 byte changes.

A `??` mono folds to its left side where the instance's left side holds no null; the header's builder
folds it the same, so `instCloneShape` reads past it: the 71 `??` slots switch, with 0 build or output
changes in the same A/B (5 programs' bytes differ). `==` re-dispatch is not a copy this way: taking it
from the header gives 4 invalid modules (records stored apart compared as a niche, a nullable record
field read), so that family stays on its clones until the builder lowers mono's compare.

### §11 addendum: I3's `fnfree` builds from its header (2026-12-02)

`instHeaderSwitch` now admits a hole instance of the `fnfree` family beside `closed`. Two checks keep
a slot on its clone, each under its own shadow row:

- **`delivered row` (40 slots).** Mono pins a parameter at the row its callers deliver it at: the key's
  `#r.<i>` (D15173), or a global held at its storage (D14426). The header types it at the instance's
  elaborated record. `instParamsApart` compares the clone's pinned annotations with the instance's
  types (D18304).
- **`map union walk` (3 slots).** A parameter walked by `for` as a union of maps. The header's read
  rep of the parameter is not the box, so `lmForUnionArms` finds no arms (D18303's guard).

Both point at one reader: a header's read rep of a parameter (`readRepOf`'s memo is keyed by node and
frame, not by instance). The `is target` family of §11's I2 addendum reads through it too.

Over the 10,469 `tests/cases` programs, 1,438 more hole slots build from their header (5,126 → 6,564),
and the A/B against master shows 0 build or output changes (6 programs' bytes differ). `fnvalued` stays
on its clone, after FNREP R2 (D18306).

### §11 addendum: one reader for the three clone-keeping checks (2026-12-02, INST-3)

The `delivered row`, `map union walk` and `is target` checks are deleted. Each had its own cause; none
was `readRepOf` keyed by instance (its memo's `fnIx` is the slot, which already names the instance):

- **`delivered row` (D18304).** The header reads a hole parameter, and each unnarrowed read of it, at
  the type mono's clone pins it at (`instParamPinsNote`, consulted first by `instTyIn`).
- **`map union walk` (D18303).** `readRepOf`'s memo served a read rep from outside the per-arm override
  (`luOvEnter`) to the frame collector. The key now names the override (`luOvGen`), and the IR
  builder's and legacy's hand-placed `readRepMemoAdvance` calls at each override are deleted.
- **`is target`.** Mono marks its copy of a list-union rewrite's test with the arm at the instance and
  no alike mark (D14084). The header read the template's open mark, so `listAcrossIsPlanned` chose the
  across plan. `luIsTyAt` and `luAlikeMemberTyAt` read the mark at the instance.

A gap stays open, seen only while the `is target` slots read the template's mark: `RListIsAcross` built
under `storedBoxTest`'s storage mark is planned again at lowering outside it.

### §11 addendum: `==`/`!=` re-dispatch (2026-12-02, INST-3)

Mono rewrites a compare at the instance in two ways: a dead null test folds to a constant (D2802),
and two records of one field set stored apart compare field by field (`recEqTypedChain`, D16397).
The header already folded the first. For the second, its builder now routes the compare to the IR's
field-wise record compare (`structEqApartOp`, whose lowering guards a nullable side). It does this
where `recEqFieldWise` holds at the instance types. `instCloneShape` reads past those copies, so
the 22 `binary ==`/`!=` slots switch, with 0 build or output changes over `tests/cases`.
