# A loop in run-once code runs in a re-entered chunk (`loop-chunk`)

[Architecture](../README.md) › [Proposals](README.md) › `loop-chunk`

**Status:** planned.

**Spec:** none new. A chunked loop computes the same values in the same order, with the same
traps; only which wasm function runs each trip changes.

**Invariant.** Every loop of run-once code or of a chunk is a driver (one call of a chunk and a
test of its status), or lies in a chunk whose every trip passes one counter at the loop head,
which returns at `CHUNK_TRIPS`. Every chunk is kept out of line by the optimiser.

**Class.** A loop's speed does not depend on whether the function holding it is entered once. V8
compiles a wasm function first with its baseline compiler and swaps in optimised code only for
later calls: it has no on-stack replacement for wasm, so a frame entered once keeps its baseline
code for its whole loop. Wasmtime compiles each function once and has no such class.

## Prevents by construction

A hot loop in the start function, or in a function only run-once code calls, running at V8's
baseline tier for its whole life (`arith/convert` runs about 3.7 times its optimised time).

## Relation to other pages

- [`ir-closed`](../ir-closed/README.md): the IR emits the module the step rewrites; the step
  reads no IR table.
- The `-O` chain (`docs/internals/optimizer-in-vl.md`): the step is one step of it, over the
  decoded module that the multi-value step already edits (`compiler/wasm_write.vl`).

## Interface

- **Run-once code** (one producer, `compiler/opt_scan.vl:runOnceSet`): the least set holding the
  start function and closed under adding a function with at least one direct call site, not
  exported, not in a table, whose every direct call lies in the set outside any loop.
- **Chunked loops:** every `loop` of a run-once function or of a chunk that no other loop of the
  same function encloses. Each nest level is its own chunk, since a chunk is called from a loop and
  so is not run-once, and the rule is applied to it again.
- **Chunk:** a new function holding the loop. Its parameters are the locals the loop reads; its
  results are a status, the values of every branch that leaves the loop with values, and the
  locals the loop writes that are read anywhere else in the function. Status 0 is "budget spent,
  call again"; status 1 is the loop's fall-through; each branch out of the loop to an enclosing
  label or to the function's `return` is a status of its own, and the driver repeats that branch
  with the returned values. A result whose local type is non-null reference is returned nullable
  and cast at the driver only on the statuses that define it.
- **Budget:** one counter at the loop head, so every trip passes it whichever branch reached the
  head; at `CHUNK_TRIPS` (2^16) the chunk returns status 0 with the carried locals.
- **Kept out of line:** the step stages the chunk set with the module, and the rung's argument
  list (`optRungArgv`) writes `--no-inline` for every chunk. Binaryen inlines a single-caller
  function whatever loops it holds, which would put the loop back.
- **Target:** the step runs for every module except one compiled in memory for the host's own
  wasmtime run (`vl run` with its default engine), which the host reports as an option bit of
  `optPipeStart` (`O_*`); the host reports the run, the seed decides. `vl build`, `vl run` on a
  JavaScript engine and the playground chunk. Coordinator's ruling: a built module's consumers
  are mostly JavaScript hosts, and wasmtime pays the counter's cost without the class, so the
  in-memory wasmtime run, the one build whose engine is known to be wasmtime, does not chunk. No
  opt-out flag until a consumer of a built module on wasmtime asks for one.

## Entry points

The step is planned in `compiler/opt_pipe.vl`'s chain, before `optRungArgv`; its rewriter beside
`compiler/opt_multivalue.vl`, reusing `wasm_write.vl`'s module model and `wasm_read.vl`'s op
decoder.

## How it would be built

1. The step reads the module (`wmRead`), computes `runOnceSet` and the chunked loops, and for each,
   innermost function first: liveness over the function's `local.get`/`local.set`/`local.tee`
   inside and outside the loop, the chunk's type (appended to the type section), its body (the
   loop's bytes with locals renumbered, branches out of the loop rewritten to status returns, the
   counter at the head), and the driver in the loop's place.
2. Chunks are appended after every function, so no existing index moves; the name section's
   rows gain one per chunk.
3. `optRungArgv` reads the staged chunk set for its `--no-inline` marks. `runOnceHotCallees`
   stays for a callee that is not a chunk.

The IR is the later home: once every local the lowering addresses is the IR's own, not the legacy
frame's, a chunk is an IR unit sharing its parent's tables, and this step is deleted.

## How it is checked

On emitted bytes: over the corpus built for a JavaScript engine, every loop of a function in
`runOnceSet` is a driver, and every chunk has the counter test at its loop head and a
`--no-inline` mark. The chunked and unchunked builds of each corpus program print the same
output.

## Status and gaps

- Built only at the `-O` and `-O3` rungs, where the chain runs over the module; a default build
  has no step after emit.
- A long loop in a function the program calls a few times, from a loop, is not covered: its first
  call runs at baseline. Widening the predicate to every loop would cost every engine the counter.

## Open questions

None.
