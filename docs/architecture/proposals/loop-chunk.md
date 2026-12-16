# A loop in run-once code runs in a re-entered chunk (`loop-chunk`)

[Architecture](../README.md) › [Proposals](README.md) › `loop-chunk`

**Status:** planned.

**Spec:** none new. A chunked loop computes the same values in the same order, with the same
traps; only which wasm function runs each trip changes.

**Invariant.** No loop runs in a wasm function the program enters at most once. Every loop of
run-once code is moved, whole, into a chunk function that runs at most `CHUNK_TRIPS` back-edges
per call and returns, and the run-once code calls it from a driver loop until it reports the
loop left.

**Class.** A loop's speed does not depend on whether the function holding it is entered once. V8
compiles a wasm function first with its baseline compiler and swaps in the optimised code only
for later calls: it has no on-stack replacement for wasm, so a frame entered once keeps its
baseline code for the whole loop. Wasmtime compiles each function once, so it has no such class.

## Prevents by construction

A hot loop in `main`, in the start body, or in a function only they call, running at V8's
baseline tier for its whole life: `arith/convert` runs 4665 ms at V8's default against 1260 ms
with TurboFan forced, and JS runs 640 ms.

## Relation to other pages

- [`ir-closed`](../ir-closed/README.md): the chunking is one IR-to-IR pass, the last of Optimise,
  so a chunk is verified and lowered like any unit. Unrolling, block copies and inlining have
  already shaped the loop it moves.
- The -O rung's `compiler/opt_scan.vl:runOnceSet` is today's producer of "run-once" over the wasm
  module; it marks a hot callee of a run-once loop as not inlinable
  (`runOnceHotCallees`), which is the same class for a loop that makes calls. This page owns the
  fact; see Open questions for which set is the producer.

## Interface

- **Run-once code** (the one predicate): the start body, and every function that is not
  address-taken and whose every direct call site lies in run-once code outside any loop. This is
  `runOnceSet`'s definition, read at the IR's call graph.
- **Chunked loops:** every outermost `SLoop` of a run-once unit, and, recursively, every
  outermost `SLoop` of a chunk body (each nest level is its own chunk, so an inner loop entered
  once per outer trip is re-entered too).
- **Chunk unit:** parameters are the variables the loop reads that are defined before it; its
  results are a status, the value of a `return` taken inside the loop, and the variables the loop
  assigns that are read after it, handed back in the same way a lifted function hands back its
  assigned captures (`IrFn.irRetExtra`). Status 0 means "budget spent, call again", 1 "the loop
  was left", 2 "a `return` was taken". A `break` or `continue` that targets a label outside the
  loop is a status of its own per target.
- **Budget:** one counter at the loop's back-edge; at `CHUNK_TRIPS` (2^16) the chunk writes the
  carried variables and returns status 0. A loop with no back-edge left runs to its exit as
  before.

## How it would be built

1. The run-once set over IR units, from the call sites the builder already records and the
   function-storage decision's address-taken set.
2. The pass `compiler/ir_loop_chunk.vl:irChunkLoops`, last in Optimise: for each chunked loop,
   liveness over the unit's structured body (read-before / assigned-and-read-after), a new
   `IrFn` holding the loop with the budget counter, and the driver loop in its place.
3. The chunk's function slot and type are reserved before the code payload is framed (open
   question 2).

Measured on hand-written modules of `arith/convert` (node 22, V8 default / TurboFan forced /
wasmtime, minimum of runs):

| shape | V8 default | V8 TurboFan | wasmtime |
|---|---|---|---|
| today | 4665 ms | 1260 ms | 0.93 s |
| loop body outlined, one call per trip | 1450 ms | 1325 ms | 1.12 s |
| chunk of 2^16 trips, carried state as results | 1334 ms | 1347 ms | 0.98 s |

The body-per-call shape costs wasmtime 20%, since Cranelift does not inline the call; the chunk
shape costs about 5% on both engines, the counter's test at the back-edge.

## Open questions

1. **Producer.** `runOnceSet` reads the wasm module at -O only; the pass needs the set before
   lowering, at every rung. Proposed: the IR's set is the producer and the rung reads it (as
   function indices staged with the module) instead of re-deriving it; until then the rung's
   copy is a named co-producer.
2. **Slot reservation.** A chunk is a unit the builder did not plan. Either the function and type
   sections are framed after the bodies (as the synthetic globals' section is), or a pre-scan of
   run-once units' loops reserves one slot per loop.
3. **Nesting.** Chunking every nest level re-enters an inner loop, at one call per outer trip; a
   2-D loop with a short inner loop pays that call on wasmtime. Alternative: chunk only the
   outermost loop and let its counter count every back-edge, which needs resuming mid-inner-loop.
