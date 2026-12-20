# An instance's result, typed per instance

Status: step 1 built (the key result writer `elabKeyResultsSettle` and its `elabRetOf` read),
2026-11-29, COV-CLOS-3. Rows waiting on step 2: [D17902](inventory/archive.md)'s remainder and
[D17907](inventory/archive.md)'s capture and field spellings. [D17886](inventory/archive.md) and
[D17861](inventory/archive.md) are refused by mono on a held value, not by a result (coordinator
ruling).

## The gap, in one program

    function add(a, b) { return a + b }
    function app(g, s) { return g(s, s) }
    function p5(h) {
      const run = (x) => app(h, x)
      let v = run(1.25)
      let u = run(2)
      print(v)
      print(u)
    }
    p5(add)

The elaboration and mono both split `run` per call. Each width gets its own lambda instance and
its own elab key. Only the lambda instance's result is missing. A probe buffered during mono
(the rows of D17907) gives, per call, the instance it takes and `elabRetOf` of that instance's key:

| call | function | mono instance | elab key | `elabRetOf` |
| --- | --- | --- | --- | --- |
| `run(1.25)` | `__lambda_1` | 4 | 2 | none |
| `app(h, x)` in it | `app` | 1 | 6 | `f64` |
| `g(s, s)` in that | `add` | 0 | 5 | `f64` |
| `run(2)` | `__lambda_1` | 5 | 3 | none |
| `app(h, x)` in it | `app` | 6 | 8 | `i32` |
| `g(s, s)` in that | `add` | 7 | 1 | `i32` |

`add`'s keys close from their own arithmetic. `app`'s keys close because `elabRetOf` reads the
instance's returned values and `g(s, s)` is a hole call whose instance closed. The lambda's keys
stay open: the value they return is the call `app(h, x)`, whose type in the lambda's key is that
call node's own type in the frame (the template's open hole `_`), not the result of the key the
call reaches. That one missing read is what this design adds.

## 1. Where an instance's result is decided today

- **The elaboration's per-key result**, `elabRetOf(k)` (emit_elab), in this order:
  1. the template's checked result substituted by the key (`elabSubstClosed`);
  2. else the instance's returned values (`elabRetOfValues`);
  3. else the live type (`elabRetOfLive`).
  A returned value that is a call is typed by that call node in the frame, never by the callee
  key's own `elabRetOf`. It is read by mono (18 uses across emit_elab and emit_mono: the `cad`
  rows' signature, `monoCadNoteInstance`, wide twins) and by the instance-key report.
- **The emitter's per-function result**, by `fnStmts` slot:
  - `fnRecordedRetTy` (fn_ret_shadow; 12 uses), banked into `fRecRetTy` by `recordRetTys` at
    `recordedVoidFns#2` (20 uses, in emit_classify, emit_collect, ir_build and wasmEmit);
  - legacy's `fnRecordedRetTyFn` hook (8 uses);
  - `fnCheckedRetTy` (fn_ret_kinds; 8 uses, including the IR's `resultTy`);
  - `fnRetBuiltTy` (4 uses).
  All read the checker's inferred row or the function's recorded type. A probe shows
  `fnRecordedRetTy` read once for `p5`, for the TEMPLATE's slot (`fe=2`), before mono, at the
  hole `#403`. An instance slot made by mono reads the same template answer.
- **Record literal shapes**, decided before mono (`collectAnonShapes` inside `collectS`). A
  literal whose field type is the hole is left un-interned (D17907).
- **COV-UNION's one-layout build** reads a call's result as the template's `fnRet` substituted
  by the call's rep row (`callKeyedRetTy`, check_bind_adopt), after `fnTagDecide` and before mono.
  It never reads `elabRetOf`.

## 2. Which phase can type it per instance from complete facts

**The elaboration, once `elabRun` has every key, callee keys before caller keys.**

- **Complete facts.** Every key the program reaches exists when `elabRun` finishes. Each key's
  reach (`elabReachedOf(k, d)`) names the key each call in its body takes. Both the lambda's
  per-width keys and `app`'s keys exist before mono starts.
- **The read.** `elabRetOf(k)`'s returned-value step, for a returned value that is a call reaching
  key `ck`, reads `elabRetOf(ck)` instead of the call node's frame type. For the lambda's key 2 that
  is `app`'s key 6, `f64`. For key 3 it is key 8, `i32`.
- **Order.** A tail-call result needs the callee key's result first. Keys are created caller
  before callee (the lambda's 2 and 3 before `app`'s 6 and 8), so the pass runs after `elabRun`,
  as a memoised recursive read: a key's result asks its callees' results first. It is acyclic
  except inside recursion.
- **Recursion.** A key whose result reaches itself, directly or through a cycle of keys, is one
  strongly connected group. The group's result is the join of its non-recursive returned values,
  iterated to a fixpoint (bounded by the group's size, since each step can only widen). A group
  with no non-recursive returned value keeps no result, as today. The checker already does this
  for top-level recursion (the binding-group fixpoint); nested recursion is refused at check
  (D1968), so no new refusal is needed.
- **Why not mono.** Mono holds which instance each call takes (the probe above). But the lambda
  instance's result is only its body's tail call's, and mono's `cad` walk reads `elabRetOf`,
  which is open. With two instances of `p5` (`p5(add, 1.25)`, `p5(addInt, 1)`), mono makes no
  lambda instance at all, so there is nothing to bank on. Banking at mono's split was ruled and
  parked for that reason (D17907).
- **Why not a frame reader after mono.** It was built and parked (D17902, branch
  `cov-clos-d17902`). Its width source re-entered `scopeTyAt` 2 to 4 times per frame fill, and
  the function's result and the literal's shape are fixed before it can act.

## 3. What the instance key gains

A result per key, not a key component. The result is a function of the key's bindings and the
body, so it never distinguishes two keys: no two keys with one binding can have two results.
Adding it changes no key's identity, no instance count and no dedup.

- **VL_INST_KEYS.** The report prints keys by binding. Identity rows should not move, so the
  expected diff is empty. If the report is extended to print results, the new column moves only
  for keys of un-annotated-result declarations whose result today stays open.
- **Estimate.** That is the keys whose `elabRetOf` returns none today. It can be counted by one
  run of the corpus with a counter over keys at the end of `elabRun`. It is not counted yet; the
  build's first step is that count, both before and after, per program.
- **Readers moved to it, each reading one fact.**
  - mono's `cad` signature and wide twins already read `elabRetOf`, so they gain the result
    for free;
  - the emitter's per-slot readers (`fnRecordedRetTy`, `fnCheckedRetTy`) read the slot's
    instance key (`monoInstEk[fe]`, `elabKeyAt`) first, and the template row only for a slot
    with no key;
  - record-literal interning reads a field's type at the literal's key. That is the D17907
    shape face, which needs interning after the result pass, before mono. That interning move
    is its own step.

## 4. How it composes with the other lanes

- **COV-UNION (one-layout build).** It writes caller-side node facts only (the call's
  `repStamp`; `builtAtKeyNote` on the binding and field reads). It never writes the instance key
  or its result, so this design adds no second writer. Its layout is decided before mono's rows
  are minted, so a result typed after mono would be too late for it. A result typed in the
  elaboration, as above, is before mono and before `fnTagDecide`. That lets the build read "the
  result of call `c`'s one key" (`elabRetOf` of `elabCallInstFrom(c, from)`) in place of its
  template substitution. Until it switches, its stamps rely on the substitution equalling the
  instance's result. COV-UNION asks that the result pass assert agreement with any stamp already
  written, a check, not a second writer.
- **I8-PREP (D17906's settle order).**
  - **What it writes.** D17906's fix writes a function's built result type once per `fnStmts`
    row, template and instance rows alike, at `fnRetColsFromRecorded`, inside
    `recordedVoidFns#2`. That runs after `monomorphize`, `collectAnnShapes` and the synth passes,
    and before the first signature-key reader (`collectCloSigs`). The type is `fnRetBuiltTy`.
    After it, `cloRetResultTy` is a pure read.
  - **Why that phase holds.** 29 of 31 "moving" result types never moved; only their ids churned.
    Two are genuinely late:
    `generics/generic-body-list-of-generic-fn-records-written-per-instance.vl` and
    `generics/generic-maker-bound-list-of-generic-fn-records-walked.vl`. Their result changes
    during `emitModule`, an instance's record row decided while a body is emitted. The
    coordinator reads that as D17907's mechanism.
  - **Composition.** Two phases, two facts, one writer each:
    - the elaboration writes each KEY's result (this design), before mono;
    - D17906's settle writer writes each ROW's built result at `recordedVoidFns#2`. For an
      instance row it reads its key's result (`monoInstEk[fe]`) and reads the template row only
      for a row with no key.
    That keeps COV-UNION's read before mono, and keeps the settle writer a pure derivation that
    recomputes nothing. I8-PREP notes that `fnRetColsFromRecorded` walks rows in position order;
    a callee-before-caller order is not needed there, because the order lives in the
    elaboration's pass, which the row writer only reads.
  - **Cycles.** The settle writer has no guard of its own. Recursion and mutual calls are this
    design's open question, answered in §2 by the per-group fixpoint.
  - **The two late programs** join the acceptance set: their result should be settled at
    `recordedVoidFns#2` once the key's result exists, instead of during body emission.

## 5. Acceptance set

Each must run and print the values shown, on the fixpoint of the built tree:

- D17907's witness `return v` (`2.5`), its capture spelling `() => v` (`2.5`) and its field
  spelling `{ f: v }` (`2.5`);
- D17902's witness `[v]` then `xs[0]` (`2.5`), and the inferred map store (`2.5`);
- D17886's two spellings (`3`, `y`) and its forwarded spelling (`5 3 y` with `sink` calling `h`);
- D17861's witness (`3`, `y`);
- the two-lets program (`2.5`, `4`), the two-instance program through an `if` arm (`2.5`, `2`)
  and the `if` arm (`2.5`).
- I8-PREP's two late programs, settled at `recordedVoidFns#2` (no result change during
  `emitModule`).

The bar beside them:
- every pin D17117, D17878, D6761 and T9.1 already keep must still run;
- a ripple with 0 runs → not-runs;
- the instance-key identity diff empty;
- fuel within the per-PR tier.

## Open questions

- Whether one result pass serves both the elaboration's readers and the emitter's per-slot
  readers, or whether the slot readers need the key resolved per frame (`elabKeyAt`), which
  exists.
- Whether a `??` or a widened result (`ekRetWide`) is already a per-key result the pass must
  read first. `elabRetOf` checks `ekRetWide` before anything else, so the pass inherits it.

## 6. Step 1, as built

- **Population.** Over 26,395 programs (the distilled cells and named sets, deduplicated, and
  `tests/cases`), 130 keys of un-annotated declarations in 48 programs have a result that
  `elabRetOf` leaves open. The settle closes all 130.
- **The writer.** `elabKeyResultsSettle` runs once after `elabRun`. A key's result is its own
  `elabRetOf` answer, else the one type its returned values have, each returned call read at the
  result of the key it reaches (callee first, memoised). A returned name bound once by an
  un-annotated `let` or `const` is read at its initializer. Lattice: unvisited, in progress,
  open, closed; a closed result never changes.
- **Recursion.** A call into a key in progress is skipped. Then each result its values closed is
  re-read with every callee at its settled result, and a mismatch is an `emitFail` naming the
  function. No accepted program is known to reach it: the checker refuses a group whose returns
  disagree, and a group agreeing only at the template stays open. Its pin is an agreeing pair
  (`functions/mutually-recursive-hole-fn-pair-results-settle.vl`).
- **The reader.** `elabRetOf` reads the settled result last. Its callers gain it: `elabResultOf`,
  and with it `frsRecordedRetCore` for a keyed row after mono, plus mono's `cad` signature,
  `monoCadNoteInstance` and the wide twins.
- **What moved.** D17907's `return v` spelling runs. The spellings that read the call's type in
  the caller's frame (a capture, a field, a list element, a local `if`) do not: `elabRun` typed
  that call node before the settle. Step 2 is to elaborate keys callee first, in call-graph SCC
  order, so the call node is typed once from the settled result (coordinator ruling).

## 7. Step 2: a call typed at its callee key's result when its caller is re-checked

Status: built 2026-11-29, COV-CLOS-3 (`elabCallDemand`, emit_elab.vl; the hook `elabCallDemandFn`,
check_elab_cap.vl, asked at the end of `checkCallNode`). Built to the coordinator's conditions:
order independence is measured by a debug switch reversing the settle's key order; the outer
recording is asserted equal after each nested walk, with a failing control; the nesting bound is a
stack guard that answers as master does ([D17934](inventory/archive.md)); the in-progress and bound
hits are counted. The walk order is not recorded until the IR's SCC order reads it.

### Why step 1 leaves a call open in its caller's frame

`elabOneAt(k)` re-checks key `k`'s whole body through `monoRecheckBegin`. It then banks every node's
type at once (`elabCapTy` into `elabNodeTys`). Only after that does `elabCallInst(c, k)` key each
call and walk the callee key it reaches (`elabOne`), depth first.

So a callee key is walked after its caller's types are banked. A call whose result the template
leaves open (the hole) is banked open, and so is every type derived from it in that body: `v`,
`[v]`, `{ f: v }`, an `if` arm reading it. Step 1's settle runs after `elabRun`, so it can close the
key's result but none of those node types.

### Is there a call graph over keys before `elabRun`?

No. Keys are discovered while elaborating. A callee key is a function of the call's argument types
in the caller's frame. Those come from the caller's re-check, and they can depend on an earlier
call's result:

    const v = run(1.25)
    const w = app2(h, v)    // app2's key binds its parameter at v's type, run's result

A discovery pre-pass that runs before typing cannot key `app2`. Any pre-pass that could would be a
full elaboration with the banking left out: the elaboration run twice. Its cost is the
elaboration's own fuel. On the L2 self-compile that is 7.79G (`5e elabPrepare`, which also holds the step-1 settle), out of 109.84G (7.1%, so a pre-pass would add about that much), measured
by `scripts/self-compile-time.sh --phases`. A pre-pass that ran first and then re-typed the body
would also be the refused second decision over one node.

### The proposal: demand the callee key inside the caller's re-check

When the re-check of key `k` types a call whose result it leaves open, it asks the elaboration
through a checker hook, in the pattern of `checkerForceFn`, `quietPinFn` and `cwCallRetsFn`:

1. **Key.** The callee key is computed from the arguments already typed (they precede the call).
   This is `elabCallInst`'s rule, read at the re-check's argument types rather than the banked ones.
2. **Walk.** That key is walked if not done (`elabOne`). This nests a re-check inside a re-check.
   `monoRecheckDepth` already counts nesting, and `elabOneAt` already saves and restores
   `T.curRet`, `curFnDeclIx`, the scopes and the checker mark.
3. **Result.** The call is typed at the key's result, by step 1's rule (`elabKeyResultOf`, computed
   on demand and memoised). The re-check then derives `v`, `[v]` and the rest from it, so each node
   is typed once, at its key's single re-check.

**Order.** The demand is a depth-first walk, so callees are typed before their callers (post-order).
A demand that reaches a key still in progress is a recursion. Its call stays open, exactly as today,
and step 1's group pass settles the result. The in-progress hits are the call graph's strongly
connected components.

**One order for the IR too.** The same walk could record each key's DFS index and low link
(Tarjan over `ekReach`, at no extra pass), which yields the bottom-up SCC order the review's IR
item 7 needs. It is not recorded until that consumer exists; it lands with COV-START's IR item 7,
or when they ask (coordinator ruling).

**What it does not change.**
- A call the re-check already closes never reaches the hook, so its key, its type and every
  instance key stay as today.
- The VL_INST_KEYS identity diff moves only for keys whose arguments depend on a newly closed
  result, like `app2` above. Those keys are counted, not assumed.
- Step 1's settle stays the one writer of a key's result; the hook only reads it earlier.

### Risks

- **Re-entrancy.** A nested re-check started mid-body:
  - the re-check's quiet run and diagnostic marks must nest. `quietRunOpen` and `checkMark` are
    stack-shaped;
  - so must `elabCapTy`, the capture buffer of the outer key. It is a single map today, so the
    outer capture must be saved and restored around the nested walk;
  - a key minted mid-re-check appends to `ekDecl` while the outer walk's loops iterate it.
- **Memo coherence.** A result read during the walk must equal the one the settle writes. The
  settle's verify pass compares them, and a mismatch is its emitFail.
- **Cost.** No pass is added and the same keys are walked, some earlier. The expected fuel delta is
  the hook's call overhead only. The build's bar measures it.

### Bar for the build

- D17907's capture and field spellings, D17902's list, map and `if` spellings, twolets and twoinst
  all run.
- 0 runs→not-runs on the ripple.
- VL_INST_KEYS: the identity rows that move are listed, each a key whose argument reads a newly
  closed result.
- rep-fuzz, the mono grid, fuel and plumb cost, late demands and late tags.
