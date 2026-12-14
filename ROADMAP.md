# VL — Roadmap

VL is a scripting-feel language whose types are **hidden by aggressive inference**. It is
**permissive and structural**, **fully type-safe**, and compiles to **lean WebAssembly**. It ships
as three deliverables: a VS Code extension, the native `vl` CLI and an in-browser playground. The
compiler is self-hosted (`compiler/*.vl`) and compiles itself to a byte-exact fixpoint. The layout
and pipeline are in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

This file is the entry point. It holds the direction, the ordered workstreams and a link to the doc
that owns each one. The detail lives in that doc, and each fact has one home.

> **Keeping this file honest.** This file has rotted five times, each time the same way: prose
> nothing checked, facts copied from their owning docs, done markers left in place of a deletion,
> and a ranked table carrying a date and effort units. So it is an index, and
> [`tests/node/meta/roadmap_honest.ts`](tests/node/meta/roadmap_honest.ts), run by `npm run test:meta` and CI,
> reads it and the [`docs/roadmap/`](docs/roadmap/) track docs. The test fails on any of these:
> - a `D<id>` whose inventory row is closed;
> - a done marker (a check mark, strikethrough, or DONE/SHIPPED/CLOSED/LANDED as a status);
> - an effort or time estimate;
> - a relative link that does not resolve.
>
> A finished item is deleted in the PR that adds its `changelog.d/` entry, and a partial item keeps
> only its forward part. A new item goes in a track and reaches the ordered list only by reach.

## Where each fact lives

- **Defects:** one row each in [`docs/internals/inventory/`](docs/internals/inventory/) and
  [`inventory-2/`](docs/internals/inventory-2/). The queue is
  `vl run scripts/inventory/ls.vl -- --status open`.
- **The architecture:** [`docs/architecture/`](docs/architecture/README.md), one spec page per
  mechanism; owners and next steps are under "Mechanisms: owners and next steps" below.
- **The refactor's order and status:**
  - the target and its migration order are in
    [`architecture-target-2026-10.md`](docs/internals/architecture-target-2026-10.md) §3;
  - the plan, the acceptance rules and the status table are in
    [`architecture-refactor-plan.md`](docs/internals/architecture-refactor-plan.md).
- **Questions for the owner:** [`open-rulings.md`](docs/internals/open-rulings.md), the single
  questions file. The spec's own questions are in [`OPEN-QUESTIONS.md`](docs/spec/OPEN-QUESTIONS.md).
- **Consumer asks:** each consumer's own doc, listed under Consumers below.
- **Finished work:** [`CHANGELOG.md`](CHANGELOG.md).

## Next, in order

0. **Close [#11060](https://github.com/voces/vl/issues/11060)**, the soundness architecture review's steps
   (owner, 2026-12-06: the primary effort; compiler lanes work these first). Its body holds the
   checklist and the critical path. Once #12789 lands, the open boxes take these steps in this
   order. They come from the outside review's synthesis
   ([disposition](docs/internals/codex-review-synthesis-2026-12-14.md); mechanism
   [`call-plan`](docs/architecture/proposals/call-plan.md)). Each step lands only with its
   acceptance test passing:
   1. **Trace where two obligations become one key** (R4). Follow D19410 and D19407 from the
      solved call to the dispatch, through a value call and through a list method's callback.
      Re-key the first table that cannot tell the two obligations
      apart, at the place that writes it. Acceptance: D19410 prints `3` then `6`, in its written,
      hole and three-call spellings and with its calls reversed. Its identity-masked variants
      print their `O` lines. D19407 prints `2`, `2`, `5`.
   2. **The plan on the call** (R4, `call-plan` step 2). The decision finishes every value call's
      plan. Lowering stops comparing a recorded `$fnsig` with the call's, and stops testing for
      `$closure_k` except where the plan says so. Acceptance: no `@run` program changes output
      except named improvements, and a dropped plan slot is refused by the verifier through
      `tests/vl/fnrep_flip_verify.test.vl`'s fault channel.
   3. **Verifier rule 11 over every value call** (`call-plan` step 3). One check covers what
      `bundle-at-creation` and `member-at-signature` left owed. Acceptance: these faults are each
      refused before emit:
      - two entries with one `$fnsig` swapped;
      - a missing Tag arm;
      - a field of another `$closure_k` arity;
      - two closures sharing a unit, one called with the other's environment;
      - a nested generic's instances under two enclosing keys, swapped;
      - an argument that writes the callee's variable.
   4. **Reach keyed by creation** (R3, `call-plan` step 4). `lostGuard` judges the verifier's
      obligation, and is deleted once every Tag call has a plan. Acceptance: no new refusal, and
      every remaining refusal is named in the PR.
   5. **Demands from reach** (R3, `call-plan` step 5), replacing the class-wide product.
      Acceptance: a parameter copied into a reassigned place, with each called at its own type,
      runs. So does a variant through a shared cell. A function at a siteless slot, or one passed
      through an extern, keeps its instance at every signature its class is called at. Demanded
      pairs, rounds, units, adapters, bundle
      fields and self-compile fuel are reported before and after.
   6. **The spelled entry key** (R2, `call-plan` step 6). `held-higher` reads 0 in
      `scripts/fnrep-holds-check.sh`. Acceptance: adding an unrelated function with the same
      rendered open signature, or changing the type printer, moves no class.
   7. **The delivery verdict as an IR operation** (B1, [`assign`](docs/architecture/proposals/assign.md)
      and [`built-ty`](docs/architecture/proposals/built-ty.md)). Acceptance: D18738 prints
      `false`, and its grading list prints as filed. D19354 prints `true`.
   8. **One solved-call row** (L2 S5, replacing `callFtyPinCstrs`). Acceptance: shuffling
      independent declarations and calls changes no solution except where the spec makes source
      order win, and the destination-binding pin (a lambda's literal argument adapted at its
      destination) keeps running.

   Native-backend work is not part of #11060: N0 and N1 stay on Track H. What #11060 must leave
   for the IR front end (N8) is the architecture's target boundary
   ([README §3](docs/architecture/README.md#3-core-data-structures)).
1. **The architecture migration**, in [target §3](docs/internals/architecture-target-2026-10.md)
   order. Per-step status is the target's status section; the dated measurements are in
   [`refactor-notes/`](docs/internals/refactor-notes/README.md), and the forward items after the first
   landings in [§3.1's notes](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/refactor-notes/2026-10-25-first-landings-findings.md),
   "Open after #5115". The lane table is in [the plan](docs/internals/architecture-refactor-plan.md).
2. **Clause-1 defects:** run `ls.vl -- --status open` and grep for `clause 1`.
3. **Initialization order** (spec S3.2). Make init-before-read a compile
   error and reorder initializers.
4. **Generated-code performance:** B-range (D4000) is open beside the IR's bounds-check pass
   (`ir_bce.vl`), and B-hint is parked on its measurement. Both are in [Track B](docs/roadmap/track-b-codegen.md).
5. **Reference identity and equality (A15)**, after the owner reconfirms the ruling. See
   [Track A](docs/roadmap/track-a-types.md).
6. **Width subtyping, the container half**, in [Track A](docs/roadmap/track-a-types.md).
7. **Struct keys for `Map`/`Set` (A15.2)**, in [Track A](docs/roadmap/track-a-types.md).
8. **`Buf` memory safety:** fix or accept (open-rulings §E,
   [Track B](docs/roadmap/track-b-codegen.md)).

## Compiler review 2026-11-29: adopted items

From [the review](docs/internals/compiler-review-2026-11-29.md), §5. Coordinator ruling, 2026-11-29, except rows 16 and
24, which are the owner's. The review's §2.1 "guest bytes allocated 4.03 GB" is the self-compile's
4.0 GB heap footprint (`[alloc] guest` is resident-set growth); true allocation volume is
unmeasured.

| item | ruling | owner |
|---|---|---|
| 2 gate guest allocation beside fuel; time the collector once | adopted | START-2 |
| 8 identical-body folding at lowering | adopted | COV-CALL, after the list-header surplus unit (coordinator re-prioritisation 2026-11-29) |
| 9 never-written fields immutable | adopted | COV-CALL, after 8 |
| 11, 17 unboxed nullable scalars, value types | adopted (scalar replacement, item 10, is built: `ir_rec_sroa.vl`) | unassigned |
| 12 checker structures | adopted. The profile (profiling-the-compiler.md, 2026-11-29) put the cross-query `assignable` memo first: it is built, with an epoch. Hash-consed types were measured ([`refactor-notes/2026-11-29-type-hashcons-function-rows.md`](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/refactor-notes/2026-11-29-type-hashcons-function-rows.md)): the duplicates are function rows, which are rarely compared, so interning wins under 0.1% of fuel and allocations. It is not a fuel unit; it waits for L2, which needs id equality. The prepass dedup and the single if-condition walk were measured below the 3% bar (−0.04% and ≈0.6% of build). Integer hole ids come next, then an expected type in `checkNode` | CENSUS |
| 13 worklist | declined, coordinator 2026-11-29: item 3's reading has the self-compile and 92.0% of the corpus (8,798 of 9,563 `tests/cases` programs; 624 run 2 passes, 55 run 3, 2 run 7, 84 parse errors run 0) on one check pass, so a worklist has almost nothing to save; the re-check causes are `pin:literal` 248, `etaAgain` 207, `pin:lamRet` 176, `settle:literal` 40, `pin:width` 31, `deepIs` 19, `pin:slot` 8, `settle:slot` 2, `pin:expParam` 2 | — |
| 14 incremental check by module | with L2 | unassigned |
| 15 compiler allocation | closed as measured (coordinator ruling 2026-11-29): the collector is about 5% of the self-compile wall, under a 10% noise floor, so allocation cuts are not a wall lever at the current heap ([note](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/refactor-notes/2026-11-29-allocation-wall-ceiling.md)) | — |
| 16 native collector story | the native collector is not redesigned; `vl run` gains optional JS-engine executors (Deno, Node, Bun), wasmtime staying the default, after the frame probe (`bench/frame-probe/README.md`) (owner ruling 2026-11-29). Design: `docs/internals/js-engine-executor-design.md` | START-2 |
| 24 nominal variants | the owner keeps the 2026-11-14 ruling, unions stay structural, to be revisited once L2 lands (owner ruling 2026-11-29) | — |
| — L2 inferred interfaces | in progress. S0–S4 landed (`fnTagRedecide` is FNREP R3's); S5 (the `hole*` judges), S7 and the `inferQuiet` → `quietDepth` swap left; 34 of the 35 acceptance rows closed ([l2 design §8.1](docs/internals/l2-inferred-interfaces-design.md)). Items 14 and 24 and type interning wait on it | CENSUS |
| — union unboxing with hidden variant id | in progress: steps 1–3, U1–U4 and UNION (2) landed; U5–U9 next ([union-unboxing-design-2026-11.md](docs/internals/union-unboxing-design-2026-11.md)) | UNION (lane 6) |
| 18–21, 23, 25 | noted, not scheduled | — |

## Mechanisms: owners and next steps

The mechanisms are specified in [`docs/architecture/`](docs/architecture/README.md). This table
owns who builds each one and what comes next; the spec pages carry no owners or order. An open
row names its mechanism on its `Mechanism:` line, and `vl run scripts/inventory/ls.vl -- --status
open --by-mechanism` counts them. The acceptance set of a mechanism is its open rows
(`ls.vl -- --status open --mechanism <id>`), plus the rows listed here for the planned ones.
Owners and parkings are a coordinator ruling (2026-12-04).

| mechanism | owner | next step |
|---|---|---|
| `fnrep` | FNREP-9 | after #12789: R2's remaining holds, R3's viaMint deletion, R4-4 to R4-6 (#11060's finish lines), then item 0's steps 4–6 |
| `call-plan` | R4b, after #12789 | item 0's steps 1–3: the trace, the plan on the call, rule 11 over every value call |
| `inst` | INST-7 | I1 one reader `tyAt`, I2 declared generics by substitution, I3 hole functions |
| `hole-infer` | CENSUS (L2) | S5 judge families; a hole carries a type index (TyHole) |
| `union-arms` | UNION-1 | U5–U9 of the unboxing design |
| `rep`, `ir-verify` | VERIFY-1 | B1b: one `repValtype` over an exhaustive `RepNode` match; the verifier checks every move |
| `built-ty` | VERIFY-1 | B1a, parked behind INST (instances keyed by the adopted type); the conversion realizes `assign`'s verdict, carried on the IR delivery (item 0, step 7); comparison operands join the delivery relation |
| `ir-closed` | DENO-7 (the TOTAL lane) | the TOTAL ratchets: refusal templates, legacy names `ir_build.vl` imports |
| `stackify` | STACK-1 | K1 strict ANF behind a flag, K2 the stackify pass |
| `oracle` | ORACLE-1 | the function-value and instance generator in a gate |
| `list-elem-fact` | ISSUES-7, with FNREP-9 | built as the second client of FNREP's class analysis. Acceptance: D18423, D18425, D18428, D18434, D18451, D18452, D18729 |
| `op-admission` | ISSUES-9 | the string-literal-union Rule A is its first row; ISSUES-8's `isEquatable` and UNION-1's U7b consume it. Acceptance: D18054, D18147, D18179, D18214, D18484, D18486 |
| `eq-plan` | ISSUES-8 | the equality plan as ruled (`docs/architecture/proposals/eq-plan.md`). Acceptance: D18436, D18461, D18480, D18481, D18482 |
| `views` | UNION-1, after U7 | Acceptance: D12454, D16331, D16706, D16786, D17003, D17004, D18106 |
| `place-sig` | ruling pending a design note from FNREP-9 (check-time `placeSig` against emit-only FNREP) | Acceptance: D2101, D3470, D5018, D16095, D16453, D16836, D16860, D18300, D18328, D18353 |
| `place-solve` | parked on L2 | Acceptance: D4150, D16650, D18167, D18477 |
| `reach-writes` | parked against L2 | may merge with `effects` once it has a design. Acceptance: D16096, D16180, D16552 |
| `value-join` | parked against L2 | Acceptance: D17912 |
| `num-lits` | parked against INST I3 for the instance face | an instance at another width reads the template's bit pattern ([num-lits](docs/architecture/num-lits.md)) |
| `effects` | parked against FNREP R2 (place classes with `ir_effect`) | write-reachability for narrowed deliveries. Acceptance: D14827 |
| `refusals`, `records`, `collections`, `strings`, `std-resolve`, `ty-canon` | the issues lanes, by row | no planned step; their open rows are fixed at the mechanism |

## Parked: ruled low priority, or built on ask

- Compiler review item 7's SCC inlining, effect summaries, LVN and LICM, parked on their censuses
  ([7b](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/refactor-notes/2026-11-30-item7b-inlining-parked.md),
  [item 7 closed](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/refactor-notes/2026-12-01-item7-lvn-licm-parked-item7-closed.md)).
- `vl test --trace` inline run values, and `vl compile` to a standalone executable.
- A-LISTAS: list `as` conversion (`b as K[]`), until someone asks.
- SIMD f64x2 and relaxed SIMD, when a consumer asks (SIMD/threads ruling).
- A build-configuration surface (`std:build`), only if users need build-dependent code.
  `__memory_shared__` stays std-internal.
- A15.5: a lazy i64 serial for identity hashing, only if a program measures the flat scan as a
  problem.
- Deferred import forms: import maps, namespace and default imports, and export-all.
- Non-asks that stand:
  - exceptions and async;
  - separate compilation and wasm linking;
  - WASI;
  - in-language GC knobs.

## Backlogged: ruled, waiting to be built

- **Narrowing that survives indirect writes** (owner ruling 2026-11-18). An `is K[]`
  narrowing ends at any write the checker cannot rule out, including writes through aliases and
  callees it cannot see into. Tracking indirect writes precisely (alias and effect summaries) keeps
  more narrowings alive. Spec N2.2.
- **At v1, delete every migration note** (owner ruling 2026-12-05). Diagnostic tails naming a
  removed or renamed spelling are transitional; each carries one marker so the sweep is one grep.
  Spec: `docs/spec/diagnostics.md`, migration notes.
- **Narrowing at a computed index** (owner ruling 2026-12-05, (a)). `if xs[i] != null` narrows
  `xs[i]` when `i` is not reassigned before the read; it lands only with all three retirement arms
  and an emitter channel. Parked against the `effects` step (FNREP R2). D18526; spec N1.1.
- **Handing a narrowed list on when it cannot escape** (owner ruling 2026-11-19). A list
  narrowed by `is K[]` is not delivered as `K[]`. A purity or escape analysis could allow the
  delivery where the receiver provably neither keeps nor writes it. Spec N1.2.
- **Flow-sensitive reads of a `let`** (owner ruling B, 2026-11-02). A read of a `let` takes
  the type of the most recent write in scope, not the join of every write (spec N4.1). The
  `let x = null`, annotated-union and declared-generic faces shipped; left are a binding of lambdas, a member with a concrete
  parameter, and a read handed to a call, which keep the binding's whole function set.
- **An inferred result built at its destination** (owner ruling B, 2026-11-02). When one use
  delivers an un-annotated function's result into a wider record (or a list of them), the
  result is built at the destination and the function's other uses read it at that storage.
  The value must not be writable, between the delivery and a use, in a way that breaks the
  wider or the narrower type.
- **Exact trap kinds through `-O`/`-O3`** (owner ruling (c), 2026-11-02). An optimizer that
  proves a trap always fires folds it into `unreachable`, and the banner can only list the
  causes. Routing each trap kind through a named function kept out of inlining (wasm-opt
  `--no-inline`), or reading a source-map row at the trap, would name the one that fired.
- **Polymorphic recursion through a uniform representation** (owner ruling 2026-11-14: refuse now,
  support later). A generic function that recurses at a growing type argument and an alias that
  names itself at a larger argument stay check errors. When this is built, the checker's
  growth test picks those generics out and they compile once with their type parameter boxed, beside
  the monomorphized ones. Spec T9.1.
- **A formal release cycle** (owner, 2026-12-06; Homebrew part owner ruling 2026-11-14). Tagged
  GitHub releases with builds for the common platforms, linked from the README, and a one-command
  install (Homebrew, or a `curl`/`wget` script). A Homebrew formula is written against a real tag
  and its checksums. Builds on C5.
- **Optional and default parameters on lambdas** (owner ruling 2026-12-06). A lambda takes
  optional and default parameters as a named function does (spec T8.2, E11.3); today's refusal is
  not the design. The spec rule and the `call-bind` proposal are written (#12200); D18761 is the
  capability row.
- **L2: exports frozen at the module boundary** (owner ruling 2026-11-15). An export's types and
  layouts are inferred from its own module alone, and an importer's call is checked against that
  signature; `vl` may print it, and no annotation is required. This is built with L2's inferred
  interfaces (engineering-review-2026-11.md §6).

- **A union-of-lists generic call resolved at compile time** (owner ruling (a), 2026-11-18).
  Where a union argument's member is statically known at the call, the run-time tag dispatch the
  ruling builds resolves to the one instance, as an optimisation. Spec T9.1.
- **Constant list lengths** (owner kept rest parameters, 2026-12-06). `irBce` already proves an
  index lies in `[0, len)`; a list built at a known length that nothing resizes gets a constant
  length fact too, so its loops unroll fully, its checks fold and a list that does not escape is
  replaced by its elements. A rest call is one case: a direct call with a known count below a
  cutoff gets its own copy of the function (or is inlined), and the fact does the rest, so
  `min(a, b)` builds no list. Measure the per-call cost of a 2- or 3-element rest call first. Spec T8.2.

## Consumers

Each consumer keeps its own list. Re-run an ask before scheduling it.
- **webcraft:** `~/webcraft/docs/design/vl-requirements.md`, and in-repo
  [`docs/webcraft-requirements.md`](docs/webcraft-requirements.md).
- **plumb:** `~/plumb/docs/vl-issues.md`. Queued: raw integer SIMD intrinsics, through
  std-api-reviewer. The i32 atomics wrappers are `std:atomic` (#9677, shared with aillu); re-run
  plumb's ask against it for any width or op it still lacks.
- **veldt and sunsuz:** these are on ask only.
  - SIMD S4: integer and byte shapes in `std:simd`. The first slice shipped for aillu (#9678);
    lane access, shifts, `*`, `dot` and `swizzle` remain, on ask.
  - `flat` sub-byte fields and newtypes over byte widths (flat-records-design.md §11.3).
- **sunpa:** `~/sunpa/docs/vl-issues.md`. Two asks, both std API changes (std-api-reviewer, owner
  first), which may fall outside sunpa's scope directive:
  - `std:test` boolean matchers take no message;
  - `vl test` has no per-test time (an opt-in `--durations`).
- **diderven** (chief user): `~/diderven/docs/vl-issues.md`. DV-1000 is B-range.
- **eardstap:** `~/eardstap/docs/vl-issues.md`. **heregeat:** `~/heregeat/docs/vl-issues.md`.
- **irrbahn:** a VL server inside a JS host. Its asks are issues: #11301 (compression, in progress
  as `std:deflate`). It is the consumer that admits `std:deflate` under std-design.md clause (c).
- **emoji-sheep-tag:** it has no doc of its own; its feedback is in
  [Track B](docs/roadmap/track-b-codegen.md).

## Tracks

- **Track A, the type system:** [`docs/roadmap/track-a-types.md`](docs/roadmap/track-a-types.md).
- **Track B, codegen, the memory model and the runtime:**
  [`docs/roadmap/track-b-codegen.md`](docs/roadmap/track-b-codegen.md).

### Track C — CLI

- **C5, distribution.** `release.yml` is a draft that builds and checksums each target. The publish
  job and a release tag remain, and the coordinator decides when; the release cycle is backlogged.
- **C-incremental**, in [`incremental-compilation-design.md`](docs/internals/incremental-compilation-design.md):
  - S5 is in progress, S3 `--watch` and S6 are not started, and S4 is ongoing;
  - Q2 and Q3 wait on a coordinator ruling;
  - the check-skip's residual declines: the compiler graph served 11 of 27 in-graph edits at
    #4917, mostly edits that leave the checked graph unchanged; unmeasured since #4930.
- **C-extern-read.** `vl run` refuses every declared extern global, even one that only an imported
  module declares and nothing reads. The goal is to refuse only a global that reachable code reads or
  writes.
- **C-ci-compile.** The cross-program checked-form cache (perf-opportunities-2026-09.md §B1) would
  remove the per-file std re-check that dominates `tests/vl/check_codegen.test.vl`. Re-measure first.
- **`vl test` follow-ups:**
  - f64 failure rendering;
  - per-test timings and timeouts;
  - `--no-capture`;
  - dot and json reporters;
  - structural diffs;
  - power-assert rewriting.

### Track D — LSP and editor

- Completion and hover for the members a bound grants on `x: T` (`<T: Showable>`).
- UFCS completion offers a workspace `f(self: T, ...)` only from a module already in the graph.
- **Lossless recovery, stage 2.** Convert the remaining lossy skip sites one at a time. Each one makes
  the recovery faithful and deletes its pin from `tests/vl_lossless_recovery_test.ts` (`docs/spec/diagnostics.md#d2-2`).
- Hover for `Map`/`Set` members is unverified.
- **Formatter.** `type` alias bodies are printed verbatim from the source span. Method-shorthand and
  the index and operator call desugars are not probed.
- **AST type-syntax fidelity.** Keep the as-written type syntax, or its span, so the AST is lossless
  for types.
- **Unused-export hints** at struct-field level. They are owner-gated, and fuzzy under structural typing.
- **The hover verbosity stepper** waits on vscode-languageserver shipping the 3.18 hover-verbosity
  API. The renderer's `maxDepth` is ready.
- Not queued until a consumer asks: workspace symbols, DAP, notebooks, monikers and call hierarchy.

### Track E — Browser playground

- **E3, sandboxed execution.** Run user wasm in a Web Worker with a fresh `Memory`, log-only imports
  and time or step limits, so that a long-running or trapping program cannot freeze the editor. It is
  required before any public deploy. The code is in `playground/src/{runtime,playground,main}.ts`.

### Track F — Infrastructure

- **Dogfooding** (standing order). Shell scripts that still do work a VL program can do include
  `gate.sh`, `fuzz-vl.sh` and `refresh-compiler.sh`. `fuzz-vl.sh` rewrites `fuzzgen.vl`'s `RICHVALUES`
  by `sed`, and should pass it as an argument instead. The host-ABI gaps are the `dogfood:` rulings in
  open-rulings.md.
- **F9.** No wall-time baseline for `vl build` or `vl run` is tracked. Seed size, generated-code cost
  and scaling shape are.
- **F-tiers.** The corpus oracle is not redundant (#2950). Moving emitted-wasm execution from V8 to
  the native runner is J1.
- **Compiler cleanup.** Hand-written bulk-append loops in `compiler/` and `std/` are each
  `dst.push(...src)`. Migrating them changes compiler bytes, so it needs its own identity proof.
  Re-derive the count with a script before briefing.

### Track H — Self-hosting and distribution

- **H3, merge-by-renaming**, is a bridge (native-modules-design.md, "Post-parity revisit"). The
  resolve phase (`identDeclIx`) likely supersedes it.
- **H-P1, the return-inference pre-pass checks its bodies twice.** `inferReturnsPrePass` quietly
  checks every un-annotated function on a recursion cycle, then rolls back to the returns, and the
  real pass checks the same bodies again. On the self-compile that is 7.2% of CPU: 887 cycle
  members of 5,919 un-annotated functions, 283 quiet roots, each pulling in its callees by demand
  (lane P, 2026-11-15). A precise mention graph does not shrink the cycles. Keeping the quiet
  pass's results for the bodies it checked, or making it the real check for cycle members, would
  help every recursive program. Re-measure after the hybrid-return flag day, since `return`-only
  block bodies change what inference does.
- **H-M2, wasm-native distribution.** Retire the Rust host by emitting WASI p1, linear memory and
  GC-string copies, and run under a stock wasmtime. It is secondary to the refactor.
- **H-N, native code.** VL compiles its own x86-64 and aarch64 machine code and the Rust host goes:
  an ahead-of-time compiler from VL's emitted wasm subset, plus a GC, traps and a syscall layer, all
  in VL, graded against wasmtime on the same bytes. It depends on no #11060 step. Stages N0–N8 and
  the owner's open questions (including whether H-M2 stays on the path) are in
  `docs/internals/native-backend-design.md`; N0 (`native/census.vl`) can start now.

### Track J — Retire Deno

This track is secondary to the architecture refactor. Shrink the TS over time.
- **J1.** The corpus oracle runs its modules natively (`tests/support/nativeRun.ts`), and
  `support/runWasm.ts` is gone. Suites that instantiate emitted wasm on Deno themselves remain
  (shared memory, imported and initial memory, addr2line, the playground's); move them to the
  native runner or to `node --test`. This is the harness only: the product gains optional JS-engine executors
  (owner ruling 2026-11-29, `docs/internals/js-engine-executor-design.md`).
- **J2.** The behavioural corpus is still driven from Deno. The surviving JS-side tests run under
  `node --test` (coordinator ruling, 2026-12-03, `docs/internals/deno-deprecation.md`).
  - The repo-meta checks (`tests/node/meta/`) move to `.vl` after `vl test` CI wiring: a CI step
    that runs `*.test.vl`, with a seed in the seedless `ci` job and the docs-only path
    (coordinator ruling 2026-12-03).
  - Named VL gaps a port is waiting on (`docs/internals/deno-deprecation.md`, "VL first"):
    - a seedless way for the docs-only path to run a `vl test` file (a fetched release binary
      and seed, say): `tests/node/meta/doc_script_paths.ts` moves to `.vl` then;
    - in-process access to the host-only `args` entry from VL: std has no wasm embedding, so
      `tests/node/cli_args_entry.ts` (the record and `--extern` defines) stays until one exists.
- **J3.** `gen-std` is ported to VL (`scripts/gen-std.vl`). The other `scripts/*.ts` remain (the
  full list is in `docs/internals/deno-deprecation.md` J3). Port each to VL or delete it, e.g.:
  - shared-instance-probe;
  - probe-rollback-census;
  - perf/lsp-keystroke;
  - perf/oracle-abi-probe;
  - std-math/run-v8.
- **J6.** Delete `deno.json`, `deno.lock` and the setup-deno steps once J1–J4 land.
