# Effect summaries for the IR passes (item 7c): design

Status: **measured and parked** (coordinator ruling, 2026-12-01: "7c-BCE is parked"; item 7 moves to LVN). Rulings (a)–(c) below were granted; §7's census showed no target. Lane COV-START, 2026-12-01. Compiler
review 2026-11-29 §5, item 7: "effect summaries propagated bottom-up ... a call to a pure helper
stops killing BCE facts". Item 7b's outcome is
[`refactor-notes/2026-11-30-item7b-inlining-parked.md`](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/refactor-notes/2026-11-30-item7b-inlining-parked.md).

## 1. The summary already exists; 7c consumes it

The per-function effect summary of `function-effects-design.md` §C1 is built (D2135) and pinned by
`tests/vl_effects_summary_test.ts`. It lives in the checker (`check_effect_rows.vl`, `esRowFor` /
`esDeclRow` / `esVisit` in `check_program.vl`). Its properties:
- one row per instance: a declaration plus the type bindings a call pinned it at (§C4);
- Tarjan SCCs over the instance call graph, memoised per key, computed on demand;
- per row: the first write (by place: `p.a`, a module `let`), the first module `let` read,
  allocation, host calls, calls of unknown effect, and a step cost (`ES_UNBOUNDED` for a loop,
  recursion, a host call or a function value);
- every fact carries its "via" callee.

Today only the getter check, hover and the dump ask for rows. The design doc's short answer is
"build **one** analysis ... the optimizer [reads] this one analysis. Two analyses would disagree"
(its §I1, the getter/concurrency half, is still OPEN). **This design adds a reader, not an
analysis.** The IR passes ask the checker's row for a call's callee.

That moves the "where": the rows exist before emission starts, because the check is finished, so
a pass inside `irPrebuildFn` can ask them while building. **No transform-after-build driver and
no prebuild order are needed** for this consumer. That is the difference from the sketch in the
ruling request ("after all prebuilds, in the W1 driver"), which assumed an IR-side fixpoint.

## 2. What each consumer asks, and what it unlocks

| consumer | today at a call | asks of the callee's row | unlocks (witness) |
|---|---|---|---|
| `ir_bce` (`mayResize`, `allWriteOnly`) | every fact ends | writes none, no unknown call | `afterCall` and `cachedCall` below lose their bounds check |
| `ir_unroll` (`cheapRhs`, `!e.rxCall`) | a body with a call is not unrolled | writes none, no unknown call, no host call | a range loop calling a pure helper unrolls 4× like its inline twin |
| `ir_lower` (`lwEffLets`) | a call's temp is an effect let, kept in order | writes none, no unknown or host call, and it cannot trap | not in v1: rows carry no trap fact (§C1 `T` is unbuilt) |
| `ir_dce` | a call is never deletable | as `ir_lower`, plus a bounded cost | not in v1, for the same reason. Also, `const _u = a * a` is not deleted today either (`fx/dce1.vl`: the multiply stays), so the gap is wider than calls |
| `ir_rec_sroa` | a record passed to a call escapes | per-parameter escape | not in v1: rows carry no escape fact |

The BCE witness, run on master `bab7c697b`, plain build, explicit checks counted in the
disassembly:

    function sq(x: i32): i32 { return x * x }
    function afterCall(xs: i32[]): i32 {        // keeps 1 check: the read follows the call
      let s = 0
      let i = 0
      while i < xs.length { s = s + sq(i) + xs[i]; i = i + 1 }
      return s
    }
    function cachedCall(xs: i32[]): i32 {       // keeps 1 check: the call ends the cached bound
      let s = 0
      let i = 0
      const n = xs.length
      while i < n { s = s + sq(xs[i]); i = i + 1 }
      return s
    }

Their twins with `i * i` in place of `sq(i)` (`afterOp`, `cachedOp`) keep none. A read before the
call (`s = s + sq(xs[i])` under `while i < xs.length`) keeps none today either, because the loop
test re-establishes the fact each pass.

BCE's rule with a row: a direct call (`RCall`) keeps every fact when its callee's row writes
nothing and calls nothing unknown. A callee cannot write the caller's locals, except through a
capture write-back, which the IR lists on the call (`caWb`). BCE does not read it today, because
any call ends every fact, so the reader must end the facts of each `caWb` variable as a write. A write into a
fresh literal is not a write (§C2), and no fact can name that list. A host call such as `print`
resizes no list, so BCE does not need "no host call". `RCallRef` and `RCallHost` stay as today.

## 3. The open problem: from an IR callee slot to a checker row

The IR names a callee by `fnStmts` slot. A slot holding a declaration the checker saw maps to
`esDeclRow(decl)`. A slot the compiler minted maps only through its instance key:
- mono clones (`id$1`);
- lambda clones;
- `$eqc` cores;
- void twins.

A clone of a generic needs the row at its bindings (`esRowFor(decl, names, tys)`), which is
exactly where rows differ (the dump's `same<T = i32>` against `same<T = string>`). v1 maps a
slot to a row only when the mapping is exact:
- a declared non-generic function;
- a mono clone whose elaboration key gives the template's bindings.

Everything else asks nothing and keeps today's behaviour. The unpinned row of a generic
(`same: writes: unknown`) is unknown, so a wrong mapping fails safe. It never claims a clean row.

Value-flow callees (the dispatch arms of item 7b's finding) are direct `RCall`s in the IR, to the
member's slot, so they map like any other call. A function that calls through a value is
`unknown` in its own row, which is right for its callers. If step 0 shows that share is large,
the fix belongs in the one analysis: resolve the value's members from the checker's function-set
facts. An IR-side fixpoint would be a second analysis.

## 4. Cost bound

Rows are computed on demand, once per key: one typed-AST walk per instance reached, plus Tarjan.
The design doc's D1090 warning applies: the reader asks `esRowFor`, never a walk per query. The
bound, to be measured in step 0 and gated in the PR:
- self-compile L2 fuel at or under +1% (the per-PR tier);
- peak live at or under +0.5%;
- a `tests/vl-scaling/scaling_shape.test.vl` pair (deep call chain against wide fan), which §C4 asks of
  the PR that makes rows run on every program. Today they run only where a getter, hover or the
  dump asks.

## 5. Plan

0. **Measure before code** (a scratch-instrumented compiler that never enters a seed). For every
   call that ends BCE facts, over the corpus, bench and the self-compile, classify the callee as:
   - row clean (writes none, no unknown);
   - row writes;
   - row unknown;
   - no exact mapping (§3).

   Report:
   - the count of checks that rule removes;
   - the fuel cost of computing rows for every called instance.

   The coordinator rules on PR 1 with these numbers.
1. **PR 1, the BCE reader.** Add `irCallWritesNothing(slot)` as the one seam (in `ir_effect.vl`,
   beside `irRhsEffect`) and make `mayResize` and `allWriteOnly` ask it. Pins:
   - `afterCall` and `cachedCall` lose their check;
   - a callee that writes a parameter's list (`xs.push`) keeps it;
   - so does a callee that writes a module `let` list;
   - so does a call through a value.

   A kill-matrix mutant answers "writes nothing" for every call; the `xs.push` pin kills it.
   Graded on checks removed, bench fuel, the sweep (0 runs→not-runs), L2 fuel and peak live.
2. **PR 2, unroll**, the same seam, if step 0's loops show calls blocking unrolls.
3. **Out of scope, named:**
   - a trap fact, `T` (`ir_lower` and `ir_dce` need it; §I16 of the effects design);
   - per-parameter escape (`ir_rec_sroa`);
   - resolving function values inside the one analysis (§3).

## 6. Rulings asked

- (a) 7c reads the checker's D2135 rows; it builds no IR-side summary. This is the effects
  design's "one analysis", applied to the optimizer.
- (b) The consumer runs inside the prebuild. No transform-after-build driver is needed for it.
- (c) Step 0 before PR 1, and the v1 scope of §5.

## 7. Step 0 census (2026-12-01)

Rulings (a), (b) and (c) were granted, coordinator, 2026-12-01. Step 0 was measured on master
`bab7c697b` with two scratch compilers that never entered a seed. Both use §3's mapping (a
declared non-generic function whose `fnDeclIx` entry is its own node maps to `esDeclRow`).
- One only classifies the callee of each call that ends BCE facts (`mayResize`).
- The other also applies §2's rule: a clean row with no capture write-back keeps the facts.

Validated on the witness: `afterCall` and `cachedCall` lose their checks (11 proven → 13), and
the output is identical.

| population | clean | writes | unknown | unmapped | indirect or host |
|---|--:|--:|--:|--:|--:|
| self-compile (`compiler/entry.vl`) | 5,224 | 4,143 | 2,831 | 0 | 13 |
| every `tests/cases` and `bench` program (10,398) | 227 | 155 | 0 | 66 | 369 |
| of those, the 50 `bench/*/*/main.vl` | 25 | 10 | 0 | 4 | 27 |

What the rule removes:
- **bench: 0 checks in the 50 main programs.** The only bench hits are `bench/meta.vl` and
  `bench/report.vl`, the harness scripts, with one check each.
- corpus: 23 checks in 17 programs.
- self-compile: 3,742 proven → 4,435 (+693). The compiler built with the rule is 0.22% smaller
  (7,194,769 bytes against 7,210,539), and compiling `compiler/entry.vl` with it costs **0.03%**
  less guest fuel (118.134G against 118.170G), with byte-identical output.
- cost: computing a row for every BCE-ending callee, census bookkeeping included, is +0.99% L2
  fuel (118.17G → 119.34G).

The reader works and fails safe, but BCE across calls has almost no target. In the bench loops,
the fact-ending calls are host or indirect calls, or the read comes before the call.

**Parked** (coordinator ruling, 2026-12-01). The reader prototype is on branch
`cov-start-7c-bce-proto`: `bceClass` in `compiler/ir_bce.vl` with the census counters, not for
merge. The slot→row seam (§3) can be reused when a consumer with a measured target turns up.
