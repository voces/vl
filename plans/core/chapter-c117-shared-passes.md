# C117, step 0: loop copies, inlining and record passing from the IR alone (2026-12-24)

Read on #13953's branch at 925af619. Loop part tried as a throwaway; nothing committed.

## Short answer

| Part | From the IR alone? | Verdict |
|---|---|---|
| 1. Loop copier | Yes, tried | Build it. The part that runs four turns per test gave the same bytes on 1,872 of 1,873 builds, and the last was smaller |
| 2. Inliner across units | Yes | Build it, as a second door call. One new thing goes in a module's record: whose body was copied |
| 3a. Records as fields (`-O`) | Yes, with a plan step before any code is written | Build it, after 1 and 2 |
| 3b. Flat lists (`-O`) | Yes, but it decides the shape of a type the producer writes | Leave until chapter 3 has lists; then judge by its own numbers |

## 1. The loop copier

**What it asks today, and what answers instead**

| Asked of the syntax tree | By | From the IR |
|---|---|---|
| The body, built again for each copy | `unrolledMain`, `loopUnrolled` | The rolled body's nodes, copied with new temps and labels |
| "Is this name the loop's variable?" (`ibRangeImm*`, `rangeImmAt`) | the name reader | The operand is the variable |
| Which breaks leave the copy (`unrollExitSync`) | `break`, `continue` | The branch's label isn't defined in the copy |
| Is there a `continue` (`blockHasContinueFor`) | both | Already a block in the rolled body |
| The closing step to leave out (`whileVarDecl`, the last statement) | `whileStmt` | The last three nodes, which `irUnrollFact` checks |
| The trip count (`constRangeParts`) | `forRangeUnrollPlan` | The assignment before the loop, the test and the step, when all are immediates |
| The size (`unrollCost`) | `forRangeUnrollPlan`, `forInConstList` | A count of IR nodes, with a new limit to choose |
| Is it in a getter (`inGetterReach`) | `forRangeUnrollPlan` | **Not in the IR.** See the risk below |
| Who writes a constant list | `cwBindingOnlyReadInCalls` | **Not in the IR.** The producer says "these are the values" |

`copyPrologue` asks nothing of the tree but a place, so it moves as it is.

**The trial** (`tools/c117/`, 75 benchmarks and 37 small programs plain and `-O`, plus 1,649 tests with loops, plain)

- Four turns per test: 1,872 builds identical, one 20 bytes smaller. All ran right.
- Written out in full, with today's decision kept: 1,818 identical, 6 smaller and no slower, 49 refused by the trial. The refusals are about a dozen operations it can't copy yet (string joins 11, pushes 7, list walks 4, list literals 4 and so on) and 2 name re-reads (`irReadVar`) that still pointed at the dropped rolled body.
- Three traps, each found by a test: a sum `v + k` must be made before the values of later operands, or the stack order breaks; a check and its access share one sum; what an `if` or block yields needs a new variable in each copy, whatever its kind.

**Shape.** A new file `compiler/ir_copy.vl` (about 300 lines): `rhsWith` (a right side with other operands), `copyRun`, `copySpans`. Then `compiler/ir_loops.vl` or `ir_unroll.vl` takes the writers. The builder calls it when it closes a loop, and `irUnitPasses` for units calls it on each loop, innermost first. An operation `rhsWith` doesn't know leaves the loop rolled, and a test lists those operations.

**Lines.** Goes: `loopUnrolled`, most of `unrolledMain`, `unrollExitSync`, the four `ibRangeImm*` stacks and their reads, `whileVarDecl`, `unrollCost` if the IR count replaces it. About 250 to 300. So near zero, not clearly negative; I will stop and say so if it goes above +50.

**Risks.** (a) The full-size limit counts syntax nodes today. An IR count will move some loops across the limit, so bytes change there; I'd pick the limit that keeps every benchmark no slower. (b) A getter's constant loop is always written out today, whatever it holds. The checker counts its steps itself, so I believe a rolled loop there is only slower, but I have not proved it. If a rule needs it, the builder passes "always".

## 2. The inliner

| Asked today | In | For a unit |
|---|---|---|
| `f.irAt < 0`, `irHelper` refuse it | `irInlineCalls`, `leafRoot`, `genCost` | Ask `irUnit` first |
| The callee, by its place in `fnStmts` | `ilLeaf`, `stmtCall` | A unit's `caCallee` is its wasm function index: a second table by that index |
| Built once (`irFnBuiltOnce`) | same | Always true: a unit is one instance |
| Same module (`ufcsModOfNode`, `bodyUnfolds`) | `oneModule`, `copiesUnfold` | The producer names each unit's module |
| A field's name (`nodeAt(gfAt)`) and its row | `genRhsOk`, `genFieldsOk` | `gfIx` and the rep's own layout (`ir_rep_store`) |
| Which function a copied node lowers under (`irInl*`) | `genAt`, `copyEnd` | Nothing: a unit's lowering asks no function. These must stay unset, because `irInlOwn >= 0` also turns string views off |

- **Door:** `unitOffer(f, index, module)`, called for a finished unit before the units that call it. The order matters: today a callee built after its caller is called, not copied. The core walks callees at the call, so it can offer them first.
- **Between modules:** today only small exported bodies are copied across, so an edit elsewhere can't change a module's code unseen. For the core, a copy across modules is a question ("what is `m.f`'s body?") that goes in the asking module's log, with the callee's IR as the answer. **CORE-2 has to leave room for that kind of question.** Until it does, the door copies inside one module only.
- **At `-O`** the inliner is off, as today (binaryen does it).

## 3. Records as fields and flat lists

**What the passes ask that isn't in a unit's IR**

| Asked | For | Who can say it |
|---|---|---|
| Every caller and every write in the program | both | All units' IR, which the modules' records hold once the walk is done |
| Exported, or used as a value (`fnSigIdxOfFn`) | records | The producer, per unit |
| Does a type extend another, or carry a tag (`recHasKin`, `sSuperAt`) | both | The producer, with `unitTypeSet` |
| Field slots by name (`sFieldIndex`) | both | The rep's layout and `gfIx` |
| Writes through a union (`sharedFieldStorePlan`) | both | Not needed: units have no such operation |
| Module variables (`gPromoOk`, `initBitOf`) | records in globals | Leave out for units |

**What a unit records.** These are all local to its body: which parameters are read only by field, and which are handed on to which parameter of which function; whether its result is made there, and from which calls; the record types it writes, compares by identity or hands to the host; its direct calls. For flat lists, per record type: read whole, filled, lanes read and lanes stored.

**What an edit redoes.** The answers are "this parameter or result goes as fields" and "lists of this type are flat". A cheap round over the summaries gives them again. Only units that define or call a function whose answer changed, or that touch lists of a type whose answer changed, are lowered again. So it stays per module, but only because all code is written after the walk (rule 34).

**Is it worth it at `-O`?** An `-O` build then runs binaryen over the whole program anyway, so reusing single units there saves little. My proposal: at `-O`, run the plan over all units' IR each time and keep no answers. The summaries above are there if `-O` edits ever need to be fast.

**What it changes for the producer.** Today the producer writes each function's type and each heap type. A plan changes both: a record parameter becomes several, and a flat list's array holds numbers. So the door needs `unitsPlan(all units)` before the first `unitCode`, and the producer asks it for final signatures. For flat lists it must ask before `unitTypeSet`, and the grow and copy helpers follow from that. That is why 3a comes first and 3b waits.

**Cost of leaving them out**, at `-O`, on programs that rest on them (C115): records passed 1.7 / 1.8 times as long and returned 2.6 / 3.0; lists of records 1.5 / 1.8 (wasmtime / V8).

## Functions I need

- **PR 1:** in `ir_build.vl`: `forRangeStmt`, `copyPrologue`, `copyStart`, `unrolledMain`, `boundIsLength`, `boundListOf`, `letRhsIn`, `forInConst`, `loopUnrolled`, `unrollExitSync`, `rangeImmAt`, `whileStmt`, `whileVarDecl`, the `ibRangeImm*` branch of the name reader and of `break`/`continue`, and `forInStmtAt`'s one constant-list test. In `wasmEmit.vl`: `forRangeUnrollPlan`, `unrollCost`, `inGetterReach`. All of `ir_unroll.vl`, `ir_loop_copy.vl`, `const_walk.vl`, `ir_passes.vl`. In `ir_inline.vl`: `immFold`, `immCmpFold` (read only).
- **PR 2:** `ir_inline.vl`, `ir_unit.vl`.
- **PR 3a:** `ir_rec_value.vl`, `ir_rec_writes.vl`, `ir_rec_sig.vl`, `ir_unit.vl`.

## Not proved

- No unit has gone through any of this. The trial ran on today's builder.
- The loop tests ran plain only; the benchmarks ran plain and `-O`.
- Not in this chapter, though the core loses them too (C115): reading a list's or string's start and length once before a loop (`loopOpen` needs a node) and comparing with a string literal (`strEqLitOf`).
