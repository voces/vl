# PR 13993 (C153 part 1: one function rewrites an operation's operands), second review

Head read: 3bd1d4aa, against 19292042 (#13987's head, which it sits on). Verdict: OK to merge after #13987, once CI is green. Nothing found.

## What was asked

1. `addSteps` and `stepsIn` change operands in place. Every statement they touch is a record `nodeOf` has just made (each arm builds a new one; the arm that hands `n` back sets `p.missing`, which refuses the build). Every operation they touch (`RMakeRec`, `RMakeList`, `RListPush`, `RCall`, `RMapSet`, `RMapHelperOp`) comes from `irRhsWith` or `partCall`, whose record and operand lists are new. The lists that `irRhsWith` shares with the kept code (`mrLayout`, `mrSrc`, `caWb`, `soHoles`, `lgSlots`) are never written in place anywhere in `compiler/`; the later passes that touch those fields assign a new list to the new record (`ir.vl:1485`, `ir_flat.vl:591`, `ir_rec_value.vl:864, 941`).
2. `runCost` names the six kinds, so loops holding one stay rolled as before. The other callers of `irRhsWith` have their own gates (`ir_inline.vl:genRhsOk` for inlined bodies, `irUnrollFact` for partial unrolls).

## Checks

Both compilers built from their trees, wasm bytes compared (`-O` with wasm-opt left out, so the compiler's own output is what is compared):

- Today's compiler, plain and `-O`: 1,259 programs of tests/cases (every fourth) and all 1,863 that hold a `for` or `while`: bytes the same, or the same refusal.
- New core: the 1,112 programs of tests/cases that it runs, 1,259 more with their refusals, and 900 random programs on maps, sets and records: bytes the same, or the same refusal.

## One note, no change asked

`rhsOf` used to refuse every kind it did not list ("an operation"). It now passes on whatever `irRhsWith` copies, among them kinds that carry numbers of today's tables (`RNulTest.ntAt`, `RCast.ctTarget`, `RAtomEq.aeAt`, `RRecover.rcAt`), untranslated. The core makes none of these today (no file in `compiler/core/` builds one). When chapter 4 starts to make one, the refusal that would have caught a missing translation is gone.

CI at this head: `checks (ratchets)` fails, the lint finding it inherits from #13987 (`ir_inline.vl:179`, `setAmong`).

## Head 823c5444 (on master 04b2c999, with #13987 in it): still OK to merge

The two changes since 3bd1d4aa (`noSlot` in `stepsIn`'s last arm; `rhsOf` sets the call's number and the map shapes in single `if`s) read as the same code. Bytes again, both compilers built from their trees: the core on 2,012 programs (1,892 the same, 120 the same refusal), today's compiler with `-O` on 465 loop programs (all the same). CI is green.
