# The Codex review of #11060: what is adopted, adapted and rejected

The input is the outside review requested by the owner: the recommendation in
[#11060's comment 7685841509](https://github.com/voces/vl/issues/11060#issuecomment-7685841509)
(sections 1–4) and its full analysis in [#12791](https://github.com/voces/vl/issues/12791)
(sections 1–11). The review is input, not a ruling. This note records how each recommendation was
disposed of and why. Lane ARCH-SYNTH drafted it for the coordinator, who rules. The mechanism
changes are made on their own pages (linked below), and the order of work is in
[`ROADMAP.md`](../../ROADMAP.md) item 0.

The plan applies once #12789 (the `claude/iss11060-endstate` integration branch) has landed. It
cites rows that #12789 files (D19365, D19375, D19378, D19407, D19410), so this note merges after
#12789.

Measured against `origin/claude/iss11060-endstate` at `67311915df`, read-only. No compiler was
built and no probe was run: CPU is reserved for the landing lanes.

## What the review asked us to check first: is it already built or planned?

| the review's proposal | already in the tree |
|---|---|
| directed value flow beside union-find | **Built, but only for refusals and the shadow.** `compiler/ir_fnrep.vl:reachSets` propagates members along the walk's directed edges, and `reachSites` keys container slots by allocation site. `lostGuard`, `convRefuse` and the shadow report (`fnrep_shadow.vl`) read them. Demands and dispatch read class membership. |
| a semantic check of indirect calls that does not read the producer | **Planned and owed.** [`bundle-at-creation`](../architecture/proposals/bundle-at-creation.md) step 1 defers it to step 2, and [`member-at-signature`](../architecture/proposals/member-at-signature.md) step 1 defers it to `bundle-at-creation`. Neither is scheduled. |
| fault injection for the dispatch verifier | **Built:** `tests/vl/fnrep_flip_verify.test.vl` and `$VL_TEST_FAULT=fnrep=<n>`, with faults 1–6. None of them swaps two entries that share a `$fnsig`. |
| one committed solved call | **Planned:** [`call-bind`](../architecture/proposals/call-bind.md) and L2 S5's replacement of `callFtyPinCstrs` (#11060 finish lines). |
| conversion as an operation chosen by legality | **Planned:** [`assign`](../architecture/proposals/assign.md)'s `deliver` verdict (`share`, `specialise`, `adopt`, `convert(kind)`, `refuse`). [`built-ty`](../architecture/proposals/built-ty.md) contradicted it: its conversion was a function of two reps. |
| specialization termination (#12791 §9) | **Decided by the spec:** [T9.8](../spec/functions.md#t9-8) refuses growth at instantiation. A uniform representation is backlogged (ROADMAP, "Polymorphic recursion through a uniform representation"). |
| mutable state with an owner and a lifetime (#12791 §10) | **Planned:** [`phase-life`](../architecture/proposals/phase-life.md), and the per-compile reset registry. |
| native: a direct path, with Wasm AOT as the baseline | **Decided by design:** [native-backend-design.md](native-backend-design.md) §2.6 and §4 recommend (b) first and the IR front end (N8) last. |

## Section 1: what may share a body, a slot and an entry

- **ADOPTED. "Two uses share generated code iff every assumption built into it holds for both."**
  It is now a cross-cutting principle ([architecture README §4](../architecture/README.md#4-cross-cutting-principles))
  and a sentence in [`inst`](../architecture/inst/README.md)'s key. The VL form: the instance key
  carries types only (coordinator ruling, kept). So a unit may build in only facts the key
  determines, or facts owned by a place class every caller shares. A unit's parameter is one
  place, so its storage is shared by construction. A callee taken from the first demanding call is
  neither kind of fact. That is D19410's failure model, and step 0 of the roadmap traces it rather
  than assuming it.
- **ADAPTED. Distinct identity domains.** VL already separates the declaration (`bind`), the
  semantic instance (the `inst` key), the storage class (`fnrep`) and the rep (`rep`). The domain
  that is missing is the identity of a creation in its enclosing instance: reach keys a member by
  `srcKey`, its source declaration. [`call-plan`](../architecture/proposals/call-plan.md) adds
  that key. No separate "dispatch entry" domain is added, because the entry is part of the plan. The
  general rule is the new §4 principle "a key is the equality its lookup needs, interned": a
  rendered spelling is never a key, and a target index never keys a fact about the program.
- **ADOPTED. `spellRoots` / `held-higher`.** This is `call-plan` step 6. I agree with the review
  that only swapping the guard to a raw `TyId` compare would drop the protection while the entry
  still aliases. Both the entry's producer and its users are re-keyed. `tyToStrUser` as a key also
  breaks [`ty-canon`](../architecture/ty-canon.md) and §4's "rendering a type and parsing it back
  is a second producer".
- **ADOPTED with one rejection. Directed flow for value reach.** The new §4 principle is "storage
  is symmetric; reach is directed", with a paragraph on the [`fnrep`](../architecture/fnrep/README.md)
  page. **Rejected:** "a conversion edge can avoid unifying a whole component" *for containers*.
  It conflicts with the coordinator's ruling that there is no list→list conversion (one class, one
  storage). It also conflicts with the [`records`](../architecture/records/README.md) invariant: a
  container conversion is a copy, and a copy of a shared container hides writes. For function
  values VL keeps exactly the class-boundary conversions the fnrep page lists (extern projection,
  union injection, a closure-called result).
- **ADOPTED with an argument. Demand the reachable (member, signature, enclosing instance)
  triples.** This is `call-plan` step 5. It replaces `acClassDemands`' class-wide product, and
  storage stays class-wide by ruling. The review says "a trap stub cannot turn uncertainty into
  proof". VL's stubs are not uncertainty: `memberFitsAt` stubs a pair only where the checker has
  proved that no value of the member reaches the call, and verifier rule 11 holds the stub to that
  recorded proof. That stays. A pair that reach cannot rule out is now covered.

## Section 2: a finished dispatch plan, and verifying it

- **ADOPTED in full.** This is [`call-plan`](../architecture/proposals/call-plan.md) steps 2–3,
  and the gap is now listed on [`ir-verify`](../architecture/ir-verify.md). The code confirms the
  review on both counts. `compiler/ir_lower.vl:callRef` and `ir_lower_ref.vl:lowerMapFilter` use
  a bundle field only `if fnrepCallSig(pos, src) == crSig`, and otherwise lower the call as a plain
  closure. `compiler/fnrep_conv.vl:callRefBundleEntry` tests for `$closure_k` at run time and, if
  the value is not one, calls its own entry. In both cases a legitimate plain closure looks the
  same as a missing entry. The indirect-call arm of `compiler/ir_verify.vl:rhsCheck` checks only
  operand use and a closure rep.
- **The plan names a sealed signature (`TyId`)**, and the `$fnsig` index is derived from it at
  lowering: it is the WasmGC target's answer, not a fact about the call.
- **The two checks** (coverage, and the calling convention) become one widened rule 11. That
  single check repays what `bundle-at-creation` and `member-at-signature` owed, so it is not added
  as a second check.
- **`lostGuard`.** The ruling "the widened lostGuard judges the built arms per unit" stays in force.
  `call-plan` step 4 moves its judgement onto the verifier's obligation. The guard is deleted once
  no Tag call is built outside a plan.
- **The fault injections** the review lists are step 3's acceptance set, run through the existing
  fault channel. So are the observable variants of D19375 and D19378.

## Section 3: L2 S4/S5, INST and BUILT

- **ADAPTED. One committed solved call.** It is not a new mechanism and not a heap object per
  call. It is the target shape of L2 S5's `callFtyPinCstrs` replacement and of
  [`call-bind`](../architecture/proposals/call-bind.md): one row written once per (call,
  instance), from which today's tables are read. The order of the constraint steps (#12791 §5) is
  adopted as an S5 acceptance test: shuffling independent declarations and calls leaves every
  solution unchanged, except where the spec makes source order win. D19365 is the pin that a
  lambda reads its destination's binding, not the literal's widened type.
- **ADOPTED. A conversion is a typed operation on the delivery edge.**
  [`assign`](../architecture/proposals/assign.md) now says the verdict *is* the IR operation.
  [`built-ty`](../architecture/proposals/built-ty.md)'s invariant is amended from "a function of
  two reps" to "realizes the verdict", with its reason on the page.
- **D18738 is a page error, not only a code error.** The [`records`](../architecture/records/README.md)
  invariant already forbids an observable copy. But its `Why:` claimed that copying a fresh value
  "cannot be seen", and [T4.3](../spec/records.md#t4-3) contradicts that, because `==` compares
  the record underneath. The `Why`, step 6 and the status line are corrected, and the gap is listed.
  `assign`'s `adopt` keeps every field. The row stays open against `records`.
- **D19354** is covered by `inst`'s existing invariant ("a literal's rep at an instance is a term,
  its adoption entry and destination") and by the verdict's chosen arm. It is cited, not written
  into the page. The row stays open against `union-arms`.

## Section 4: WasmGC permanent, a direct path to native

- **ADAPTED.** (b) stays first, as [native-backend-design.md](native-backend-design.md) §4
  recommends, and native work stays outside #11060. What #11060 must not lose is now an
  architecture constraint ([README §3](../architecture/README.md#3-core-data-structures), the
  target boundary): types at the instance, call obligations and plans, and delivery verdicts stay
  in the IR beside the reps, and lowering reads no AST to choose a callee, a layout or a
  conversion. The native design's §3 now says what #11060 owes (c), including the "discard the
  AST" check, and names the shared layout *query* in the row that was unplanned.
- **REJECTED for #11060: two separately verified IR states now.** No consumer needs that split
  before N8, so splitting now costs velocity and buys nothing. It is recorded as N8's first step.
- **ADOPTED as acceptance obligations, not work.** The wide-SIMD and GC-backed-view contracts are
  recorded in native-backend-design §6.2 as the tests rows 1–3 and 5 must pass.

## #12791 sections 9–11

- **§9 termination: no new step.** T9.8 decides it. The open part is T9.8's own Status (D18866,
  D18867): a hole-spelled growing function taken as a value is refused at emit, not at check. Those
  rows own it.
- **§10 typed ids: deferred, not scheduled.** VL has `type X = new i32`. A prototype on one
  interface (`ir_fnrep`'s place, class and creation ids) with its fuel and seed-size cost measured
  is worth doing after #11060, when the files stop moving. **State lifetimes** are `phase-life`.
- **§11 measurements: adopted** as the report for `call-plan` step 5. That covers demanded pairs,
  generated units, adapters, bundle fields, self-compile fuel, and runs lost or gained. A lower
  hold count bought by building every specialization, or by refusing more programs, is not
  progress.
