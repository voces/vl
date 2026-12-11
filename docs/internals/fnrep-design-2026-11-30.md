# FNREP: function-value storage decided once, over whole-program IR — design, 2026-11-30

Status: design, docs only, nothing built. Lane FNREP-DESIGN. It is the plan for FNREP's
builders (COV-CLOS-3, COV-UNION), who start after lane 1's W1. It expands review §4.1
([soundness-architecture-review-2026-11-30.md](soundness-architecture-review-2026-11-30.md)) and
the coordinator's refinement on voces/vl#11060 (2026-11-30): the fact is `fnRep(class, S)`,
`Bundle` is in R2 from the start, an unvalidated member/signature pair gets a trap stub, and the
generator is the gate for R1 and R2. Facts below were read at master `296145af`. Figures from
lane CENSUS's P3 run are its own, from its final note ([`refactor-notes/2026-11-30-p3-all-closure.md`](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/refactor-notes/2026-11-30-p3-all-closure.md)
on branch `census-p3`, measured on `8fe1c97da`).

## 0. Today, as it lowers

| storage | value | call | who builds it |
| --- | --- | --- | --- |
| Direct | nothing; the callee is known | `call $f` | mono's callback bake and devirtualization (§2) |
| Tag | an `i32` member id of a closed set; `F \| null` is an `i32 \| null` box (`RTagClo.tcBox`, `RCloTag.ckBox`) | an `if` chain of direct arm calls (`tagDispatchArms`, `wasmEmit.vl:22305`) | `fnTagDecide`, then `fnTagRedecide` |
| Closure | `(ref $closure)`, the one fat-pointer struct `{env: structref, id: i32, decl: i32}` (`tsClosure`, `emit_sections.vl:5884`) | `call_indirect $fnsig` on `id`; the signature is the call's, not the struct's | the IR builder (`RMakeClo`) |
| Bundle (D14841, D15144) | an anonymous VL record `{c0, …, ck}`, one closure per signature (`bundleRecordTyOf`, `emit_elab.vl:3974`) | the first `c<k>` whose sealed parameters equal the call's (`bundleFieldOfCall`, `emit_bundle.vl:110`) | elab's bundle facts, mono's pins (`bundle-record-value-2026-11.md`) |

Two facts the design leans on. The closure struct is **signature-free**: every closure, whatever
its signature, is one heap type, and only the call names a `$fnsig`. And the bundle is already the
owner's semantics (D3975, 2026-10-15;
[spec T9.5](../spec/functions.md#t9-5)): a value called at several signatures holds one instance per
signature, never a widened join and never one instance picked for both. FNREP keeps that
semantics and changes who decides it and where.

## 1. The fact, the layout and the moves

### 1.1 Places, classes and S

A **place** is anything that holds a function value in the built IR: a local (binding or
parameter) of one `IrFn` instance, a module global, a capture cell, a function's result, and the
three container rows, keyed by row and not by value: a record row's field, a list rep's element,
a map rep's value. The container rows are context-insensitive by design (rulings of 2026-11-16 and
2026-11-19: "the slot store is context-insensitive"), so every `{f: …}` of one row shares one
field place.

A **class** is an equivalence class of places under the moves of §3.2. Its **members** are the
function declarations (top-level, nested or lambda) whose references flow into it. Members are
declarations, not instances: the instance is chosen per signature (§1.3).

`S(class)` is the set of **call signatures** of every call through any place of the class. A
signature is a sealed `TyFunc` index with literal-widened parameter types, compared with
`tySameSealed`: the equality `bundleFieldOfCall` uses today. Not subtyping. S is sorted by
`cloSigKeys` order so two classes with one S agree on field order. S is closed before layout
because the IR of every function exists when the pass runs (W1).

A call whose signature is a subtype of a component's (it passes an `i32` where a component takes
`i32 | null`, say) is a **different element of S**, with its own component and its own member
instances. It is never a coercion at the call, and never a pick of the nearest component
(coordinator ruling (i), 2026-11-30).

### 1.2 The rep

`fnRep(class, S)` is one of:

| rep | when | value | `\| null` |
| --- | --- | --- | --- |
| `Direct(m)` | one member, no captures, no extern reach | nothing (an `i32` 0 where a slot must exist) | an `i32` 0/1 presence flag |
| `Tag(m₀…mₙ)` | a closed set of members with no captures | the class's member index, `i32` | niche: `-1` |
| `Closure` | a member captures, the class reaches an extern, or it is ruled open | `(ref $closure_k)`, k = \|S\| | `ref null` |

The coordinator's statement allows each component of a Bundle its own kind. In practice the
kind is a fact of the **member set**, which is the class's, not the signature's: whether a member
captures, and whether the set is closed, does not depend on which signature it is called at. So
one class has one kind, and S only multiplies the dispatch. That gives the layout below, in which
a Bundle costs no extra allocation and no extra load per call. A per-component kind is not needed
by any shape read for this note. R1's shadow measures the need (§3.3, column `mixed`). The
question reopens only on a measured fuel or allocation gate that a per-kind layout would pass and
this one fails, never for elegance (coordinator, 2026-11-30); a per-kind layout would then be a
struct of per-kind fields.

### 1.3 Bundle's layout

| kind | \|S\| = 1 | \|S\| = k ≥ 2 |
| --- | --- | --- |
| Direct | nothing | nothing; a call at `sᵢ` is `call $m@sᵢ` |
| Tag | `i32` member index | the same `i32`: one member index serves every signature; a call at `sᵢ` dispatches over `m₀@sᵢ … mₙ@sᵢ` |
| Closure | `$closure_1 = {env, id₀, decl}`: today's `$closure`, unchanged | `$closure_k = {env: structref, id₀: i32, decl: i32, id₁ … id₍ₖ₋₁₎: i32}` |

`$closure_1` is today's struct, so k = 1 is not a new case, and `$closure_k` extends it by
appending fields, so it can be declared a WasmGC subtype of it. One heap type per k, not per S: the struct carries ids, and the `$fnsig` is the call's, as today. A struct
row whose field holds a class of rep `Closure` with k signatures types that field `(ref
$closure_k)`; a Tag field is `i32`. Layouts are final after the pass, as review §4.1 requires.

The `env` is shared by every component. That requires the instances of one lambda at several
signatures to read one env struct: the env is keyed by the enclosing instance the lambda is lifted in, not by the lambda's own signature.
Captures come from the enclosing frame, which is at one instance, so a capture's type does not
vary with the lambda's own signature. The maker ruling (2026-11-16) already says "environment
captured once".

That holds within one **enclosing** instance, not across them (COV-CLOS-3's review). A lambda
nested in a hole or generic function is lifted once per enclosing instance, and its capture types
differ between those: in `function run(a) { const f = (x: i32) => a(x); … }` called as
`run(hdbl)` and `run(gid)`, `a` is a tag in one instance and a closure in the other. The two
lambda instances' values join one class wherever they meet a context-insensitive row (one field,
element or map-value row). The class then holds two instances of one lifted declaration with
different env struct types. `$closure_k`'s `env` is `structref`, so the value is well-typed. Only
a reader that casts the env to a concrete type keyed by the **declaration** instead of the
instance would be wrong. So the lowering casts an env by the instance its `id` names, never by
`decl`, and R1 counts these classes (§3.3, column `env`). A non-zero count is expected.

Today's anonymous bundle record (`{c0, …}`) is retired by this layout at R2, along with its row in
the union (`bundle-map-union-2026-11.md`'s map of bundle records of different signature sets: under
FNREP every store into one map value row is one class, so the map holds one S, and the union of
records has nothing to hold).

### 1.4 The moves

- **A reference flows in** (`RFnId`, `RMakeClo`, a named function read as a value). For member m
  entering a class of rep R and signatures S:
  - Direct: nothing.
  - Tag: `i32.const index(m)`.
  - Closure: `struct.new $closure_k (env, table(m@s₀), decl(m), table(m@s₁), …, table(m@s₍ₖ₋₁₎))`. One
    allocation, whatever k is.

  This is "a write fills every component": each member's instance at each signature, as the
  2026-11-19 ruling's "every write into the slot, through any alias, fills every signature".

  **The write path's cost.** `$closure_k` is immutable, so re-pointing a binding (`b = g`) to a
  new member builds a new value, as today's bundle record does. The allocation is a creation's,
  not a write's: a copy between two places of the class (`b = a`) is the identity and allocates
  nothing. For a member with no captures the value is the same every time, so it is a module
  constant, one immutable global per (member, S), and the creation allocates nothing. The key is
  S, not k: the fields are `table(m@s₀ … m@s₍ₖ₋₁₎)`, so two classes with one k and different S
  hold different ids. Its initialiser is a constant `struct.new` with a null env. Only a
  capturing member allocates, once per creation, which today's closure also does. Tag and Direct
  classes never allocate. So whether a class is re-pointed is not the axis that costs; whether its
  members capture is, and that cost is today's.
- **Instancing at the class's signatures.** Every pair (m, sᵢ) the checker validated gets an
  instance `m@sᵢ`, built for the class whether or not today's pipeline would have built it. Today
  a hole or generic member stored as a tag or baked as a callback is never instanced at its
  delivery signature, so under all-closure it has none: that is CENSUS's 481 `sig1` losses
  ("closure value unfixed" 272, generic-as-value 157). So `ir_fnrep` demands the missing
  instances from mono (INST's substitution once I2 lands), builds their IR, and repeats the
  unification over the new places until no instance is added (§3.2). The validated set is the
  checker's: the calls it checked at sᵢ with m among the values its flow says reach them.
- **The trap stub.** A pair the checker never validated has no instance. Its slot gets
  `__fnrep_unvalidated_<sig>`, one function per signature, whose body is a bare `unreachable`, so
  a `--names` trap banner names it (Closure: its table index; Tag: its dispatch arm). It is not a
  check refusal (#11060), and it prints no message (coordinator ruling (ii), 2026-11-30). Reaching
  one is a compiler bug: the checker's flow said m never reaches a call at sᵢ, so it never
  validated the pair, and the coarser class rule put m there anyway. The generator gates a reached
  stub as clause 1 (§3.4). R1 counts stubs.
- **A move between two places of one class** (copy, argument to parameter, return to result,
  field, element or map-value store and load, capture, global read and write, `irConvert`) is the
  identity. There is no id-to-closure conversion, no holder walk, no delivery position, and no
  `recFreshConvert*` id arm, because both ends have one rep by construction.
- **A call** at sᵢ through a place of the class: Direct → `call $m@sᵢ`; Tag → the arm chain over
  the members at sᵢ, keyed by the member index; Closure → `struct.get $closure_k id_i`, then
  `call_indirect $fnsig(sᵢ)` with `env`. The index i is static, because S was collected from these
  calls.
- **Equality** (`==` on function values, `RClosureEq`): Tag compares indices; Closure compares
  `env` and `decl`, as today; Direct is the presence flags. Components never enter it. A Tag
  index is per class (m can be index 0 in one class and 2 in another), so the two operands of a
  function-value `==` are a move (§3.2): they are always in one class, and the compare is sound
  by construction. The alternative, comparing Tag values by `decl` through a per-class table, costs
  a load per operand and keeps the classes finer; it is the fallback if R1 shows the join demotes
  a class that matters to fuel.
- **Leaving the class.** Only an extern, or a place ruled open, has a rep the class does not
  choose. Such a class is `Closure` (rule above), and an extern's parameter is `$closure_1` at its
  own signature, so the class's call set includes it and the boundary is the identity when k = 1.
  A Closure class with k ≥ 2 that reaches an extern projects: at s₀ it is an upcast (the
  subtype prefix), at any other sᵢ `struct.new $closure_1 (env, id_i, decl)`.
- **Into a union with several function arms** (§1.6). The arm depends on which member is held
  at run time, so the move picks per member: Tag dispatches on the index, Closure maps `decl` to
  the arm, and each arm's payload is built at that arm's rep. That is today's `tagBoxReady` /
  `tagBoxDispatch`, kept and read off `fnRep`.

The extern projection and the union-arm injection are the two conversions the design keeps,
each at one place kind.

### 1.5 Cost model

| | today | FNREP |
| --- | --- | --- |
| a call through a Closure class | `struct.get id` + `call_indirect` | the same |
| a call through a Bundle (k ≥ 2) | `struct.get c<i>`, `struct.get id`, `call_indirect` | `struct.get id_i`, `call_indirect`: one load fewer |
| building a value at k signatures | k closures and a record: k + 1 allocations | one allocation of k + 2 fields; none for a member with no captures (a module constant) |
| Tag and Direct | as today | as today |
| module | | one stub function per signature that needs one, and the instances `m@sᵢ` mono already builds |

So the one cost FNREP adds is precision. Unification is coarser than today's per-site decision.
A set that today is Tag or Direct at a site becomes Closure when its class meets a capture or an
extern, and so pays an allocation and a `call_indirect` for a direct call. That price is measured
by R1 (column `demote`) before any lowering moves, then per R2 step on self-compile L2 fuel. The
compiler holds few function values, and P3 measured it: all-closure moves L2 by +0.004%. So L2
does not price FNREP's demotions. Nor does `bench/algorithms/lambda-hot`: P3 found it
byte-identical under all-closure, because SP-037 lambda lifting (`ir_lift.vl`) turns its `const`
lambda into a plain function, so no value call remains. **No bench prices a value call today.**
One lands in `bench/`, under its per-benchmark fuel ratchet, before R2a (coordinator,
2026-11-30): a hot loop calling through a parameter, a field and a list element of a two-member
set, and a `sig2` variant calling one value at two signatures, so Bundle's dispatch is priced too.
Its baseline is written on master as it stands, so each R2 step's change on it is a graded
number.
Restoring a demoted class to Tag or Direct is later work, an optimization graded by fuel, never a
capability: Closure is a correct rep for every class.

### 1.6 Union unboxing (lane COV-IS)

COV-IS's built design keeps every union at `(ref null $uBox)`: an id-carrying record subtypes the
tag-only `$uBox` root, and every other payload sits in `$uBoxP`
([union-unboxing-design-2026-11.md](union-unboxing-design-2026-11.md) §3, "Built differently").
A function arm is a non-record arm, so:

- **Each function arm of a union is its own place**, a field of the box, with its own class. Its
  box tag stays the arm type's (`cloSigSlotTag`'s band), so `is ((i32) => i32)` tests the arm, as
  today.
- With **one function arm**, putting a value in it is a move: the value's class and the arm's
  are one, and the payload is the class's rep.
- With **several function arms** (`((i32) => i32) | ((string) => string)`), putting a value in
  is the union-arm injection of §1.4. Each arm's class receives the members that can land in it.
- A Closure class's payload is in `$uBoxP`, as a closure is today. A Tag or Direct class's `i32`
  payload is boxed under **the function arm's tag**, never the scalar `i32` tag, so `F | i32`
  still tells a member index from a number under `is`.
- `$closure_k` does not subtype `$uBox` and carries no variant id. Making it a direct subtype
  (saving the payload box) is possible later, with the same field-0 discipline records follow, and
  it is not part of R2.
- `F | null` is not a union box in any rep (§1.2's null column), so FNREP retires the `i32 | null`
  box that `RTagClo.tcBox` and `RCloTag.ckBox` carry today.

No change to COV-IS's ids, layouts or steps is needed. The two meet at the union-arm injection,
which flips with fields (R2b), since a union arm is a field of the box.

## 2. Hidden deciders

Read at `296145af` by a code survey. The `ftCommit` channels, and the attribution of P3's 36
tag-only clause-1 programs to them, are CENSUS's (P3's final note, §Hidden deciders). A
decider is anything that chooses id, closure, bundle or direct for a place. "Re-derives" means it
decides without asking the canonical query, `fnSetRep` / `fnTagTyIsTagged`
(`check_fn_tag_facts.vl:23`, `:28`), the only readers of `fnTagged`.

The canonical query is read at about 111 `fnTagTyIsTagged` sites and 76 `fnTagSetIsTagged` sites
(grep, definitions excluded). Under FNREP every one becomes `fnRep(class)` or goes.

### 2.1 The tag decision and its five write channels

`fnTagDecide` (`check_fn_tag.vl:427`) decides through `ftTry`, `ftPlan`, `ftApply` and
`ftCommit` (`:1313`). `ftCommit` writes storage through `fnTagged` and five more channels:

| channel | written by | read by | deleted at |
| --- | --- | --- | --- |
| `fnTagged` | `fnTagMark` (`check_elab_cap.vl:5246`) | `fnSetRep`, then ~187 sites as above | R4 (its last reader goes at R2d) |
| `fnTagRet` | `fnTagRetMark` (`check_elab_cap.vl:5283`) | `fnTagRetIsTagged` at `check_elab_cap.vl:1115` (`elabMakerOpen`), `emit_classify.vl:15341` (`fnReturnsClosure`: a tagged result is not a closure, so it is an i32), `emit_mono.vl:10354`, `:24594` (a maker's result instance) | R2a: a result is a call-boundary place. **The measured hidden decider:** with only `fnTagMark` off, 20 programs build invalid modules (`expected i32, got (ref N)` in a maker's `return`), and skipping `fnTagRetMark` alone makes all 20 run (CENSUS) |
| `fnTagBind` | `fnTagBindNote` (`:5199`) | `fnTagBindHolds` (`emit_classify.vl:4335`), `fnTagBindReadSet` (`emit_mono.vl:14473`, `:14824`) | R2a for uncaptured locals; R2d for cells |
| response re-typing | `nodeTySetGrow(resp, respTy)` in `ftCommit` | every reader of the node's type | R4. The type stops carrying storage, so the re-type has nothing to write |
| `fnTagArms*` | `ftBuildArms` (`:2298`), `ftBuildArmsAt` (`:2310`), `ftBuildValueArms` (`:1574`) | `fnTagArmsAt` (`check_elab_cap.vl:5136`), 16 reads in check_elab_cap, check_fn_tag, emit_mono and wasmEmit | R2a. The arms of a Tag class are its members at each call's signature, computed by the pass |
| `ftLeafTys` | `ftCommit` | guarded, not a decider (CENSUS) | R4, with its writer |

Side writers in the same decision: `fnTagHeldNote` (`check_elab_cap.vl:4632`, a held list or `let`
written as an i32 list); `fnCloCoerceNote` and `fnCloCoerceSetNote` (`check_core_state.vl:1399`,
`:1412`: a tagged one-member set delivered to a closed type as its member's closure);
`fnTagEtaWant` (`check_fn_tag.vl:741`). They all go at R2 when their place kind flips: a
one-member class is Direct or Tag by §1.2, with no coercion. `fnTagDecide` never makes a
singleton Direct (it tries singletons in a second pass, `:498`–`:664`, and may tag them).

### 2.2 The late decision

| decider | reads | writes | deleted at |
| --- | --- | --- | --- |
| `fnTagRedecide` (`check_fn_tag.vl:793`) | `fnTagDecide` with `ftLate` | the tag facts again; `ftNeverTag`; return codes 0/1/10/20/40 | R3 |
| `elabPrepare` round loop (`emit_sections.vl:4948`, `ELAB_TAG_ROUNDS = 16` at `:4943`) | `elabMintFacts() > 0` | reruns `fnTagRedecide` | R3 |
| `elabMintFacts` / `elabMintFactsPass` (`emit_elab.vl:5504`, `:5532`) and 15 more `elabMint*` (17 in all, all in emit_elab.vl) | the elaboration's instances | `mint*Note` facts (13 in `check_mint.vl`): return (`mintRetNote`), parameter forwards (`mintParamFwdNote`), parameter sets and seeds, call facts (`mintFactNote`), stores (`mintAliasNote`, `mintStoreNote`); plus `mintLamClosedNote` from `elabEnqueueAt` | R3. Their readers are almost all in `check_fn_tag.vl`; `mintCallSoleSet` is also read in emit_mono (3) and `wasmEmit.vl:22209`, `mintSeedWideOfParam` in `check_inst_keys` |
| `elabSetRepKeysCheck`, `elabBuiltFieldTagged`, `elabSlotBundleFacts` (after the loop, `emit_sections.vl:4998`–`:5026`) | the settled tags | rep keys, field tags, slot bundles | R3, R2b (field tags), R2c (slot bundles) |

### 2.3 The bundle deciders (re-derive from the AST)

None of these asks the tag query, except `elabCallBundleSigsFrom` (`emit_elab.vl:12022`) and
`elabCallRecord` (`:10586`). Under FNREP a bundle is a class with |S| ≥ 2 and nothing else.

| decider | reads | writes | deleted at |
| --- | --- | --- | --- |
| `elabBundleSigNote` (`emit_elab.vl:11942`) | member kinds, `elabNestedInClosed`, `elabBundledBeside` (a scan of every set); assumes "a set holding a nested fn is no tagged set's" | `elabBundleSigs`, `elabLamSigs` | R2a |
| `elabCallBundleSigsFrom` (`:12005`), `elabArgRepFrom` (`:13759`), `monoMakeInstanceParams` (`emit_mono.vl:8836`) → `bundleParamNote` | `elabBundleSigs`, `elabDeliveredBundleSigs` | a parameter's bundle signatures and rep | R2a |
| `elabReturnedBundleSigs` (`:10565`), `elabHolderRecordNote` / `elabHolderRecordWith` (`:9974`, `:9984`, D15144) | `elabBundleSigs`, read counts | `elabHolderRecs`, read by `holderRecordSigs` (`emit_classify.vl:3208`), `letCellKindGo` (`:3408`), `holderCallSigs` (`wasmEmit.vl:23705`) | R2a (results, locals), R2d (cells) |
| `elabMakerLamRecord` (`:10682`, the maker record, family C), `elabFnValueAt` (`:10717`) | `elabMakerRetLam`, `elabMakerCallsSigs`, the AST | `elabMakerLams`, `elabLamProducers`; ir_build's `deliver` (`:12212`, `:12230`) builds the record | R2a |
| `bundleRecordTyOf` (`emit_elab.vl:3974`) | signature lists | the record type; 16 callers in emit_elab, emit_mono, ir_build | R2d, with its last caller |

### 2.4 Direct, decided outside the tag fact

| decider | reads | writes | deleted at |
| --- | --- | --- | --- |
| `monoSpecializableCallbackName` (`emit_mono.vl:22959`) via `monoDeclIsAssigned` (`:18011`) | plain `=` writes, `exprIsClosure`, capture count | a Direct callback bake, or `call_ref` | R2a. The bake stays as an optimization over a `Direct` class (review §4.1), keyed by the class, not by `exprIsClosure` |
| `constLambdaPos` / `callRhs` (`ir_build.vl:8097`, `:8003`) | the AST: a `const` lambda with no captures and full annotations | a direct call | R2a. Correct today only because the pre-path tag dispatch runs first (an order dependence) |
| `elabSpecArgDecl` / `elabSpecDemand` (`elab_fn_id.vl:533`, `:547`) | the identity set; a singleton is Direct | `idSpecKeys` | R2a; canonical today |
| `ikStorageRows` (`check_inst_keys.vl:597`) | member count; reports "direct" for one member even when tagged | a diagnostic | R4 |

### 2.5 The IR's readers that decide from the rep

These infer id or closure from the rep's shape: `i32` against `RClosure`. `rtGo`'s `TyFunc` arm
(`emit_rep.vl:5300`) derives that shape from `fnTagTyIsTagged`. So these are correct only while
every rep is minted after the final decision. **None of P3's 36 sits here** (CENSUS, measured):
20 are `fnTagRet` (§2.1). The other 16 are runtime signature mismatches that fail with every
`ftCommit` store skipped and in the full all-closure variant, so they are not a decider. They are
closure-path clause 1, listed in P3's residue with 2 silent wrong values. So the rep-shape readers
here are latent: correct today because every rep is minted after the decision, and deleted at R2
because the order they rely on goes.

| decider | reads | writes | deleted at |
| --- | --- | --- | --- |
| `convertKindOf` → `tagCrossOf` / `tagCrossTakes` (`ir_build.vl:23260`, `:23292`, `:23317`) | `repPrim == "i32"` vs `RClosure`; `tagSetTyPast` (`wasmEmit.vl:2271`) checks only that a set exists | `CONVERT_TAGCLO` / `CONVERT_CLOTAG` → `RTagClo` / `RCloTag`, lowered at `ir_lower.vl:2281`, `:2317` | R2d. A move inside a class is the identity (§1.4) |
| `recFreshConvert` / `recFreshConvertAt` (`ir_build.vl:23101`, `:23143`; 3 + 4 call sites) | `ftValueConvertKind` (`check_fn_tag.vl:1468`), row layouts | a field-by-field copy through `irConvert`, so its id arms are the TAGCLO ones above | R2b (fields), R2c (elements) |
| `recCopyCrossesTag` (`emit_plan_coerce.vl:369`), `boxRecordIsTagSet` (`:147`) | `idRep(fr)` vs `RClosure`; `rdKind == "i32"` | routes to `recFreshConvertAt`; a nullable `i32` union | R2b |
| `tagCallee` (`ir_build.vl:17114`) | a variable's, capture's or global's rep against `exprRepOf`; an `Index` planned as `RClosure` read at i32 (`:17178`) | the callee read as an id | R2a–R2d, per the place kind it reads |
| `tagBoxReady` (`ir_build.vl:17070`) | `repNodeAt(dst) is RBox`, two or more ids, and each member's value arm naming an instance at its arm; excludes a singleton (`:17077`), unlike `fnTagDecide` | `tagBoxDispatch`: a tagged set delivered into a union with several function arms | not deleted: it becomes the union-arm injection (§1.4), reading `fnRep`, at R2b |
| `exprPrePathWhy` (`wasmEmit.vl:19259`), `taggedNameCloValue` (`ir_build.vl:22963`) | `fnTagArmsAt`; `exprTypedTagId` plus a leaf check | the pre-path tag dispatch; a tagged name read as a closure | R2a; R2d |
| `repIdGo`'s `TyFunc` arm (`emit_rep.vl:1786`) | `fnTagTyIsTagged` in mode `mv` only; other modes key a tagged function by its spelling (unverified) | the rep hash key | R4. Flagged for R1: a key that disagrees with the rep is a hidden decider if it is real |

Also read and canonical, so not deciders: `exprIsClosure`, `ifExprRefKind`, `nicheReadRefOf`,
`blockTailIsClosure`, `fnHandsBackTaggedParam`, `letHeldTyOf` (emit_classify.vl);
`callRefSplitKind` / `closureCallSetSplits`. Each becomes a `fnRep` read at the step that flips its
place kind. `fnTagChoiceOfTy` (`check_elab_cap.vl:3912`) requires two or more members, a third
singleton rule beside `tagBoxReady` and `fnTagDecide`.

### 2.6 The eta adapters

`fvaAdapt` (`check_assignable.vl:6448`) and 121 more `fva*` functions (96 in check_assignable.vl;
the rest in check_ty_relate, check_annot_resolve, check_core_state, check_fn_tag_facts and five
single files). Eligibility is re-derived from member count and the AST (two or more named,
non-generic members); the build is gated by `fnTagEtaAt`, which `fnTagDecide` fills. An adapter
exists to deliver a tagged set where a closure is wanted. Under FNREP both ends of that move are
one class, so it has nothing to adapt. Deleted at R2d, with the last `RTagClo`.

### 2.7 What each step deletes

| step | deletes | hold count |
| --- | --- | --- |
| R1 | nothing (shadow) | — |
| R2a | `fnTagRet`, `fnTagArms*` and `fnTagBind` for uncaptured locals; the parameter and returned bundle deciders; `constLambdaPos`'s own Direct rule; the callback bake's `exprIsClosure` key | 1,870 |
| R2b | `recCopyCrossesTag`, `boxRecordIsTagSet` (and `tagBoxReady` is rewritten as the union-arm injection), `recFreshConvert*`'s field arms, `elabBuiltFieldTagged` | — |
| R2c | `recFreshConvert*`'s element arms, `elabSlotBundleFacts`, the map bundle union | — |
| R2d | `tagCrossOf` / `tagCrossTakes` and the TAGCLO/CLOTAG convert kinds, the `fva*` adapters, `bundleRecordTyOf`, `fnTagBind`'s cell half, `monoCell*`'s storage arms | — |
| R3 | `fnTagRedecide`, the 16-round loop, the 17 `elabMint*`, the 13 `mint*Note`, `late-tags-baseline.txt` | — |
| R4 | `fnTagDecide`'s storage half, `fnTagged` and `fnTagMark`, the response re-typing, `ftLeafTys`, `ikStorageRows`, the key's `$fs.<i>` entry and the set the substitution binds a function-typed parameter with (`elabFsEntries`, `elabCallSetSolved`) | — |

**Hold count** (FNREP batch 1, coordinator ruling 2026-12-03): the classes the decision keeps at
today's storage, summed over the `held-*` reasons of `fnrep-shadow.vl --holds` (the closures
corpus and the self-compile), not counting the `held-foreign-<callee kind>` lines,
which split `held-foreign-call`. A step's arms are deleted only once the holds of the classes they
serve are 0; R2a's serve every class the decision holds today, so none is deleted yet.
`scripts/fnrep-holds-check.sh` ratchets the counts against the change's base: a fall passes with
nothing written, a rise reds unless a `scripts/ratchet-ledger.d/` entry names row
`fnrep-holds:<reason>` with its exact rise (coordinator ruling, 2026-12-05, replacing the committed
baseline). `--holds --full` reads all of `tests/cases` (nightly).

**A relabel may name its rises** (coordinator ruling, 2026-12-03; ledger form 2026-12-05). When a
PR narrows one hold, the classes it no longer holds may fall to a later hold, so other reasons rise.
Such a PR names those rises in its ledger entry only if (1) the total falls or stays equal, (2) its
body carries the per-reason table (before, after, delta) with every rise matched to classes that moved out of the narrowed reason, the
same programs listed and no class decided differently, and (3) the shadow's `decide` rows show those
classes held before and after. A rise no relabel explains still reds. FNREP-10 (narrowing
`held-foreign-call` to builtin callees) was the first.

**A hold lift may raise the late re-type row ratchet by one mechanism only** (coordinator ruling,
2026-12-03). An FNREP hold-lift PR may raise `late-demands.vl`'s `fnrep re-type rows` only by rows
`fnrep N {…} why=nofact` over a set whose leaves are all `<lambda>`, which `fnTagMarkSwap` writes
when it marks the lambda leaves of a class the lift re-types (a two-leaf `{<lambda>,<lambda>}` set
included, coordinator ruling 2026-12-03 on FNREP-12). The body names each row (file, class,
mechanism), and each is retired at R3. A row of any other mechanism, or a re-typed program whose
output changes, still reds and needs its own ruling. FNREP-11 (`held-higher`) was the first: two
rows in `tests/cases/functions/fn-type-param-names-positions.vl`.
A named-function leaf is the same mechanism (coordinator ruling, 2026-12-03, on R4a): a row
`fnrep N {nine} why=nofact` in `tests/cases/closures/generic-fn-value-bare-return-and-alias-to-hole-param.vl`,
where R4a lifts `deliver() { return nine }`'s one-member result class. It is accepted on the same
terms and retired at R3.

## 3. R1: the shadow

### 3.1 Where it runs

`ir_fnrep` runs once, after W1's build-all and before lower-all (lane 1, COV-START). Before W1,
`claimFn` (`ir_build.vl:1292`) builds then lowers each function in turn, so no point in the build
holds every function's IR, and the analysis has nothing to run over. R1 lands after W1 merges.
It is a read-only pass: it reads the IR, writes its own tables, and changes no byte of the output.

**What W1 leaves lazy, and why R1 does not need it** (W1, #11069). Phase 2 builds functions,
start and init bodies and const cells. Closure thunks (`collectCloThunks`) and tail helper rows
(`gTailFnRows`) are still built after the bodies. R1 runs on W1b's IR as it stands, with no
"demand thunks in phase 2" step first:

- **A thunk** (`emit_sections.vl:6561`) forwards a table call to an address-taken function that
  takes no env parameter. Its parameters are its target's, and its result is its target's. In
  §3.2 it is the edge "a call through a value at s joins m@s's parameters and result", which the
  pass adds from the call and the member directly. The thunk holds no place of its own. What the
  pass does need is the address-taken set, `fnAddrTakenAt`, and the bodies record that in phase 2.
- **A tail helper row** is a runtime helper over one rep (a copy, a compare, a map operation). It
  moves a function value only within one container row, so it adds no edge between two places.
  The one thing a helper does that the pass models is a function-value `==` over two fields of one
  row, and those operands are in one class already.
- **The order is also R2's.** Under R2 the table entries are `m@sᵢ` and the stubs, both chosen by
  the pass, so thunks must be built **after** `ir_fnrep`. That is the lazy order W1 keeps. A thunk
  becomes one per (member, signature) that has no env parameter, not one per address-taken
  function. COV-START's W1a count of the thunk population is R2's baseline for that growth.

### 3.2 The unification

Union-find over places, with lazy call edges (a Steensgaard-style flow analysis; near-linear):

1. **Seed.** Each `RFnId` and `RMakeClo` adds its declaration to the members of its place's class.
2. **Moves** join two places: a copy or `let` initialiser; an argument with the parameter of a
   direct callee's instance; a `return` with its function's result, and that result with each of
   its direct calls; the two operands of a function-value `==` (§1.4); a store and a load of one field, element or map-value row; a capture with its
   cell; a global's writes with its reads; every `irConvert` and eta adapter, both ends.
3. **Calls through a value.** A call at signature s through a place adds s to its class's S and
   records itself on the class as pending. Each member m of the class, at s, joins its parameter
   places with the call's arguments and its result place with the call's result. When a member
   joins later, it is joined with every pending call; when two classes merge, the members and
   pending calls merge. The fixpoint is reached when no join happens, and it terminates because
   joins only merge.
4. **Rep.** Per §1.2, from the class's members, captures and extern reach.

`m@s` for step 3 is the instance of that pair. Where the checker validated the pair and no
instance exists, the pass demands one (§1.4), builds its IR, seeds its places, and continues: the
outer loop ends when a round adds no instance. It terminates because the pairs are drawn from a
finite set, members × S, and S only grows from calls the checker typed. Where the checker did not
validate the pair, it is a stub (§1.4), recorded and not joined, since a stub has no parameters to
receive anything. R1 prints the demanded instances (column `inst`) and builds none of them into
the output; R2a is the first step that does.

### 3.3 What it prints

Under `VL_FNREP_SHADOW=1`, one line per class with at least one call through a value or one
container place, then a summary:

```
fnrep class 12 places=param:3,field:1 members=lap.$0,inc S=[(i32)=>i32,(f64)=>f64] rep=closure k=2 stubs=1 today=tag:2,closure:1 verdict=sig2,mixed-today
fnrep summary classes=… direct=… tag=… closure=… bundle=… stubs=… demote=… promote=… lost=… env=… mixed=…
```

`today` reads each place's storage as today's compiler decides it: `fnTagged` on the place's set
for Tag, the bake for Direct, else Closure. The verdict columns:

| column | meaning | gate |
| --- | --- | --- |
| `lost` | a place today stores as Tag, and its set lacks a member that flows into its class | **0 outside filed rows.** Each one is a lost write (the generator's lost-write family), a clause-1 candidate, reported to the coordinator with its program |
| `mixed-today` | one class whose places today take two storages, joined by a conversion | counted; each is a conversion R2 deletes |
| `sig2` | \|S\| ≥ 2 | counted; compared with P3's 617 |
| `demote` | today Tag or Direct, class Closure | counted; it is the fuel price |
| `promote` | today Closure, class Tag or Direct | counted |
| `inst` | validated member/signature pairs with no instance today | counted; compared with P3's 481 `sig1` losses |
| `stubs` | unvalidated member/signature pairs | counted per class |
| `env` | two instances of one lifted declaration in one class with different env types | expected non-zero (§1.3); each one is checked against the rule that an env is cast by its instance, never by `decl` |
| `mixed` | a class that would want different kinds per signature | expected 0; see §1.2 |

R1's acceptance (review §5.1): the output is identical with the flag off and on; `lost` is 0 on
the corpus, `tests/cases` and self outside rows already filed; the summary is reported on self
and on the corpus.

### 3.4 Grading against the generator

The generator (lane 8's `scripts/oracle/gen_fnval.ts`, retired 2026-12-04 and replaced by `scripts/oracle/gen_typed.ts`; design
[`refactor-notes/2026-11-30-fnval-generator-design.md`](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/refactor-notes/2026-11-30-fnval-generator-design.md)) is the acceptance set
for R1 and R2 (#11060). For R1, run the shadow over the full filtered product (20,979 tuples,
about 187 CPU-s per #11060) and join each tuple's oracle verdict with its classes' lines:

- Every failing tuple (303 on master `62747f910`: 132 wrong values, 144 indirect-call traps, 27
  invalid modules) has at least one class line with `lost`, `mixed-today` or `sig2`, or is listed
  as **residue**: a failure the class rule does not explain. Residue is not a storage defect, it is
  P3's residue list's sibling (#11060), and it goes to L2 or INST.
- Every passing tuple has `lost` = 0.
- The generator's `consumer = inert` axis is the stub axis: a stub never runs in any tuple the
  oracle runs.

The axes, as the generator's files spell them: holder ∈ {param, copy, local, modlet, field, elem};
members ∈ {one, two, mixed2, mixed3, same}; kind ∈ {hole, generic, closed, lambda, capture};
write ∈ {none, direct, closure, nested, twoclos, after, value}; delivery ∈ {call, bind, index,
forin, field, fields2, nested, map, ret, handed, nullable, accum}; consumer ∈ {sig1, sig2, inert};
frame ∈ {top, fn, fn2}. The report is by axis tuple, with `sig2` separate.

**Each step's acceptance set is computed, not assigned.** `fnval_report.ts` joins each tuple's
verdict with its classes' `places=` from the shadow, and assigns the tuple to the step that flips
its **last** class: the latest place kind any of its classes touches, under §4's boundary rule.
The holder axis does not name the place kind. A `copy` or `local` tuple with write ∈ {closure,
nested, twoclos} is a capture cell (R2d). Every `elem` tuple's class includes a list element row
(R2c), even when the failing read is a local. A `modlet` tuple is a global. So §4's per-step
columns are the expected shape, and the report's computed sets are the contract.

**A missing axis, before R1.** The generator's `capture` members capture a module `const`, so no
tuple reaches §1.3's cross-instance env. COV-CLOS-3 adds an axis before R1: a capture of the
enclosing function's parameter, in a function called at two keys.

**The generator's lost-write family** (D18057) has no interim fix: four attempts failed the
veto and the row is parked on R2 (#11073). Its 132 cells read `lost` in R1 and close at R2c by
their element row.

## 4. R2: staging

R2 makes lowering read `fnRep(class, S)` and the builder emit an abstract `RFn(sig)` that decides
nothing. It flips one **place kind** per PR, in the review's order: reader, then producer, so the
one-layout attempt of 2026-11-29 (22 cases and 230 classes lost by changing a producer before its
readers) is not repeated.

**Decide, then rebuild** (coordinator's amendment, 2026-12-01). At R2 the builder does not emit
an abstract `RFn`; that moves to R4, when the type stops carrying storage. `ir_fnrep` runs once
over the first prebuild and writes a per-place rep override for each class that flips. The units
on either end of an edge into a flipped class (its places' units, and the callers of a unit whose
parameter or result is in it) are built again reading the override first. An unflipped class is
never rebuilt, so it is byte-identical by construction, and a wrong flip reverts by deleting the
override table. The overrides are frozen: a class a rebuilt unit shows that the first pass did
not see keeps today's storage and is counted, never fed back. After the rebuild, every call
site's expected type must equal its callee's; a mismatch is an internal compiler error.

**R2a's seed debt** (coordinator ruling, 2026-12-01). R2a lands its override behind a switch that
is off by default (ruling (c)), adding +42,363 seed bytes that do nothing until the flip. The debt
is repaid by the flip, then R2b–R2d, then R3 (coordinator ruling, 2026-12-03): R3 waits until no
class it decides is held, as below. What each deletion frees, as wasm-dis's call graph of the named
seed reads it (the set's functions plus every function only they reach; a lower bound, since
callers that stay also shrink):

| removed | functions | body bytes | net of R2a's +42,363 |
| --- | --- | --- | --- |
| §2.7's R2a list | 61 | 23,772 | +18.6 KB |
| R2a–R2d, every hold at 0 | 225 | 83,971 | −41.6 KB |
| R3 alone (`fnTagRedecide`, the 17 `elabMint*`, the 15 `mint*Note`) | 230 | 111,459 | — |
| R2a + R3 | 268 | 121,383 | −79.0 KB |
| R2a–R2d + R3 (the target) | 432 | 181,582 | −139.2 KB |

R3 deletes the late decision only once no class it decides is held. Each late-decided set of
`scripts/late-tags-baseline.txt` is matched to the class whose reach equals it (243) or the smallest
class enclosing it (55): 298 of the 303 rows, on the R1 walk once it recorded tag-stored members
arriving as immediates (#11462). By the place kinds of that class, and its signature count:

| step | k = 1 | sig2 (k ≥ 2) | sets |
| --- | --- | --- | --- |
| R2a (variables, parameters, results only) | 65 | 72 | 137 |
| R2c (element or map) | 36 | 78 | 114 |
| R2b (field) | 24 | 5 | 29 |
| R2d (cell) | 14 | 4 | 18 |

The k = 1 R2a sets are classes R2a already decides, so they leave at the flip. A sig2 set closes only
where its step lowers Bundle at k ≥ 2 for its kind; many have a generic member at two types, which
is INST's. Of the other five, three are INST's (a set split across per-instance classes) and two are
`error-` cases with no class. Each set's minimal witness is a named cell of `late-tags-fnrep`
(`scripts/silent-sweep/census/late-tags-fnrep.json`), the steps' acceptance sets.

**Bundle is lowered at every step.** A step that flips a place kind lowers `$closure_k` and the
Tag dispatch at k ≥ 2 for that kind in the same PR. No step ever lowers a `sig2` class at a
one-signature closure: under P3's all-closure variant, one-signature closures standing in for tags
gave 688 new traps, every one `sig2` (673 `indirect call type mismatch`, 15 `unreachable`; CENSUS). A class with |S| ≥ 2 whose
places are of a flipped kind but whose Bundle lowering is incomplete for one of them stays on
today's storage; the PR's shadow line names it.

**Allocation-site slots, before the slot-level `lost` gate** (coordinator, 2026-12-01). R1's slots
belong to a container's union-find class, so two literals that meet in one binding share their
slots, and a slot place reads a member the other object carries: R1 reports `lost-slot` and
`lost-slot-call` as counts for that reason. R2 keys a slot by the literal that created the
container (`RMakeList`, `RMakeRec`, `RMapNew`), a points-to set of creation sites carried along
the directed edges, and then gates the slot level at 0 outside `lost-allow.txt`. **Memory budget,
stated before the work:** R1 left the armed L2 peak live set at 1,520 MiB (74% of the 2 GiB
copying heap; the bar fails past 75%, 1,536 MiB), so the sites and their per-site slots must fit in
16 MiB or come with the reduction that pays for them, measured armed before the gate lands.

**Instances are built at every step.** The step that flips a class builds the instances §1.4
demands for it. Without them a hole or generic member has no code at the class's signature even
when |S| = 1: P3's 481 `sig1` losses.

**The boundary rule.** A step flips only the classes **all of whose places** are of kinds flipped
so far. Any other class keeps today's storage untouched. So no step needs a converter between a
flipped place and an unflipped one, and no step adds an arm under P1. The cost is that a class
touching a cell waits for R2d. Each step's acceptance set is therefore the tuples and tests whose
classes become closed at that step, as the report computes (§3.4). The table's acceptance column
is the expected shape, not the contract.

| step | flips | acceptance set | retires when its last class flips |
| --- | --- | --- | --- |
| **R2a parameters** | call-boundary places: parameters, results, and local bindings that are not captured | P3's `sig2` tests whose classes are call-boundary only; gen_fnval holder ∈ {param, copy, local} with write ∉ {closure, nested, twoclos}, delivery ∈ {call, bind, ret, handed}; D18041 runs; D18011 keeps running (measured; D17941 is R2b, D18039 R2b, D18009 R2c, D18034 R2d, by their refused units' places; D17933 fails in mono, before the shadow) | the parameter bundle facts (`elabCallBundleSigs`, `monoBundlePin`, `bundleSigsOfParam`, `emitBundleCall`), mono's callback bake for a non-Direct class |
| **R2b fields** | record field rows, including a union box's function arm | P3's field rows; holder = field, delivery ∈ {field, fields2, nested}; `distilled/named/` d3204; D17941, D18039 | the field arms of `recFreshConvert*`, `elabSlotRecordNote`, the returned-record member pick |
| **R2c elements** | list element and map value rows | P3's element and map rows; holder = elem, delivery ∈ {index, forin, map}; d17997's set; D18009 | `elabMakerSlotSigs`, the bundle-map union (D17106, D17573), the element arms of `recFreshConvert*` |
| **R2d cells** | capture cells and module globals | P3's capture rows; holder = modlet, and any holder with write ∈ {closure, nested, twoclos}; D18030, D18034–D18036 | `monoCell*` storage arms, `elabResScanSlots`, the `fva*` adapters, the remaining `RTagClo`/`RCloTag` arms |

**R2a's result places: parked until R4** (coordinator ruling, 2026-12-03). `held-result` holds a
class holding a result place of unit `u`. FNREP-13 (#11673, closed unmerged) tried to lift it for
units reached only by direct calls, and found that a result's rep is decided by the type chain in
at least four builder readers, so guarding them one at a time is P1's pattern. The lift waits on
R4, where the type carries no storage and the builder takes a result's rep from the class. What
R4's result-place change must satisfy, its acceptance list:

- **The result-type chain.** `ir_build.vl`'s `resultTy` reads a unit's result from its return
  annotation's type in the unit's frame, else `fRecRetTy[pos]`, else `fnCheckedRetTy(pos)`; neither
  a re-type of `u`'s function node nor of its annotation node reaches it (D18385–D18387: the
  returned value at the tag against a closure result).
- **The lowering of each return-expression kind.** A returned assignment lowers its value at its
  operand's storage (D18388, found by the compiler's own build in `rlLateRowsOn`); a returned
  lambda, an intrinsic read as a value and a void closure each lower apart from the result's type
  (D18385–D18387).
- **The flip dispatch in callee position.** A call applied to `u()`'s result is dispatched by
  `flipDispatchAt`, which needs the callee value at the tag (verifier rule 11, `getter()()`).
- **Global initializers.** A module global initialized from a call of `u` is re-typed with the
  class while the call's result is not (`global initializer coercion`).
- **The reader check.** `readersAgree` compares a node's whole type with the class's storage; a
  result's agreement is its function type's `fnRet`, not the function type.

**R4a: a decided result's storage is a table the builder reads** (coordinator rulings,
2026-12-03). The decision writes each lifted unit's result storage type into `resStore`
(`ir_fnrep.vl`). `resultTy` and the header's `fnOwnResultKind` read it first, through one helper,
`fnrepResultTyOf`. A unit without an entry keeps today's chain (the boundary rule), and that
helper is deleted once the holds reach 0. The function node is not re-typed. The lift covers
units that only direct calls reach, which the decision holds apart:

| hold | what it keeps at today's storage |
| --- | --- |
| `held-result` | a unit a value of which is called through a closure (a creation's class, or a value call, that does not dispatch by tag, R4-1a) where the result is not converted at the closure's entry and back at the call (R4-1b): the unit carries the env, a member of its class captures, or the call is a `.map`/`.filter` loop's or unseen |
| `held-result-declined-caller` | a unit a declined (legacy-emitted) unit calls |
| `held-result-return` (retired) | was: a unit returning anything but a name or a function literal. The header now reads the decision through `fnReturnsClosure` ([D18390](inventory/D18390.md)) |
| `held-result-callee` (retired) | was: a unit with a direct call that is another call's callee. The one-member flip dispatch now drops its callee after the arm's value ([D18391](inventory/D18391.md)) |
| `held-result-hole` | a class with a hole member that also holds a parameter its unit annotates, or an annotated result some `return` builds from an expression: a hole member has no closure core at the declared signature ([D18402](inventory/D18402.md)); released by building that core |

The planned R4a-1, which made each return-expression kind deliver at the result's rep, was
dropped as a separate change; its hazard is `held-result-return` (coordinator rulings,
2026-12-03). The matrix found both last holds' cells (`census/r4a-result-holds.json`).
D18385–D18387 are held by them again and run. D18391's fix retired `held-result-callee` (22 classes
lift; 9 fall to later holds); D18390's fix retired `held-result-return` (10 classes lift; the rest fall to the call
probe, the hole hold and `held-shape`). RV's breakers, re-derived on `e800bf7a` (56 of the 3,421 `tests/cases`
programs containing `=>`), are R4a's and R4b's acceptance set:
[`scripts/fnrep-shadow/result-rv-breakers.txt`](../../scripts/fnrep-shadow/result-rv-breakers.txt).

**R2's sets and INST, by program.** Joined with INST-P4's substitution census (branch
`inst-p4-census-data`, master `296145af`). Its group **A3** (a function-typed reference no
producer closes) is FNREP's own population, storage, which §1.4's instancing at S closes. Its
group **A1** (an instance framed at an open arrow key, `?m1.0=(_, _) => _`, while the
elaboration's closed twin key is computed and not emitted) is INST's. Of P3's 617 `sig2`
`tests/cases` programs, 181 are in A1 and 239 in A3 without A1; 197 are in neither. Of the 26
closure-path residue programs, 8 are A1. Of the 143 gaps, 26 are A1. So a step's red members in
A1 wait on the open-key fix (mono framing the closed twin, INST's), and a step's PR names them.
The rest are R2's. Regress cells are not in this join: the census graded them by file, and a
cell's name does not always match its file.

**D18056 has no interim, and four invariants R2 must not lean on** (CLAUSE1-B, measured on
`clause1b-fnval` at `ffe0a9bd6`, not landed; the row is parked on R2). A check at the module's end
that refused a closure call no agreeing build reached (`eplReachCallNodes`, `cloClass*`) refused
135 of D18056's 144 cells and lost no generator cell. It left 9 (`{copy,field}` snapshots taken
before a later write, which the flow-insensitive graph also sends to the snapshot's calls), and it
refused two programs that run, which R2 must keep running:
`tests/cases/generics/capturing-const-lambda-to-two-type-params.vl` and
`tests/cases/closures/hole-lambda-called-first-at-another-type-into-unannotated-container.vl`. In
both, master builds two instance closures that `cloSigKeyExt` and `instanceClosureRep` attribute to
one signature. Each of these candidate invariants refuses programs that run, so no R2 step may use
one as a gate or verifier rule as stated:
1. a closure built from slot fe is at its destination rep's signature (400 generator cells:
   generic core closures, and closures built and never called);
2. a `call_ref`'s key agrees with its callee's closure rep (6 distilled cells: a never-typed
   argument, and a shared record row whose closure field is read at another row's rep, dord013);
3. a `call_ref`'s value is at its key's result kind (about 40 `tests/cases`: a literal-union or
   niche result whose key kind is not its rep's class);
4. two closure reps that disagree on a scalar slot do not store as one another (`repStoresAs`,
   `vfStoresAs`, the record-field and niche retags; about 25 `tests/cases`: shared rows move
   closures across signatures by design).

Under FNREP the class gives each of these its sound form: one class has one rep, so 1, 2 and 4
hold by construction inside a class, and 3 holds once the class's result is its signature's. Each
becomes a verifier rule only at the step that makes it true, with its counted population at 0.

Three acceptance sets are explicit and split across the steps by holder, from CENSUS's final
run (holder × consumer):

- **the 688 `sig2` traps** of P3's all-closure generator variant: each must AGREE at the step that
  owns its holder;
- **the 481 `sig1` losses** (272 closure value unfixed, 157 generic-as-value, and 52 in neither message): the same;
- **P3's 617 `sig2` `tests/cases`** files and its 143 named closure-path gaps (`cannot yet lower`
  81, mono argument or reach 39, row or shape 23), of 816 `tests/cases` programs lost; the 26
  closure-path clause-1 residue programs are fixed ahead of R2 as clause 1.

CENSUS's final losses per generator holder, `sig2` / `sig1` (2,483 cells lost in all), show
where the weight sits: modlet 1,304 / 368; local 296 / 110; param 233 / 0; elem 71 / 0;
copy 67 / 3; field 31 / 0. Only hole (1,383) and generic (1,100) members lose. That is the current
reading. The table's order is the
dependency order, not the schedule. **The schedule is set at R1** from its per-place-kind output
(classes, the share with |S| ≥ 2, and P3's losses by kind): largest measured loss first, among
the kinds whose Bundle lowering is ready, subject to the dependency order (coordinator,
2026-11-30). A global is a place with no capture, so its class can flip under the boundary rule
as a parameter's does. If R1 confirms module `let`'s weight, globals move ahead of R2d's
captures.

Every step, per CLAUDE.md and review §7: `regress.vl` with 0 `runs → not-runs`; the generator's
tuples the step owns all AGREE, and no other tuple moves from AGREE; the step's named sets; the
P3 `tests/cases` rows the step owns run; self-compile L2 within +1% of the base, or a ledger line
naming the demoted classes; the value-call bench's fuel reported. The
[review's parked rows](soundness-architecture-review-2026-11-30.md#6-row-policy) for R2 are
re-graded at the step that closes their class, by `check-filed-witnesses.vl --strict`.

P3's 143 named closure-path lowering gaps are fixed **before** the step whose classes reach them,
since flipping a class to Closure meets exactly those gaps (review §7). They are listed by the place
kind they sit in, from CENSUS's run, and each is one closure-path fix in the lowering, not an FNREP
arm. The 16 tag-specific expectations in `tests/cases` are rewritten at the step that changes them,
each named in that PR.

R3 (delete the late decision) and R4 (delete the check's storage decision) follow R2d, as the
review orders them. §2's last column names which deciders each deletes.

R3's acceptance includes [D18160](inventory/D18160.md)'s witness, a compiler fault the late
decision causes: an instance keyed under one storage decision for a set the program ends with
another (coordinator ruling, 2026-12-01). It must run and print `11` once R3 deletes that decision.

R3's acceptance also includes the classes held for their result (`held-result`, 54 over the 2,124
closures programs at 3dcc03ffd, switch on). A function header takes its result from the
annotation's descriptor (`fRetKind`, written by `buildFnMap` before the decide: 34), from the
`$fnsig` while function values are used (4), or from a callee value's type (10 declarations that
are values elsewhere, 6 lambdas). Re-typing the result of an un-annotated declaration outside these
is sound but frees 1 class (branch `cov-union-fnrep-held-result`, parked; coordinator ruling,
2026-12-02). These close when headers read the class's storage, not the legacy descriptor.

## 5. R3 and R4: staging

R3 deletes the decision after the elaboration; R4 deletes the check's storage decision, so the
type carries no storage. One PR per step. A step's acceptance is its rows, re-graded with
`check-filed-witnesses.vl --strict`, and no run lost in `regress.vl`. A bug on a path a step
deletes is that step's acceptance cell, never a fix on the old path (owner direction). **Now**
marks a step that needs neither INST I3 nor a later R3 or R4 step. Mono runs before the decision
and reads the late round's tagged set types and the tag channels, so a step that removes a fact
mono or the late decision reads waits on I3 (§5.1 of the review). Names marked (#12471) exist on
that PR's branch only.

**R3-1. The check decides sets from composed instances** (#12471). **Now.**
- Mechanism: `arrow_compose.vl:arrowComposeBuild` (#12471) composes the check's call rows,
  through relays and calls through sets, into the instances the check closes, keyed by the
  elaboration's own key routine (`elabCanon`); `check_fn_tag.vl:ftTryComposed` decides a set
  those facts close; `arrowComposeVerify` fails the build where an instance call disagrees.
- Deletes: the legacy arrow facts' builder and tables (`check_arrow_facts.vl` keeps only the
  composed facts the decision reads), the STORE B2a and fact-retry loops, internal codes 10 and 40.
- Acceptance: D18160 prints `11`; D18752, D18941, D18943.

**R3-1c. The composition's producers read place classes.** After R3-1.
- Mechanism: (1) the composition's join is a union-find of places per instance
  (`place_class.vl:pcJoin`), started from a copy of the module's classes: a binding is a place;
  a field, element or map value is a slot of its container's class at any depth; a `for`
  variable is its iterable's element slot; a built-in's result is placed by its declared signature
  (`builtinSigOf`), an unsigned one has no place. Every container-typed move (judged under the
  instance's binding, through `| null`) unifies its two ends; a container value with no class makes
  its destination lost, never fresh. All unions finish before the members fixpoint; function values
  flow into a class root along the write edges by inclusion, so a binding may hold more than its
  parameter seed. (2) Ownership is provenance (`acRootedBuild`): a place is caller-rooted when
  every value reaching it comes from a hole parameter's slot, or from a hole parameter the seed rule
  follows into it; a call through a caller-rooted callee is decided per caller. A place rooted
  through a map value slot is decided per caller only once it is called at a second signature:
  one closure signature serves a single one, and a map's values convert only whole. A call handing a set to a nested function called directly leaves the set open.
- Deletes: `arrow_compose.vl:acKeyedRoot`, `acFieldSlot`, `acSlotBinding`, `acLoopIterOf`,
  `acValueElems`, `acPrimHeld` and the binding keying of `acPlace`; the PerCaller/PerCallerLoop
  split (`arrowComposedPerCallerLoop`).
- Left as gaps (fnrep page): the check's arms for a hole function member (`ftFactArmsAtCheck`,
  R3-5), the misfit decline (`ftDeliveryMisfits`, R3-5), the completeness rule's spellings
  (`ftMintComplete`, R3-4), and the map value slot's second-signature term (`acElemSig`, R4-5).
- Acceptance: D19200 (`r.f.g`), D19201 (`for f in m.values()`), D19202 (`let g = r.f`), D19203
  (`const s = r; s.f`); D18007, D18122 and `fn-param-{index,set}-into-map-param-one-call-two-sigs`
  keep running.

**R3-2. A lambda's instance reads its encloser's join for a captured `const`.** **Now**, after R3-1.
- Deletes: the handed no-fact retry in `check_fn_tag.vl`.
- Acceptance: `d17881_identity_fn_body_capture_unann` runs with the retry gone.

**R3-3a. The late decision's forwards come from the composed joins.** **Now**, after R3-1.
- Mechanism: per composed instance, `arrow_compose.vl:acArgFwds` notes each parameter (of the
  declaration or a function nested in it) whose value the join carries into a named callee's
  argument; each mint pass seeds its forwards from them, and `elabMintHandedIn` takes each read
  they follow as accounted for.
- Deletes: `inst_join.vl:instValueLands`, `emit_elab.vl:elabLitFwdTargets`, `elabRecLitFwdTargets`.
- Acceptance: the `hole-list-forwarded-*` cases; `null ?? [g, h]` handed on runs.

**R3-3b. The late decision reads check-time call signatures.** After R3-3a.
- Mechanism: the late decision takes a joined set's call signatures from place-sig's check-time
  classes (`setOf`, whose call moves a result into the call's value) or R3-1's composed calls, and
  reads a leaf for a member made in an instance body. No return edge is added to the elaboration's
  own classes (`eplEdgeAt`).
- Deletes: `inst_set_sigs.vl:instSetSigsAtArg`, `instClosureSetSigsCheck`.
- Acceptance: D19027's carrier-walk set; `[g, (v) => v]`, a lambda element beside a held closure,
  which runs once an instance-body lambda's own set is decided with the join
  (`check_fn_tag.vl:ftInstLamIdOk`); `[g, h, (v) => v]` and the returned lists wait on R3-4's
  returned-value follow.

**R3-4. Composed facts cover every late tag.** After R3-1 and INST I3.
- Mechanism: the composition joins a written container slot (`xs[0] = b`, `xs[i] = b`,
  `xs.push(b)`) per composed instance, and follows a type parameter seeded through an annotated
  local (`const b: F = a`) at any lambda depth.
- Deletes: `fnTagDecide`'s late `viaMint` try.
- Acceptance: the distilled cells the `viaMint` try carries, among them
  `late_round_hole_param_list_literal_called_at_two_types`.

**R3-5. Delete the late decision.** After R3-2 to R3-4 and R2d (every hold over a class the late
decision decides at 0).
- Mechanism: one elaboration, then one pass that builds every tagged set's arms at its instance
  calls; an instance call through a set with no arm stays an internal error.
- Deletes: `fnTagRedecide`, every `ftLate` branch (`ftInstLamIdOk`'s join reading included), `ftFrozen`, `fnTagLateRows`, the remaining
  return codes, `elab_arm_reach.vl:elabRedecide`, `emit_sections.vl:elabPrepare`'s round loop
  (`ELAB_TAG_ROUNDS`), the tag rows of `scripts/late-demands.vl` and
  `scripts/late-tags-baseline.txt`.
- Acceptance: the `distilled/named/late_round_*` cells; D18031, D18033; the refutation pins
  D17956 to D17963, D17966, D17982, D18018, D18021 and D18924 keep running.

**R3-6. Delete the mint facts.** After R3-5.
- Mechanism: `mintCallSoleSet`, `mintCallSplitSet` and `mintNestedPerEnclOf` read the
  elaboration's instance tables (`elabCallInstSets`, `elabNodeSet`, the per-instance split),
  which stay as its outputs; the D18063 split refusal stays.
- Deletes: `check_mint.vl`, `emit_elab.vl:elabMintFacts`, `elabMintFactsPass`,
  `elabMintFwdTarget`, `elabMintHandedIn`, `elabMintHandedNested`, the `mintParamFwdNote` writers
  (`elabMintSetFwd`, `elabAliasSetFwd`, `elabMintElemFwd`, `elabMintElemAliasFwd`), and every
  other `elabMint*` producer left without a reader.

**R4-0. A dead arm.** **Now.**
- Deletes: `ir_build.vl:decidedLetReadTy`'s two `FuncDecl` arms, which read the key `exprTyOf`
  reads first. Its `LetDecl` arm goes only after an `emitFail` in its place runs the corpus clean.

**R4-1a. A value call's result is its callee's class.** Needs only R2 (PR B's value-call place).
- Mechanism: a value call's result takes its callee class's storage where that class dispatches
  by tag (each arm's unit's `fnrepResultTyOf`); a class whose unit is called through a closure is
  held (`valueResultsAgree`).
- Acceptance: D18378 to D18380 run with `held-result` narrowed to units called through a closure.

**R4-1b. Results read the class, not the tag channel.** The maker half after R4-1a and INST I3.
- Mechanism: every return delivers through one `irConvert` at `irRetRep`; a result holding no
  function keeps the type chain (`fRecRetTy`, `fnCheckedRetTy`). A unit called through a closure
  converts its decided result to the closure's `$fnsig` result in its table thunk
  (`ir_build.vl:buildThunk`), and the call's value converts back where the builder lets it
  (`irBLetTempTy`); a flip arm whose unit captures through its frame is that frame's closure call.
  This lifted every `held-result` class whose unit carries no env and whose members capture
  nothing, and deleted `held-result-call` (`resultsAgree`).
- The maker half's hold is deleted: a declared function a maker's instance returns, read where its
  class is decided at a tag, is that id (`fnTagLeafEmitted` reads `fnTagLeafDecided`), and a module
  cell takes a function name through `deliverAt`'s conversion. `held-result-maker` stays for a class
  holding a lambda the maker makes (D18430's shape), until R3-3b reads such a member's leaf per
  instance. The `fnTagRet` channel below remains.
- Deletes, the maker half: `held-result-maker`, the `fnTagRet` channel (`fnTagRetMark`, and
  `fnTagRetIsTagged`'s four readers: `emit_mono.vl` twice, `check_elab_cap.vl:elabMakerOpen`, and
  `emit_classify.vl:fnReturnsClosure` behind `fnrepResultTagged`).
- Not gated on I3: `held-result-hole` goes with D18402's closure core for a hole member at a
  declared signature, `held-result-declined-caller` with declined units, and `held-result`'s
  rest with an entry that carries its members' frame and the `.map`/`.filter` loop's conversion.
- Acceptance: D18385 to D18388 and D18402 run with their holds gone;
  `scripts/fnrep-shadow/result-rv-breakers.txt`.

**R4-2. Every frame reads the decision.** Needs only R2 (PR A's one reader, #12657).
- Mechanism: the re-type writes the decided-node table for every frame, the module and start
  bodies at slot -1, so `scopeTyAt` and `nodeTyAt` read the decision ahead of the check's set pin
  and the elaboration's call result; an unkeyed frame's column write goes past the set pin
  (`check_node_tys.vl:nodeTyRecordDecided`), so a reader of the column reads the decision too.
- Deletes: `readersAgree` and its hold; an internal error (`readersCheck`) replaces the hold.
  `nodeTyIn` keeps reading an unkeyed frame's raw type: it is the type an undo restores, and the
  spelling test of `held-higher` reads it.
- Acceptance: the four `tests/cases/closures` programs the hold held run decided
  (`uncalled-hole-fn-to-unread-param`, `written-let-of-generics-copied-into-another-let`,
  `written-let-of-generics-written-with-fixed-union-parameter`, `module-let-alias-chain`).

**R4-2b. A module binding's reads take their own unit's slot.** After R4-2.
- Mechanism: `retypeNodes` gives each read of a module `let` the frame of the unit it sits in, not
  the module's, so a read inside a function body, a generic instance or a lambda reads its decided
  entry at its own slot.
- Acceptance: a module `let` of functions re-typed to a Tag set and read inside a generic called at
  two keys and inside a lambda, before and after a write.

**R4-2c. A value call's dispatch key names its copy.** Needs only R2.
- Mechanism: two value calls of one unit copied from one source key their dispatch by copy, so
  their classes need not share one.
- Deletes: the `held-shared-node` hold's value-call half.
- Acceptance: `const g = less; g(a, b)` in a generic makes no indirect call;
  `tests/vl/fn_set_rep.test.vl` and the `sort` benchmark's fuel hold.

**R4-3a. The loop-value carrier takes the decision.** Needs only R2, after R4-2.
- Deletes: the `held-loop-value` hold; `emit_rewrite.vl` types the carrier from the decision.

**R4-3b. A frame move takes the decision.** After R4-2 and INST I3 (the instance re-check gone).
- Deletes: the `held-keyed-plain` hold only (`decHeldKeyedPlain`, `keyedOut`); a keyed frame writes
  no column since #12625 and #12665.
- Acceptance: D18770 prints `12 12 6 7`.

**R4-4. The instance key carries no storage.** After R3, INST I3, R4-1b's maker half and R4-5's
caller-binding reader (coordinator ruling, 2026-12-11): once the `$fs` entry goes, calls handing a
parameter different sets share one instance, whose parameter and result take one class's storage,
so each caller's binding must read that class too (`fw(add)` beside `fw(sub)`: the check decides
`const p = fw(add)` at `{add}`'s id while the shared instance returns a closure). Measured on master
with the entry off: `regress.vl` −2, the corpus oracle −19; binding the parameter at the union of
the handed sets instead: −5 and −59.
- Mechanism: a function-typed parameter or `let` binds its solved type (fn-param-key); its reads
  take the decided storage by slot.
- Deletes: the key's `$fs.<i>` entry (`fn_param_key.vl:elabFsEntries`, `elabCallSetSolved`,
  `elabValCallSetSolvedIn`), `emit_elab.vl:elabLetSets`, the slot facts (`elabSlotTys`,
  `elabSlotTyAt`), `elabRepBindingOf`'s storage kinds, `inst_adopt_state.vl:instHeldReps`, and
  `fnTagSetSplits` with its per-instance split table.
- Acceptance: D18942, D18944, D19185, D19187.

**R4-5. Storage leaves the type.** After R4-1b to R4-4; one PR per reader family.
- Mechanism: every `fnTagTyIsTagged` and `fnTagSetIsTagged` reader becomes a read of the class's
  storage or goes.
- Deletes: `tyClosedGivenTags`, the tag half of `inst_delivered.vl:instDeliveredAt` and of
  `emit_elab.vl:elabTplTyAtIn`, `emit_rep.vl:repIdGo`'s `TyFunc` storage key, and the write-back
  `ir_fnrep.vl:irFnrepRetype` with `fnrepSwitchOn`.

**R4-6. Delete the check's storage decision.** After R4-5.
- Deletes: `fnTagDecide`'s storage half (`ftCommit`'s storage writes and its response re-typing),
  `fnTagged` and `fnTagMark`, `ftLeafTys`, and `ftLitLet`'s try.
- Acceptance: `check_fn_tag.vl` under 1,500 lines; D17904's witness keeps running.

**Not R4: the function list's converting copy.** `check_assignable.vl:fvaListSetCopy` copies a
list whose element type is a set type, so it goes with R2's element flip (§4, R2c/R2d's `fva*`
adapters): once both element places are one decided class, the delivery is the identity and a
call converts per member (member-at-signature). Then `check_relate_core.vl:holeSlotDeliveryJudge`
goes. Acceptance: D19182 prints `5`, D19183 prints `1.5`, D19184's spellings run; and the same
copy delivered at its own arrow, to a readonly parameter, into a record field, and seen through
`push`.
