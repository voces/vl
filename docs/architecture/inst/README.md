# Instance types (`inst`)

[Architecture](../README.md) › `inst`

**Status:** partial

**Invariant.** A node's type at an instance is `subst(templateTy(node), inst.args)`, and an
instance key is the solved `TyId` vector.

## How it works

A generic function (declared `<T>`, or un-annotated, whose holes are solved per call) is compiled
once per **instance**: one wasm function per distinct binding of its type parameters. Two facts
define an instance.

- **The key.** The binding the checker solved at the call: a vector of `TyId`s, one per type
  parameter, in canonical order. Two calls with one solved vector share one instance; nothing but
  the types enters the key. A template holding a per-instance pick keys instances by its pins'
  checker types, because two same-shape records from different modules can carry different
  type-bound members.
- **A union under substitution.** A union's join mark is written only by the join that formed
  it and records that join's rule (1 re-folds its members at each instance, 2 keeps them apart);
  a union no join formed, a declared type or its substitution, carries none. Substitution re-joins
  a union only by its mark, and otherwise merges two members only when they are one type.
- **The node types.** The template is checked once. Every node's type at an instance is its
  template type under the key's substitution, and narrowing in an instance is the template's
  narrowing under the substitution, except for a test decided per instance.
- **Tests decided per instance.** A record `is` on an operand an instance types (a hole or a type
  variable) narrows the binding at one instance and not at another: a tag-apart `B | C` passes
  `is B` only with a `B`, where `A | B`, or a lone `A`, may pass it with an `A` and keeps the
  binding, narrowing only its field reads. No template narrowing is each instance's under
  substitution (keeping the binding at its hole refuses `if u is B { takeB(u) }` called with
  `B | C`), so each instance's re-check decides the test. On a hole, the test's then-face is
  derived and answered at each pin by the concrete test's rule ([`hole-infer`](../hole-infer/README.md)). Inside a declaration holding such a test,
  or one nested in it (`compiler/check_elab_cap.vl:isTestedTyRecord`, for an `is` and a `match`
  type arm alike), no decision the template derives from a narrowing about which arms run is the
  program's (`compiler/check_elab_cap.vl:templateDecidesLiveness`): no arm is stamped dead, no
  dead-test warning nor the impossible-test finding is raised, and the tested type is recorded as
  written. A node's type there is its instance's, and an instance's dead arm is folded from its
  own operand type (`compiler/emit_plan_union.vl:monoStaticIsResult`).
- **A `match` over an un-annotated scrutinee.** A `match` with a `_` arm over an un-annotated
  operand is asked S7.2's scrutinee kinds at each instance, at the scrutinee's declared type there,
  so it agrees with its annotated twin; a declared `T` is its own (`compiler/check_match.vl:matchPinScrutCheck`). One with no `_`
  asks the call the arm union's argument question instead (`checkMatchOpenScrut`).

The data flow: the checker records each template node's type (the per-node column) and each
call's solved vector. The emitter enumerates instances as `(declaration, TyId[])`, the IR builder
builds each from the template under its substitution, and every typed read in emission goes
through one reader that applies it.

An arm of a call through a tagged set is keyed at the one instance its dispatching call reached for
the arm's member from the same instance (`compiler/emit_elab.vl:elabArmKeyFrom`); with none or two,
at the root, or for a member handed off the instance's chain, at its own arguments by a walk.

T10.2's brand rule holds of every union a template spells with a type parameter, at each instance
key: a consequence of the invariant, since the instance's union is that template union under the
key's substitution. It is judged at each key the elaboration enumerates, under its enclosing
instances' bindings too, with the template site named, reported at the key's first call, or at its
declaration where no call keys it (`compiler/check_call_brands.vl:brandKeyMark`): every called
key, a key with no checked call (a generic handed as a value) and one an enclosing instance
composes alike. Each binding
substitutes its own declaration's parameter (a key's own entries bind its declaration's, the
entries it inherits its encloser's), and a type parameter is one by its declaration slot, never by
its name, so a join of two parameters named alike of two declarations is their union. The refusal is one more of the instance's
diagnostics, reported under the gate its re-check's are.

## Interface

- **Producers** (write the fact):
  - `compiler/check_node_tys.vl:nodeTyIxOf`: the template column.
  - `compiler/emit_elab.vl:elabRun`: enumerates instance keys.
  - `compiler/check_elab_cap.vl:litAdoptTyNote`: a literal adopted at its destination's shape, in
    the column and, where the template adopted it too, in an instance's record.
  - `compiler/check_assignable.vl:genFnValueCstrsAt`: the type a declared generic read as a value
    is delivered at in the template (`genValueDstTy`; over a union, the one function arm it fits),
    which `tyAt` substitutes at the instance before any other arm; written only by the template's
    own check, never by a call's replay of its bounds or a re-check.
  - `compiler/check_relate_core.vl:joinTysRule`'s mark-minting arms: a union's join mark, the
    rule its caller asked for (`joinTysAcc` reads it once at entry), which every arm records and
    every nested join (a field, an element, a result) inherits. A declared union is no deferred
    join (`compiler/check_tp_join.vl:tyIsDeferredJoin`), so no collapse mints one over it.
    Beside it, joins that mint their own mark: a written union of parameters kept apart
    (`compiler/check_tp_join.vl:keptParamUnion`), a join of runtime parameter values
    (`compiler/check_fit_rules.vl:openParamJoinOf`), and `compiler/check_relate_core.vl:paramNullJoin`,
    which takes its operands' wider mark; and one re-marker, `compiler/check_tp_join.vl:markTpJoinApart`
    (gap below).
  - `compiler/check_relate_core.vl:linkedHoleTyAt`, read by substitution
    (`compiler/check_relate_core.vl:substHoleTyReal`) and by `compiler/check_relate_core.vl:linkedRowsAt`
    under `compiler/emit_elab.vl:elabEnqueueOne`: a hole lambda's parameter under an enclosing
    instance. A parameter of a lambda delivered at a hole (`compiler/check_expected.vl:seedExpected`,
    linked by `compiler/check_calls.vl:lambdaHoleDstLink`) binds what that instance closes the
    destination's parameter to, where it closes to a function type; elsewhere the lambda's own
    call demands key it (gap below).
  - `compiler/check_elab_cap.vl:isTestedTyRecord`: a test decided per instance, for an `is` and
    a `match` type arm, flagging its declaration and recording the tested type as written.
- **Readers** (consume it):
  - `compiler/inst_ty.vl:tyAt` and `compiler/inst_ty.vl:tyAtIn`: the one reader, with and without
    a mono frame.
  - `compiler/check_relate_core.vl:substUnionTy`: a union's members at an instance, re-joined by
    the mark alone and otherwise merged only when one type (`substMembersOne`).
  - `compiler/check_node_tys.vl:nodeTyIxAtFrame`: a node's type at a frame other than the current
    one, through the installed reader, which derives the frame's instance only where its answer
    depends on it.
  - `compiler/emit_elab.vl:elabKeyStrFor`: the key a declaration would be instanced at for a
    binding.
  - `compiler/check_call_brands.vl:brandKeyMark`, from
    `compiler/emit_elab.vl:elabOneAt` at each instance key: the template column's
    unions at the key's bindings and its enclosing instances'.
  - `compiler/check_elab_cap.vl:templateDecidesLiveness` and
    `compiler/check_elab_cap.vl:elabLayoutOpenAt`: whether the template decides which arms of a
    test run, read by the checker's dead-arm and dead-test producers; and
    `compiler/check_elab_cap.vl:tplTyAnswers`, whether a closed template type is every
    instance's, read by `compiler/emit_ty_canon.vl:nodeTyInOf` and
    `compiler/emit_capture_frames.vl:nodeRepTyAt`.

## Entry points

- `compiler/inst_ty.vl:tyAt`: a node's type at an instance, with no frame.
- `compiler/inst_ty.vl:tyAtIn`: a node's type in a mono frame of an instance.
- `compiler/emit_elab.vl:elabKeyStrFor`: the elaboration's canonical instance key.
- `compiler/inst_shadow.vl:setInstShadow`: arms the substitution build's shadow (tooling builds).

## How it is checked

- `scripts/arch-ratchets.vl` counts reads of each type producer (the column, the elaboration's
  typing readers, mono's re-check) against the change's measured base (`scripts/arch-ratchets-check.sh`); each
  may only fall.
- `tests/vl/inst_keys.test.vl` and `tests/vl/instance_split_pin.test.vl` pin how instance keys
  split and merge; `tests/vl/inst_ty_census_frame.test.vl` pins that a frame read answers at its
  own instance; `tests/vl-heavy/inst_shadow_batch.test.vl` pins the substitution shadow's
  independence from the previous compile.

## Prevents by construction

A reader of a node's type at an instance getting the template's open type, another instance's
type, or a join over every instance; and a template node whose type a parameter decides recorded
at a default that substitution cannot correct, such as a literal operand's width; at an
instance key, an instance holding a union two of whose members share a run-time representation;
a decision about which arms run that the template derived from a binding narrowing an
instance keeps only as a path fact; and a declared union, or a join of runtime values, read at an
instance as the numeric or structural join of its substituted members.

## Status and gaps

Partial: one reader exists, but it does not yet answer from substitution alone.
- An open `match`'s S7.2 refusal reads the legacy re-check's record of the lowered `if`'s first
  test operand (`compiler/check_match.vl:matchPinScrutCheck`). Moves to a per-key check of the
  scrutinee's type, as the brand rule's is, with INST I3.
- The instance states S7.2's kinds as `compiler/check_match.vl:matchScrutKindOk`, beside the
  template's dispatch in `checkMatchExprAtScrut`; one predicate once that dispatch reads it.
- T10.2's brand rule at an instance key is reported only once the program otherwise checks, since
  the keys are enumerated at elaboration. A key judges a union only where its chain of enclosing instances binds every parameter it names,
  so a nested generic called through a value that escapes its encloser is not judged. A declared generic's default key at an unwritten empty list is a guess, which
  reports nothing, where a hole function's is the program's and is judged. Removed when a nested
  instance's key carries its encloser's bindings, and
  a declared generic's default key is the program's as a hole function's is.
- Legacy: the elaboration re-checks each instance's body and the reader prefers its record
  (`compiler/emit_elab.vl:elabNodeTyAt`, `compiler/emit_elab.vl:elabNodeTy`, picked by
  `compiler/inst_src.vl:instSrcOf`); removed by INST I3. It still decides a literal's width
  where the template records the default ([`hole-infer`](../hole-infer/README.md) names those
  positions). A node of a nested hole lambda read at its header's key is open under
  substitution: it is typed only at the lambda's own key. That key's parameter rows come from the
  header's key only where the lambda is delivered at a hole that closes to a function type there;
  elsewhere they fall back to the lambda's own call demands (a curried inner lambda, a nullable or
  union arrow, a record or list literal, a hole or generic callee instance, a declared hole
  function in between, a loop variable). The re-check walks the body with the first check's
  statement steps (`compiler/check_narrow_flow.vl:bodyWalkOpen`) and keeps its own clobber ledger,
  but its loop does not set the statement block (`chkStmtBlk`) or the return-tail flags
  (`retTailPos`, `markValDiscard`, `spineAt`) the first check's does.
- Legacy: an instance's re-check of a nested declaration declares what its body read where it is
  declared in the encloser's instance: the bindings, and the path narrowings it keeps (spec
  [N5.3](../../spec/narrowing.md#n5-3), decided by `compiler/check_narrow_flow.vl:crNestKeptPathRows`)
  (`compiler/check_elab_cap.vl:elabNestNote`, `compiler/check_elab_cap.vl:elabSnapDeclare`). A
  declaration reads an encloser's hole through a read narrowed out of storage that names it
  (`compiler/emit_elab.vl:elabSubtreeReads`), so it is keyed under the encloser's instance (a test
  decided per instance, above). Removed by INST I3.
- A refusal the template derives from a per-instance narrowing still stands: a `match` over a
  field read narrowed by a layout `is`, in an un-annotated function called with an `A`
  (`{ n: i32 | string }`) whose closure loses the field. And a field read of a binding one
  instance narrows by name to another layout is read at that layout (`narrowed read`), the
  integration branch's union-of-slots read. Removed when the checker's narrowing is keyed per
  instance (INST I3).
- A declaration holding a test decided per instance raises no dead-test warning, nor the
  impossible-test finding, for any test in it, a closed operand's included; a test checked before
  the flagging one is still decided by the template. Removed with the legacy reader below.
- Legacy: in a test decided per instance a node's type is its instance's re-check record
  (`compiler/emit_ty_canon.vl:nodeTyInOf` through `compiler/check_elab_cap.vl:tplTyAnswers`,
  `compiler/emit_classify.vl:readTypeVerdictGo`); a reader of the template's stamp or column that
  bypasses `nodeRepTyAt` and `nodeTyAt` (`nodeRepTyIxOf`, `nodeTyIxOf`, `fnInferredRetTy`) still
  reads the template there; removed by INST I3.
- Legacy: a list `map` or `filter` loop over a callback value is keyed at the value's built type
  (`compiler/ir_build.vl:mfLoopSig`), but its plan still reads legacy's per-node key
  (`compiler/wasmEmit.vl:mapFilterPlanOf`): its refusal when that key is not interned, the null-unit
  test (`mfNulUnitToRef`) and the open-parameter refusal (`MF_CB_OPEN`) follow a binding to its
  initializer at the read node, and a value whose built type is open or names no interned key is
  keyed by that reader. Removed when the plan takes the builder's key.
- Legacy: other adoptions retype a node outside `litAdoptTyNote`: a numeric literal's width per
  instance (`compiler/check_elab_cap.vl:adoptTyNote`), a built literal
  (`compiler/check_fit_rules.vl:builtTyStamp`), and the column alone for a float or radix literal
  join (`compiler/check_relate_core.vl:joinFloatLitTails`, `compiler/check_fit_rules.vl:radixLitAdoptWidth`)
  and a `??` filling a hole (`compiler/check_relate_core.vl:fillCoalHoleNodes`,
  `compiler/check_relate_core.vl:fillJoinRebank`), and a function-value join, `??` or fresh lambda
  (`compiler/check_assignable.vl:fvaAdaptJoin`, `compiler/check_assignable.vl:fvaAdaptCoalesce`,
  `compiler/check_assignable.vl:fvaLamFreshAt`); removed by INST I3.
- Legacy: an optional call's guard whose receiver an instance closes with no `null`
  (`compiler/inst_ty.vl:optGuardRecvClosed`, read by the type reader and the lowering) is lowered as
  its call by each IR position that asks (`compiler/emit_plan_null.vl:optGuardCallOf`: a valued
  `if`, a tail `if`, a printed union, a chain link); the legacy emitter never asks. Removed by INST
  I3's substitution build, which builds the instance's node, not the template's guard.
- Legacy: an arm of a call through a tagged set takes its member's signature result at the
  site's argument columns where every variable in it is bound by the enclosing declaration's key
  (`compiler/check_relate_core.vl:memberRetTermAt`). An instance walk re-types the arm's column with
  its own closed result, and an arm whose result holds a variable that key does not bind (a
  function value handed in, which fn-param-key still keys at its own open type) keeps that result
  (`compiler/check_fn_tag.vl:ftArmBind`); removed by INST I3.
- Legacy: mono clones and re-checks each instance and re-runs collect passes over what it minted,
  and the IR builder builds from the clone (`compiler/emit_mono.vl:monomorphize`); removed by INST I2
  for declared generics and INST I3 for hole functions.
- Legacy: a function value whose read at its instance names no slot keeps mono's clone
  (`compiler/inst_ty.vl:instHeaderValueSlot` answers -1, `compiler/ir_build.vl:cloValueFeOf`
  declines); removed by INST I2.
- Legacy: which instance a column read answers depends on a frame its caller set in global state
  (`compiler/check_node_tys.vl:nodeTyInstEnter`); removed by INST I1. A read handed a frame takes
  its base type at that frame (`compiler/emit_capture_frames.vl:scopeTyAt`, the union pin
  `compiler/check_union_inst.vl:unionPinReadTy`, an un-annotated lambda's result
  `compiler/emit_fn_ret_kinds.vl:lambdaCheckedRetTy`). Two reads beside it still answer at the
  current frame: a minted copy's fallback to its source (`compiler/emit_elab.vl:elabCheckedTyOf`),
  because a lambda under its header's key leaves its records in the header's frame, not its own;
  and a parameter's annotation fallback (`compiler/ir_build.vl:paramCheckedTy`), which reads as
  legacy's valtype does. A frame of -1 means the current frame.
- The instance key carries storage and delivered-rep entries beside the solved types, so storage
  can split or merge instances. A union-member copy is keyed by a `$rep.<i>` entry at its member
  (`compiler/emit_elab.vl:elabStorageEntries`, from `compiler/check_union_inst.vl:unionInstNote`'s
  per-argument note); its re-check decides tests of that parameter as it does a type variable's.
- Legacy: a parameter a root call hands a tagged function set keys at the closed arrow the call's
  bind row solves, and the set legacy storage is decided from is a `$fs.<i>` entry beside it
  ([`fn-param-key`](../proposals/fn-param-key.md), `compiler/fn_param_key.vl:elabFsEntries`); removed
  by FNREP R4. An untagged set and a call inside an instance still key at the argument's own open
  type.
- A copy of a declaration that binds nothing has no key where no root walk keyed a call to it,
  and its slot builds mono's clone. Keying it waits on lifting mono's copy decision
  (`compiler/emit_mono.vl:monoMakeInstanceGo`, which reads pins under the instance being walked)
  into one predicate `elabRun` also reads; minting it at the demand instead is refused for its
  late demands.
- Legacy: `compiler/check_union_inst.vl:unionPinReadTy` types the reads of a union-member copy
  that has no key (one under a keyless walk); removed when those walks are keyed.
- An annotation node at a keyed frame the elaboration recorded no type for reads its template type
  (`compiler/emit_capture_frames.vl:scopeTyAt`), so an annotation naming a type parameter bound to
  a generic function stays open; `compiler/emit_classify.vl:letBindTy` holds such a binding at its
  own type. Removed by INST I3's substitution.
- A hole lambda delivered at a wider numeric result takes that result from the bounds its slot walk
  reaches (`compiler/emit_elab.vl:elabLamDeliveredNumRet`, the slot fallback beside the wide twins);
  a delivery site the checker's adapter rewrote is bounded at the type its value enters the adapter
  at (`compiler/check_core_state.vl:fvaAdaptedFrom`); a recorded type still holding a hole or a type
  variable leaves the site unbounded. A hole value is adapted from its maker's instance only where
  `compiler/check_assignable.vl:fvaHoleInstTy` resolves it to the maker's one returned lambda through
  `const`s and calls; elsewhere one instance delivered at two results shares one closure. The
  delivered result belongs in the key, I3's substitution, which deletes the fallback, the twins,
  `fvaHoleInstTy` and the slot walk's read of `fvaAdaptedFrom`.
- An `if` or `match` value under a declared union destination is typed at the fieldwise value join
  of its arms (`{f: i32 | T}` for `{f: i32} | {f: T}`), not at the destination: a join over runtime
  values that records the fold rule; removed by [value-join](../proposals/value-join.md), which
  types such a value at its destination. The flow merge of a place's narrowings
  (`compiler/check_narrow_flow.vl:narJoinTys`) joins them as values the place holds: apart, each
  record a member.
- `compiler/check_tp_join.vl:markTpJoinApart` re-marks a return join and an arm join apart after
  they are formed, at their top level only: a second writer of the mark. Deleted once every caller
  asks its join for the rule (`joinTysRule`) instead.
- The caller's rule still enters `joinTysAcc` through the one-shot `njApart` global, which it reads
  once; inside, the rule is a parameter. Removed when each caller passes the rule.
- An unwritten empty list has no "none yet" element type, so a key cannot tell a defaulted type
  parameter from one bound by such a list, and `is K[]` on it is decided per instance.
- The invariant (instance type equals substituted template type) is not checked mechanically; the
  substitution shadow reports where it fails.

## Detail

Planned level-2 topics (pages arrive when the matching docs/internals pages move here):
- instance-keys: from `docs/internals/per-instance-identity-2026-11.md`, `docs/internals/nested-per-encloser-2026-11.md`
- elaboration: from `docs/internals/per-instance-result-design.md`
- mono-clone (legacy): from `docs/internals/monomorphization-design.md`
