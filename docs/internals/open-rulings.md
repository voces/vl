# Open rulings — the verified index

**This file is the single place a pending decision is recorded.** The coordinator rules on each
entry (CLAUDE.md §Rulings); none waits on the owner, who may overrule. It exists because the
alternative failed measurably: a sweep of every design doc on 2026-08-03 turned up **54 candidate
"pending owner rulings", of which only 14 were real**. The other 22 (after de-duplication) were
already answered — several *in the same file as the filing*, one 350 lines further down, one in
`DECISIONS.md`, and one already SHIPPED in the Rust host. Three separate ROADMAP rows were found
stale in a single day for the same reason.

**So: a doc may FILE a question, but the status of that question lives HERE.** When a ruling is
made, record it here and in `DECISIONS.md`, and edit the filing to point at the answer rather than
leaving it phrased as open.

**Re-derive before quoting.** Every entry below was verified against the tree, not against the
sentence that produced it, and several filings were found to overstate their own blocked population
(A16's "81 of 244 cells" is stale — see its entry). The verification is folded into each entry.

---
## A. Something is BROKEN while these wait

This is not a preference. The language today accepts or miscompiles a program it should not, and the defect is reproduced in the entry.

Re-run by hand at `a36c91e3` rather than taken from the filing:

```vl
// A16 tag collision — SILENT. vl check rc 0, vl run rc 0, prints the WRONG branch.
type K = "aa" | "bb"
const x: K | string = "zz"
if x is K { print("WRONG: zz claimed to be K") } else { print("ok: not K") }
//        -> WRONG: zz claimed to be K
```

A silent wrong answer at rc 0 on both commands — the worst outcome column there is.

**THAT WITNESS NO LONGER REPRODUCES (re-derived 2026-08-22 on `be49bfcc`), SO THIS SECTION MAY BE
EMPTY.** Pasted verbatim and run, the program above prints `ok: not K`. Two neighbouring witnesses the
A16 row cites go the same way: F1, storing an atom-typed value into `K | f64`, tags it `K`; F2, reading
a narrowed arm back into a `K`-typed position, compiles and prints `aa` where the filing says
*"invalid wasm in 9 of 9 spellings"*. All three also answer correctly on a seed **81 commits older**,
so this is a long-closed class, not a fresh fix.

**Do not read that as "A16 is fixed" — three cells are not a grid.** The filing's population is 81 of
244 (and 420 elsewhere); what has been established is only that the three programs this file prints as
its evidence are not evidence any more. **What it does mean is that the section header is now
unsupported: nothing here is demonstrated to be BROKEN while these wait, and the "cost of waiting"
paragraphs below quote defect counts from the same stale source.** Re-derive the grid before briefing
either A16 ruling — the cheapest honest brief is the grid re-run, not this text.

**And the F3 shape is now the RULE, not a fixed accident (owner, 2026-09-02, DECISIONS.md §"A
subsumed literal arm COLLAPSES"):** `K | string` collapses to `string` because `K`'s values are
all strings, and `x is K` is a value test ("is `x` one of `aa`/`bb`") — which is exactly what the
witness above prints today (re-run on 8a7820e2: `ok: not K`, and `"a"` under `Kind | string` is
`Kind`). Any future A16 tag-scheme work has to preserve that fold, not tag around it.

The same check retired two of the largest rows in `silent-class-inventory-2.md` on the same day; the
shape is general enough that it is worth stating as a rule for this file specifically: **an entry here
is a scheduling instrument, so its witness must be RUN, not read, before it is quoted.**

**N5 (mutable-container variance) used to sit here and is now RULED (2026-08-18)** — see the Ruled
section. Its witness above no longer reproduces: `stash(cats, …)` is a loud reject at HEAD behind
#1456's width gate. What survives it is the union-widening family, which is check-clean invalid wasm
and is a REPRESENTATION gap, not a variance one.

**STATUS 2026-09-06: the F2 witness the two entries below cite as "confirmed live at HEAD" no
longer reproduces either.** Re-run verbatim (`type K = "aa" | "bb"; const x: K | f64 = "aa"; if
x is K { const y: K = x; print(y) }`): `vl check` rc 0, `vl run` rc 0, prints `aa` — where both
entries' "Cost of waiting" sections say `vl build` should fail `type mismatch: expected i32,
found (ref $type)`. Confirmed pre-existing rather than part of this sweep's own PR range (the
same program also runs clean against the compiler built from `13ae7ff3d`, one commit before this
review's batch, using the current seed as bootstrap). F1 and F3 were not re-run. Whoever owns
litunion work should re-derive both `A16-*` entries below before scheduling either ruling — the
"16 INVALID-WASM cells" population they price may be smaller or gone.

### A16-tag-scheme-kind-vs-band

**A16 §7.1 — the litunion tag scheme: a 14th value-atom kind, or a third slot band (an ABI-wide tag re-base)**  
`docs/internals/litunion-compact-rep-design.md:446 (section heading :444; the ruling is stated at :303)`

**The question.** Still the same fork, but option (b)'s advantage is now smaller than §7.1 states, and the filing's own caveat is confirmed: with a declared alias for the flattened set, `K | K2` no longer boxes (verified — `type K/K2/KA` + `function f(): K|K2 { return "aa" }` then `x is K` prints `K`), so (b)'s unique coverage over (a) has shrunk to `K | string` (live, verified) plus the `hasNull`-gated `K|K2|null` niche (gate present: typecheck.vl:5963 `annUnionInnerTy(members, hasNull)`). Accurately: 'Given that flatten already removed the `K | K2` box, is one more atom kind (a) enough, or is the interned member-SET band (b) still worth an ABI-wide tag re-base to close `K | string` and the null-sibling niche?' Two staleness notes for whoever briefs it: ROADMAP.md:450 still says A16 is "blocked on three owner rulings" while ROADMAP.md:830 in the same file records the third as needing none and shipping — the same-file-contradiction pattern again; and #1320's melt finding (see the ref.i31 row) is decision-relevant evidence §7.1's sibling §5 does not carry.

**Options.** (a) 14th kind — `refArrSlotTag` +13→+14 and `mapSlotTag` +16→+17: two constants, 5 and 3 call sites; fixes F1 (atom store), F2 (narrowed read) and the `K | string` half of F3 (kind 13 vs kind 2 discriminate). (b) Third slot band — an interned litunion member-SET table, tags interleaved 3 ways instead of 2; fixes F3 completely but renumbers every union box tag in every program, producing a uniform all-BYTES corpus diff (#1300's calibration: 6 files moved on bytes from ONE vanished union row) that the doc says needs its explanation prepared BEFORE the A/B. (c) Status quo — keep the `string` alias and bolt a litunion leg onto each gate that needs one: rejected in §3 because the cost is proportional to the number of gates forever (7 of 42 `valueAtomKind` sites have the leg, 35 do not) and a missed gate is a silent miscompile. CAVEAT, re-derive before ruling: §7.1 justifies (b) by "Leaves `K | K2` broken and unrejectable", and that consequence is now STALE — slice C (#1306) flattened `K | K2` into a pure literal union that never boxes (§8.1), so (b)'s unique advantage now reduces to the shapes flatten excludes (the `K | K2 | null` niche behind §8.3's `!hasNull` gate). NOTE on "three owner rulings": the doc header (:5) counts §7.1, §7.2 and §7.3; §7.3 (what `K | K2` should MEAN) is NO LONGER live — ROADMAP.md:830 records "that last one needed no ruling and SHIPPED as slice C", so only §7.1 and §7.2 remain.

**NOT blocked by this, and it used to be filed as if it were.** The NUMERIC literal-union family (`type K = 1.5 | 2.5`) is outside both A16 rulings entirely: its members are `i32`/`i64`/`f64` VALUES, it reps as its base scalar (`numLitUnionBaseTy`, stated verbatim in `tyKindOf`'s own literal arm), and there is no interned atom ID for a tag scheme or a `ref.i31` payload to encode. Two soundness fixtures had attributed themselves here — `xfail-false-reject-numeric-litunion-array-in-signature` said "it closes with A16's numeric-literal-union representation, not before" — and both were missing ARMS in the string-only ladders (`tyIsLitUnion` demands `litKind == "str"`), closed without touching either ruling. The one numeric cell that IS an A16 question is `x is K` over `K | f64`, where both arms rep as the same f64 and the box collapses; it is a loud REJECT, not a miscompile, so it does not raise the urgency of either fork.

**Blocked while unruled.** Slice B, the box→atom READ boundary (F2, 16 INVALID-WASM cells) — "This slice should wait for §7's rulings" (:614) — and the compact rep as a whole. Also blocks F3, the `K | string` tag collision (`x is K` is TRUE for a plain `"zz"`), which §4 proves cannot be given a loud reject instead: rejecting the shape moves 12 RUN-OK cells DOWN and rejecting the operation takes another down, so it is not independently fixable.

**Reversible?** Reversible only by paying the renumbering again: picking (a) now and upgrading to (b) later means two ABI re-bases, each a uniform whole-corpus byte diff that is "the hardest kind of A/B to grade". No external ABI consumer is named — every consumer recompiles — so the cost is grading effort and re-baselined goldens, not a stranded artifact.

**Cost if taken.** (a) priced and independently verified: two constants (`refArrSlotTag` +13→+14, `mapSlotTag` +16→+17) over 8 call sites in one file plus arms in `valueAtomKind`/`unMemAtomKind`/`scalarTagOfKind`. (b) unpriced in lines; its stated cost is a whole-corpus uniform BYTES diff, calibrated against #1300 where ONE vanished union row moved 6 files.

**Cost of waiting.** Slice B stays parked by the doc's own instruction (:614) — 16 INVALID-WASM cells that are `vl check`-clean, confirmed live at HEAD by the F2 build. F3's `K | string` tag collision also stays live and SILENT (`x is K` true for `"zz"`), and §4 proves it cannot be given a loud reject instead (12 RUN-OK cells would move down). Note slice A shipped its mirror boundary (#1307, 525 cells UP) without any §7 ruling, so 'blocked on the ruling' is a choice about throwaway work, not a hard block.

<details><summary>verification</summary>

No ruling exists anywhere. `grep -n "RULED\|SHIPPED\|owner" docs/internals/litunion-compact-rep-design.md` → the only SHIPPED/ruled blocks are :476 (§7.3 → slice C #1306), :530 (slice A #1307) and :645; §7.1 at :446 carries no ruling. `git log --oneline -- docs/internals/litunion-compact-rep-design.md` → 1f7b4fc7 (#1305 filing), b7566067 (#1306), 8970dea6 (#1307) — nothing after touches §7. `grep -n "A16" DECISIONS.md` → only :26 and :65, both type-level literal-union entries, no tag-band decision. `git log --oneline -60 | grep -i 'owner\|ruling'` → the last recorded owner ruling in this area is 369c5a6d (#1300 preserve, 2026-07-29), which PRE-dates the filing. The newest doc in the family re-affirms it is live: unboxed-union-rep-design.md:522-525 (shipped #1320) says its phase 3 "re-opens the type-index questions `litunion-compact-rep-design.md` §7.1 hands to the owner". The defects it gates are live at HEAD: F2 witness (`type K = "aa"|"bb"; const x: K|f64 = "aa"; if x is K { const y: K = x }`) → `vl check` rc 0, `vl build` rc 1 `type mismatch: expected i32, found (ref $type) (at offset 0x117)`; F3 witness (`const x: K|string = "zz"; x is K`) → runs rc 0 and prints `K`. Cost claim verified: `grep -rn "refArrSlotTag(\|mapSlotTag(" compiler/*.vl` → exactly 5 + 3 real call sites (wasmEmit.vl:1842,1846,2585,2620,2729,2746,2769,2816) plus the two definitions at emit_classify.vl:14042/14055 — the doc's "two constants, 5 and 3 call sites" is accurate.

</details>

---

## B. Blocks real work, nothing broken

Work is parked on these, but nothing currently misbehaves.

### A16-ref-i31-vocabulary

**Does `ref.i31` enter the emitter's instruction vocabulary?**  
`/workspace/docs/internals/litunion-compact-rep-design.md:461 (also :382, /workspace/ROADMAP.md:831-833)`

**The question.** Same fork, but the case for "yes" is weaker than the filing states and one of option (b)'s premises is gone. The filing says i31 "is the only encoding that does not regress allocations" and that answering no "effectively cancels the feature". Both were written when the compact rep was still a performance change. #1305 §6 already refuted the allocation rationale (the store is one `struct.new`; the payload is a pooled `global.get`), and #1320 refuted the melt rationale ("Nothing melts by changing the payload"; the lever is construction-site count, shipped as #1322/#1337). So cancelling the compact rep costs correctness only, not performance, and the honest question is: is `ref.i31` worth raising the engine-support floor for every VL program in order to close the `K | string` collision and slice B's 16 cells — when a plain 14th tag code in the existing struct/array vocabulary closes the same cells without any new instruction family?

**Options.** (a) Yes — measured available in wasm-tools' shipped set, V8 and wasmtime 47, and it is the only encoding that does not regress allocations; but it is the first non-struct, non-array GC instruction family the emitter would use, raising the engine-support floor for every VL program. (b) No — the alternative `$vbI32` payload box is a measured allocation REGRESSION, so 'no i31' and 'compact rep' are close to mutually exclusive, i.e. answering no effectively cancels the feature.

**Blocked while unruled.** Same population as the tag-scheme ruling: the compact rep and slice B (box→atom READ, 16 cells). It cannot be built without an answer because the encoding choice is the build.

**Reversible?** Yes, at the cost of a second rep migration: dropping i31 later means re-encoding the box again (another emitted-bytes change). Adopting it also permanently widens the engine conformance the toolchain assumes.

**Cost if taken.** Unpriced in lines. Named costs: a new builder pair (`fbI31New`/`fbI31Get`) beside the three existing ones, `atomIsRefKind` (wasmEmit.vl:2414) becoming a three-way payload discipline consumed at 8 unbox sites (from #1320 §5.4). The alternative `$vbI32` route is priced qualitatively as "allocates twice" (an allocation regression).

**Cost of waiting.** Same reduced population as the tag-scheme row: slice B's 16 `INVALID-WASM` cells and the `K | string` silent collision (both re-verified live above). Nothing else. The perf work this ruling was once thought to gate has already been collected by a different route (#1318 `-O3` profile, #1322/#1337 box sink), so waiting no longer costs performance.

<details><summary>verification</summary>

`grep -rn 'i31' /workspace/compiler/*.vl` → zero hits (rc 1), so the vocabulary claim still holds exactly. No ruling in DECISIONS.md or CHANGELOG.md. BUT a LATER design doc the filing does not cite has since surveyed the same instruction family: `docs/internals/unboxed-union-rep-design.md` (#1320, commit 210055bc, master `0ab94642`) evaluates `ref.i31` as candidate (a) and concludes at :528 "**Not recommended at any phase: `ref.i31` (a)** … (a) does not melt", with :254 adding "31 bits cannot hold VL's full-range `i32`" and :453 noting no `fbI31New`/`fbI31Get` builder exists beside `fbStructNew`/`fbStructGet`/`fbRefCast` (emit_bytes.vl:574,580,639). That refusal does not transfer on its merits — A16's i31 would carry an interned ATOM ID (a small dense int), not a full i32 payload — but it is a second, later, measured position by the same project against the same family, and #1320 §6 explicitly re-points at `litunion-compact-rep-design.md` §7.1 as still owner-held, which independently confirms §7.1/§7.2 are unruled.

</details>

### f64-as-i32-out-of-range — RULED 2026-09-02: none of the three; an inexact integer cast FAILS under the trio

**Ruling (owner, 2026-09-02, via `json-design.md` §6 q2 — DECISIONS.md §"Numeric `as` to an
INTEGER target is exact-or-fail under the trio").** The three-way fork below is dissolved
rather than picked: `f64 as i32` succeeds iff the value is integral and in range, and
otherwise fails the way every other `as` fails — bare `as` propagates `null` (the return
must carry `| null`), `as?` yields `null`, `as!` traps. `i64 as i32` stops wrapping under the
same rule; float targets round and never fail; truncation is spelled `trunc(d) as! i32`
(peepholed to the one instruction). Wrapping did not disappear, it got its own spelling:
`x as% i32` keeps the low bits and never fails (owner, 2026-09-04, DECISIONS.md §"`as%` is
the wrap cast, the fourth member of the `as` family"). Nothing ships in std. Not yet BUILT — the suffix is
accepted and ignored on a numeric cast today (D1041), and the build item with its
migrate-`as!`-first sequencing is in ROADMAP §Next. The filing below is kept as it was
verified; the diagnostic half of the ask (a source-located trap message for `as!`) still
stands as part of the build.

**STATUS 2026-09-06: `as%` IS BUILT — re-run on the current seed.** `x as% i32` over an
integer source wraps (`(4294967296 + 5) as% i32` prints `5`); over a float source it is a
loud checker refusal (`` `as%` wraps between integer widths, and f64 is a float — use the
exact family ``), not a silent ignore. Closed by #2542 (2026-09-04, "`x as% T` — the wrap
cast, the fourth member of the `as` family"), which predates this sweep's own PR range but
was caught re-running this entry's own claim. The diagnostic half (a source-located `as!`
trap message) was not re-verified here.

**Out-of-range `f64 as i32` — trap, saturate, or wrap** (as filed)  
`/workspace/ROADMAP.md:748-754`

**The question.** Accurate, with two small corrections. (1) The filing's own example does not compile: `1e30` is `undeclared identifier 'e30'` (verified) — scientific notation does not lex, which ROADMAP already notes as a separate small gap, so any diagnostic work here must use a plain-decimal witness. (2) The backtrace is no longer bare: the trapping frame now symbolizes as `vl!go` and the trap reason prints as `wasm trap: integer overflow`. It still carries no source location, so the diagnostic half of the ask stands, but it is a missing span rather than an unreadable `<wasm function 5>`.

**Options.** (a) Keep the trap (`i32.trunc_f64_s`) — defensible under the 'traps are for bugs' model, but must gain a source-located diagnostic instead of a bare `wasm backtrace: vl!<wasm function 5>`. (b) Saturate (`i32.trunc_sat_f64_s`, Rust's answer, `2147483647`) — total function, no trap, silently clamps a bug. (c) Wrap (JS's answer, `1215752192`) — matches JS-origin ports, silently wrong for everyone else. All three are one opcode/lowering choice; the neighbours genuinely diverge, so no measurement decides it.

**Blocked while unruled.** Nothing is compiled-blocked — the behaviour ships today by accident. What is blocked is documenting the cast semantics at all, the missing diagnostic, and any consumer (e.g. webcraft's determinism-critical numeric code) reasoning about the edge.

**Reversible?** Semi-reversible and asymmetric: trap→saturate later silently changes the results of already-shipped programs; saturate→trap later turns running programs into traps. Cheapest to rule before it is documented and depended on.

**Cost if taken.** Stated as one opcode/lowering choice (`i32.trunc_f64_s` → `i32.trunc_sat_f64_s` at emit_bytes.vl:465, plus the i64 twin at :475). The diagnostic half is unpriced. No line count is given anywhere for the source-located-diagnostic work, which is the larger of the two.

**Cost of waiting.** Nothing is compiled-blocked — the trap ships today. What degrades: the cast's semantics stay undocumented in DECISIONS.md while programs are being written against them, so the trap→saturate direction gets more expensive with every consumer (the filing's own asymmetry argument). Concretely blocked: writing the semantics down at all, the source-located diagnostic, and webcraft's determinism-critical numeric code reasoning about the edge.

<details><summary>verification</summary>

Repro: `const d: f64 = 100000000000.0; const i = d as i32` → `vl run` rc 1, `Error: error while executing at wasm backtrace: 0: 0xc0 - vl!go / 1: 0xca - vl!<wasm function 6>` / `Caused by: wasm trap: integer overflow`. Emitter confirmed trapping-only: `compiler/emit_bytes.vl:463-465` emits `OP_I32_TRUNC_F64_S` with the comment "truncate toward zero (trapping)", :473-475 the i64 twin; the only `trunc_sat` mention in the whole compiler is `wasmEmit.vl:8781`, a comment about opcode-space numbering, not an emission. No ruling in DECISIONS.md. ROADMAP.md:748-754 still reads "REMAINING is a SEMANTICS + DIAGNOSTIC item" with the three-way fork open.

</details>

### O-default-build-optimizes

**Whether the DEFAULT build path optimizes at all (and whether `vl run` gets a rung flag)**  
`docs/internals/perf-landscape.md:874-888`

**The question.** Same question, correctly priced: the §6 '-O3 gap' defect list is now TWO live rows (struct-field 2.92x, lambda-hot 3.01x), not four — and the two that died were closed by option (d), emitter work (#1324 return_call, #1326 closure dispatch). So the honest framing is 'is the remaining two-row gap worth making the default build ~40x slower (9 ms -> ~380 ms) and dependent on a binary whose absence is a silent no-op, when the emitter route has demonstrably burned down half the table in five items?'

**Options.** (a) LEAVE THE DEFAULT UNOPTIMISED — a build stays ~9 ms instead of ~380 ms, there is no hard dependency on a `wasm-opt` binary (which today is a SOFT NO-OP that writes the unoptimised module and exits 0 when missing), and the measured up-to-2.4x rotated-loop penalty is never imposed on anyone; cost: every user and the self-hosted compiler keep paying the documented gaps (`collections/struct-field` 2.90x, `algorithms/map-filter-reduce` 1.80x, `recursion/mutual` 1.23x), which §6 files as a DEFECT against the project's own 'users must not need hacks' law. (b) OPTIMIZE BY DEFAULT — closes those gaps for everyone; cost: ~380 ms per build, a toolchain dependency whose absence is silent, and it hands every tight scalar loop binaryen's loop rotation, measured up to 2.4x SLOWER under wasmtime (an upstream Cranelift defect that opt-profile §7.6 rules is 'not ours' and expects to close from underneath us). (c) WIRE ONLY `-O`/a rung flag INTO `vl run` — partial, and immediately re-raises O-release-rung-default. (d) CLOSE IT IN THE EMITTER (P2 shipped; P9 ~5.6% and default-rung-only) and keep the default unoptimised.

**Blocked while unruled.** P9's disposition — the notes re-file it as 'a default-rung ergonomics fix, and it should be quoted that way or not scheduled', which is only decidable once the default rung is settled; and whether the `-O3`-gap table in §6 is a defect list to burn down or an accepted property of the toolchain.

**Reversible?** Yes — it is a CLI default in `scripts/vl-host/src/main.rs:1355-1372`. But it moves every build's wall clock including CI and the self-compile, so a flip in either direction is felt project-wide immediately, and artifacts already distributed under the old default are not retroactively changed.

**Cost if taken.** (b) is the 4-line dispatch at scripts/vl-host/src/main.rs:2399-2404 plus the soft-no-op path at :1507-1521 becoming load-bearing; (c) is one arm in run_cmd's arg loop (:1637-1651). Wall-clock cost is measured: +220 to +395 ms per build (summary.md compile-time table). No line-level estimate is recorded in any doc; the docs price it only as 'a CLI default'.

**New evidence (2026-08-18), not in the filing: the shipped compiler is itself an unoptimised artifact.** `build/vl-compiler.wasm` is **1,224,039 B**, against 918,258 B at `-O` and 919,547 B at `-O3` for the same module — so the seed every self-compile runs through has never had `wasm-opt` applied to it. This cuts both ways and should be weighed rather than quoted: it is the strongest single argument that option (a) is already the de-facto answer and nothing has caught fire, AND it is where option (d)'s emitter work actually lands (P9's 5.6% applies to the compiler precisely because the compiler sits at the default rung — see the `O-release-rung-default` ruling).

**Cost of waiting.** Every default build and every `vl run` (which has no rung flag at all) keeps paying collections/struct-field 2.92x and algorithms/lambda-hot 3.01x, filed at perf-landscape §6 as a DEFECT against the project's own 'users must not need hacks' law. P9's disposition stays undecided, since 'a default-rung ergonomics fix' is only quotable once the default rung is settled.

<details><summary>verification</summary>

(1) Live at HEAD, scratchpad: `vl build t.vl` -> 189 bytes; `VL_WASM_OPT=... vl build t.vl -O` -> 92 bytes; `-O3` -> 91 bytes. The default path does not optimize. (2) `sed -n '2399,2404p' scripts/vl-host/src/main.rs` -> `if args.iter().any(|a| a == "-O3") { optimize_in_place(..., RELEASE_PASSES) } else if ... "-O" ...` — nothing else. `grep -n 'fn run_cmd' -A 25` (:1627-1651) -> the run arg loop matches only `--compiler`, `-e`, `--batch`; no rung flag. NOTE the filing's cite `main.rs:1355-1372` is stale — that range is `run_batch`'s output sink. (3) No ruling: `grep -n -i 'release profile|wasm-opt|optimiz' DECISIONS.md` -> H4/H4.1/H4.5 rule wasm-opt is an OPTIONAL external optimizer and B-validwasm exists so it can be SKIPPED; that constrains toward (a)/(d) but decides nothing about the default. `git log -S'optimize_in_place' -- scripts/vl-host/src/main.rs` -> #282, #430, #1318 only; none flips the default. (4) THE FILING'S PRICING IS HALF DEAD. Against bench/results/summary.md (sweep of 2026-08-03, post P1/P2/P3/P4a/P5): recursion/mutual 829.0 vs -O3 827.2 (was 1560.3/1269.9 = 1.23x — GONE, P1 return_call); algorithms/map-filter-reduce 642.1/575.1 = 1.12x and now a WIN vs deno (was 1.80x); algorithms/lambda-hot O3-GAP-3.01x (was 11.81x, P2); only collections/struct-field holds at O3-GAP-2.92x (was 2.90x). (5) Build-cost claim confirmed: summary.md compile-time table, `vl build` 7.4-14.0 ms vs `vl build -O3` 231-406 ms.

</details>

### utf8-byte-swap-core-rulings

**Three CORE questions the `std:utf8` audit found the byte-indexed-UTF-8 swap cannot answer for itself — what `fromCodePoints` does with a non-scalar, whether `s.bytes()` is writable, and whether `encodeUtf8` returns raw or sanitized bytes**  
`docs/internals/utf8-byte-ready.md` §NonScalar / §Ownership / §Wrap (the full audit; per-export table at §Exports)

**The question.** `str-byte-semantics.md`'s checklist item 6 asked for `std/utf8.vl` to be audited before Step 2 ships. It has been. Two of the five exports were broken by the swap (`utf8Length`, `encodeUtf8` — both indexed a string; repaired byte-identically in the same change), three were untouched (`decodeUtf8`, `decodeUtf8At`, `decodeUtf8Lossy` are `u8[]`-domain), and the audit's `at`-coordinate question ruled itself (bytes, and it always was — §at). What it could **not** rule are three questions that belong to the CORE:

- **N1 — what does `fromCodePoints` do with a non-scalar element after the swap?** Today it stores it VERBATIM; measured on this build, `fromCodePoints([0xD800]).charCodeAt(0)` is 55296, `[0x110000]` is 1114112, `[-1]` is -1. That is only possible because the backing is `i32`. Once it is UTF-8 bytes there is no such storage, so the core must substitute, trap, or drop. **The tree already holds two different answers**: `encodeUtf8` substitutes U+FFFD while `print` DROPS (`print(fromCodePoints([97, 0xD800, 98]))` writes exactly `ab` — `hexdump -C` of stdout is `61 62 0a`). **This one fails silently** — drop and substitute both produce a perfectly valid string.
- **N2 — is `s.bytes()` writable?** §Byte view specifies it as a zero-copy view justified by string immutability, but that justification is one-directional: it establishes the string cannot change under the view, not that the view cannot change under the string. `u8[]` is demonstrably mutable — measured, `const b = encodeUtf8("hello"); b[0] = 74; b.push(33)` yields `"Jello!"` at length 6. If `bytes()` is writable, string immutability is breakable from ordinary VL in two lines, and §Equality's cached hash rests on it.
- **N3 — does `encodeUtf8` return RAW bytes (a view, possibly malformed under Go-lean §Validity) or SANITIZED bytes (a copy, always well-formed)?** It decides `utf8Length`'s fate with it: the module's stated no-drift invariant ties the measurement to the encoder, so raw ⇒ `utf8Length` is exactly `.length` and should be deleted; sanitized ⇒ it stays an O(n) function that disagrees with `.length` on malformed input.

**Options.** N1: (i) substitute U+FFFD; (ii) trap; (iii) drop (what `print` does today). N2: (i) read-only view — needs a read-only array notion VL lacks, or a discipline; (ii) writable view — O(1) but breaks immutability; (iii) copy — safe, gives up the O(1) claim §Byte view makes. N3: (i) raw; (ii) sanitized.

**Recommendations.** N1 → **substitute U+FFFD**, and bring `print` into line. It matches the shipped `encodeUtf8` ruling and its argument (a fallible constructor infects every caller for an input no correct program produces, and must still emit *some* bytes), matches WHATWG, and makes *"every string `fromCodePoints` produces is well-formed UTF-8"* true by construction. Trapping is the defensible alternative and should be rejected explicitly rather than by omission — it turns a `u8[]` → `i32[]` → `string` pipeline into a panic on data. N2 → **read-only**, with `encodeUtf8` kept as the named wrapper so the ownership change has somewhere to be documented; nothing in the tree mutates an `encodeUtf8` result today (`std/fs.vl` hands all five straight to a host builtin), so it is safe to make now and a silent contract change for any future caller if it is not. N3 → **raw**: §Byte view already specifies `bytes()` as the raw zero-copy view and `encodeUtf8` should not be a different, costlier operation wearing the same shape; a caller wanting the guarantee composes `decodeUtf8Lossy(s.bytes())` and pays visibly, which is §Codepoints' own principle.

**Blocked while unruled.** Nothing today — a string can hold a non-scalar and everything works. Step 2 of the strings migration is what is parked: collapsing `utf8Length`/`encodeUtf8` onto the core surface before N1 is answered creates a silent data-loss path (a dropping `fromCodePoints` plus a raw-bytes `encodeUtf8`).

**Reversible?** N1 and N3 cheaply, right now; N1 becomes a semantic change to shipped behaviour afterwards. N2 is the one-way one: shipping a writable `bytes()` and narrowing it later breaks callers, while shipping it read-only and widening later does not.

**Cost if taken.** N1: the substitution already exists as `scalar()` in `std/utf8.vl` — moving it into `fromCodePoints`'s lowering is porting three comparisons; `print`'s alignment is host-side. N2: unpriced; the cheap form is a discipline plus a doc line, the expensive form is a read-only array type. N3: (i) is a deletion and a one-line body; (ii) is the status quo cost.

**Cost of waiting.** N1 only, and only from Step 2 onward: ship the swap unruled and `fromCodePoints` acquires whatever the emitter happens to do, with no diagnostic and a valid-looking string either way.

<details><summary>verification</summary>

Open at this commit. `grep -rn '"bytes"\|"cpAt"\|"cpLen"\|"backwards"\|"isCharBoundary"\|"compact"' compiler/*.vl` → **zero hits**: none of §Codepoints'/§Byte view's methods exists yet, so N2 and N3 are genuinely ahead of the code rather than describing shipped behaviour. The core string surface today is four members — `slice`, `indexOf`, `includes`, `charCodeAt` (`compiler/check_query.vl:516-519`). `fromCodePoints`'s signature `(i32[]) => string` at `compiler/driver.vl:1123`. No ruling elsewhere: `grep -n -i 'fromCodePoints\|non-scalar\|surrogate' DECISIONS.md ROADMAP.md` finds no unit or substitution ruling; `strings-design.md` §Validity rules the *decode* direction (Go-lean, U+FFFD) and is silent on the *construction* direction, and §Byte view's immutability argument is quoted in full in the audit and does not reach N2. The three measurements above (verbatim non-scalar storage, `print` dropping, `encodeUtf8`'s result being mutable and growable) were run on this build with `scripts/vl-host/target/release/vl run … --compiler build/vl-compiler.wasm`; the `print` row is a `hexdump -C` of the process's stdout, not a terminal reading.

</details>

---

## C. Ergonomics, naming and future extensions — blocks nothing

Genuine decisions, none of them urgent. Several will be forced by a later slice (the error-shape name lands with `std:fs`); the rest can wait indefinitely.

### strings-build-and-interpolation-surface

**OQ-1 — the string-building surface: builder type, interpolation syntax, `std:fmt`, or which mix**  
`docs/guide/strings-design.md:915 (section "## Open questions for the owner" :875)`

**UPDATE 2026-08 — two premises of this filing are now FALSE, measured.** (1) **The perf trap is NOT closed.** B7b's string-accumulation fusion shipped in `compiler/toWasm.ts` (PR #168) and was deleted with the TS core (PR #466); it was never ported, and `grep -rn "accumulat" compiler/*.vl` finds no recognizer. `s = s + "abcdefgh"` in a loop measures 313 / 1502 / 7614 ms at 20k / 40k / 80k appends — quintupling per doubling, i.e. quadratic. The `tests/cases/strings/accum-*.vl` fixtures still pass because they assert only the RESULT, which per-append concat also produces; they are blind to the cost class they were written to pin. So the "builder type for the accumulations fusion cannot prove" sub-question is now "a builder type, or re-port the fusion, for accumulations generally" — and it is the one part of this entry that is urgent rather than ergonomic. (2) **`trim`/`replace` now have a home.** `std:str` ships them (with `split`/`join`/`repeat` moved into it and re-exported from `std:fmt`, so there is one implementation), which settles 5 of 5 method placements at the `std` tier; what remains of that sub-question is only OQ-3's core-vs-`std` line. The remaining live halves of this entry are the builder type, interpolation, and `format(...)`.

**The question.** Accurate as filed, with the residue narrowed by the tree: the perf trap is closed (B7b) and 3 of the 5 core-vs-std method placements are settled by shipping (split/join/repeat in std/fmt.vl; slice/indexOf in core). What remains for the owner is (i) a builder type for the accumulations fusion cannot prove, (ii) whether any interpolation LEXICAL form is adopted at all, (iii) a `std:fmt` `format(...)` — which is the cheapest of the three and needs no ruling beyond 'yes' — and (iv) where `trim`/`replace` live. Do not re-file the O(n²) build trap; it is fixed.

**Options.** A builder/`StringBuilder` type — amortized O(1) append with one final `.toString()`, covering the cases the shipped B7b accumulation fusion cannot see, no new syntax. Interpolation syntax — `f"…{x}"` or backticks, pure ergonomics but a new lexical form and the stickiest commitment. A `std:fmt` `format("Hello {}", name)` — no new syntax, and `std:fmt` already exists. They are explicitly NOT mutually exclusive; the doc recommends builder first, interpolation later, `std:fmt` backing both, and hands the mix and the syntax to the owner. Partly OBE, do not re-file it whole: the perf half is DONE (B7b fusion makes `s = s + e` in a loop O(n)), and the sub-item "also to assign (core vs `std`): split / join / trim / replace / repeat" is already answered for three of five — `split`, `join` and `repeat` ship in std/fmt.vl (:101, :86, :59); only `trim`/`replace` are unplaced.

**Blocked while unruled.** Nothing is broken — the O(n²) build trap was closed by B7b without a surface change. What is blocked is the ergonomic half of the string story (a builder for the cases fusion cannot prove, and any formatting/interpolation surface at all).

**Reversible?** Split. A builder type or a `std:fmt` function is additive and replaceable. An interpolation form is a lexical commitment — once programs are written in it, it cannot be withdrawn, only deprecated.

**Cost if taken.** Unpriced. Rough shape from the tree: `format(...)` is std-only (std/fmt.vl already exists and already does i32/i64/boolean rendering); a builder type is std plus possibly emitter support to beat the shipped fusion; interpolation is lexer + parser + emit, the only one touching the grammar.

**Cost of waiting.** No correctness or perf cost — the O(n²) loop is fused (B7b) and `s = s + e` stays the idiom. What stays absent is any formatting surface at all: a program building a message today writes `+` chains with `std:fmt.toString`, and `trim`/`replace` have no home. Interpolation is the one option with a one-way cost, so waiting is cheap for it specifically.

<details><summary>verification</summary>

Open, and the filing's own OBE caveats check out. docs/guide/strings-design.md:915-937 carries the question with recommendations and no ruling. `grep -rn "StringBuilder\|interpolation" ROADMAP.md CHANGELOG.md DECISIONS.md` → exactly one hit, DECISIONS.md:314 — 'A builder type + interpolation sugar remain OQ-A's open ergonomic halves. (B7b)' — which re-states the question as open rather than answering it. Perf half DONE, verified: DECISIONS.md:300-314 records B7b, and `ls tests/cases/strings/ | grep accum` → 8 fixtures (accum-basic, accum-empty, accum-adv-reads-s, accum-adv-reset, accum-adv-other-read, accum-seed-chain, accum-serializer, accum-tostring). Method placement verified at the exact cited lines: `grep -n "export function" std/fmt.vl` → toStr:46, repeat:59, padLeft:72, join:86, split:101 — so split/join/repeat ARE placed; `grep -rn "trim\|replace" std/*.vl` → no trim/replace anywhere, and `slice`/`indexOf` are core builtins per DECISIONS.md:316-320. There is no `format(...)` in std/fmt.vl.

</details>

### strings-char-type

**Strings OQ-B — is the `s[i]`-is-an-i32 papercut worth a dedicated `char` type?**  
`/workspace/docs/guide/strings-design.md:941 (the decision sentence at :952)`

**The question.** Restated with the option costs corrected: the filing calls (b) "additive sugar and reversible", and it is not. There is no range/slice-index syntax in VL at all — `grep -rn 'RangeExpr|DotDot|\"\\.\\.\"' compiler/*.vl` finds only path-segment handling in driver.vl:1745 — so `s[0..1]` mints a new expression form, i.e. (b) is a GRAMMAR change just as (c) is a type change, and only (a) is free. And (a) is not merely "keep i32": the string→one-char route already exists as `s.slice(0,1)` (DECISIONS A7, typecheck.vl:12211), so the accurate question is whether the papercut justifies new SYNTAX (b) or a new PRIMITIVE (c) when a method spelling already covers it.

**Options.** (a) Keep `i32`, use the existing `fromCodePoint(c)` idiom — consistent with the already-DECIDED char-literal model, no new type; the papercut stays (`"x" + s[0]` does integer arithmetic, not concatenation). (b) Keep `i32` and add one-char-slice sugar `s[0..1]` yielding a string — the doc's recommendation; small, additive, leaves the decided model intact. (c) A `char`-as-1-char-string type (Swift `Character` flavour) that concatenates directly — the largest change; the doc notes UTF-8 storage tilts against it, since over UTF-8 the element is a decoded code point for which a bare `i32` is the more honest fit.

**Blocked while unruled.** Nothing is blocked; this is a live ergonomic papercut in today's language (`s[i]` is an `i32` today), not a capability gap.

**Reversible?** (b) is additive sugar and reversible. (c) mints a new primitive type in the surface language and is effectively permanent — and it would sit against the already-decided "`'a'`, `s[i]` and a decoded element are all `i32` code points" model, so it is the choice that has to be made deliberately rather than drifted into.

**Cost if taken.** Unpriced. Neither strings-design.md nor DECISIONS.md nor ROADMAP.md carries a line/file estimate for any of the three options; my own reading is that (b) needs lexer + parser + checker + emitter work for a range form that has no other user in the language, but that is my estimate, not a measured one in the tree.

**Cost of waiting.** Nothing is blocked; the papercut is live and unchanged — `"x" + s[0]` does integer arithmetic on a code point rather than concatenating, with `fromCodePoint(s[0])` and `s.slice(0,1)` as the working idioms. One thing does drift: strings-design.md's whole storage story (UTF-8 + ASCII flag) is unimplemented — DECISIONS.md:306 says storage is still `array i32` of code points, "frozen until self-hosting" — so if the storage decision ever executes, the `char` question should be re-derived against UTF-8 rather than against today's i32-array, which is the tilt 1b374374 already recorded.

<details><summary>verification</summary>

The premise holds in today's tree and no ruling exists. `sed -n '1,30p' tests/cases/strings/basics.vl` → `print(s[0])` with the pinned expectation `// @log 104`, i.e. `s[i]` is an i32 code point (the header says "a `string` is a WasmGC i32-array of char codes… `s[i]` (array.get → char code)"). `grep -n '\"char\"' compiler/*.vl` → nothing: there is no `char` type. The already-decided char-literal model is not just decided but load-bearing in the compiler's own source — compiler/lexer.vl:365 `if e == '\''` and :593 `if quote == '\''` compare char literals as i32. `fromCodePoint` exists (typecheck.vl:12591, tests/cases/strings/from-code-point.vl). No later ruling: `grep -n 'OQ-B|char type' DECISIONS.md ROADMAP.md` → nothing; strings-design.md's only later edit anywhere near this is 1b374374 "tilt OQ-B to i32", which is a recommendation, not a ruling.

</details>

### str-byte-index-unit-rulings

> **TWO OF THE THREE ARE RULED AND SHIPPED (Stage 2c, the UTF-8 swap).** **R1 → CODE
> POINTS**: `padStart`/`padEnd` measure `len` with `cpLen()` and `padFill` tiles code
> points, so a column stays a column on non-ASCII input and a multi-byte pad can no longer
> be truncated mid-sequence. **R2 → CODE POINTS**, i.e. the conservative answer already in
> the code, now load-bearing rather than incidental. Fixture:
> `tests/cases/std/str-pad-codepoints.vl`. **R3 (trim's whitespace set) REMAINS OPEN** — it
> is rep-independent, it gated nothing before the swap and gates nothing after, and the
> deadline R1 carried ("ship the swap without ruling it and `padStart` changes meaning with
> no diagnostic") does not apply to it. The rest of this entry is kept as the record of the
> evidence the two rulings were made on.

**Three `std:str` semantics the byte-indexed-UTF-8 migration cannot decide for itself — padding width, the empty-needle boundary, and trim's whitespace set**
`docs/internals/str-byte-semantics.md` §R1/§R2/§R3 (the full audit; per-function table at §Table)

**The question.** `docs/guide/strings-design.md` §API is DECIDED — `s[i]` becomes a byte, `.length` a byte count, `slice` byte offsets. An audit of all 15 `std/str.vl` exports against that target classifies 7 unchanged, 0 improved, 5 broken-as-shipped (repaired in the same PR, byte-identically on today's build) and **3 needing an owner ruling**:

- **R1 — `padStart`/`padEnd`'s `len`: bytes or code points?** `"héllo".padStart(8, " ")` prepends 3 spaces today and 2 after. `len` is the module's only WIDTH rather than an offset, so unlike every other number in the file it has no matching `slice` to cancel against and the unit is observable. **This one has a deadline**: unruled, the swap changes what a shipped function means, silently.
- **R2 — what is a "boundary" for an EMPTY needle in `split`/`replaceAll`?** Byte boundaries or character boundaries. The byte reading makes `"é".split("")` two half-characters and `"é".replaceAll("", "-")` an invalid string. Already resolved CONSERVATIVELY in code (the loops iterate rather than index, so today's answer survives); reverting is two lines.
- **R3 — should `trim` strip ASCII whitespace or Unicode whitespace?** REP-INDEPENDENT, gates nothing, filed because the audit found the module's stated justification for ASCII-only is false: it cites Go's `strings.TrimSpace` as stopping at the six ASCII characters, and Go's six are a fast path that falls through to `unicode.IsSpace`. Rust, Python and JS all strip NBSP too; only C does not.

**Options.** R1: (i) bytes — O(1), consistent with `.length`, but aligns nothing once a non-ASCII character appears and can truncate mid-character; (ii) code points — O(n), needs `cpLen` (already specified in §Codepoints); (iii) two names. R2: (i) code-point boundaries (today's answer, always valid UTF-8); (ii) byte boundaries (mechanically consistent with `.length`, can emit invalid strings). R3: (i) keep ASCII-only (right for scanners, a byte test, no decode); (ii) Unicode `White_Space` — a fixed 25-code-point predicate, NO tables needed, so the "that needs `std:unicode`" objection does not hold; (iii) both, named apart.

**Recommendations, with the measurement behind each.** R1 → **code points.** Measured locally: Rust `format!("{:>8}", "héllo")` pads by chars, Python `rjust` by code points, JS `padStart` by UTF-16 units, and C `printf("%8s")` by bytes — C being the only byte answer and the only visibly ragged column. Go, the byte-indexed language VL is joining, documents *"Width and precision are measured in units of Unicode code points, that is, runes. (This differs from C's printf where the units are always measured in bytes.)"* §API's one-coordinate-system argument is about OFFSETS and does not reach a width. R2 → **code points**, unanimous: Go documents *"Split splits after each UTF-8 sequence"*, Rust/Python/JS all keep `é` whole; JS is the cautionary case, splitting at its index unit and so handing back lone surrogates for an emoji. R3 → **both, named** (`trim` = Unicode, `trimAscii*` = the six) when a second caller exists, else Unicode — the module already resolved this exact tension correctly for `toUpperAscii`.

**Blocked while unruled.** Nothing today. R1 acquires a cost at Step 2 of the strings migration: ship the swap without ruling it and `padStart` changes meaning with no diagnostic. R2 and R3 block nothing at any point.

**Reversible?** Cheaply, right now, and not later. `std:str` has NO importer outside `std/fmt.vl` (whose `padLeft` delegates to `padStart`) and `tests/cases/std/str-*.vl` — nothing in `compiler/*.vl` imports it — so R1 is two functions and one line each today. Once programs pad columns with it, changing the unit is a breaking change.

**Cost if taken.** R1: `padStart`/`padEnd` swap `self.length` for a code-point count and `padFill` tiles code points — under 20 lines, plus `cpLen` whenever §Codepoints lands. R2: zero if the recommendation stands (already implemented), two lines to revert. R3: (ii) is a 25-value predicate; (iii) adds three exports.

**Cost of waiting.** R1 only: every day of waiting is free until Step 2 ships, and after that the ruling is a breaking change instead of an edit.

<details><summary>verification</summary>

Open, and the underlying rep decision is real rather than aspirational. `docs/guide/strings-design.md` §API/§Storage are marked DECIDED with Step 2 in the migration list; `docs/internals/str-byte-semantics.md` is the audit filing these three and carries the per-function table, the differential property check (73,800 exhaustive + 200,000 randomized two-domain trials, zero disagreements) and the survey measurements. No ruling exists elsewhere: `grep -n "padStart\|padEnd" DECISIONS.md ROADMAP.md` finds no unit ruling, and OQ-3 in strings-design.md (RESOLVED — the 15 names stay in `std:str`) explicitly defers this, noting *"`padStart(s, 3)` must decide bytes-or-characters, and that ruling wants to be cheap."* Importer census re-derived: `grep -rl 'std:str' --include='*.vl' .` → `std/fmt.vl`, `std/str.vl`, and eight `tests/cases/std/str-*.vl` files, nothing else.

</details>

### buffer-scalar-arg-accessors — CLOSED 2026-08-24: SHIPPED

**Ruled by the consumer asking for it.** webcraft's A1 (2026-08-24) names this function by name as
their highest-priority ask, and the fork this entry poses — "std surface now, or wait for B6b's LICM
to make the plain view spelling fast" — has only one arm left: B6b's LICM was **refuted as a measured
negative** on 2026-08-16, three weeks after this entry was filed. Two of the costs priced below are
also wrong on re-measurement: the +162-byte size tax is **zero** (only imported names are emitted),
and the "immutable `struct.get`" framing is false (every field is emitted mutable, and an
immutability A/B moves nothing). See the ruling block further down for the full accounting and the
numbers on the consumer's own kernel. Everything below is the filing as it stood.

**Per-width scalar-argument accessors (`getF32At(base, length, i)`) — widen `std:buffer`'s public surface, or leave the 3.0x to hand-written loops**  
`docs/internals/buffer-design.md:2120 (section §M4, heading :2071); indexed at ROADMAP.md:424`

**The question.** Accurate as filed. One refinement worth handing over: the measurement now separates the two costs, so the ruling is not 'is the fence too expensive' — §M4 prices six bounds compares at 0.140 ns/element (11%) and the seven descriptor field reloads at 1.095 ns (89%). The accessor would sell the HOISTING, not the fence removal, and the same hoisting is what ROADMAP B6b (backing-pointer LICM) would deliver in the compiler instead — so the honest fork is 'std surface now, or wait for B6b's LICM to make the plain view spelling fast'.

**Options.** Ship it — one function per width, ZERO compiler lines, and it puts the measured fast shape behind the std surface: 3.0x on the fenced two-view kernel, with the bounds fence costing only ~0.023 ns per compare (the field RE-READ, not the check, is 89% of the view spelling's excess). Don't ship it — the same win is reachable today by hand (hoist `byteAddrF32(0)` and `.length`, then bare `__load_f32__`/`__store_f32__`: 0.296–0.500 ns/element at all three optimizer rungs), and `std:buffer` avoids four more public names plus the §L6a size tax. The doc is explicit that this fixes nothing — it is pure surface.

**Blocked while unruled.** Nothing. It is additive, and the measured win is available by hand today; the doc and ROADMAP both file it as "NOT shipped" pending the ruling rather than as a blocked defect.

**Reversible?** Asymmetric. Not adding it is fully reversible. Adding it is close to one-way: a public `std:buffer` name is consumer-visible surface, and removing it later breaks callers.

**Cost if taken.** Priced by the doc and consistent with the code: one function per width, ZERO compiler lines (`getF32At(base, length, i)` + three siblings). Ongoing cost is §L6a's measured size tax — +162 bytes per width family on EVERY program importing `std:buffer`, used or not (bisected: 1076 → 1336 → 1498 bytes), which goes to zero at `-O3 --closed-world` (394 bytes either way). Win: 3.0x on the fenced two-view kernel.

**Cost of waiting.** Nothing degrades. The same 3.0x is reachable by hand today (hoist `byteAddrF32(0)` and `.length`, then bare `__load_f32__`/`__store_f32__`: 0.296–0.500 ns/element at all three rungs), and the shape is already documented for the consumer at webcraft-requirements.md:596-618. Not adding it is fully reversible; adding it is public surface that cannot be withdrawn — the asymmetry argues for leaving it open until a consumer actually asks.

<details><summary>verification</summary>

Unshipped, freshly filed, and not covered by any earlier buffer ruling. `grep -n "export function" std/buffer.vl` → 25 exports (Buffer, bufferMark/Release, load*/store*/store8/store16, fill, copyFrom, f32view/i32view, getF32/setF32/getI32/setI32, the four `"[]"`/`"[]="` operator functions, byteAddrF32/byteAddrI32) — no `getF32At` or any scalar-argument accessor. `grep -rn getF32At std/ compiler/` → zero; the identifier exists only in docs (buffer-design.md:2120, ROADMAP.md:424, webcraft-requirements.md:610). The filing is one day old: `git show --stat 18598d15` → 'docs(vl): webcraft P1.4 … (#1338)', 2026-08-03, and its diff to buffer-design.md is what added §M4's ruling paragraph. Buffer's own owner-question section §D (O1–O7, doc lines 404-570) is fully RULED and shipped in S5 (§J) and does not cover this; no §M5/M6/M7 heading rules it either.

</details>

### collections-list-array-naming

**Collection type NAMES (`List`/`Array`) and whether a representation-forcing annotation exists**  
`/workspace/docs/guide/collections-design.md:1112,1118-1120 (also /workspace/ROADMAP.md:952-953)`

**The question.** Accurate as filed. Worth noting the surrounding decision is already made and recorded, which narrows this: §OQ.1's main question ("`[...]` is the collection literal and `T[]` the type") is marked "**DECIDED this review (no longer open)**" — so this is a genuinely residual sub-point, not an open surface design.

**Options.** (a) Keep `T[]` + inference as the whole surface (today's committed position) — one spelling, no way to pin a representation when the inference is conservative. (b) Expose `List`/`Array` as real type names — familiar and explicit, but they become collidable identifiers and two vocabularies for one concept; the doc also warns `Array<T>` is already double-booked between the safe fixed representation and the future low-level escape (§OQ.7 name clash). (c) Add only a forcing annotation without exposing the names — keeps the surface small but invents a third spelling. Pure naming/surface taste; measurement cannot decide.

**Blocked while unruled.** Any user-facing forcing annotation for representation inference; the §OQ.7 `Array<T>` name clash stays unresolved; the collections chapter cannot be written down as a committed surface.

**Reversible?** Reversible only while uncommitted — the doc keeps the names deliberately unexposed for exactly this reason; once a name is public it is effectively permanent.

**Cost if taken.** Unpriced. Neither doc states lines or a migration cost for exposing the names or for adding a forcing annotation.

**Cost of waiting.** Nothing runs worse. `T[]` + inference is the committed and shipped surface; the only thing blocked is a user-facing way to pin a representation when §VL.7's inference is conservative — and §VL.7's inference itself is unimplemented (ROADMAP.md:950-951 marks representation inference "DECIDED direction; open compiler work"), so there is nothing yet for a forcing annotation to override. Waiting is close to free and, per the doc's own reasoning, is the point: the names stay uncommitted precisely so they stay reversible.

<details><summary>verification</summary>

Genuinely unruled and the cost of option (b) is verifiable: `type List = { a: i32 }` and `type Array = { b: i32 }` declared together compile and run, rc 0 — both names are free user identifiers today, so exposing them as builtin type names is a real source-breaking collision, not a hypothetical. No forcing annotation exists (`collections-design.md:1112-1120` §OQ.1 "Open sub-point (deliberately uncommitted)"; `ROADMAP.md:952-953` "**Naming & forcing surface — UNCOMMITTED**" — the two agree, so no stale-row divergence). The §OQ.7 `Array<T>` double-booking (safe fixed representation vs low-level escape) is still recorded at collections-design.md:1188-1196 with the explicit "**Name-clash warning**", unresolved.

</details>

### collections-value-vs-reference

**Value vs reference semantics, language-wide (reference everywhere vs uniform COW)**  
`/workspace/docs/guide/collections-design.md:1121-1128 (also /workspace/ROADMAP.md:954)`

**The question.** Accurate as filed. The one thing worth sharpening: this is not really pending in the sense the others are — it is a committed v1 default (reference) with a documented alternative, not an unmade choice blocking work. The decision the owner would actually be making is whether to ever REOPEN it, and the doc's own framing ("decided once language-wide", "do not bolt COW onto `List` alone") already says the answer must be all-or-nothing.

**Options.** (a) Reference everywhere — today's v1 default, consistent with VL now and with Python/JS/Java; aliasing surprises remain. (b) Value everywhere via COW (Swift) — nothing is mutated through an alias, cheap via COW, but it must be applied uniformly and it erases the alias-unioning cost in representation inference, so it changes the compiler's analysis model too. Explicitly NOT bolt-on: 'Do not bolt COW onto `List` alone.'

**Blocked while unruled.** Nothing today (v1 ships reference). It gates the co-design of representation inference (whose alias-unioned analysis is 'the part value-semantics would erase') and any coherent COW story later.

**Reversible?** Very hard to reverse — it is a language-wide semantic default; flipping it after programs exist changes the meaning of every mutation through an alias.

**Cost if taken.** Unpriced, and the doc is explicit that it cannot be scoped small: COW must be applied uniformly to structs/objects and collections, and it changes the compiler's analysis model by erasing the alias-unioning in §VL.7 representation inference.

**Cost of waiting.** Nothing today — v1 ships reference and the behavior is verified. The only accruing cost is the one the filing names: §VL.7's alias-unioned representation inference is being designed around aliasing that value semantics would erase, so every hour spent building that analysis is spent on work COW would partly discard. Since that analysis is still unimplemented (ROADMAP.md:950-951), that cost has not yet started accruing.

<details><summary>verification</summary>

The v1 default is confirmed in code by behavior: `const a = [1,2,3]; const b = a; b[0] = 99; print(a[0])` → prints `99`, rc 0 — mutation through an alias is visible, i.e. reference semantics. Filed consistently in both places with no contradiction: `collections-design.md:1121-1128` ("**Value vs reference — language-wide (default reference).**" … "Do not bolt COW onto `List` alone.") and `ROADMAP.md:954` ("**Language-wide, still open** — value-vs-reference (default reference), error model"). No later ruling: `grep -n "copy-on-write|COW" DECISIONS.md` finds no entry. Note the sibling clause on that ROADMAP line — "error model" — HAS since been ruled (error-handling-design.md O1, "RULED (2026-07-26, owner): BLESSED"), so that ROADMAP line is half stale, but the value-vs-reference half is not.

</details>

### eh-error-floor-alias-name

**Does the floor error shape `{ msg: string }` get a blessed name**  
`docs/error-handling-design.md:437 (item O3, under "## Open questions for the owner" :412)`

**The question.** Accurate as filed, with the trigger restated: 'when the first fallible std API is written (std:fs or a parser), does the universal floor shape `{ msg: string }` get a blessed alias name, or stay spelled structurally inline?' It is a naming/convention call, not a semantics call — O3 already ruled the SHAPE and the layering (`IoError` extends the floor), and the structural model means the two spellings are interchangeable to the checker.

**Options.** A named alias — one word in every `T | E` signature, a discoverable convention for third-party fallible APIs to converge on, but a name the whole std must then agree on and one that can collide with user types. Inline `{ msg: string }` — nothing to learn, nothing to collide with, and it matches the structural model the rest of O3 committed to (a caller matching `{msg}` already accepts both the floor and `IoError = { code, msg }`), at the cost of repeating the shape at every fallible signature.

**Blocked while unruled.** Nothing today — std ships only total functions. It is the spelling of `std:fs`'s (and every later fallible std API's) signatures, and the doc explicitly defers it to when `std:fs` lands. IMPORTANT STALENESS NOTE for whoever reads the roadmap: ROADMAP.md:731 and :493 still file the WHOLE error-handling design as "DRAFTED, pending owner review" with "Seven open questions (O1–O7) flagged for the maintainer" (:739) — that is stale. The doc header (:3) records the model as RULED BY THE OWNER 2026-07-26 and O1–O7 are each marked RULED; this naming follow-on and O6(b) are the only live residue.

**Reversible?** Yes while std has no fallible APIs. Cost grows with each one: introducing or renaming the alias later is a source-level edit to every fallible signature already written, and to every user program that spelled the shape by hand.

**Cost if taken.** Unpriced, and cheap by construction: one `type` declaration in std plus the word in each fallible signature. Zero compiler lines — nothing in the checker distinguishes an alias from its structural expansion.

**Cost of waiting.** Nothing today, verified: std ships only total functions and there is no fallible signature to spell either way. The cost is purely future and grows one signature at a time; it is not on any current critical path. The real live cost in this row is documentation drift — two ROADMAP rows tell a reader that seven questions await the owner when all seven are ruled, which is how an agent re-opens settled ground.

<details><summary>verification</summary>

Genuinely unruled, and its own trigger has not fired. docs/error-handling-design.md:412-528: O1, O2, O3, O4, O5, O6(a)/(c), O7 all carry explicit RULED/Clarified/dropped markers; :437's follow-on ('whether the floor alias gets a name (`Err`? `Failure`?) or stays spelled inline') carries none. Trigger check: `ls std/` → array.vl, buffer.vl, embedded.ts, fmt.vl, seed.vl, test.vl — no `fs`; `grep -rn "msg: string\|IoError\|type Err\b" std/` → only std/test.vl:175 `vltAbort(msg: string)` and :311 `fail(msg: string)`, i.e. no fallible signature anywhere in std. Even the ruled prerequisite is unbuilt: `const u: i32 | string = 5; const n = u as i32` → `vl check` rc 1, `as` supports numeric conversions only. (Re-verified 2026-11-14: stale. The prerequisite is built, and that program now gets the O5-ruled module-scope refusal, "`as i32` propagates string out of the enclosing function, and there is none here — at module scope, use `as!` to trap or `as?` to take a nullable". Inside a function returning `i32 | string`, it runs.) THE FILING'S STALENESS NOTE IS CORRECT AND I CONFIRM IT TWICE: ROADMAP.md:731-739 still reads '⬜ Error-handling design — DRAFTED, pending owner review … Seven open questions (O1–O7) flagged for the maintainer', and ROADMAP.md:492-493 repeats 'DRAFTED, PENDING OWNER REVIEW' — both contradicted by the doc header at :3 ('MODEL RULED BY THE OWNER (2026-07-26)') and by the seven RULED blocks.

</details>

### eh-user-defined-cast-functions

**O6(b) — charter user-defined cast functions (`as(self: A): B`)?**  
`docs/error-handling-design.md:496 (section "## Open questions for the owner" :412; sketch at :399)`

**Resolution half ruled (coordinator, 2026-12-03).** A type-attached protocol resolves by the
type's declaring module, and `T as string`, if user casts are chartered, is `T`'s home renderer
or refused: DECISIONS.md, "An interpolation hole over a user type calls the type's home
renderer". Chartering stays open.

**The question.** Accurate as filed, with the sequencing made explicit: O6(b) composes with union-`as` propagation, and that propagation is RULED and BUILT (error-handling-design.md §Trio, shipped 2026-08-24; re-verified 2026-11-14: `p(s) as i32` over `i32 | {msg: string}` propagates the record). So a ruling here would be exercised at once, by a user cast whose union result feeds the propagating `as`. The substantive content is the part the doc says is unchanged: overload/resolution rules and the ambiguity with builtin numeric casts (`s as i32` when a user cast and a numeric conversion both apply).

**Options.** Charter it — it composes with the already-RULED union-`as` propagation to give extensible fallible parsing with zero extra language machinery (`s as i32` propagates `ParseError` for free, because the user cast's union result feeds straight into the narrow-or-propagate rule); the cost is that resolution/overload rules and the ambiguity with builtin numeric casts are still unspecified. Don't charter it — `as` stays a fixed, readable set of compiler conversions and fallible parsing is ordinary named functions, at the cost of the composition being unavailable. (The two siblings this item was filed with are already ruled: `as!` is CHARTERED, `is?` is DROPPED.)

**Blocked while unruled.** Nothing — it is a filed future extension on no current critical path. It survived an owner pass on 2026-07-26 explicitly unruled rather than being dropped, which is why it is still live.

**Reversible?** Yes, the feature is additive. The overload-resolution rule inside it is not: once user casts exist, changing how `s as i32` resolves silently changes which function a program calls.

**Cost if taken.** Unpriced. The feature itself is additive; the expensive part named by the doc is the resolution rule, and the tree gives one relevant datum: VL has no ad-hoc overloading (DECISIONS 'One binding per name per scope'), so `as` overloads would be the second dispatch-by-receiver-type mechanism after `self`-functions and the `"[]"`/`"[]="` operator functions already in std/buffer.vl:463-469.

**Cost of waiting.** Nothing — it is on no critical path. Its composition partner, the propagating union `as`, is built. The only forward-dated cost is the one the filing names: once user casts exist, changing how `s as i32` resolves silently changes which function a program calls, so the resolution rule (not the feature) is the part that must not be decided twice.

<details><summary>verification</summary>

Explicitly left open by the owner pass and unimplemented. docs/error-handling-design.md:496-501 — '(b) user-defined casts — still open, and its framing SURVIVES … Open sub-questions are unchanged: resolution/overload rules, ambiguity with builtin numeric casts' — the two siblings in the same bullet are resolved ((a) `as!` CHARTERED, (c) `is?` dropped), so this one was passed over deliberately, not missed. `grep -rn "user-defined cast\|as(self" compiler/*.vl docs/ ROADMAP.md CHANGELOG.md` → three hits, all in error-handling-design.md (:399, :400, :496); zero compiler code. Live at HEAD: a file declaring `function as(self: string): i32 { 7 }` parses (it is reported only as an UNUSED function) and `"5" as i32` errors ``as` supports numeric conversions only` — so `as` is a closed compiler-defined set and a user `as` is inert. The prerequisite it composes with is also unbuilt: `const u: i32 | string = 5; const n = u as i32` gives the same 'numeric conversions only' error, so O5's ruled union-`as` propagation has no implementation yet. (Re-verified 2026-11-14: stale. O5 is built, and the module-scope spelling is the ruled no-caller refusal. The unbuilt residue is the propagating `as` over a nullable struct, list or map, [D16066](inventory/D16066.md), and the nullable closure cell, [D16067](inventory/D16067.md).)

</details>

### j3-scripts-vl-vs-node

**Do the load-bearing build scripts port to `.vl` (dogfood) or to Node (faster)**  
`/workspace/ROADMAP.md:1473`

**Ruled (coordinator, 2026-12-03): `.vl`, since `std:fs` exists.** `gen-std` is ported:
`scripts/gen-std.vl` (deno-deprecation.md J3). The entry below is kept as it was filed.

**The question.** Two premises need correcting. (1) It is not on the `vl` build path: `std/embedded.ts`'s own generated header says who consumes it — 'the LSP checkers via `withStd`, the playground — and who does NOT (the CLI and the Rust host read the `std/` dir directly)', which I confirmed at `main.rs`'s `std_dir()`. So 'removes the last JS from the build path' overstates it; its consumers are exactly the JS tooling Track J keeps on Node. A `.vl` port would also have to EMIT TypeScript source for those consumers. (2) The stated gate is weaker than filed: the error-handling review `std:fs` hung on was RULED 2026-07-26 (O1/O5, and O7 explicitly re-scoped `std:fs` to proceed on the measured-working shapes). What blocks (a) today is simply that `std:fs` has not been written — `ls std/` has no `fs.vl`.

**Options.** (a) Port to `.vl` — dogfoods the language on a real non-compiler program and removes the last JS from the build path, but is gated on VL having the file I/O it needs (which is itself gated on the `std:fs` / error-handling chain) and is slower to get done. (b) Move to Node — faster and unblocked today, but keeps a JS toolchain dependency in the build path that Track J otherwise exists to remove. This is a priority/values call (dogfooding vs speed), not a measurable one.

**Blocked while unruled.** J3's completion, and with it part of the J6 teardown; `gen-std.ts` is currently the only remaining `scripts/*.ts` and is load-bearing (a std edit needs `deno task gen-std`).

**Reversible?** Yes — one script; either direction can be redone later at small cost.

**Cost if taken.** (b) Node: rewrite 60 lines off `Deno.readTextFile`/`Deno.writeTextFile` and move the task to `package.json` — small and unblocked today. (a) `.vl`: the same 60 lines, but gated on `std:fs` existing (unwritten) plus emitting TS text from VL.

**Cost of waiting.** `deno.json` + `deno.lock` + `setup-deno` survive for one 60-line script, so J6's teardown stays blocked on it; and every `std/*.vl` edit still needs `deno task gen-std` or `tests/std_embedded_test.ts` fails and the LSP/playground serve a stale std.

<details><summary>verification</summary>

`ls scripts/*.ts` → `scripts/gen-std.ts` only, 60 lines; `deno.json` task `"gen-std": "deno run -A scripts/gen-std.ts"`. Still load-bearing: `std/embedded.ts` is imported by `lsp/src/moduleGraph.ts:34` (`import { STD_SOURCES } from "../../std/embedded.ts"`) and its freshness is gated by `tests/std_embedded_test.ts` ('std/embedded.ts is stale — `std/*.vl` changed without regenerating'). No later ruling: `grep -n -i 'gen-std' ROADMAP.md docs/internals/deno-deprecation.md` shows the same two open framings and nothing that closes them. (Since ported to `scripts/gen-std.vl`, 2026-12-03.)

</details>

### std-hex-parse-format — should std parse and format hexadecimal integers? — raised 2026-10-17

**The question.** std has no hex form in either direction. `"255".parseI32()` is `255`, but
`"ff".parseI32()` and `"0xff".parseI32()` are both `null`, and `toString(255)` has no radix.
The only hex code in std is private (`hexDigit`, `hexVal` and `hex4` in `std/json.vl`).
Consumers write their own. Over `*.vl`, counting functions named `parseHex*`, `hex*` or
`toHex*` (so `hexVal`-style helpers are included): glean has 102 in 99 files, plumb 145 in
109, and diderven and sunpa one file each. glean and plumb together spell them at least
eight ways. The most common are `parseHex(t: string)` ×44, `parseHex32(s: string)` ×41,
`hexS(v: i32): string` ×18, `parseHex(s: string): i64` ×11 and `hex64(v: i64): string` ×11.
Some return `i32` and some `i64`.

**Options.**

(a) Two parsers and one formatter in `std:fmt`, shaped like the `parseI32`/`toString` exports
that sit beside them:

```vl
import { parseHexI32, parseHexI64, toHex } from "std:fmt"
print("ff".parseHexI32() ?? -1)   // 255
print("0xFF".parseHexI32() ?? -1) // 255: a `0x` prefix is accepted, any case
print(toHex(255))                 // ff
print(toHex(-1))                  // ffffffff: two's complement at the operand's width
```

(b) A radix argument on the existing parsers, `"ff".parseI32(16)`. One name per width, but
it changes `parseI32`'s signature, and the formatter still needs a name of its own.

(c) No std change. Consumers keep their own helpers.

**Recommendation: (a).** It adds names and changes none, and its null-on-failure channel is
the one `parseI32` already uses. The details to settle in std review, not here:
- whether a value too large for the width is `null` (lossless, like `parseI32`) or wraps;
- whether `toHex` takes a minimum width (consumers pad to 2, 4 or 8 digits);
- whether a u32 operand (the U1 ruling) formats unsigned.

**Blocked while unruled.** Nothing. This is std surface, so nothing ships before a ruling,
and an implementation goes through `std-api-reviewer`.

**Reversible?** Before it ships, yes. After, a std name has no deprecation story
(CLAUDE.md §std).

<details><summary>verification</summary>

The four std answers were run on 2026-10-17 at eb4f5333a with `vl run`, `VL_STD` pinned to
the worktree's `std/`: `255`, `-1`, `-1`, `255` for `"255".parseI32() ?? -1`,
`"ff".parseI32() ?? -1`, `"0xff".parseI32() ?? -1` and `toString(255)`. The consumer counts
are `grep -rhoE --include='*.vl' 'function (parseHex|hex|toHex)[A-Za-z0-9]*\('` over each
checkout. They count definitions by name, which includes copies inside generated trees, not
distinct implementations. Filed from lane SMALL item S-m (`code-quality-2026-10.md`).

</details>


---

## D. Pending owner rulings raised 2026-09-05/07 (vl-c3, dogfooding) — each has a witness and a recommendation

Every item here is a question an agent measured up to and then stopped at, because the answer
changes which program is legal rather than how a legal one compiles. None blocks a merge. The
recommendation is the coordinator's; the witness is the row's own `Repro:`, re-run by the
`filed witnesses` gate, so a ruling can be graded the day it lands. The last two entries are
the exception that proves the shape: they are std API asks rather than defects, so their
witness is a script in this tree that cannot be ported, cited by line.

### cw-unknown-write-default — one column, two readers, opposite defaults on UNKNOWN — raised 2026-09-07

`covarValueWriteState` answers a covariant list's write state as **0** (nothing writes it),
**1** (something does) or **2** (unknown). Two callers read that one column and disagree about
what `2` means.

`covarWriteThrough` — the soundness gate on a covariant list assignment — gates on
`covarValueWriteState(root, rootFr) != 1`, so an UNKNOWN answer falls through as "nothing
writes it" and the assignment is **admitted**. Its sibling, the converting-copy licence in
`objShapeAdapterless`, states the opposite convention in its own comment: *"An unknown write
state (2) keeps the refusal."*

The asymmetry is live, not theoretical. [D1799](inventory/D1799.md) is the witness: a write
through a mutable generic list parameter at a monomorphization pin is `vl check`-clean and the
write is silently lost (prints `1`, no trap), while the non-generic twin refuses `push: cannot
add Shape to Circle[]`. An instrumented checker shows the closure answering honestly —
`cwGrowCall` declines the UFCS callee, so the set never grows into the callee and the answer is
`ans=2` — and `covarWriteThrough` then reading that `2` as a licence.

**Options.**
(a) **Both refuse on `2`.** Sound by default, and it closes every unknown-shaped hole at once
    rather than one witness at a time. The cost is real and must be read before it is taken:
    every covariant list assignment whose write state the closure cannot settle would begin to
    refuse, and some of those run today. The corpus's check-reject columns are the instrument —
    every new refusal listed by cell — and the number is not yet measured.
(b) **Both admit on `2`.** Matches the permissive path already shipping and costs nothing today,
    but it keeps D1799's hole open unless rungs 1 and 2 of that row close it on their own, and it
    makes "unknown" mean "safe" in a soundness gate, which is the shape that produced D1799.
(c) **Leave the asymmetry and document it** — the two callers genuinely want different defaults,
    the licence being an optimisation (where `0` must be certain) and the gate a refusal (where
    `1` must be certain). Cheapest, and it leaves a reader of the column unable to know which
    convention applies without reading both callers.

**Recommendation: (a), after D1799's rungs 1 and 2 land**, graded by the corpus's check-reject
columns. Rungs 1+2 shrink the unknown population first — the closure stops declining the UFCS
edge, so fewer values answer `2` at all — which is what makes (a)'s price affordable and
measurable rather than a guess. Taking (a) first would refuse programs that rung 1 would have
answered precisely.

### trap-frame-path-spelling — how is a file spelled in a trap frame? — RULED (coordinator) 2026-09-07

A trap frame now carries `name@file:line`, and the file needs one spelling. **(a)** relative to
the cwd, as `vl check`'s diagnostics print it — but a name section is baked in at BUILD time
while cwd is a RUN-time fact, so a module built in one directory and run from another prints a
path relative to the wrong root. **(b)** relative to the ENTRY module's directory, the key the
merged module graph already uses. **(c)** the path as written in the `import`.

**Ruling (coordinator, 2026-09-07): (b)**, so a backtrace, a `vl check` diagnostic for an
imported module and find-references all spell one file one way; the entry is its own bare file
name. Measured stable across three working directories. **The owner can override it** — a
spelling that appears in every backtrace is theirs to change, and only the renderer
(`srcmapPathOf`) moves if they do.

**The `vl-src` section shares that renderer** (ROADMAP row 22). Its file table is built by
calling `srcmapPathOf` per module, so the per-instruction line the host prints and the
declaration line the name section carries cannot spell one file two ways — the frame reads
`vl!boom$m1@lib.vl:3` over `at lib.vl:6:3`, one path, two positions. Measured on a two-file
program: the entry is its own bare file name and the import is `lib.vl`, with no directory
prefix from either the cwd or the entry's own path.

### B6a-map-in-union-box — may a MAP be a union member, or does the box need a struct column? — RULED 2026-09-26

**Ruling (owner, 2026-09-26, Q5 (a)):** lift the refusal. An `i32`- or `i64`-keyed `Map`/`Set`
(and `{[i32]: V}`, `{[i64]: V}`) is a union member at every position, the same as the
string-keyed twin. D2519 closes.

**Built as a tag per map STRUCT, not a struct column.** Measuring the box showed the question
below was narrower than it reads: a map arm's tag was already keyed on its interned value slot,
and a slot carries its key rep, so every typed-value map (`{[i32]: string}`, `{[i64]: Rec}`)
already had its own tag and struct. Only the three MONO structs (an i32-cell value: `i32`,
`boolean`, a literal union, a `Set`) shared one tag, `mapSlotTag(-1)`, and the narrowed unbox
fell to the string-keyed mono struct for all three. The i32- and i64-keyed mono maps now tag at
value-atom codes 15 and 16, above the band `uAtomBandTop` lifts only in a module whose collect
pass saw such an arm (`mIntMonoArmUsed`), the pattern #3187 used for the vector's code 14; the
unbox and `is` resolve a mono arm to its key's struct. Cost: a program with no integer-keyed
mono map arm is byte-identical (270 of 270 fixture programs, including every one spelling a map
in a union), and the seed grew 0.06%. Option (b) below changes the box's own type, so every
module that builds a union would move. Two maps that share one struct, `{[K]: i32} |
{[K]: boolean}`, shared a tag at first (D2493); they now take a tag per member TYPE from a
band sized at collect the same way, so `is`, a `match` arm and `as` tell them apart at every key
rep and inside a generic instance. A `Set<K>` beside such a map takes a tag of its own as well
(D2673, closed 2026-12-01): the twin registry compares arena types, which keep the set flag.

`const u: {[i32]: i32} | i32 = m` refuses with `an i32-keyed Map/Set is supported as … not
inside '{[i32]:i32}|i32'`, and it is the ONE container position left after B6a opened the other
three (a nested array element, an array of map-returning closures, a map value). The refusal was
argued from the rep and is now MEASURED: opening the arm made
`tests/cases/maps/i32-keyed-position-union-member.vl` (then an error fixture) — an `is {[i32]: i32}` narrowed read
through the box — `vl check` rc 0 and then invalid wasm, `type mismatch: expected (ref null
$type), found (ref $type)`. So the position is a clause-1 miscompile away from legal, not a peel
away.

The mechanism is the box's shape. A union member lowers into `{tag, value}` with an `anyref`
payload, and the tag records the MEMBER, not the map STRUCT — while a map's struct is per (key
rep, value rep). The unbox at an `is`-narrowed read therefore casts to whichever struct the
member NAME scan claimed, which is right only when the program has exactly one map struct.
**The STRING-keyed twin runs today** — `{[string]: i32} | i32` is accepted — which is not
evidence the position is sound: it is evidence that one map struct is the common case and the
cast happens to hit it.

**Options.**
(a) **Keep refusing, with the sentence naming the fix** — as it does now: bind the map on its
own and pass it where you need it, or wrap it in a one-field struct arm (`{m: {[i32]: i32}} |
i32`, which runs today because a FIELD row carries the key). Costs nothing; the refusal is
already loud and already names both spellings.
(b) **Give the box a struct column** — a second immediate beside the tag, recording which map
struct the payload holds, read by the unbox. Correct for every member kind, and the widest
change: the box is the union rep's shared currency, so every producer and consumer of it moves,
and the `{tag, anyref}` pair the whole union family is built on becomes `{tag, structIdx,
anyref}`.
(c) **Give a map member its own NICHE, not the box** — a union of exactly one map and one scalar
could rep as a nullable map ref, the way `boolean | null` reps as an i32 sentinel and `S | null`
as a nullable struct ref. Cheapest of the two builds and narrowest: it answers only for unions
whose non-map members are all niche-able, and the general `{[i32]: V} | {[string]: V} | i32`
still needs (b).

**Peers.** TypeScript erases to one runtime `Map`, so the question does not arise. Rust's
`enum` carries the variant's full type in its own payload — the equivalent of (b), paid for by
every enum. Go's interface value is a (type pointer, data pointer) pair, which is exactly (b)'s
struct column, and Go pays it everywhere. Swift's existential box is (b) as well, with a witness
table. So every statically-typed peer that admits this either pays (b) globally or does not have
a shared box at all.

**A witness was raised against this entry on 2026-09-07 and then WITHDRAWN.**
[D1866](inventory/D1866.md)'s nine cells were briefly filed as this ruling witnessed at the
string-keyed spelling; re-measuring the same day showed they are a NARROWING defect — a
map-valued union member re-read inside its own narrowing, which runs as soon as the read is
bound once — and not this position at all. A map IS a usable union member from a binding, from
a list element, and from a map value bound once. This entry's own justification and its
i32-keyed refusal are unchanged, and it remains open on (a)/(b)/(c) as written above.

**Recommendation: (a) for now, (c) when a program needs it.** Nothing in the tree or the corpus
spells a map union member, the refusal is loud and names two working spellings, and (b) is a
change to the union rep's shared currency for one member kind. (c) is the honest middle and can
be built the day a witness asks for it, without touching the box. What (a) must NOT do is stay
UNDOCUMENTED: the position is the only one the message now excludes, so it is named there.

### B8-for-struct — may a `for` loop iterate a STRUCT's fields? — raised 2026-09-07

`const p: P = { a: 1, b: 2 }; for k in p { print(k) }` refuses with
`for-in expects an array or map, got P`, and has since the form existed. ROADMAP row 18 lists it
as one of B8's four `for` gaps, which reads as a capability owed; it is a language question
first. A struct is a NOMINAL record whose fields have DIFFERENT types, so a loop variable over
one has no single type to bind, and the operation an author actually wants — read the field the
key names — needs a dynamic field read that VL has no rep for at any spelling.

**Options.**
(a) **Keep refusing, and name the fix in the sentence** — "a `for` loop iterates an array, a map
or a string; a struct's fields are not a sequence — use a map (`{[string]: i32}`) for keyed
iteration, or read the fields by name". `for k in p` stays a check error; nothing else moves.
(b) **Bind the field NAMES, as `string`** — `for k in p` binds `k: string` over `"a"`, `"b"`.
The loop then hands the author a key that no operation accepts: `p[k]` is
`cannot index non-array P` today, so the useful half of the feature is a second, larger build
(a dynamic field read, over a heterogeneous record, whose result type is a union of the field
types).
(c) **Allow it only for a HOMOGENEOUS struct, binding VALUES** — `type P = { a: i32, b: i32 }`
would iterate `1`, `2` as `i32`, while `{ a: i32, b: string }` would keep refusing. Legality
then depends on a coincidence between field types, and ADDING a field of a different type
silently turns a working loop into a check error at a distance.

**Peers.** No statically-typed peer iterates a struct with its `for`: Rust and Go have no such
form (Go's `range` covers arrays, slices, maps, strings and channels; a struct needs `reflect`),
Swift needs `Mirror`, and Kotlin needs a data-class `copy`/reflection. The dynamically-typed
peers do — JS `for (const k in obj)` yields own+inherited enumerable string keys, and its modern
replacement is `Object.entries(obj)`, a function that produces a SEQUENCE rather than a loop
form that knows about objects. Python iterates a dict, not an object; `vars(o)` produces the
dict first.

**Recommendation: (a).** The refusal is right and only the sentence is wrong — it names two
types the author may not have and no fix. (b) is the JS answer without the JS runtime: it costs
a dynamic field read whose result is a union of every field type, which is a rep decision far
larger than the loop. (c) makes a type's iterability depend on its field types agreeing, which
is the kind of rule that breaks at a distance the day someone adds a `name: string`. If (a)
lands, the whole deliverable is the sentence, and `for k in <map>` — which already works — is
what it points at.

### B8-for-float-range — may a `for` range count in floats? — raised 2026-09-07

`for x in 0.0 to 1.0 { print(x) }` refuses with `for-range bounds must be i32, got f64 and f64`,
and `for x in 0 to 10 step 0.5` with `for-range step must be i32, got f64`. ROADMAP row 18 lists
the float bound as a gap. The refusal hides a question the language has not answered: **what is
a float range's step, and what is its iteration COUNT?**

A `for` range's step defaults to `+1`. Over `0.0 to 1.0` that default runs the body ONCE, at
`x = 0.0` — a loop that looks like a bug at the call site and would be legal. With an explicit
`step 0.1` the count depends on the lowering: accumulating `x = x + step` gives 11 iterations
for some bounds and 10 for others, because `0.1` is not representable and the error accumulates;
computing `x = from + k * step` off an integer counter gives a count that is exact and a last
value that may overshoot `to`. Those are different languages, and the current i32-only rule is
what has kept the question from being asked.

**Options.**
(a) **Keep refusing, and name the fix** — "a `for` range counts in i32; for a float sequence,
count with an integer and scale: `for i in 0 to 10 { const x = i / 10.0 … }`". Both bounds and
the step keep their refusals; only the sentences change.
(b) **Allow it with a REQUIRED explicit step, lowered off an integer counter** —
`for x in 0.0 to 1.0 step 0.1` binds `x = from + k * step` for `k` in `[0, n]` with
`n = floor((to - from) / step)`, so the count is decided before the loop runs and no error
accumulates. `for x in 0.0 to 1.0` with no step stays refused, because the `+1` default is not
meaningful over floats.
(c) **Allow it with accumulation** — `x = x + step`, the direct translation of the i32 lowering.
Cheapest to build and the only one whose iteration count is a property of IEEE rounding rather
than of the program.

**Peers.** Rust refuses: `Range<f64>` deliberately does not implement `Iterator`, so
`for x in 0.0..1.0` is a compile error, and the documented answer is to count integers and
scale. Kotlin is the same — a `ClosedFloatingPointRange` is not iterable. Python's `range` is
integers only; floats go through `numpy.arange` (accumulating, and documented as producing an
inconsistent count) or `linspace` (count-first, which is (b)). Swift is the one peer that
supports it, through the NAMED function `stride(from:to:by:)` rather than the range operator —
i.e. it agrees the range operator is the wrong place for it.

**Recommendation: (a), with (b) as the answer if the owner wants the feature.** (a) costs two
sentences and no program: nothing in the tree or the corpus writes a float range, because it has
never been legal. (b) is the only version whose count is predictable and it is a small lowering
on top of the dynamic-step work — but it must REQUIRE the step, because the inherited `+1`
default is what makes `for x in 0.0 to 1.0` a one-iteration loop nobody meant to write. (c) is
the trap: it looks like the i32 loop and its count is not a property of the source.

### write-narrowed-dead-test — is a test a write made impossible an error? — RULED (owner) 2026-11-12: a warning; errors only for declared types

`let x: i32 | string = 1; x = "s"; if x is i32 { … }` reads `x` as `string` under the flow-reads
ruling, so the test can never match. **The owner's rule:** a test is an ERROR only when the
DECLARED types can never overlap, and a WARNING when the impossibility comes only from flow (an
earlier write, an enclosing guard's narrowing, or `match` arms already covered). Other languages
draw the same line: Java, Go, Kotlin and TypeScript refuse an incompatible declared type, while
flow-proved dead tests are a warning or nothing in Kotlin, Rust, Swift, Scala and C#. A `const`
literal is declared, so `const MODE = "debug"; if MODE == "release"` stays an error (D2198), and
the fix is to declare the union: `const MODE: "debug" | "release" = "debug"`. This replaces the
coordinator's error ruling and returns the 11 programs it refused. Recorded in DECISIONS.md.

### width-view-implicit-or-spelled — does a storage that holds two record layouts become a view silently, or must the source spell it? — RULED (owner) 2026-11-12: implicit

Width subtyping option B ([note](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/refactor-notes/2026-11-12-w315-width-b-view-rep.md), #7592) lets one
`Pos` storage hold existing records of two wider layouts through a view rep. Today the one-layout
contract refuses it. The witness, re-run on `16dd6059` (`vl check` rc 1, both deliveries refused
with "`p` is given records of two layouts"):

```vl
type Pos = { x: i32, y: i32 }
type A = { x: i32, y: i32, a: i32 }
type B = { b: string, x: i32, y: i32 }
const a: A = { x: 1, y: 2, a: 3 }
const b: B = { b: "s", x: 4, y: 5 }
let p: Pos = a
print(p.x)
p = b
print(p.x)
```

**Ruled implicit:** the delivery flow makes `p` a view and the program runs as written. Only
storage that actually receives two layouts becomes a view, so programs that never mix layouts
pay nothing. The rejected options were a spelled `view Pos` and leaving B out of scope.

### width-view-is-narrowing — may `is` narrow a view back to its concrete record? — RULED (owner) 2026-11-12: allowed

`if p is A { print(p.a) }` on a view tests the view's shape tag, as `is` does on a union, and
narrows `p` to `A` inside the branch; a write there reaches the original record. A `Pos` is
therefore not sealed: code holding one can discover its concrete record. (An entry here earlier
the same day recorded "out of scope"; that was a dismissed prompt, not a ruling.)

### width-view-equality — what does `==` mean on two views? — RULED (owner) 2026-11-12: same concrete type, then every field

`==` is structural in VL (DECISIONS A15). Two views are equal when the same concrete record type
is underneath and all of its fields are equal, Go's rule for interface values. So a `Pos` view of
an `A` never equals a `Pos` view of a `B`, whatever `x` and `y` hold. This is what Go, Java's
`getClass()` idiom, Kotlin and Scala converge on: comparing only the narrow type's fields makes
equality depend on the static type, which an implicit view hides. **Backlog, deep:** an operator
(or a modified `==`) that compares a view only through the supertype's fields. Identity is
`===` (identity-design §0), which is unbuilt: D15975.

### union-twins-one-type — are two separately declared but identical unions one type? — not an owner question; withdrawn 2026-11-12

VL's types are structural: `type U = i32 | string` and `type V = i32 | string` are already
interchangeable at every position (a `V` passed to a `U` parameter, a `U[]` stored as `V[]`, and
the same for twin records), re-run on `16dd6059`. #7425's "one type under `tySame`" only decides
whether the compiler keeps one representation row or two, which changes no program's behaviour.

### generic-seeded-let-concrete-write — may a concrete write follow a `let` seeded by a generic function? — RULED (owner) 2026-10-10, option C; reaffirmed 2026-11-12

D3960. The owner chose TypeScript's rule on 2026-10-10: a `let` whose un-annotated initializer is a
generic function keeps the generic type, and a concrete function written to it is refused at the
write with a fix that annotates the binding. The function-set narrowing that would let it run
(D15956, D15957) is clause 2 and is scheduled after step 7.

### flat-sub-word-field-value — what does a sub-word field of a `flat` record hold? — RULED (owner) 2026-11-12: storage semantics (a)

D15978. `u8`/`i8`/`u16`/`i16` are storage types: legal as an array element and as a `flat` field,
never as a value. A `flat` record built as a value disagreed with itself, re-run on `40a5f783`:

```vl
flat type Q = { a: u8, c: i32 }
function f(n: i32): Q { return { a: n, c: 1 } }
print(f(300).a)                 // 300, where a `u8[]` element stores 44
flat type P = { a: i16, c: i32 }
const p: P = { a: -3, c: 7 }    // refused as "does not fit a `u8` element"
```

**Ruled (a):** a sub-word field narrows on store exactly as an array element of its width does, and
a visibly out-of-range literal is refused at the field's own width. Rejected: (b) the width is
layout only and the field holds any `i32`; (c) a `flat` record with a sub-word field cannot be a
value. Recorded in DECISIONS.md. Built after step 7.

### D1832 — should `[null]` infer `null[]`, or is a list of only `null` an error? — RULED 2026-10-12

**Ruling (owner, 2026-10-12, spec Q3): (a) for now, (c) as the later target.** A null-only
list literal with no destination that names its element type is a check error: "a list of only
`null` has no element type; annotate it, e.g. `const e: (i32 | null)[] = [null]`". Every typed
destination (annotated binding, typed parameter, annotated return, record field, nested
`[[null]]` under one) is unaffected, as is `[null, 42]`. Built; D1832 closed as a check reject.
(c), inferring the element from the first non-null use, is on ROADMAP.md and not built.


`const e = [null]` infers **`null[]`** — pinned by forcing it into a diagnostic, which reads
`cannot assign null[] to 'bad' of type i32` — and every use of one refuses at the LITERAL with
`emitProgram: bare null needs a struct-typed context`, including `e.length`, before any element
is read. The boundary is sharp: `[null, 42]` and `[42, null]` both run (D1830), so it is the
ABSENCE of a non-null member and not the position of the `null`. The annotated spelling
`const e: (i32 | null)[] = [null]` runs, and **every one of the 53 files in the tree that
spells a null-only literal annotates its destination** — `const c: (K | null)[][] = [[null]]`
and friends — as does every corpus cell (`d591t_let_nul_null`, `d341_sound_root_write`). No
program in the tree or the corpus relies on an un-annotated `null[]`.

**Options.**
(a) **Refuse the literal** with a sentence that names the fix — "a list of only `null` has no
element type; annotate it, e.g. `const e: (i32 | null)[] = [null]`". `const e = [null]` becomes
a check error; `const e: (P | null)[] = [null]` is unaffected, which is every use in the tree.
(b) **Let `null[]` exist and give it a rep** — a list whose every element is null: one wrapper,
no element box, every read yields `null`, and `e.length` works. `const e = [null]; print(e.length)`
would print `1`, and `e[0]` would be the `null` type.
(c) **Infer from the first non-null USE** — `const e = [null]; e.push(42)` would pin the element
to `i32 | null`, the way A-infer-null pins a scalar `let x = null`. VL's inference does this for
a scalar binding but not for a literal's element, so this is new machinery in the checker. That
push is a CHECK error today, `push: cannot add i32 to null[]`, which is worth noting twice over:
it is the one place the type already reaches a user BY NAME, and it is the exact site (c) would
have to turn into a pin.

**Peers.** TypeScript under `strictNullChecks` infers `null[]` and allows it — legal but
useless, and the same trap: `[null].push(1)` is an error there too. Kotlin infers
`List<Nothing?>`, which is likewise assignable nowhere useful. Rust refuses to infer at all
(`let v = vec![None];` needs a type annotation, `cannot infer type`), which is (a) with a
different sentence. So (a) is the strictest peer and the one whose failure is at the literal
rather than at a later use.

**Recommendation: (a).** The type exists today and is worth nothing: every use refuses, at the
literal, with a message about struct context that names neither the list nor the missing
element type. Nothing in the tree or the corpus depends on it, so the cost of refusing is a
message change and no program. (b) buys a rep for a type whose only inhabitant is a list of
nulls, and would have to answer what `e.push(42)` does. (c) is the most useful answer and the
most expensive: it needs an element hole a later use fills, which is A-infer-null's rule one
level down and touches the literal's own inference, not just its registration. If (a) lands,
the sentence is the whole deliverable and D1832 closes as a check reject.

### backtick-strings-second-form — do backticks earn their place beside `"…"`? — RULED 2026-09-06

**Ruling (owner, 2026-09-06):** fold (Rust's rule): an ordinary `"…"` string may span lines and keeps the newline; a `\` before a newline joins the next line and strips its leading whitespace; backticks are removed. The formatter preserves interior newlines; an unterminated string is reported at its opening quote.

**Measured 2026-09-05:** interpolation (`\{x}`) works in ordinary `"…"` strings; the ONLY
thing a backtick literal adds is a literal newline inside the string. There is no raw-string
semantics difference and no escape difference. The owner's stated preference: one variant.
**Options.** (a) Fold: allow a newline inside `"…"` and retire backticks (one lexical form;
a multi-line `"…"` reads oddly beside every other language, and the formatter must then
preserve interior newlines it currently never sees). (b) Keep backticks as the *multiline-only*
form and say so in the docs (two forms, one reason). (c) Retire backticks with no replacement
(multi-line text is built with `+ "\n" +` or `std:fmt`).
**Recommendation: (b)**, documented as "backticks exist for one reason: a newline in the
literal". (a) costs the formatter a new invariant for a form almost nobody writes; (c) makes
the one honest use case worse. Grading: `tests/cases/strings/*` and `vl fmt --check` over the
tree, both of which exercise every current backtick.

### D1680 / D1665 — is a nullable MAP a type the design admits everywhere? — RULED 2026-09-06

**Ruling (owner, 2026-09-06):** yes, everywhere — a map is a reference like a struct. D1680 and D1665 are capability rows.

A nullable map already RUNS as a local (`const m: {[string]: i32} | null`) and as an
ANNOTATED struct field (D1665's control); it refuses under a standalone `?.` (D1680) and in an
INFERRED field (D1665). If the answer is "yes, everywhere", both are capability rows and need
no ruling — D1665 is on a fix lane now. **Recommendation: yes** — the alternative (a map is
never nullable; use an empty map) is a rule the checker does not state and two running
spellings already contradict.

### D1712 — is `A | i32` the same type as `i32 | A`? — RULED 2026-09-06

**Ruling (owner, 2026-09-06):** (a) — a union is a SET; order never matters. The registry keys a canonical member order and box tags are positional in that order. D1712 closes as a capability row once the keying lands.

The `??` join keys its registry row on the OPERAND's member order, so the same union declared
the other way round is a different key and check-clean invalid wasm. The standing ABI note
(`vl-union-member-set-abi`) says a member set is never deduped and never reordered because box
TAGS are positional — a statement about the ABI, not about type identity. Two readings:
(a) identity is by SET, the registry keys a canonical member order (declaration order of the
first declaration, or a total order over canon spellings) and tags are positional in THAT
order; (b) identity is by SEQUENCE, `A | i32` and `i32 | A` are distinct types and assigning
one to the other is a type error the checker owes today (it currently accepts it).
**Recommendation: (a)**, because the checker already treats them as assignable and every user
expects it; the cost is one canonicalisation at registration and a rule that a box tag is the
member's index in the CANONICAL sequence. D1737/D1738/D1733's closes (#2754, #2760) were built
so they invent no order and are neutral to this ruling.

### D1730 — may a `const` NAME key a narrowed place? — RULED 2026-09-06

**Ruling (owner, 2026-09-06):** (a) — yes for a `const` index, never for `let`, and ONLY where the subscript is the built-in list or map index: index dispatch is user-definable (`"[]"` free functions, B13/B14) and a user `"[]"` is a call, never narrowed. The message is corrected regardless.

`if xs[i] is A { print(xs[i].r) }` with `const i = 0` accepts the `is` test and refuses the
read it narrowed, telling the author to do the thing they did (the MESSAGE is wrong either way
and is not part of the ruling). For: a `const` binding of an integer literal is as stable an
address as the literal, and `retireNarrowForIndexCells` already retires on a write. Against:
a name-derived key needs a definite-assignment argument the narrowing stack does not make, and
`let i` must be excluded by a rule that does not exist. **Recommendation: yes, for `const`
bindings only** (a `let` index keeps the refusal, with a message that says why).

### D1736 — does an `is T` pin survive a `while` loop's re-execution barrier? — RULED 2026-09-06, REOPENED the same day, BUILT 2026-09-06 night

**BUILT 2026-09-06 (PR "narrowing applies to READS: a write is checked against the declared type and re-narrows the binding, so an `is` pin narrows a `while` body too").** The re-ruling as written: the assignment gate asks `writeStorageTy` unconditionally, `retireNarrowingsForWrite` puts the declared type back in place and shadows the written member in the current block, and the member is banked at the assignment node so the emitter selects it out of the declared set. `checkWhileStmtNode`'s null-strip filter and `narrowStripNullOnly` are both gone; `narrowBareIdentOnly` held the loop body, mirroring the checker's `isPathKey` test, so a loop still declined a property path — the limit filed as D1845 and closed the next day. The rule's one cost is the POST-GUARD RESIDUAL, which an arm's write can now falsify — both halves drop it for a clobbered name (`pgResidualVoidOf`), so `if x is string { return 0 } else { x = "clobbered" }` is legal and the read below the chain is at the declaration. `runs -> not-runs` 0, `-> silent` 0, byte-identical in 2,580 of 2,580 buildable modules. The contract fixture named below is now `tests/cases/loops/while-body-is-guard-narrows.vl` and asserts the narrowing; the two `soundness/*-narrowed-write-reject.vl` files are `soundness/guard-else-write-voids-residual.vl` and `soundness/elseif-chain-write-voids-residual.vl`. D1736 closes as a built capability row.

**Reopened (2026-09-06, #2821):** built as ruled, the pin refuses the write that terminates a loop over a union — `while (x is i64) { … x = true }` (`tests/cases/unions/paren-is-narrow.vl`) became `cannot assign boolean to i64`, a `runs → not-runs` on a corpus program, and `tests/cases/loops/while-body-is-guard-not-narrowed.vl` is a standing contract that predicted it. The same rule holds in an `if` today (`if x is i64 { x = true }` is refused): a narrowed binding's type is also what it ACCEPTS. The question is about writes, not loops. **Options.** (a) narrowing applies to READS only; a write is checked against the declared type and re-narrows the binding to what was written — TypeScript's and Kotlin's rule; `if` and `while` then both narrow and the loop is legal; it changes what an `if` branch accepts today. (b) keep "the narrowed type is what it accepts"; `while` bodies stay un-narrowed by `is`; D1736 closes as DESIGN with the contract fixture as its witness. **Recommendation: (a).**

**Ruling (owner, 2026-09-06):** (a) — yes; an `is` pin at a loop head is the null strip's twin, retired by a write to the receiver exactly as `!= null` is. D1736 is a capability row.

**Re-ruling (owner, 2026-09-06 night):** (a) — narrowing applies to READS only. Inside a narrowed region a read sees the narrowed type; a WRITE is checked against the binding's DECLARED type and re-narrows the binding to what was written, so `if x is i64 { x = true }` and `while x is i64 { …; x = true }` are both legal and a read after the write sees `boolean`. TypeScript's and Kotlin's rule; the null strip already behaves this way and the `is` pin joins it. `tests/cases/loops/while-body-is-guard-not-narrowed.vl` is retired as a contract by this ruling and becomes the loop's positive fixture. D1736 stays a capability row until the build lands.

`while v != null { … }` narrows the body; `while v is A { … }` refuses. The code's stated
reason ("only a null strip re-narrows, never an `is T` pin; the body is re-tested every
iteration") does not separate the two: both are re-tested at the top of each iteration, and
the write-retire machinery covers a body that assigns. **Recommendation: yes** — an `is` pin
is a null strip's twin at the loop head, with the same retirement on a write to the receiver.
If the answer is no, the row closes as DESIGN with a message that names the loop, not the `is`.

### variadics-then-spread — how does a list reach a call as many arguments? — RULED 2026-09-06 night, BUILT

**Ruling (owner, 2026-09-06 night):** (A) — variadics land as ONE rule, and spread falls out of it. **BUILT**; the design, the refusal sentences and what is deliberately not built are `docs/internals/variadics-design.md`. A rest parameter `function f(...xs: T[])` packs its trailing arguments into a list; a call-site `f(...ys)` unpacks a list ONLY into a rest parameter; a spread into a fixed-arity function is refused with a sentence (VL has no tuple type, so a list's length is never statically known — TypeScript's own condition for allowing it). `push` becomes variadic so `xs.push(...ys)` follows with no special case, and `[...a, ...b]` in a list literal is the same operator. (B), a named bulk append `extend` in `std:array`, ships first as the immediate value (60 hand-written append loops measured in the tree); (C), `push(...ys)` as a one-off, was declined because it would fix `...`'s meaning before the general rule exists.

Today no `...` token exists, no function is variadic, and `push` takes exactly one argument. ROADMAP row 21 (H4.6 / B6) sequenced spread behind variadics; the spread lane measured that premise on 2026-09-06 and confirmed it. **Options.** (A) variadics first, spread falls out; (B) a named bulk append, no new syntax; (C) `push(...ys)` alone. **Recommendation: (B) now, (A) when scheduled — never (C).**

### match-empty-clause — is `Stop{}` a legal arm pattern? — RULED 2026-09-06 night

**BUILT 2026-09-07 (PR "the empty payload clause `Stop{}` is refused").** The parser refuses an empty clause at the top level with the ruled sentence, anchored at the `{`, and `format.vl` cannot print one back; the nested refusal is unchanged.

**Ruling (owner, 2026-09-06 night):** (a) — BANNED. `Stop{}` is refused with the nested clause's sentence ("`Stop{}` binds nothing — write `Stop`"); one spelling per meaning. The owner also wants parameter and `let`/`const` destructuring EVENTUALLY, with the payload clause's grammar (pun, rename, nest) — ROADMAP rows 31/32.

Today `Stop{}` is legal and means exactly `Stop` (a variant arm binding nothing), while the same shape NESTED (`Wrap{p: {}}`) is refused as binding nothing. **Options.** (a) refuse `Stop{}` with the nested clause's sentence ("`Stop{}` binds nothing — write `Stop`"), one spelling per meaning and nothing for `vl fmt` to choose between; (b) allow both levels (Rust allows `Stop {}`), and lift the nested refusal for consistency. **Recommendation: (a).**

### dead-null-test — is a null test on a provably non-null value an ERROR or a LINT? — RULED (a) 2026-09-26

**Ruling (owner, 2026-09-26):** (a), following TypeScript's split. A null test (`==`/`!=`
`null`) on a value proved non-null is a WARNING and folds to its constant; an impossible
`match` arm, `is` member or literal comparison stays an ERROR (D2198 stands). BUILT in #3184,
which also closes [D1848](inventory/D1848.md); DECISIONS.md, the D2390 section.


Raised by [D1848](inventory/D1848.md), whose build is measured and reverted rather than shipped. The assignment narrowing has no PATH arm: `o.v = 5` over a nullable field does not strip `null`, while `x = 5` over a nullable binding does. The path arm is a dozen lines and every probe row lands — but it costs **three shipped fixtures**, all one shape: write a non-null value into a nullable place, bind the read, then null-test the binding (`s.f = "bb"; const t4 = s.f; if t4 != null { … }` becomes `cannot compare string with null`). **The refusal is consistent, which is what makes it a ruling rather than a bug**: master already refuses the bare-name spelling of that exact shape, because `isAsgNarrowedName` exempts the narrowed NAME itself and not a binding read out of it. **Options.** (a) a null test on a value the checker proved non-null is a LINT, as a dead `??` default already is through `recordDeadCoalesce` — D1848 then closes free, the bare-name asymmetry closes with it, and the three fixtures keep running; (b) it stays an ERROR — D1848's close is those three fixtures' price, and the question becomes whether the design owes those programs; (c) D1848 closes as DESIGN and the path keeps no assignment narrowing at all, which leaves `o.v = 5; o.v + 1` refusing for a reason no sentence states. **Recommendation: (a)** — the value is proved, not asserted, so the test is dead code rather than a type error, and every other dead-code finding in the checker is a lint.

### bare-block-as-expression — does `{ … }` yield its tail value, and in which positions? — ASKED 2026-09-07

Raised by [D1902](inventory/D1902.md) and pinned by [D1903](inventory/D1903.md). **The tree
answers this question three ways at once today, and the disagreement is measured, not argued.**
`isStmtNode` says a bare block is a STATEMENT (D1901) and inference agrees — `function k() { { 5 } }`
is `void`. `drwBareBlock` lowers `{ … }` to an else-less `if true { … }`, whose value
`emitFuncBody`'s tail ladder drops. But `emitStmtTail` routes every tail `if` through
`emitIfTail`, so the SAME block one position over is an expression: `if true { { 5 } } else { 6 }`
prints `5`, at two nesting depths, in either arm, and it is the block's TAIL that arrives
(`{ 5 \n 7 }` yields `7`). The un-annotated face of that program infers `void | i32`, which is
the disagreement inside one program.

Until D1902 the checker's totality rule sided with the expression reading while the emitter sided
with the statement reading, so `function k(): i32 { { 5 } }` was check-clean invalid wasm — the
emitter padding a live path with `unreachable` on a proof the checker had no business giving.
D1902 makes the checker say `not all code paths return a value` there, matching the un-annotated
face and the `if true { 5 }` twin, and leaves the five `if`-arm cells running.

**Options.** (a) a bare block is a STATEMENT everywhere — D1902 stands, and the `if`-arm delivery
is a defect to close, which costs those five running cells and needs the price named; (b) a bare
block is an EXPRESSION in tail position — D1902's one arm reads `nodeIsTotalAt(last, true)` again
and `emitFuncBody` grows the tail arm `emitStmtTail` already has, which turns five `SILENT` cells
into `runs` and makes the un-annotated face infer `i32`; (c) it stays a statement and the `if`-arm
behaviour is blessed as the `if`-expression's own rule, which is the status quo written down.
**Recommendation: (b)** — it is the only option that loses no working program, the lowering
already exists one function away, and it makes one rule out of three answers. It is a language
decision rather than a defect close, which is why D1902 shipped the sound half and put the arm in
one place instead of choosing.

### artifact-rulings-page — a hosted page for the rulings write-up — DEFERRED 2026-09-06 night

Offered as a private web page mirroring this file's section D with the owner's answers; the owner deferred it. Nothing to build; this file is the record.

### D1686 / D1687 — what does the design owe a covariant list the closure cannot follow? — RULED 2026-09-06

**BUILT 2026-09-06 (PR "a read-only list view: `readonly T[]` is covariant, mutable lists stay invariant").** `readonly T[]` is a spelling wherever a type is written; `TyArray` grew an `aRead` flag and `repCanonId` ignores it, so a view is the list's own value at the list's own rep (2,545 of 2,545 buildable `tests/cases` modules byte-identical). `push`/`pop`/`clear`/index assignment refuse on a view receiver; `readonly T[]` never converts to `T[]`; element-field writes through a view are allowed (shallow). The covariant-write closure ends at a read-only parameter, which is what closes D1686/D1687 — both rows keep their filed refusal at the MUTABLE spelling and close as DESIGN, with the refusal naming `readonly` as the spelling that runs.

**Addendum (owner, 2026-09-06):** type-level readable/writable semantics were in the original plan as ROADMAP A9 ("Readable/Writable variance", unstarted; `modules-design.md` §exports depends on it). Priority is the coordinator's call: A9 is BACKLOGGED and the list view is built alone for now, spelled so A9 can subsume it.

**Ruling (owner, 2026-09-06):** (a) — a read-only list view that is covariant; mutable lists stay invariant. The view is SHALLOW: it forbids writes to the list's shape (`push`/`pop`/`clear`/index assignment/`"[]="`) and says nothing about an element's own fields, as Kotlin's `List` and C#'s `IReadOnlyList` do. The keyword's spelling (`readonly T[]` proposed) and whether a parameter defaults to read-only are the build's questions, not this ruling's. D1686/D1687 close as DESIGN today and reopen as the view's grading list.

The covariant-write analysis licenses a read-only copy of a `Circle[]` delivered as `Shape[]`
only where it can see every write; it declines a container reached through an unnamed call
result or an intermediate (D1686), and a callee whose parameter list the program does not
spell — a function-typed parameter, a re-pointed binding (D1687). What would close them is
either a whole-program flow analysis this pass is not, or **a way to SAY a parameter is
read-only in the type** (a `readonly Shape[]` parameter, or a distinct read-only list type).
**Recommendation: file the read-only marker as a language item and leave both rows DESIGN
until it exists**; the refusal today names a contract ("delivered to a callee whose body this
program can point at, and to no other") and is honest.

### fmt-fill-style-scalar-lists — how does `vl fmt` lay out a long scalar list? — RULED 2026-09-06

**Ruling (owner, 2026-09-06):** (a), fill scalar-literal lists, with one deterministic intent rule: if the author's literal already has two or more rows and every row holds the same number of elements, the rows are kept (a 2-D table written as 1-D); otherwise fill. No opt-out comment.

Today a list literal that does not fit on one line goes one element per line, so a 200-entry
`u8[]` table is 200 lines. **Options.** (a) fill-style (as many elements per line as fit,
wrapped at the column) for lists whose elements are ALL scalar literals; (b) one-per-line
always. **Recommendation: (a)**, scalar literals only — anything with a struct, closure or
nested list element keeps one-per-line, so the rule is decidable from the element kinds alone.

### D1773 — a negation type in a many-values-per-slot position: refused, by design or by gap? — RULED 2026-09-06

**Ruling (owner, 2026-09-06):** a WRITTEN negation type (`!T` in any annotation — binding, alias, parameter, element, field, map value, return) is refused by the checker with one sentence; `x !is T` narrowing over a union stays, since there the "not T" is subtracted from a known set and is never written. A negation as an INTERSECTION operand (`(0 | 1 | 2) & !2`) is the type-level subtraction from a known set and stays legal — the `&` fold subtracts it and the annotation's own type is the positive remainder; a stored `!T` (`A & (B | !C)`) is refused with the rest (#2818 measured six shipping fixtures on this line). Full negation tracking waits for A4/A12. D1773, D1775, D1784, D1785 and D1800 close as DESIGN — the last three were filed on PRs closed unmerged and are re-filed by the refusal lane; #2790's alias-transparency rungs are removed by the refusal lane; #2807 and #2813 were closed unmerged.

`type N = !string` is a checker-only refinement with no rep of its own, so a BINDING takes its
initializer's rep and now runs (D1775, #2790; D1773's nine owed cells, #2807). The ten cells
left refusing are positions that hold ONE rep for MANY values: a parameter (`p: !string` called
with `5` and `1.5`), an array element (`[1, 1.5]` in one `(!string)[]`), a struct field and a
map value. The witnesses are mixed-value programs `vl check` accepts, and no single slot rep
exists to choose. **Options.** (a) rule it DESIGN: a negation type is legal only where one
value's rep is in hand, and the checker refuses a negation annotation on a parameter, element,
field or map value with a sentence that says so (today the refusal is the emitter's); (b) rule
it CAPABILITY: those positions box the value (a negation over `string` is `anything-but-string`
and would need the value-union box with every non-string rep as an arm), which is D1721's box
one step wider and costs a heap type per negation. **Recommendation: (a)** — a negation is a
constraint on a type, not a type with a runtime shape, and (b) buys a boxed `i32` for a feature
almost nothing uses. If (a), the checker owes the sentence and D1773 closes as DESIGN.

### one-literal-union-rep — should a literal union's TYPE carry its REP? — RULED 2026-10-13

**Ruling (owner, 2026-10-13): (c) for strings.** Every STRING literal union reps as the interned
i32 atom whatever its spelling, `type K = "a" | "b"` and inline `("a" | "b")` alike, because a
string compare is expensive and an atom compare is one `i32.eq`. A NUMERIC literal union
(`1 | 2`) keeps its base scalar. The rep is a function of the TYPE, never of alias-ness. A mixed
union (`"a" | string`, `"a" | 1`) is not ruled and keeps today's rep.

**Applied 2026-10-13.** The rep layer and the `$fnsig` producers ask the structural
`tyIsLitUnion`; the checker's copy-provenance table, which existed only so a narrowed copy of
an alias could be recognised as one, is retired. No module under `tests/` or in the corpus moved
a byte: an annotated inline spelling was already an atom through the D2150 hidden-alias
registration. The one inline union nothing registered, the inferred join of two different
literal unions, was D4039's invalid wasm and now runs. Three `inline-litunion-*` position
matrices grade every position in both faces. One narrower predicate stays registry-gated, `tyIsLitUnionAlias`, for node consumers
whose producer can still deliver a string ref (a generic instance whose pin softened a single
literal to `string`, D2827).

Raised 2026-09-06 by the "one rep per node" campaign
(`docs/internals/rep-descriptor-campaign.md`), whose first converted classifier measured the
cost. **Nothing is broken while this waits** — every spelling below compiles today; what it
decides is whether the rep descriptor can ever be total over literal unions, and therefore
whether every classifier family after the second one pays this same carve-out again.

**Measured 2026-09-06.** A literal union's rep is decided by ALIAS-NESS, not by its type:
`repOfTyFlat`'s `TyUnion` arm covers a declared `type K = "a" | "b"` (the interned i32 atom)
and DECLINES an inline `("a" | "b")`, because canon softens the inline spelling to `string`;
and it declines a NUMERIC literal union (`type N = 1 | 2`) in both spellings, because that one
reps as its base scalar and the collapse is checker metadata rather than structure. Over
`tests/cases` the ladder-vs-descriptor oracle at the very first converted site
(`tyKindOf`) reports **2,448 queries where the ladder answers and the descriptor declines,
1,503 of them (48 modules) this exact collapse** — the single largest residue at the seam.
The standing memory note is `vl-litunion-rep-cliff`: a literal union's TYPE does not carry
its REP.

**Options.**
(a) **The type carries the rep.** A literal union's arena row records which of the three reps
it takes (interned i32 atom / softened `string` / collapsed base scalar) at MINT time, so the
descriptor answers structurally and no consumer re-derives it from alias-ness. Cost: canon
must stop softening an inline member set to `string` at the positions where the atom rep is
what is emitted, or record the softening as provenance rather than as a rewrite (the
`tyLitUnionAliasIx` provenance stamp is half of this already).
(b) **Alias-ness stays the deciding input, and it is written down as a rule** rather than
inferred per site: an aliased literal union is the atom, an inline one is the softened base,
a numeric one is its base scalar — one predicate, asked by every consumer, with the
descriptor declining by design and the campaign's carve-outs kept forever.
(c) **One rep for all three**: every literal union is the interned i32 atom, inline and
numeric included. Simplest to state, and it changes what a program emits — an inline
`("a"|"b")[]` becomes an atom list where it is a string list today.

**THE PRICE IS NOW MEASURED AT THREE SITES, AND IT GREW AT EACH.** (1) `tyKindOf`: the
ladder-vs-descriptor oracle reports **2,448 queries where the ladder answers and the descriptor
declines, 1,503 of them (48 modules) the numeric literal-union base collapse**. (2)
`vtKindOfType`: after its five missing nullable-scalar-list arms landed, **the only surviving
contradiction in the whole ladder is this question** — `str -> i32`, 178 queries in
`tests/cases/literal-unions/narrowed-litunion-param-atom-rep.vl` and
`narrowed-litunion-fn-value-arg.vl`. It cannot be closed where that ladder lives: its domain is
an annotation node the checker recorded no type on, and at such a node the softened spelling is
all there is, so atom-ness is not recoverable. (3) **The field-code ladders, and this one is
priced in running programs.** Letting the descriptor answer where `fieldCodeOfTy` declines
costs **eight `tests/cases` modules `rc=0 → rc=1`**, and six of the eight name a NULLABLE field
while four name a LITERAL UNION — `structs/nullable-litunion-field`,
`unions/variant-nullable-litunion-field`, `maps/map-value-nullable-litunion-field`,
`literal-unions/quoted-separator-in-litunion-member` among them. Every family the campaign
converts after this one inherits the same carve-out, which is what makes (a) or (c) the
difference between a bounded residue and a permanent one.

**Recommendation: (a).** The descriptor's whole thesis is that a rep is a function of a type;
(b) writes the exception down honestly but keeps a permanent second producer at every one of
the six conversion families, and the campaign's own measurement is that this residue is the
largest one. (c) is the cleanest rule and the only one that moves emitted bytes, so it wants
its own corpus grading before it is chosen, not a ruling on the strength of tidiness.

Peers: TypeScript's string-literal types are erased entirely, so it has no rep question;
Rust's `&'static str` constants and its enums are two different things and it never merges
them; Kotlin's `enum class` is the atom rep with no inline spelling at all. VL is unusual in
offering both spellings of one type, which is where the two reps came from.

Grading: `tests/cases/literal-unions/*` (121 modules), plus the oracle's LEFT-ONLY bucket at
`tyKindOf` and at `vtKindOfType`, which must fall to 0 under (a) or (c) and is permanent
under (b).

### nullable-rep-rule-stated-once — can niche-vs-box be one rule instead of eleven arms? — RULED 2026-10-13: (b)

Raised 2026-09-06 by the same campaign. **Nothing is broken while this waits**; the eleven
arms are individually correct, and the per-rep audit's own finding is that a ladder naming
three of them has named a quarter of the family.

`VKind` carries **eleven** nullable members — `nulstruct`, `nulstr`, `nullist`, `nulbool`,
`nulmap`, `nulreflist`, `nulclosure`, `nulvariant`, `nulu8list`, and the four distinct-backing
scalar lists (`nulstrlist`, `nulf64list`, `nuli64list`, `nulf32list`) — and `RepDesc.rdNul`
records four distinct null DISCIPLINES (ref niche, boolean/litunion i32 sentinel, boxed atom
tag, none). `repOfNullable` decides between them by testing the inner variant arm by arm.
Every arm is right; the question is whether the rule they collectively implement can be
stated once, as a function of the inner rep's reference-ness and (for a union) its member
count — so that a twelfth nullable shape gets its arm by construction rather than by
somebody remembering.

**Options.**
(a) **State it once**: `rdNul` is derived from the inner descriptor — a reference rep takes the
`(ref null …)` niche, an i32-repped one takes its spare-value sentinel, a value union takes
the box tag — and `repOfNullable`'s arms become the derivation's inputs rather than its
answer. A new nullable shape then needs no arm.
(b) **Keep the arms and gate them**: add the missing-arm compile error instead of the rule, by
making `repOfNullable` a `_`-less `match` over the inner variant (the language's own
exhaustiveness check), so a twelfth shape breaks the self-compile rather than falling
through. Cheaper, and it buys the same *safety* without the same *simplicity*.
(c) Leave it. The eleven arms are correct and the audit that found them is the standing
instrument.

**Ruling (owner, 2026-10-13): (b).** `repOfNullable` becomes a `_`-less `match` over the inner variant, so a twelfth nullable shape breaks the self-compile rather than falling through. (a) stays the better end state and is not ruled out for later.

**Recommendation: (b) now, (a) as the campaign reaches step 5 of its order.** The measured
hazard is a MISSING arm, not a wrong one — `nulvariant` had no rung (#2400) and
`captureValKind` had two arms for a three-member set (D1370) — and (b) closes exactly that
with the surface the repo already dogfoods. (a) is the better end state and is worth taking
when the valtype ladders convert, because `fbValtypeNullable`/`fbRefNullForKind` are the same
rule written a third and fourth time and should move with it, not before it.

Peers: Kotlin's `T?` is one rule (a nullable reference) because every `T` is a reference;
Rust's niche optimisation IS rule (a), computed structurally per type with no per-shape arm;
C#'s split between `Nullable<T>` for values and plain null for references is rule (b) with two
arms and a hard boundary. VL has four disciplines because it has four rep families, so (a) is
Rust's answer and is reachable.

Grading: the nullable half of `tests/cases/types/` and `tests/cases/unions/`, the 11
`tests/cases/arrays/nullable-*` modules, and the rep-fuzz baseline, which is where a missing nullable arm has historically surfaced.

### code-quality survey rows 19 and 20 — re-grade before ruling

Row 19 (the seed anchors on the CWD, std on the EXE's tree) predates std shipping INSIDE the
binary (`b6eb19b9`) and `vl --version` naming the std hash (#2655); row 20 ("VL has no default
parameter values") is contradicted by `function ld(self: {v: i32}, k: i32 = 5)` in
`tests/cases/objects/ufcs-shadowed-callee-no-default-fill.vl`. Both should be re-measured
against the tree and closed or re-worded before they are put to the owner.

### fmt-fixed-precision — RULED 2026-10-03: (a), `toFixed(self: f64, digits: i32): string` in `std:fmt`

**Ruling (owner, 2026-10-03, (a); sunpa SP-015, D3565).** `toFixed` is the export, with JS
`Number.prototype.toFixed`'s contract string for string: it rounds the EXACT binary value half
away from zero (`1.005.toFixed(2)` is `"1.00"`), renders non-finite values and |x| >= 1e21 as
`toString` does, signs a negative value that rounds to zero (`"-0.00"`) but not `-0`, and is
locale-free machine text — always `.`, never grouped. Locale-aware display formatting is a
separate, later `std:intl`. `digits` outside 0..=100 TRAPS (JS throws `RangeError`): a count
outside the range is a caller bug, the error model's channel for a bug is a trap, and a clamp
would hand back a string the caller did not ask for. The rationale and the 21M-call agreement
sweep against V8 are `std-notes.md` §`std:fmt`; `scripts/seed-size.vl`'s `pctStr` now calls it.
The filing below is kept as it was raised.

#### As raised, 2026-09-07 — how does a VL program render a float to N decimal places?

**It cannot.** `std:fmt` exports `toString(self: i32 | i64 | boolean | f64)` and nothing else
that renders a number, and `toString` is full precision: `toString(100.0 / 3.0)` prints
`33.333333333333336`, `toString(2.6)` prints `2.6`. There is no width, no precision, no sign
flag. `padLeft(self: string, width: i32, fill: string)` pads an already-rendered string, which
is a column, not a precision.

**The witness is the first script the dogfooding lane ported, and it is now a standing one.**
The Python's two `+.1f` holes — `f"seed size {size} bytes, baseline {base} ({pct:+.1f}%)"` and
`f"({MAX_GROWTH_PCT:+.1f}%) by {size - limit}"` — were the ONLY part of that script a VL port
could not reproduce with a std call; everything else in it (`os.path.getsize`,
`json.load`/`json.dumps`, `git rev-parse`, the exit codes) had a std answer already. The port
therefore carries `pctStr` in `scripts/seed-size.vl`, eleven hand-written lines that render a
signed one-decimal percentage out of integer tenths, with a comment naming this ruling. It is
not merely verbose: it rounds half away from zero on the exact ratio where the Python rounds
the nearest DOUBLE half to even, and `tests/vl_seed_size_port_test.ts` pins the one input where
they disagree (2003 bytes against a 2000-byte baseline is exactly 0.15%, whose nearest double
is 0.1499999999999999944, so the Python printed `+0.1%` and the port prints `+0.2%`). Every
later port that prints a percentage, a duration or a ratio meets the same wall and will write
the same eleven lines.

**Options.**
(a) **`toFixed(self: f64, digits: i32): string`** — JS's name and JS's contract, `self`-first so
`x.toFixed(1)` reads as a method under UFCS. Rounds half away from zero, `digits` clamped to
`[0, 100]` or refused. One export, one edge case (a negative or absurd `digits`), no parser
work. It does NOT give a `+` sign, so `seed-size.vl` still writes `if pct >= 0 { "+" }` by hand
— which is what the Python's `+` flag is doing, so this is a two-line difference at the call
site, not a missing capability.
(b) **A format-spec sibling of `toString`** — `format(self: f64, spec: string)` taking a
mini-language (`"+.1f"`), the way Python and Rust do. One export covers precision, sign, width
and fill forever, and the spec string is the same one every reader already knows. Against: the
spec is parsed at RUNTIME from a string VL cannot check, so a typo is a wrong number rather
than a compile error — in a language whose whole posture is that a refusal is loud, that is the
wrong trade for a formatting call.
(c) **Interpolation-level precision** — `"\{x:.1f}"`, checked at compile time. The strongest
answer and the most expensive: it puts a second grammar inside the interpolation hole, which
the parser, the formatter and the LSP all have to carry, and it is unreachable from a value
already in a variable unless (a) exists underneath it anyway.

**Peers.** Python `f"{x:+.1f}"` and `format(x, '+.1f')` (spec mini-language, runtime-parsed).
Rust `format!("{:+.1}", x)` (spec, but COMPILE-time checked by the macro). JS
`x.toFixed(1)` (method, no sign or width) plus `Intl.NumberFormat` for the rest. Go
`fmt.Sprintf("%+.1f", x)` (runtime spec). So the split is: the two languages with a macro or a
checker put the spec in the literal; the one without a macro exposes a method.

**Recommendation: (a), `toFixed`.** VL has no macro, so (b) buys the spec's expressiveness at
the price of moving a formatting mistake from compile time to runtime, which no other decision
in std has been willing to do. (c) is the right END state and (a) is a strict subset of it —
`"\{x:.1f}"` would desugar to `toFixed(x, 1)` — so building (a) now costs nothing that (c)
would have to undo, and it unblocks the port lane immediately. The one thing (a) must decide
before it is permanent is what `toFixed(x, 1)` does for a non-finite `x`: `"NaN"` / `"Infinity"`
matching `toString`, not an error, because a formatter that can fail gives every call site a
second error channel.

### script-self-location — how does a VL program know where it is, or where it was run from? — raised 2026-09-07

**It cannot do either.** `std:args`'s `programArgs()` is documented as "Index 0 is the FIRST
user argument — the program name is not in the list", so argv[0] is unreachable by design.
There is no `cwd()` anywhere in std, and no `__file__` equivalent in the language. A VL program
can open `"build/vl-compiler.wasm"`, and the host resolves that against the process's working
directory — but the program cannot ASK what that directory is, cannot find out where its own
source lives, and therefore cannot resolve a path relative to the repository it belongs to.

**The witness is the same script, and it is now a shipped contract rather than a hypothetical.**
The Python it replaced derived every path from `ratchet.ROOT`, which is
`os.path.dirname(os.path.dirname(os.path.abspath(__file__)))` at the since-retired `scripts/ratchet.py:37` — the
checkout, from the script's OWN path. That derivation has no VL spelling, and the four remaining
ratchets still share the line, so this is not one script's problem: it is the shape the whole
`scripts/` tree is written in. `scripts/seed-size.vl` therefore takes `"build/vl-compiler.wasm"`
and `"scripts/seed-size-baseline.json"` as literals resolved against the WORKING DIRECTORY, with
its header saying so and naming this ruling. `gate.sh` and `ci.yml` both run it from the
checkout root, so the gate is correct — but a developer running
`vl run scripts/seed-size.vl -- --check` from a subdirectory gets a silently wrong answer (the
absent baseline reads as a missing file) rather than a refusal, and nothing in the language lets
the script tell the difference.

**Options.**
(a) **argv[0] as `programArgs()[0]`** — the C layout. Cheap (the host already has it) and
familiar, but it BREAKS the documented contract of the one export `std:args` has, silently
renumbering every existing caller's indices; and argv[0] is what the *invoker* passed, so it is
`vl` for `vl run script.vl`, not the script. It answers the wrong question.
(b) **A `mainModule`-style export** — `std:args` or a new `std:script` answering the entry
file's path, Deno's `Deno.mainModule`. It answers the question actually asked and needs no
new host import for the CLI, which already knows the entry path — but the entry path is
meaningless for a module the playground compiled from a buffer, and it has to say what it
answers there.
(c) **`cwd(): string | IoError` in `std:env`** — the process's working directory. It is where
this module belongs (`std:env` is already the ambient-process reader), it composes with `std:fs`
immediately, and every peer has it. It is a HOST IMPORT, so it lands in both hosts: a
`__env_cwd__` slot beside `__env_get__` in `compiler/typecheck.vl`'s table,
`scripts/vl-host/src/main.rs`, and a refusal in
`tests/support/runWasm.ts` (it answers a `u8[]`, so V8 cannot build it — the same wall the rest
of the floor meets there).
(d) **Neither: state that a script runs from the checkout root** and make that the documented
contract, the way `gate.sh` already invokes every ratchet. Zero cost, and it is what the port
will do in the meantime — but it turns a class of user mistake into a wrong answer instead of a
message, which is the thing this repo's standing bar is against.

**Peers.** Python `os.getcwd()` + `__file__`. Rust `env::current_dir()` +
`env!("CARGO_MANIFEST_DIR")` / `file!()`. Deno `Deno.cwd()` + `Deno.mainModule` +
`import.meta.url`. Go `os.Getwd()` + `runtime.Caller`. Every one of them has BOTH — the working
directory and a self-location — and they answer different questions: the first is where the
user is, the second is where the code is.

**Recommendation: (c) now, (b) when a second consumer asks; never (a).** `cwd()` is the smaller
of the two, it is the one the port actually needs (every path in `seed-size.vl` is
checkout-relative, and the checkout root is the CWD under every invocation the gate makes), and
it belongs to a module that already exists and already reads exactly this kind of ambient state.
(b) is the more precise answer to "where am I", but it owes a story for the playground and for
`vl test`, where "the entry file" is not one file, and no scheduled port needs it. (a) is
excluded on its own merits: it would break `programArgs`'s documented contract to answer a
question it does not actually answer. (d) is the honest interim and should be WRITTEN DOWN in
the ported script's header either way — a ruling for (c) does not make (d) wrong, it makes it
temporary.

### script-stderr — how does a VL program say something that is not its output? — raised 2026-09-07

**It cannot.** `print` is the whole output surface and it goes to stdout: the seven
`__print_*__` imports are the only sinks the emitter declares, and all three hosts route them
to one stream. There is no `eprint`, no `std:io`, and nothing in `std:fs` that names a standard
stream. A program whose diagnostics have to be separable from its data has one channel for
both.

**The witness is the third divergence in the first port.** The deleted `scripts/seed-size.py` raised
`SystemExit`, which reaches STDERR; `scripts/seed-size.vl` prints the same sentence — a
baseline that is not JSON, one with no `bytes` member, one that is absent — to STDOUT and exits
1. `tests/vl_seed_size_test.ts` asserts that, so the difference is recorded rather than
tolerated, and the private helper the port routes it through is called `die`. The verdict is
unaffected because a runner reads the exit code, but the shape is wrong in the general case: a
script whose stdout is consumed (`$(...)`, a pipe, a `--json` mode) cannot report a failure
without corrupting its own answer. Two of the ports this lane has scheduled do exactly that.

**Options.**
(a) **`eprint(x)`, the twin of `print`** — one builtin, one host import per value type, and the
existing print family duplicated. Cheap to spell, expensive in ABI: the seven `__print_*__`
imports become fourteen, in three hosts, and every module that prints anything grows an import
it does not use.
(b) **ONE import with a stream tag** — a `__print_stream__(fd)` that steers the sink until the
next flush, so the value imports stay at seven. Smaller ABI, but it makes the print family
STATEFUL, which is the shape `__fs_errno__` already is and the one the std review is most
critical of; a mis-ordered pair silently writes to the wrong stream.
(c) **`std:io` with an explicit writer** — `stderr().write(bytes)` beside a future
`stdout()`, files and buffers, the WASI-shaped answer. The right END state and the one
`std-design.md` D2 already names as a WASI-era module; it wants a writer type this tree does
not have, so it is not this batch.
(d) **Nothing: a script that must separate them writes to a file.** `std:fs` can already do it,
and a runner that cares can read the file. Cheapest, and it is what a port would have to do
today — but "write a temp file to say a sentence" is not an answer anyone will keep.

**Peers.** Every one of them has both streams as a first-class pair, and none exposes only
stdout: Python `print(..., file=sys.stderr)`, Rust `eprintln!`, Go `fmt.Fprintln(os.Stderr, …)`,
Deno `console.error`. The split is only in HOW: Python and Go take a writer (option c), Rust
and JS give the second stream its own name (option a).

**Recommendation: (a) now, (c) when `std:io` is scheduled.** `eprint` is the smallest thing that
makes a failing script behave like every other program on the system, it needs no new type, and
it is what the JS and Rust peers chose. The ABI cost is the honest objection and it is bounded:
the value imports are declared PER PROGRAM by the use scan, so a program that never calls
`eprint` declares none of them and pays nothing — the fourteen is a ceiling on the table, not on
any module. (b) buys a smaller table with ambient state, which is the trade this repo has
refused everywhere else. (d) is what the port does today by printing to stdout, and the reason
this entry exists.

### fs-directory-mutation — may a VL program make, empty or remove a directory? — raised 2026-09-07

**It cannot do any of the three.** `std:fs` reads directories (`listDir`) and reads and writes
files, and that is the whole surface: there is no `mkdir`, no `remove`, no `rename`, and no
temp-directory primitive. Writing into a directory that does not exist is `ENOENT` — measured,
`writeTextFile("/tmp/vl-probe-dir-xyz/a.vl", …)` answers
`fs.writeFile …: ENOENT (no such file or directory)` — so a program cannot create the place it
would write to.

**The witness is the second script the dogfooding lane ports, and this one BLOCKS it.**
`scripts/check-filed-witnesses.vl` grades every inventory row by writing its `Repro:` block to
a **fresh temp directory** and running `vl` there. **Eight rows across the two inventories carry
a multi-file witness** — D1120, D1191, D1519, D1571, D1585, D1598, D1651 and D1654, the
`// file: <name>.vl` form, added because a merge-time registry collision between two modules
cannot be spelled in one file — and each needs its own private directory, because the imports
inside the witness are relative (`import { x } from "./a"`) and the file therefore has to be
named `a.vl` beside the entry. The names are the WITNESS's,
not the grader's, so they cannot be prefixed to avoid collision without editing the program
the script exists to run verbatim.

The flat route-around is unsound under this repo's own rules. Writing every witness into one
directory that already exists (`/tmp`) works for a single sequential run — measured, the write
and the read-back both succeed — and breaks the moment two graders overlap, because both want
`a.vl` at the same path. CLAUDE.md allows **six concurrent worktree agents**, each of which may
run `gate.sh`, and `filed witnesses` is one of its rows.

**Options.**
(a) **`makeDir(path): IoResult` and `removeDir(path): IoResult`** (plus `removeFile`), a host
import each, landing in all three hosts the way the process floor did. Smallest surface that
unblocks the port. Leaves the caller to invent a unique name, which it cannot do — see (c).
(b) **A temp-directory primitive** — `makeTempDir(prefix): string | IoError`, the host doing
what `mkdtemp(3)` does, plus `removeDirAll`. One export answers the uniqueness question and the
cleanup question together, and it is what every peer's stdlib offers for exactly this job.
Against: it is a narrower promise than (a) and a program that wants a NAMED directory still
cannot make one.
(c) **Both**, with (b) written in terms of (a) plus a source of uniqueness. VL has none today:
there is no pid, no clock in std (`nowMillis` is a user `extern`, not std), and no random. So
(a) alone does not actually unblock the port — the caller cannot name a directory no other
process will pick.
(d) **Nothing: the grader keeps its eight multi-file rows in Python.** Then the port cannot be
switched over, which is the state this ruling exists to end.

**Peers.** Python `os.mkdir` / `tempfile.mkdtemp` / `shutil.rmtree`. Rust `fs::create_dir_all`
/ `fs::remove_dir_all` (and `tempfile` as a crate, not std). Go `os.MkdirTemp` / `os.RemoveAll`.
Deno `Deno.mkdir` / `Deno.makeTempDir` / `Deno.remove`. Every one has both halves, and three of
the four put the temp-directory maker in the standard library rather than leaving it to be
composed — because composing it needs a uniqueness source the language must also supply.

**Recommendation: (b) first, then (a).** `makeTempDir` is the one the scheduled port needs, it
answers uniqueness and cleanup in a single export, and its host implementation is one syscall
that already exists on every platform. `makeDir`/`removeDir`/`removeFile` are the general
answer and should follow, but they do not unblock anything on their own. Both are `std:fs`
additions and host imports, so both take the `std-api-reviewer` pass and land in
`scripts/vl-host/src/main.rs` and a refusal in
`tests/support/runWasm.ts` — a `string` result crosses as a `u8[]`, the same V8 wall the rest
of the floor meets.

### text-pattern-matching — does VL get a pattern language, or is character scanning the answer? — raised 2026-09-07

**There is none.** No regex literal, no `std:regex`, and nothing in `std:str` above
`startsWith` / `endsWith` / `indexOf` / `lastIndexOf` / `split` / `replace` / `trim` /
`padStart` / `padEnd`. A VL program that recognises a shape in text writes the scan by hand.

**The witness is the same script, and here the finding is that this is NOT a blocker.**
`scripts/check-filed-witnesses.vl` spells seven patterns with `re` — the row heading and its
id suffix grammar (`D661A`, `D804b`, `D1009-N`), the row-shaped-heading population counter,
the any-heading row terminator, the `// file:` marker, the inventory-split source marker, and
the parse-error status phrase. **All of them are hand-writable, and the hard one was
measured**: a VL row parser with no regex reads `docs/internals/inventory/D1865.md` and agrees
with the Python on the id, the status line, the repro's line count and its first line. The
heading scanner is fifteen lines of character walking where `re` is one line.

So this ruling is about COST and about what the next twenty ports pay, not about whether the
lane can proceed. The seven patterns are perhaps 120 lines of VL that `re` writes in seven,
and every one of them is a place a future author can get the scan subtly wrong where a regex
would have been reviewable at a glance.

**Options.**
(a) **Nothing — character scanning is the answer**, and `std:str` grows the specific helpers
ports actually reach for (a `contains`, a `splitOnce`, a `stripPrefix`). Cheapest, honest, and
it keeps the language small; the cost is paid once per pattern, forever.
(b) **`std:regex` over a restricted syntax** — literals, classes, anchors, `*`/`+`/`?`,
alternation, one capture group form. A real subsystem: a parser, a matcher, and a decision
about backtracking. It is the answer every peer has, and it is also the largest single std
module anyone has proposed here.
(c) **A pattern LITERAL in the language**, checked at compile time, so a malformed pattern is a
compile error rather than a runtime one — the direction VL's posture (a refusal should be loud
and early) actually points. Much the most expensive: it puts a second grammar in the lexer.

**Peers.** Python `re`, Rust `regex` (a crate, not std — deliberately), Go `regexp`, JS
literals in the language. Rust is the interesting one: it kept regex OUT of std precisely
because the engine is a subsystem with its own release cadence, and VL has no package
ecosystem to put it in instead.

**Recommendation: (a) for now, and say so out loud in `std:str`'s header** so a port author
knows the scan is the intended shape rather than a gap they should wait out. Revisit (b) when
a port needs a pattern that is not a fixed prefix, suffix or separator — none of the seven in
this script is. (c) is not worth a lexer change for a capability (a) covers at the cost of
lines rather than of expressiveness.

### process-run-timeout — can a VL program bound how long a child runs? — raised 2026-09-07

**It cannot.** `runProgram(cmd, args)` waits for the child to finish and there is no third
argument, no `kill`, and no way to interrupt it. A child that loops runs forever and takes the
VL program with it.

**The witness is the same script, and this one is a robustness regression rather than a
blocker.** `scripts/check-filed-witnesses.vl` spawns `vl` two or three times per row —
`check`, `run`, and `build` where the first two do not settle it — across 829 rows in inventory
#1 alone, and **every one of those calls carries `timeout=120`**. That bound is not decoration:
the rows this grader runs are, by construction, programs that provoke the compiler, and a
compiler defect that loops is a defect class this tree has met (`docs/internals/…` records a
non-converging self-build found under `timeout 300`). Ported as it stands, one such row hangs
the `filed witnesses` gate row with no output and no exit — the exact failure CLAUDE.md
describes as reading like slowness rather than like a finding.

**Options.**
(a) **A third argument** — `runProgram(cmd, args, timeoutMs: i32)`, `0` for no bound, and a
timed-out child answers a distinguished `IoError` (`ETIMEDOUT`, WASI 73) rather than a code.
One host import signature change, no new slot. Against: it makes the common call carry a
number it does not care about, unless `runProgram` keeps its two-argument form and a
`runProgramFor` takes the bound.
(b) **A separate export** — `runProgramFor(cmd, args, timeoutMs)` beside `runProgram`, so the
unbounded call stays two arguments. Two names for one operation, which the std rubric is
critical of, but the bound is genuinely optional and VL has no default arguments in std's
style.
(c) **Nothing** — a caller that needs a bound spawns `timeout 120 <cmd>` instead. It works on
every platform this repo targets, costs no ABI, and is what a shell script would do. Against:
it is a POSIX tool dependency inside a std-level capability, and `timeout` KILLS THE SHELL,
NOT THE CHILD — the trap CLAUDE.md already records, which a caller reaching for it would
inherit.

**Peers.** Python `subprocess.run(..., timeout=)`. Rust: none in std — `Command::output()`
blocks, and a bound needs `wait_timeout` from a crate. Go `exec.CommandContext` with a
context deadline. Deno `AbortSignal.timeout` on `Deno.Command`. So two of four put it on the
call, one uses a cancellation object, and one leaves it out of std entirely.

**Recommendation: (a), with `0` meaning unbounded.** The number is the honest shape — the
operation really does take a bound — and a defaulted third argument is cheaper than a second
export the rubric would have to justify. `ETIMEDOUT` as the error keeps the answer on the one
channel `std:process` already uses, so a caller branches on `code` exactly as it does for a
missing binary. (c) is what the port would have to do in the meantime and should be written
into its header if it ships before this is ruled.

### property-access — should VL have getters, and how does SIMD read a lane? — raised 2026-09-22

SIMD S3 (#3015) shipped neither O3 lane-read spelling. `f32x4(…).x` gives `member access '.x' on
non-object F32x4`, and a std `laneF32x4(v, i)` cannot pass a literal `i` on to the intrinsic.
The full write-up is `docs/internals/property-access-design.md`, with nine questions (F1–F9).
The two that decide the rest:

- **F1, getters at all.** *Recommend* declared, nominal-only, read-only getters
  (`get x(self: F32x4): f32`), resolved only through the receiver type's own module. The body
  is CHECKED: loop-free, allocation-free and effect-free, calling only intrinsics and other
  getters, and using only types whose rep never boxes (F8, F9; relaxed later by
  `docs/internals/function-effects-design.md`). Reject implicit parenless calls, because they would settle the `c.area` bound-value question
  (`ROADMAP.md`, B14) as a side effect.
- **F2, structural participation.** *Recommend* never. In VL `{ x: f32 }` is a WasmGC layout,
  it permits writes and it is a narrowing place, and a getter is none of the three.

**Nothing waits on the ruling.** A `lane(self, i: 0 | 1 | 2 | 3)` literal-union ladder in std
needs no compiler change. It is range-checked at compile time and folds to one
`f32x4.extract_lane` at `-O`/`-O3` (doc §A7).

### scope-exit-cleanup — how does a VL block run code on every exit? — raised 2026-09-23

**A language build item, filed by owner ruling.** `docs/internals/fs-streaming-design.md` §6
Q1 was RULED (owner, 2026-09-23): `std:fs` gets **no file handle until VL has scope-exit
cleanup**. VL has no destructor, no `defer`, no `using`, and WasmGC has no finalizer, so a
value cannot run code when it becomes unreachable and a block cannot run code when it exits.
An explicit `closeFile` would therefore leak on every early `return` the caller forgot to pair
with it (`std-api-review.md` §3's "must be paired with a cleanup call"). The same wall stands
in front of any future std resource: a lock, a child process kept open, a socket, or a
`bufferMark`/`bufferRelease` pair.

**Witness.** No program can express it today; that is the gap. The dependent surface is the
handle sketch in `fs-streaming-design.md` §4(b), and its measured benefit is that doc's
reopen table: about 1 µs per call, a few percent at MiB-sized writes.

**Options.**
(a) **`defer <stmt>`** (Go, Zig): runs at block exit in reverse order. It is small and fully
explicit, but the caller still has to remember to write it.
(b) **`using const f = …`** (TS/Deno, C#): the binding's type declares a cleanup function,
which runs at scope exit. It pairs the cleanup with the TYPE, so a std resource cannot be
opened without it. It needs a way to declare the cleanup (a well-known `"dispose"`
function, like the `"[]"` dispatch).
(c) **`Drop`-like, type-driven and implicit** (Rust): the cleanup runs whenever a value's
owner goes out of scope. That needs ownership or move semantics VL does not have, because a
copied `new i32` handle has no single owner.
(d) **None**: std resources stay handle-free, with positional one-shot calls only (today's
state).

**Recommendation: none yet.** This entry makes the dependency visible. A design doc owes
the interaction with early `return`, `break` out of a loop, a trap (which ends the instance,
so no cleanup can run), and closures that capture the resource. (a) and (b) are both
additive syntax.

### boolean-into-i32 — should a `boolean` value keep flowing into an `i32` slot as `1`/`0`? — raised 2026-09-29 — **RULED (c), 2026-09-29**

**Ruled (c) by the owner on 2026-09-29, and landed:** the A7 coercion is retired at every
position, and `as` converts a `boolean` to every numeric target (`i32`, `u8`, `i64`, `f32`,
`f64`) as 1 or 0, exactly, so no `as` mode can fail. The refusal names the conversion. The
rationale, the choice of targets and the measured price (194 corpus cells on the landing's
master) are DECISIONS.md §"A `boolean` is never a number; `as` converts it"; D3218 and D2628
are closed by it. The question as it was put:

**A language ruling, not a defect.** D3218 was filed as a soundness hole: `const aa: boolean =
true` then `f(aa)` into `f(x: i32)` checks clean and prints `2`. That is the A7 coercion
(`2ac5805a2`, #152): a `boolean`-typed VALUE is accepted wherever the destination is exactly
`i32` (binding, argument, return, field, element, push, store), as `1`/`0`, and a bare
`true`/`false` literal is refused. The `u8` element slot takes a `boolean` value the same way.
It is pinned by six fixtures (`tests/cases/types/boolean-to-i32*.vl`,
`tests/cases/arrays/joined-element-adopts-the-annotated-list.vl`, and three
`tests/cases/generics/*-at-pin-keeps.vl`), and DECISIONS.md cites it three times as a rule the
generic pins must keep. The checker is doing what the design says.

**The price of retiring it**, measured by deleting the arm on master `94670f728` (lane BI):
156 distilled-corpus cells go `runs` → `loud check reject`, every one in a grid built to
exercise A7 (`d591` 54, `d581` 28, `d551` 24, `d572` 16, `d591t` 16, `d532x` 8, `d581o` 4,
`d582s` 4, `d572o` 2), and every refusal names `boolean` against `i32`. The six fixtures above
flip. No line of `compiler/`, `std/`, `scripts/`, or plumb's 507 units (`out/vl-hd`, `src`,
`tools`) relies on it, and the compiler self-compiles unchanged without it.

**Options.**
(a) **Keep it** (today). The one crossing between the two scalar families; it costs nothing
at runtime and saves `if b { 1 } else { 0 }` when counting.
(b) **Retire it**, refusing in the literal's words (`argument 1: expected i32, got boolean`),
and retire the `u8` element's `boolean` arm with it. `b as i32` is refused today (`as`
supports numeric conversions only), so the only spelling left would be the `if`.
(c) **Retire it and let `as` convert** `boolean` to `i32`/`u8`, so the conversion is written
where it happens.

**Recommendation: (c).** Implicit crossings are what VL avoids everywhere else (a lossless
`i32` into `f32` is refused because it can round), a `boolean` that silently becomes a count
is the confusion a type exists to catch, and nothing outside A7's own grids and fixtures uses
it. (b) without (c) leaves no short explicit spelling.

### set-call-before-later-lambda — is a call through a function set typed by members written after it? — raised 2026-12-03

**Filed by the coordinator's ruling (2026-12-03) on lane L2-S5b's screen; not acted on.** A call
through a list or binding of un-annotated functions is typed by the members the check has reached.
A lambda written into the set after the call joins its dispatch only if its result fits that type
(D17000). Otherwise the check refuses at the call: "this call is typed `i32` by the functions it
may run that come before it, and a lambda written into its set later returns `f64` …; write the
lambda before this call" (`holeSetEarlyCallsJudge`, check_relate_core.vl).

**Witness** (`tests/cases/closures/error-set-call-before-later-lambda-of-wider-result.vl`):

```vl
function inc0(a) { return a + 1 }
function dbl(a) { return a * 2 }
const xs = [inc0, dbl]
print(xs[1](3))
xs.push((x) => x / 2.0)
```

D17000's own repro (`[inc0, half]`, where the earlier members already give `f64`) runs and prints
`1.5`. The witness above is refused because its later lambda is wider than the call's type. With the
refusal stubbed, the program passes `vl check` and then fails at emit (`convert f64 -> i32`).
So the refusal holds a contract, and deleting it needs a language choice.

**Options.**
(a) **Order-dependent typing, as today.** The call is typed by the members before it. A wider
later lambda is refused, and the message tells the user to move it.
(b) **Order-independent typing.** The call is typed by the join over every member the set ever
holds, including later lambdas, so the witness's call is `f64` and prints `6`. The check has to
type the call after the whole program's writes into the set are known, so the solve walk needs
the set's members before the call is typed.

**Recommendation: (b), once FNREP R3 owns set membership.** It is the only option under which
the source order of a program the design permits does not decide whether it compiles. (a) is a
capability refusal by CLAUDE.md's standing bar.

### newtype-operators — a newtype cannot restrict or redirect its base type's operators — raised 2026-12-03

**A design question, filed by the coordinator** while ruling on `std:date` (#11548). A brand
`type T = new i64` inherits every arithmetic operator of its base, only within the same brand.
A newtype whose base operators are wrong for it cannot say so, and cannot say what `+` should mean
across two brands. `std:date` pays for it in its header: "The brand refuses `Instant + Duration`
but not `Instant + Instant`, so step with `plus`/`minus` and measure with `since`".

**Witness** (`vl run`, seed at `origin/master` 2026-12-03):

```vl
type Instant = new i64
type Duration = new i64
const a = 1000 as Instant
const b = 2000 as Instant
print(((a + b) as i64))   // 3000: two instants add, which means nothing
print(((a * b) as i64))   // 2000000: so do they multiply
const e = 9223372036854775807 as Duration
print(((e + (5 as Duration)) as i64))   // -9223372036854775804: a brand's + wraps like i64's
// while `(1000 as Instant) + (5 as Duration)` is refused: "operator '+' mixes Instant and Duration"
```

**Options.**
(a) **A brand inherits no operators.** Every arithmetic use goes through a function or an
explicit `as` to the base. This is the safest choice, but it breaks every existing brand that
adds (index and handle brands).
(b) **Opt-in operator declarations on a brand**, as `export function "[]"` already dispatches
indexing: `function "+"(self: Instant, d: Duration): Instant`. A declared operator replaces the
inherited one for that pair, and an `Instant + Instant` with no declaration is refused once the
brand declares any `"+"`.
(c) **Status quo**, with the gap documented per module (today's `std:date` header).

**Recommendation: (b).** It reuses the `"[]"` dispatch, so no new syntax is needed. It is
additive, because a brand that declares nothing keeps today's behaviour. It lets `std:date`
spell `t + d` and `b - a` and refuse `a + b`. A design doc owes the interaction with compound
assignment (`+=`), with the generic numeric intrinsics (`abs`, `min`, `max`), and with how a
cross-brand operator is found when neither operand's module is imported.

## E. Pending asks with no section above — one line each

These were listed in `ROADMAP.md` with no section here. Each line states the question it owes and
where its brief lives. A line grows into a full section, in A–D, when someone writes its options and
a recommendation. The spec's own questions are in `docs/spec/OPEN-QUESTIONS.md`.

**Language surface**

- **B8, user-defined iteration.** No iterator-protocol decision is recorded. Brief:
  `docs/internals/collections-representation-design.md`.
- **B13, callable records.** Is a `"()"`-named member callable? This is a surface decision.
- **B13a, multi-index `m[i, j]`.** Does a single bracket take several index arguments,
  including over B14's free index operators? Low priority.
- **B14, `p.method` as a bound value.** Is `c.area` a bound value or a call? This is a surface
  decision. Brief: `docs/internals/property-access-design.md`.
- **B17, a discarded non-void call result.** Is it refused or linted, and what is the escape
  hatch's spelling (`_ = work()`)?
- **A4, open-world negation tracking.** Is it built at all? The clause-1 half is DESIGN: a written
  negation type is refused in every annotation position.
- **A9, `readonly` record fields.** What is the readable/writable variance surface? Briefs:
  `docs/internals/design-review-getters-effects-2026-09/`.
- **A17, `never`.** Does `never` enter the surface vocabulary? What wasm result does a `never`
  function declare? Do `const x = loop(1)` and a diverging `while true` count as non-returning?
- **A14, generic newtypes and opaque identity.** RULED (owner) 2026-11-15: (a), compile-time brands
  erased at run time. Each instance of a generic `new` type is its own brand (`Handle<A>` is not
  `Handle<B>`, a structural variable is not `Box<i32>`, a getter may take `Box<i32>`), and `is`
  between two instances stays refused, since no runtime tag exists. Brief:
  `docs/internals/newtype-design.md` §5.
- **A10, const generics.** No grammar or semantics is recorded for a value type parameter.
- **A13, a `"+"`-named struct field.** Is such a field spellable? Today it is a parse error.
- **D12131 / D2721, polymorphic recursion.** RULED (owner) 2026-11-14: refused for now (a); a
  uniform boxed representation for the generics the growth test flags (b) is backlogged in ROADMAP.md.
  A depth cap was not taken. DECISIONS "Polymorphic recursion is refused for now…" carries it.
- **H4.1, a `u8` value type.** Brief: `docs/internals/selfhost-gaps.md` §H4.1.
- **A-destructure.** Object, array and parameter destructuring (`const { x, y } = p`,
  `function f({ x, y }: Pt)`). List destructuring is bounded by the no-tuples ruling.
- **A15, reference identity and equality.** RECONFIRMED (owner) 2026-11-13: `===`/`!==` are built as
  ruled 2026-09-01 (DECISIONS.md), after step 7; `string` stays a check error pointing at `==`.
  Design and matrices: D15975 (#7857). RULED (owner) 2026-11-14: `==` on two functions is a check
  error pointing at `===`, landing with `===`; refused exactly when both operands can hold a
  function in the same position (union arm, nullable inner, record field, list element), so
  `u == 5` and `cb == null` stay legal (DECISIONS A15).

**Json**

- **S4.** Does `j as T` propagate `JsonError { kind: "shape", path }`? The runtime half exists, and
  this is its only blocker. Briefs: `docs/json-design.md` and DECISIONS.md.
- **serde OQ-2, OQ-3 and OQ-4.** These cover union-arm wire-index order, NaN in VLB and a canonical
  sorted-map mode. Full briefs with recommendations are in `docs/serde-design.md`.

**std and host ABI**

- **Reopen buffer-design O5.** Should a `memory.grow` epoch global let a host detect a detached
  view? Brief: `docs/internals/buffer-design.md` §B5 and its O5 question.
- **buffer-design O8.** Should `__store_string__` and `__log_string__` be deleted or lowered?
- **`Buf` memory safety.** `Buf` is a forgeable structural record (`std/buffer.vl`), and
  buffer-design.md §L2b has the one-word `new` newtype fix. Is it fixed or accepted? Either way it
  goes through std-api-reviewer.
- **Remove `utf8Length`.** It equals `.length`, so this is a breaking std removal that goes through
  std-api-reviewer. Brief: `docs/internals/utf8-byte-ready.md`.
- **Concurrent children.** `runProgram` waits for its child. Does `std:process` grow a
  spawn-and-wait pair, or a batch `runPrograms(cmds, jobs)`, or does `xargs -P` stay the idiom?
- **A child's env and cwd.** Does `runProgram` take an options record (`env`, `cwd`), or does
  spawning `env` stay the idiom?
- **A child's resource use.** Does the result grow CPU and peak-RSS fields from `wait4`, or does a
  separate measured-run call exist?
- **A digest in std.** Does `std:hash` grow `sha256(bytes)`, or does spawning `sha256sum` stay?
- **A wall clock in std.** Does a `std:time` module arrive with a wall-clock read and a date
  formatter, or does spawning `date` stay?

**Tooling and distribution**

- **C5, publish.** This covers the release tag and the brew tap.
- **F5, the name.** Is it VL or Vital? Whichever is chosen is applied consistently.
- **C-incremental Q2 and Q3.** These are the compile-cache default and the `--watch` surface.
  Brief: `docs/internals/incremental-compilation-design.md`.
- **J2.** Which runner hosts the surviving JS-side tests, Node or another?
- **`--strip-locations` for release builds.** It was recommended on 2026-09-01 and never ruled.
- **The seed sidecar's trust (engineering review 2026-11, Small 1) — RULED 2026-11-14, option
  C.** The seed's `.cwasm` lives only in the private seed cache, never beside the seed in a
  checkout. DECISIONS.md, "The seed sidecar lives only in the user's private cache".

## Dismissed — filed as owner rulings, verified NOT open

Kept so the same 22 are not re-swept. `ALREADY-RULED` = the answer exists elsewhere; `SHIPPED` = the code already does it; `STALE-PREMISE` = the question rests on something no longer true; `NOT-AN-OWNER-CALL` = ordinary work, or a measurement settles it.

| id | status | why |
|---|---|---|
| `strings-core-vs-std-line` | **STALE-PREMISE** | The doc's load-bearing claim — `split` "a very common operation with no home yet" (strings-design.md:938-941) — is false. `grep -rn "function split\|function join\|function repeat" std/*.vl` → `std/fmt.vl:101 export function split(s |
| `std-OD1-release-packaging` | **SUPERSEDED** | Option (a) — a `std/` copied beside the binary — shipped and then FAILED in the field: it is how a released `vl` paired a master seed with a checkout 37 commits behind, silently (D1573). The ruling now is that std is BAKED IN and the sibling directory is ignored: DECISIONS.md §"std ships inside the binary; a pin is one file; development overrides are explicit and announced", `docs/internals/cli-design.md` §"Where a `vl` binary finds std and its seed" |
| `param-skip-syntax` | **STALE-PREMISE** | Two load-bearing premises of the doc are measurably false at b232a357. (1) `docs/guide/lambda-param-skip-design.md:8` — "Status: **design only, not yet buildable**" — and :20-22 "Self-host lambdas / closures + HOFs don't exist yet |
| `collections-map-filter-return-type` | **STALE-PREMISE** | The surface answer already ships. Verified at b232a357: `const ys = xs.map((x: i32) => x * 2); ys.push(99); print(ys.length); print(ys[3])` → `4` then `99`, rc 0; and `const ys = xs.filter((x: i32) => x > 2); ys.push(99); print(ys |
| `J2-js-side-test-runner` | **NOT-AN-OWNER-CALL** | The doc self-gates on a precondition that is measurably unmet, so nothing is decidable today either way: `docs/internals/deno-deprecation.md:79` — "Pick once `vl test` has absorbed the behavioral corpus and the residual TS test co |
| `J3-scripts-vl-vs-node` | **NOT-AN-OWNER-CALL** | (Since ported to `scripts/gen-std.vl`, 2026-12-03.) Population verified: `ls scripts/*.ts` → exactly one file, `scripts/gen-std.ts` — the doc's "down to ONE file" is accurate. Option (a)'s blocker is real and verified: VL has no file I/O or host ABI for scripts — `grep -rn "readFil |
| `modules-cross-module-init-order` | **STALE-PREMISE** | The cycle half of the question cannot arise, and the doc's own supporting claim is refuted. Import cycles are a HARD PARSE ERROR, unconditionally: two modules each importing a top-level `let` from the other → `vl run` rc 1, `parse |
| `N31-formatter-wrap-architecture` | **STALE-PREMISE** | Two of the three pieces of evidence the filing cites as "New evidence for the pile" fail to reproduce at b232a357, and the parking condition names something that does not exist. (1) "`fmt --check` on wasmEmit.vl OOMs a ~3 GB null- |
| `O8-dead-string-intrinsic-declarations` | **SHIPPED** | (1) `grep -n 'declare("__store_string__"\\|declare("__log_string__"' compiler/typecheck.vl` → 2388, 2389: both still declared. (2) `sed -n '2555,2584p' compiler/typecheck.vl` → `nameIsUnimplementedIntrinsic` names exactly these two |
| `O9-memory-min-pages-and-max` | **ALREADY-RULED** | (1) The ruling is further down the SAME file — `grep -n 'O9' docs/internals/buffer-design.md` → 562 (the filing) and 913: "Not needed: any host change for the export itself, and any change to the memory section's `min 1` (O9's pro |
| `O-p12-utf8-string-rep` | **ALREADY-RULED** | (1) `sed -n '258,262p' docs/guide/strings-design.md` -> '### Storage: UTF-8 (`array i8`) — DECIDED direction / **Decision.** A VL string is stored as a packed WasmGC **`array i8` of UTF-8 bytes**, replacing the `array i32` of code |
| `O-p13-linear-memory-scalar-arrays` | **ALREADY-RULED** | (1) The disposition is already stated in the SAME file, below the item row the filing cites: `sed -n '810,815p' docs/internals/perf-landscape.md` -> '### Not ours — track, do not chase inside `compiler/**` ... Until it lands, **~3 |
| `O-union-box-per-rep-phase3` | **NOT-AN-OWNER-CALL** | (1) Not shipped, as filed: `grep -rc uBoxIdx compiler/*.vl` -> wasmEmit.vl 65, emit_bytes.vl 10, emit_state.vl 10, ... — one module-wide box. (2) But the doc's own gate on it is a MEASUREMENT, and it has not been taken: unboxed-un |
| `litunion-ref-i31` | **ALREADY-RULED** | The filing's premise verifies: `grep -rn "i31" compiler/ > /tmp/i31.txt; echo rc=$?; wc -l < /tmp/i31.txt` → rc=1, 0 lines — the emitter still has zero i31. But the question was answered elsewhere, one day before this verification |
| `buffer-scalar-arg-accessors` | **NOT-AN-OWNER-CALL** | Not shipped, verified: `grep -rn "getF32At\|getF64At\|getI32At\|getI64At" std/ compiler/ tests/ bench/` → a single hit, and it is a COMMENT (bench/buffer-view-bounds/axpy-fencedhoist.vl:14, "…which is what a `getF32At(base, length, i |
| `modules-cross-module-let-init-order` | **ALREADY-RULED** | A ruling exists in the repo's canonical decision record, and the behavior SHIPS. DECISIONS.md:490-494, in the H0 modules entry: '(b) modules merge in dependency-first (import topological) order so a dependency's top-level initiali |
| `litunion-ref-i31-vocabulary` | **ALREADY-RULED** | A later, measured doc rules on exactly this instruction family: `docs/internals/unboxed-union-rep-design.md` §6 is headed '## 6. THE RULING' and states 'Not recommended at any phase: `ref.i31` (a), multi-value (b), local scalariza |
| `buffer-O8-dead-declarations` | **STALE-PREMISE** | Both declarations are still there — `compiler/typecheck.vl:2388-2389` `declare("__store_string__", …)` / `declare("__log_string__", …)`, and both still listed by `nameIsUnimplementedIntrinsic` (`:2581-2582`) — so neither option wa |
| `lambda-param-skip-syntax` | **STALE-PREMISE** | Two premises are dead at HEAD. (1) There is no later parameter to skip TO: `xs.map((v: i32, i: i32) => v + i)` → `[ERROR]: map callback expects 1 parameter, got 2`, and `xs.filter((v: i32, i: i32) => v > i)` → the same for filter; |
| `collections-naming-and-forcing-surface` | **ALREADY-RULED** | The ruling is 'stay uncommitted', recorded in two places in the words of a decision, not a question: `collections-design.md:1118` — '**Open sub-point (deliberately uncommitted):** the *names* `List` / `Array` and any *forcing* ann |
| `std-OD1-release-packaging` | **SUPERSEDED** | Option (a) — a `std/` copied beside the binary — shipped and then FAILED in the field: it is how a released `vl` paired a master seed with a checkout 37 commits behind, silently (D1573). std is BAKED IN now and the sibling directory is ignored (with a note): DECISIONS.md §"std ships inside the binary; a pin is one file; development overrides are explicit and announced" |
| `j2-js-test-runner-choice` | **ALREADY-RULED** | `node --test` is the plan of record in both documents, stated four times, and only the trailing summary line calls it open. ROADMAP J2 bullet (:1447-1451): 'TS-infra tests … move to a **Node** test runner (`node --test`) when thei |

---

## Ruled — decisions taken, kept here so they are not re-swept

### `optimizer-location` (refactor plan L10) — RULED 2026-10-13: (A), the optimizer is a VL pass

**Ruling (owner, 2026-10-13, (A)).** `-O` becomes a VL compiler pass for every host, so the
Deno and playground hosts gain it. The Rust optimizer retires after a byte-identical,
rung-by-rung port. The plan is `docs/internals/optimizer-in-vl.md`.

### `-O`/`-O3` without `wasm-opt` — RULED 2026-08-03, shipped as #1339

**Ruling: it is a HARD ERROR.** `vl build -O3` used to print a note, write the UNOPTIMIZED module and
exit 0. That is reversed: `-O`/`-O3` are never implied, so reaching the optimizer means the caller
typed the flag, and silently handing back an unoptimized module makes every downstream check believe
it got an optimized one. The failed build also removes the output file, so a caller that ignores the
exit status cannot find a misleading artifact either.

**The distinction that makes it safe:** a DEFAULT build never invokes `wasm-opt`, so a toolchain
without binaryen still builds everything that did not ask to be optimized. That inverted control is
now its own test.

This supersedes the "a missing `wasm-opt` stays a soft no-op" clause of webcraft P1.3. The deciding
evidence was that the workaround already existed in TWO places (`bench/run.sh` and the six
`selfhost_native_opt` tests both hand-guard against it) — a default needing to be guarded in two
independent places is the wrong default. It had already produced published `-O3` timings that were
re-runs of the `-O0` module.

### `getF32At(base, length, i)` — SHIPPED 2026-08-24; the standing recommendation against it rested on a premise that had since been refuted

~~Not ruled, but the orchestrator's recommendation is on record so it is not re-analysed from
scratch: **decline it, and fix the reload instead.**~~ **That recommendation is withdrawn, and the
reason is a date.** It was written 2026-08-03 and its load-bearing sentence was *"the principled fix
is ROADMAP B6b's backing-pointer LICM"*. B6b's LICM closed as a **measured negative — REFUTED** on
2026-08-16 (`ffded4e5`, workboard C2; `ROADMAP.md` says so directly). So the alternative the
recommendation deferred to no longer exists, and "wait for the compiler fix" became "wait forever".

Two further claims in it were also checked and are false:

- *"binaryen will not hoist immutable `struct.get`s"* — **the fields are not immutable.**
  `compiler/emit_sections.vl` writes `wU8(1) // mutable` for every field of every declared struct,
  unconditionally; the disassembly of a view module reads
  `(struct (field (mut i32)) (field (mut i32)))`. And making them immutable by hand changes nothing:
  a mutable-vs-immutable A/B at `--closed-world -O3 --gufa -O3` leaves the identical reload count.
  Mutability was never the blocker.
- *"§L6a's measured size tax — +162 bytes per width family on EVERY program importing
  `std:buffer`"* — **measured zero.** Only imported names are emitted; a program importing
  `Buffer` + `f32view` + `getF32` builds to 1609 bytes against both the old and the new `std/`.

What remains of the recommendation is its real objection — "a second, uglier spelling every kernel
author must learn" — and that one stands, is not dismissed, and is answered by scope rather than by
argument: `v[i]` is still the default, these are the opt-in for a measured hot loop, and
`std/buffer.vl`'s header says so in those words along with both things the tier gives up (the
same-width pair can still be mismatched; `view4Base`'s construction check does not transfer).

**What decided it:** the consumer asked. webcraft's A1 names the descriptor reload as "the only row
that changes whether the port is worth doing", spells this exact function, and states no preference
between it and the compiler fix that no longer exists. Measured on their own six-column kernel:
24 `struct.get` per element → **0**, 6.345 → 1.964 ns/element, **3.23x with every bounds trap
intact** — better than their own hand-hoisted twin, which dropped the fence to get 2.40x.

Shipped with a brand the original filing did not consider: `f32base(v)` / `i32base(v)` mint a
width-branded `F32Base` / `I32Base`, so `getF32At(i32base(iv), …)` is a named reject rather than a
silent reinterpretation of four integer bytes as a float. Zero-cost (a newtype is erased before
emit). `docs/internals/buffer-design.md` §M8.

### `O-release-rung-default` — RULED 2026-08-18: `-O3` stays

**Ruling: keep `-O3` as the named release profile. Close the ask by PUBLISHING the split, not by
flipping the rung.** `RELEASE_PASSES` is untouched.

The three-rung sweep decides it once the rows are read at a materiality floor instead of counted.
Computed from `bench/findings/three-rung-sweep.tsv` (46 rows, columns none / `-O` / `-O3`):

| | rows | extremes |
|---|---|---|
| `-O3` materially better (>5%) | **12** | `lambda-hot` **2.23x**, `dispatch-table` 1.43x, `mandelbrot` 1.28x |
| `-O3` materially worse (>5%) | **4** | `sort-heap` **1.37x**, then 1.06x / 1.06x / 1.05x |
| inside ±5% | 30 | — |

The nominal 23/23 win/loss split that the filing leans on is noise: `-O3` wins materially three
times as often as it loses, its largest win exceeds its largest loss, and three of its four losses
are ~5%. One row, `sort-heap`, carries the entire case against, so it is documented as the named
exception rather than being allowed to set the default.

This satisfies ROADMAP `:353`'s standing instruction — *"Do not answer this ask with a single
recommended flag until the per-program split is either fixed or documented as the answer"* — by
taking the second branch. Remaining work is documentation, not code: add the `-O` column to
`bench/results/summary.md` (still absent, `grep -c 'vl -O |'` → 0, so every `-O3` multiple in
perf-landscape §3/§4 still reads as *versus unoptimised*), and record `sort-heap`'s shape in
`cli-design.md`.

**Direction, recorded because it changes how later perf work is graded:** optimization should
eventually be internalized so it can be applied selectively — keeping wins where they are, avoiding
regressions where they are not. That work is gated on whether it meaningfully improves **overall
self-compile time**; per-function wins do not qualify. See the P9 note below, which is the first
item this criterion decides.

**Consequence for P9, which this ruling was blocking.** The filing parks P9 as un-schedulable
because it is "worth ~5.6% at the default rung and exactly zero at `-O` and above". That framing
assumed the compiler is an optimized artifact. It is not: `build/vl-compiler.wasm` is **1,224,039 B**,
and the same module measures 918,258 B at `-O` / 919,547 B at `-O3` — the shipped seed is
UNOPTIMISED, so the compiler runs at exactly the rung where P9 is worth 5.6%. P9 is therefore the
first concrete instance of the internalization direction above, and 5.6% of self-compile is the
number to judge against the "meaningfully" bar. Schedule it or drop it on that number; do not leave
it parked.

### The binaryen inline budget (C3's second knob) — RULED 2026-08-18: a flag, never a default

**Ruling: expose the inline budget as a build flag; do not put it in `RELEASE_PASSES`.**

`--always-inline-max-function-size=60` melts the view descriptor outright — `axpy-view`
1.736 → 0.636 ns/elem in a kernel module 113 B *smaller* — but costs the 1.16 MB compiler module
**+82% bytes** (955,265 → 1,740,871) and **+127% `wasm-opt` time** (22 s → 50 s) for no self-compile
speedup at all. `--flexible-inline-max-function-size=60` is the shippable half: 1.45x for +28%
compiler size.

Same shape and same answer as **C10** (the names section): a large fixed tax on every module to buy
a win only some modules want, so the consumer passes the flag. Worth keeping next to the flag when
it is documented: the hand-written spelling needs no flag and beats both budgets — hoist
`byteAddrF32(0)` and `.length`, then bare `__load_f32__`/`__store_f32__`, 0.296–0.500 ns/element at
all three rungs — so the flag is a convenience over an existing route, not the only one.

**Filing note.** This had been ruled in conversation before and never written down, which is the
exact failure mode this index exists to catch; it resurfaced as an open blocker on the workboard.
Recorded here and in `DECISIONS.md`.

**RE-OPENED FOR THE OWNER 2026-10-11 (lane PF, diderven DV-1000/DV-1001).** New evidence:
V8 scales its own wasm inlining budget by the module's share of small functions, so after
`-O3` strips VL's small stubs, a helper binaryen leaves alone is often inlined by nobody.
This is why `-O3` measures slower than the default on both DV kernels. Measurements and four
options are in [`docs/internals/perf/v8-inline-budget-2026-10.md`](https://github.com/voces/vl/blob/182434809de3f58d6d28a78001a822c46a06ea2e/docs/internals/perf/v8-inline-budget-2026-10.md). The recommendation is
`--flexible-inline-max-function-size 40` in `RELEASE_PASSES` (+5.7% on the compiler at
`-O3`, +2.9% on diderven's game, DV-1000 at `-O3` 1.5x faster). The flag ruled here has
never been built.

### `N5-variance-defaults-and-surface` (workboard C8) — RULED 2026-08-18: inferred, no surface

**Ruling: the A8/A9 defaults are as the owner already wrote them; the surface is NONE in v1; there
is nothing to migrate.** Parameters Inexact by default and values Exact (A8); `Readable`/`Writable`
applied automatically during parameter inference (A9), with no spelling an author writes — i.e.
`docs/guide/language-todo.md:15-20` is promoted from a TODO note to the decision.

**The filing's framing is STALE and is corrected here.** It says the choice "decides which programs
that type-check TODAY start failing". Measured at HEAD (2026-08-18), that population is empty of
*working* programs — there is no spelling in which a subtype container reaches a supertype parameter
and the program runs:

| shape | at HEAD |
|---|---|
| `Cat[]` → `Animal[]`, writing body | loud reject (#1456's width gate) |
| `Cat[]` → `Animal[]`, read-only body | loud reject — same gate |
| same, un-annotated source | loud reject — same gate |
| `i32[]` → `(i32\|null)[]`, writing body | `vl check` **rc 0**, then invalid wasm |
| `i32[]` → `(i32\|null)[]`, read-only body | `vl check` **rc 0**, then invalid wasm |
| `K[]` → `string[]` | `vl check` rc 0, then invalid wasm |

So the feature splits, and only one half was ever this ruling's business:

* **The Writable half is a free win.** `poke(xs)` pushing `null` into an `i32[]` is check-clean
  invalid wasm today; Writable inference makes it a loud reject. Cells move UP a column, nothing
  that works breaks.
* **The Readable half is not blocked on this ruling at all** — it is blocked on REPRESENTATION.
  `peek(xs)` reading an `i32[]` as `(i32|null)[]` is sound and the checker already agrees ("type-valid
  … but not yet supported by codegen"); the emitter cannot express it, because the two are different
  WasmGC array types with no conversion. Readable inference would accept more programs than the
  emitter can build.

**Why an annotation is wanted later, recorded so the reason survives the deferral:** with inference
alone, variance becomes a property of a function's BODY, so adding a `.push` to a body silently
breaks every caller and the error lands at the call site rather than at the change. That is an
API-stability argument that only bites once there are cross-module consumers, and the annotation is
additive — so it waits rather than being designed now.

Unchanged by this ruling: the 55 residual cells (43 depth, 10 field-nested width) stay check-clean
invalid wasm on purpose. Re-verified at HEAD — a field-nested width case with an annotated source
emits an invalid module while the identical program with an un-annotated literal source **prints
`c`**, so rejecting them would reject working code. That is a representation question, not a
variance one.

### `function g() { return voidCall() }` — RULED 2026-08-18: allowed; `void` becomes a unit type

**Ruling: allow it, as one of four consequences of making `void` a real type in the lattice.** Full
rationale in `DECISIONS.md` (Types & semantics). In brief: keep the `void` spelling, treat it as a
unit type, and therefore (a) `return <void expr>` in a void function lowers to `expr; return`;
(b) function values are covariant in a void return, so `() => i32` is assignable to `() => void`;
(c) a type parameter may instantiate at void and the monomorphizer emits an empty result;
(d) void stays non-storable — no `void[]`, no `void | i32`, no void map value.

**This was NOT purely a design-change request, which is why it is ruled rather than declined.**
Probing it turned up a live check-clean-invalid-wasm cell with no pin and no doc mention:

```vl
function side() { print("hi") }
function call<T>(f: () => T): T { return f() }
call(side)          // vl check: clean
                    // vl run:  Invalid input WebAssembly code at offset 305:
                    //          type mismatch: current function requires result type [i32]
                    //          but callee returns []
```

The `T = i32` control runs fine. So "keep rejecting" was never the free option: it would still
require a check-time rejection at instantiation, which costs the ability to use any generic
combinator with a void callback. Consequence (c) is the fix, and it is the same lowering (a) needs.

Two things the ruling deliberately does NOT do. It does not unify `void` with `null` — `T | null` is
the absence idiom in the errors-as-values design, so a void function returning `null` would make
`if writeFile(p) == null` read as a failure check that is unconditionally true; no such
void≡null decision was ever recorded, so this is a fresh call, not a reversal. And it does not
weaken #1435's `void | i32` join gate: (d) keeps it, and re-justifies it as "unit has no
representation" rather than an ad-hoc refusal.

**Bonus closed by (b): the `done()` wart.** `beforeEach(() => { hits = hits + 1 })` fails today with
`argument 1: expected () => void, got () => i32`, and `std:test` ships a void no-op `done()` purely
as the documented workaround (`vl-test-design.md:166`, filed as a follow-up at `ROADMAP.md:746`).
Void-return covariance retires both, without disturbing the assignment-is-an-expression rule that
produces the `i32`.

- **D14803, an argument only a union of type parameters admits.** RULED (owner) 2026-11-14: it
  binds every candidate parameter to the argument's type (`F(5)` against `F<A, B>(v: A | B)` reads
  as `F<i32, i32>(5)`), not refused as ambiguous. DECISIONS "A parameter a call leaves open is
  `never`…" carries it.

- **D16006(a), the dead arm of a covering test.** RULED (owner) 2026-11-14: the dead arm narrows
  its operand to `never`, a true bottom (uses allowed), and the arm gets a warning; any-use-is-an-
  error was not taken. DECISIONS "A dead arm narrows its operand to `never`…" carries it.


- **D16047, an element type nothing writes.** RULED (owner) 2026-11-14 (a1): a collection whose
  element no write fixes satisfies every `is T[]`; a write through a narrowing pins the element like
  any write (a second element type is refused, as for direct writes). Read-only narrowing (a2) and first-test settling (c) were not
  taken. DECISIONS "A collection whose element nothing writes fits every `is T[]`…" carries it.
  Refined 2026-11-14: a write through a narrowing follows direct-write rules (a second type is
  refused); an `is` that can never match is a **warning** whose branch reads the operand as `never`.
  DECISIONS "An `is` that can never match is a warning…" carries it.

- **D3431, a nested record that drops a field.** RULED (owner) 2026-11-16 (b): D4054 extends to
  depth; an existing record is taken at its own type at any depth, no copy, and a write through the
  annotated name must fit the real layout. (a), keeping depth under D2996 as a refusal, was not taken.
  DECISIONS "Width subtyping reaches nested fields…" carries it.

- **D16342, D16447, an annotated empty list through a parameter or a container.** RULED (owner)
  2026-11-16 (a): the annotation fixes the element type wherever the value goes, so `is` answers by
  type; an unfixed empty list still fits every `is T[]`. (b), emptiness once the value leaves its
  binding, was not taken. Interim: a parameter reached by both a fixed and an open empty list is
  refused until L2 S3. DECISIONS "An annotation fixes an empty list's element type…" carries it.

- **D16494, a radix literal tree under `as% i64`.** DECIDED 2026-11-16 (a), under the owner's
  delegation ("pick something sensible, aiming for consistency"): the tree folds exactly and `as%`
  applies to the exact value. The 32-bit-pattern reading (b) was not taken. The narrower targets
  follow the same rule, chosen under the same delegation: `as% i32`/`u8` wrap the exact value
  (#8553). DECISIONS "A radix literal tree under `as%` is its exact value" carries it.

- **D16801, D16747, slot-store precision and partial split sets.** DECIDED 2026-11-16 under the
  owner's delegation: the slot store stays context-insensitive (a non-generic function's returned
  container is unioned across callers; D16801 pins the one same-output mover), and a partial set
  whose members split at a call is tagged by STORE class 2 rather than re-keyed after settle; #8640's
  refusal covers it until then. DECISIONS "The slot store is context-insensitive…" carries it.

- **D16689, an empty list literal under an explicit type argument.** DECIDED 2026-11-16 (a), under
  the owner's delegation, following D16342: `g<i32>([])` fixes the literal's element at `i32`, so
  `v is f64[]` is false. (b), emptiness because the literal itself carries no annotation, was not
  taken. A literal whose element only another argument's binding settles keeps the emptiness
  answer. DECISIONS "An explicit type argument fixes an empty list literal's element…" carries it.
