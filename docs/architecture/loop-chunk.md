# A loop in run-once code runs in a re-entered chunk (`loop-chunk`)

[Architecture](README.md) › `loop-chunk`

**Status:** partial. Built at `-O` and `-O3` (`compiler/opt_chunk.vl`); the gaps are below.

**Spec:** none new. A chunked loop computes the same values in the same order, with the same
traps; only which wasm function runs each trip changes.

**Invariant.** Every loop of the input module that lies in run-once code, other than those
"Chunked loops" leaves in place, runs in a chunk that carries a `--no-inline` mark. Every trip of it
passes one counter at the loop head, which returns at `CHUNK_TRIPS`, except in the second copy that a
loop that is not long ("One copy of a long loop") also has: calls past the first `CHUNK_CALLS` run it, and
every inner loop that holds no loop runs in place there.

**Class.** A loop's speed does not depend on whether the function holding it is entered once. V8
compiles a wasm function first with its baseline compiler and swaps in optimised code only for
later calls: it has no on-stack replacement for wasm, so a frame entered once keeps its baseline
code for its whole loop. Wasmtime compiles each function once and has no such class.

## Prevents by construction

A hot loop in the start function, or in a function only run-once code calls, running at V8's
baseline tier for its whole life. A trap's reporting code copied into the hot loop that can reach it.
A function that only run-once code calls, from many places outside any loop, such as the one that fills the
program's texts, copied into each: `wasm-opt`'s time grows faster than the calls and the file grows with them, for code that runs once.

## Relation to other pages

- The IR emits the module the step rewrites; the step
  reads no IR table.
- The `-O` chain (`compiler/opt_pipe.vl`): the step is one step of it, over a decoded module.

## Interface

- **The step:** `compiler/opt_chunk.vl`, which `compiler/opt_pipe.vl:optPipeStart` runs over the module that
  `compiler/wasm_write.vl:wmRead` gives.
- **Run-once code** (one producer, `compiler/opt_scan.vl:runOnceSet`): the least set holding the start function and
  closed under adding a function with at least one direct call site, not exported, not in a
  table, whose every direct call lies in the set outside any loop.
- **Chunked loops:** every loop of the input module that lies in a run-once function, at any
  depth, is one chunk. In a chunk's counted copy a driver stands in place of each input loop the
  loop immediately encloses. Its copy with no counter keeps each such loop that holds no loop in
  place, and a driver stands in place of each other one, calling the counted copy's chunk for the
  same loop with what that chunk carries, so a nest of k loops makes k chunks. The step runs once and does not
  apply to its own output. A loop stays in place, with every loop it holds, when its function
  only reports a trap (`ScanState.bodyReports`: every path reports one before any loop, or the
  report is the function's last op, after which its caller traps, as with `__as_fail__`), when it lies inside a
  `try_table` (a throw out of the chunk would drop the carried writes the handler reads), when its
  function holds a legacy `try`, when a slot type has no default (an exact reference), when it
  would carry more values than V8 allows, or when its block type does not decode.
- **Driver:** in the loop's place, a loop that calls the chunk with the carried locals, stores its
  results, and on status 0 calls again; on any other status it leaves and repeats the exit that
  status names.
- **Chunk parameters and results:** from one backward liveness walk over the function's
  structured body (loop heads to a fixpoint). The results are the status, the loop's own results,
  the values of every exit, and every local the loop writes that is live at its head, after it,
  or at an exit's target. The parameters are the locals the loop reads that are live at its head,
  every result local (so a local written on some paths only comes back unchanged on the others),
  each non-null local the loop reads before a set the validator counts inside it, then the copy
  choice. A dead temporary is never carried, so the optimiser keeps removing its stores and
  melting the records it holds. A loop with block-type parameters takes them as locals.
- **Exits:** every instruction whose target label lies outside the loop (`br`, `br_if`, each
  `br_table` target, `br_on_*`, a `try_table` catch clause), every `return`, and every
  `return_call*`, which becomes a `call` and then a status return. Each distinct exit is a status;
  status 0 is "budget spent", status 1 the loop's fall-through. A `throw` crosses the call
  unchanged: no handler encloses the loop.
- **Non-null references:** every carried local and every result slot of non-null reference type
  travels nullable both ways: the driver holds it in a nullable local, the chunk casts it at each
  read, and the parent casts it after the driver only on the statuses that define it.
- **Two copies:** the chunk of a loop that is not long holds it twice, chosen by its last parameter. The counted copy
  has one counter at the loop head, so every trip passes it whichever branch reached the head; at
  `CHUNK_TRIPS` (2^16) it returns status 0 with the carried locals. The driver counts its calls
  and asks for the counted copy for the first `CHUNK_CALLS` (64); by then V8 has optimised the
  chunk, which takes effect at a call, so the later calls run the copy with no counter at
  optimised speed. That copy runs its innermost loops in place: by then the chunk's optimised code
  covers them, and an engine that compiles each function once, as wasmtime does, pays no call
  and no carried values per entry of an innermost loop. A counter on every trip would cost a tight loop about a third of its
  optimised time. If the optimised code is not ready by the switch, that one call runs at the
  baseline tier, which is the behaviour without the step, never worse.
- **One copy of a long loop:** a second copy costs the loop's whole size, and saves only the counter.
  So a chunk holds the counted copy alone when its loop is long. A loop that is neither in another nor holds
  one is long from `ONE_COPY_BYTES` (160). A loop that holds loops is long when each innermost one has at least
  `HELD_BYTES` (256), since the one copy calls the inner chunk at each entry. The innermost loop of a nest
  runs most and always has two copies; entered at most `CHUNK_CALLS` times per call of the chunk around it,
  it stays in the counted one. The sizes are bytes of the code that holds the loop when it moves, plus
  `CALL_BYTES` (32) per call of a defined function. Such a chunk has no copy parameter, and its driver counts
  no calls. Over all benchmarks, files are 8% smaller for 0.1% more instructions.
- **Kept out of line:** the step answers the chunk set, the chain keeps it once the module
  validates, and `compiler/opt_scan.vl:optRungArgv` marks every chunk in it `--no-inline`; binaryen inlines a single-caller function whatever loops it holds.
  The marks are the chunk set, every function that traps on all paths (`bodyTraps`), whose body would grow the loop
  that calls them, every function that loops or is past a leaf's size and that a chunk reaches through calls of lighter ones,
  other than one of at most `ALWAYS_INLINED_OPS` (26) ops at `-O`, which stands in for the 21 size units that rung
  always inlines (`chunkHeavyCallees`: a chunk that makes few trips
  stays at the baseline tier, and a callee inlined there with it), every run-once function called from more than `MOST_COPIES` places (`runOnceCopied`), and
  `runOnceHotCallees` of the chunked module: there the hot
  callees of run-once code are the outermost chunks and the callees of any loop left in place.
- **`MOST_COPIES` is 32:** past it a call is smaller than a copy even of a small function, unless the copies'
  arguments are constants and they fold to nothing; the mark gives that up, for code that runs once. A higher limit
  would leave out functions whose copies cost both time and size.
- **Place in the chain:** first, before the rung's argument list, so
  no later step renames, twins or inlines a chunk.
- **Unique names:** a mark names a function, and the instances of a generic function share a name. So a
  chunked module gives each later one its index as a suffix, `work@a.vl:1_7`.
- **Types and names:** a chunk's function type reuses an existing singleton function type or is
  appended as its own implicit rec group, so no existing group changes identity. A chunk is
  appended after every function and named from its parent with a suffix holding no `*` or `?`, so
  a trap reads as the parent and binaryen's wildcards cannot match it.
- **Moves:** the step reports each moved byte range, so a source map follows a chunked loop to its
  line. An output that does not validate ends the build as a compiler bug, with the validator's words.
- **Target:** the step runs at `-O` and `-O3` for every module except one known to run on wasmtime: a `vl run`
  there, or `vl build --engine=wasmtime`. `compiler/cli_build.vl:bOptions` says so in one option bit of
  `optPipeStart` (`O_ENGINE_WASMTIME`), part of the chain's cache key. A built module's consumers are mostly
  JavaScript hosts, so without the flag a build chunks.
  `$VL_OPT_NO_CHUNK` is a test instrument, not a consumer opt-out.

## How it is checked

`tests/vl-opt/release_chunk.test.vl`: fixtures for each exit kind, nesting, carried references
and floats, built at both rungs with the step and with `$VL_OPT_NO_CHUNK`; both print the
fixture's log, the chunked module holds a named chunk and its counter, and the control holds
none. It also chunks a loop that a reasoned trap follows, and `release_leaf` keeps a cast's and a
program's own trap reporter as calls. A suite that pins `wasm-opt`'s own choices builds with
`$VL_OPT_NO_CHUNK`. `--engine=wasmtime` leaves every loop whole, and `--engine=node` changes no byte.

## Status and gaps

- Built only at the `-O` and `-O3` rungs, since a default build has no step after emit. The step
  that removes the gap: once every local the lowering addresses is the IR's own, a chunk is an IR
  unit emitted at every rung, and this step is deleted.
- `compiler/cli_build.vl` and `compiler/opt_pipe.vl` each declare the option bits,
  `O_ENGINE_WASMTIME` among them; exporting one table removes the second.
- A loop with an exact-reference slot, more values than V8 allows, or in a function with a
  legacy `try` stays in place with its nest, at baseline.
- On wasmtime, in a module built without `--engine=wasmtime`, a loop that reads a GC array allocated outside
  its chunk pays wasmtime's checks on every element access, which the allocating function's own loop avoids,
  and an innermost loop that reads a non-null local some inner chunk carries pays a cast per read. Both go
  when a chunk is an IR unit (below), which carries a melted record's fields and keeps each local's type.
- A long loop in a function the program calls a few times, from a loop, is not covered: its first
  call runs at baseline. Widening the predicate to every loop would cost every engine the counter.
- Only a chunked module has unique names, so elsewhere a mark can reach another instance of a generic function.
- At `-O`, a looping helper of 22 to 26 ops that `wasm-opt` does not always inline, and that has one call site,
  is copied into its chunk and runs at that chunk's tier.
- `runOnceCopied` counts call sites, not size or nesting. A function that a loop, an export or a table also
  reaches is left to binaryen however often the start calls it, since a mark would keep it out of hot code too.
  Many functions that each stay under `MOST_COPIES` still add up, and multiply when they call each other.
