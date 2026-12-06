# VL compiler review, 2026-11-29: performance, maturity gaps, and how it compares

Read and measured at master `4a31a56d`. It follows the reviews of
[2026-11-14](engineering-review-2026-11.md) and 2026-11-27 (issue #10525) and does not repeat them:
it re-measures, compares VL with other compilers, checks which of their findings still hold, and
adds what they did not cover (the `-O` rungs, the same module on a second engine, GC pauses, how
the cost gates see allocation).

Each claim is **[ran]** (measured here), **[read]** (read in the source or a doc, mostly by four
survey agents, spot-checked), or **[recalled]** (public figures for other compilers, from memory,
order of magnitude only). Nothing in the tree was changed and no gate was run.

Setup: a 4-core Xeon 2.3 GHz cloud box, 15 GB; native `vl` built from this commit (wasmtime
49.0.5); the `seed-latest` seed (5,887,344 bytes), which is not a fixpoint seed of this commit;
binaryen 130; rustc 1.97 `-O -C target-cpu=native`; Node 22. Timings are the minimum of three
runs, whole process. Treat every ratio as ±15%.

---

## 1. Verdict

**Is the compiler performant?** Not yet, on either axis, and the two have different causes.

- **Compile speed is in the slow class.** A self-compile is 48 s for 478k lines, about 10k lines
  per second on one core, with 4.0 GB allocated and a 1.3 GiB live set. `vl check` on the compiler
  is 30 s. There is no incremental path. That is the speed of whole-program-inference compilers
  (Crystal), not of the compilers VL's users will compare it with (Go, Zig, TypeScript's checker).
- **Generated code is level with V8 running JavaScript and 2–30× behind Rust**, with the losses
  concentrated in arrays and strings. `-O` and `-O3` shrink modules but do not make them faster:
  across 13 benchmarks neither rung beat the plain build by more than noise except on two, and
  each was 20–40% slower on two others.
- **The gap is not mainly the engine.** The project's standing explanation is that Cranelift is
  the first-order term. Running VL's own `-O` modules in V8 does not close the array and string
  gaps: V8 runs VL's matmul module 2.2× slower than it runs the hand-written JavaScript.
- **For games, the binding constraint on the native host is the collector**, not codegen: a frame
  loop that allocates saw a 186 ms worst frame with a 3M-object live set.

**Is it lacking what mature compilers have?** Yes: a whole-program mid-end (the IR optimizes one
function at a time, in claim order), CSE and LICM, a general inliner, real dead-function removal,
incremental checking, debug info a debugger can use, and a second engine in CI. §4 has the table.

**What is ahead of mature compilers:** the verification culture. A byte fixpoint per PR, a kill
matrix, never-baselineable soundness classes, deterministic fuel cost gates, and a definitional
interpreter as a differential oracle are more than most production compilers run. A 145-byte hello
world and a 17 ms compile-and-run are excellent.

**The review loop works.** The 14 November review asked for an IR; I8 landed twelve days later.
The 27 November review asked for a call graph, def-use, effects, DCE, an inliner and bounds-check
elimination; `ir_callgraph`, `ir_defuse`, `ir_effect`, `ir_dce`, `ir_inline` and `ir_bce` exist
two days later. This review therefore aims at what to build on those, and in what order.

---

## 2. Measurements **[ran]**

### 2.1 The compiler compiling itself

| reading | value |
|---|--:|
| `vl build compiler/entry.vl` wall (with `VL_FUEL=1`) | 48.4 s |
| guest fuel | 104.4 G |
| guest bytes allocated | 4.03 GB |
| collections; peak live after one | 24; 1.30 GiB |
| lines; lines per second | 477,825; about 9,900 |
| output (unoptimized) | 7,145,247 bytes |
| `vl check compiler/entry.vl` | 29.6 s (0 errors, 978 warnings) |
| `vl check std` (19 files) | 0.21 s |
| hello world: module, build, compile-and-run | 145 bytes, 17 ms, 23 ms |
| first run on a machine (JIT of the seed) | 9.4 s wall, 21 CPU-s |

Three things follow.

1. **Check alone is 61% of a build's wall time**, and it is the edit-loop number. The 27 November
   profile put `checkProgram` at 42% of fuel; the wall share is higher.
2. **The fuel gates cannot see the collector.** Fuel counts guest instructions. The collector is
   host work. A self-compile makes 24 stop-the-world copying collections of a live set that ends at
   1.3 GiB, so it copies on the order of 15 GiB. At memory-copy speeds that is several seconds to
   over ten of the 48, none of it visible to `self-compile-time.sh`. A change that halves
   allocation and adds 1% fuel fails the gate; one that doubles allocation at equal fuel passes.
   **[inferred from the counts; the split was not measured.]**
3. **The first-run cost is 9 s** before a new user sees `42`. The release binary's cache hides it
   after that, but it is the first impression.

### 2.2 How that compares **[recalled]**

Single-thread front-to-back throughput, order of magnitude:

| compiler | lines/s | incremental | note |
|---|--:|---|---|
| Zig (self-hosted backend), D (dmd), Go | 100k–1M | yes (Go: package cache) | designed for speed |
| OCaml, TypeScript's checker (native port) | 50k–500k | separate compilation / project refs | HM or bidirectional, memoized |
| TypeScript (`tsc` in JS) | 20k–50k | `--incremental`, LSP reuse | structural, like VL |
| rustc (debug) | 5k–30k | query-based | heavy mid-end |
| Crystal | 3k–10k | none | global inference; the closest analogue |
| **VL** | **~10k** | **none** | wasm guest, one thread, tracing GC |

VL sits where Crystal sits and for the same reason: an un-annotated function is checked per call
site and the whole program is one unit. Crystal's history is the cautionary tale: compile time and
the lack of incremental builds became its most-cited adoption problem, and it could not be fixed
without changing the language. VL's frozen exports ruling (2026-11-15) is what keeps that door
open; L2 (one inferred interface per function) is what walks through it.

Two structural ceilings come from self-hosting on WasmGC, and neither is a defect to fix in
`compiler/*.vl`: the guest is single-threaded (no shared GC heap across wasm threads), and it runs
on whatever collector the engine has (wasmtime's is non-generational).

### 2.3 Generated code

Milliseconds, minimum of three. `V8←VL` is VL's own `-O` module run in Node 22 through a 12-line
loader; `Node` is the benchmark's hand-written JavaScript.

| benchmark | VL | `-O` | `-O3` | Rust | Node | V8←VL | VL/Rust | VL/Node |
|---|--:|--:|--:|--:|--:|--:|--:|--:|
| recursion/fib | 1117 | 1111 | 1138 | 713 | 1967 | 1555 | 1.6 | 0.57 |
| collections/struct-alloc | 688 | 771 | 728 | 936 | 496 | 450 | 0.73 | 1.4 |
| algorithms/binarytrees | 6597 | 7006 | 7170 | 5385 | 6035 | 4345 | 1.2 | 1.1 |
| collections/map-string | 1437 | 2035 | 2004 | 823 | 1676 | 728 | 1.7 | 0.86 |
| algorithms/nbody | 3723 | 3656 | 3630 | 1573 | 3254 | 2536 | 2.4 | 1.1 |
| arrays/struct-aos | 1050 | 1277 | 1292 | 298 | 1593 | 1539 | 3.5 | 0.66 |
| algorithms/lambda-hot | 313 | 232 | 229 | 80 | 292 | 350 | 3.9 | 1.1 |
| algorithms/map-filter-reduce | 859 | 827 | 820 | 212 | 1581 | 709 | 4.1 | 0.54 |
| arrays/matmul | 1898 | 1926 | 1928 | 205 | 775 | 1692 | 9.3 | 2.4 |
| arrays/fill-sum | 1252 | 1249 | 1206 | 120 | 696 | 896 | 10 | 1.8 |
| strings/substr-search | 647 | 644 | 635 | 53 | 174 | 620 | 12 | 3.7 |
| strings/str-eq | 1104 | 1179 | 1171 | 50 | 494 | 720 | 22 | 2.2 |
| strings/concat-build | 180 | 107 | 112 | 6 | 76 | 130 | 30 | 2.4 |

Geometric mean over this subset (chosen to include the known losses, so it overstates the whole
suite): 4.4× Rust, 1.3× Node.

Readings:

- **`-O` and `-O3` are size rungs, not speed rungs.** They win on `concat-build` and `lambda-hot`,
  lose on `map-string` (1.42×) and `struct-aos` (1.22×), and tie everywhere else. They do shrink
  modules (`binarytrees` 9,646 → 1,370 bytes at `-O3`). A user who reaches for `-O3` to make a
  game faster gets nothing, and on a hash-map-heavy program gets a slowdown.
- **The engine explains the allocation-heavy rows and not the array or string rows.** V8 runs VL's
  module faster than wasmtime on `map-string` (2.8×), `binarytrees` and `nbody`: that is V8's
  generational collector and inliner. But on `matmul`, `fill-sum`, `substr-search` and `str-eq`,
  V8 running VL's module is still 1.3–3.6× slower than V8 running plain JavaScript. A statically
  typed, monomorphized, ahead-of-time language losing to a JIT of a dynamic one on a dense `f64`
  loop on the same engine is a code-shape problem. `bench/README.md` already says so: "VL losing
  to JS is a defect".
- **Why, for arrays [read, `bench/arrays/matmul/opt.vl`, ARCHITECTURE]:** a list is a struct
  holding a backing array and a length. Each `xs[i]` reloads both fields, runs an explicit compare,
  then the engine bounds-checks the `array.get` again. Fields are declared mutable, so no engine
  may hoist the loads. `ir_bce` removes the explicit check only under `-O` and only for
  `while i < xs.length` stepping by one; `c[i * n + j]` gets nothing.
- **The string helper is already tuned.** `__str_eq__` has a `ref.eq` fast path, a length test and
  an 8-byte stride **[ran, disassembled]**. The remaining 22× is in the code around it and needs a
  profile, not another helper rewrite.
- **Where VL is strong:** calls, recursion and allocation of small records. It beats Rust's
  default allocator on `struct-alloc` and Node on `fib` by 1.8×.

`bench/results/summary.md` is still the 2026-08-03 sweep. Nothing gates generated-code speed.

### 2.4 The collector and a frame loop

A probe: 200,000 records, each replaced by a fresh one per frame (the idiomatic immutable-update
style), 600 frames, timed per frame with `nowMillis`.

| live set | collector | mean frame | worst frame | frames over 16 ms |
|---|---|--:|--:|--:|
| 200k records | `auto` (copying) | 3.1 ms | 19 ms | 1 of 600 |
| 200k + 3M static records | `auto` (copying) | 13.4 ms | 186 ms | 59 of 600 |
| 200k records | `refcount` | 51 ms | 563 ms | 600 of 600 |

The copying collector is stop-the-world and non-generational, so a pause is proportional to
everything alive, including a static world the frame never touches. Reference counting, which the
docs name as the soft-real-time option, was 17× slower on this probe and missed every frame.
`memory-gc-design.md` has no pause measurements; this is the first.

This is a property of the native host only. A module shipped to a browser gets V8's or
SpiderMonkey's generational, mostly-concurrent collector. But `vl run` is where a game is
developed, tested and run headless, and where a dedicated server would run.

---

## 3. What the compiler is now **[read]**

- **Front end:** lexer, a recovering parser into one node arena, and a checker that is a
  whole-program solve-and-recheck loop. Types are not hash-consed (seven equality notions), holes
  are named by strings, and an un-annotated function is re-checked per call site.
- **Mono:** one pass in the emit table, still by AST cloning, one instance per type-spelling key
  with no sharing of identical bodies.
- **IR:** typed, structured control, ANF operands, mutable locals, not SSA. Built, cleaned, verified
  and lowered **one function at a time** inside `claimFn` (`ir_build.vl:1285`). About 128 `Rhs`
  kinds, 97 of them still carrying an AST index whose plan lowering re-reads.
- **Optimizations on by default:** a leaf inliner (single-tree leaves claimed before their caller;
  the callee is still emitted), DCE of pure lets, set→tee peepholes, 4× range-loop unrolling,
  callback specialization, lambda lifting, tagged function sets called directly, `return_call`.
- **Under `-O`:** `ir_bce`; three passes that re-decode emitted bytes (record inlining, list
  flattening, multi-value); then binaryen.
- **Absent:** CSE/GVN, LICM, strength reduction, IR-level escape analysis, a non-leaf inliner,
  removal (as opposed to stubbing) of dead functions, auto-vectorization, PGO.
- **Size:** 477,825 lines, of which the checker is 175k and the emitter plus IR 230k. About 4,900
  module-level `let`s.

The hand-off from "the IR exists" to "the IR optimizes" is blocked by one structural fact: there is
never a moment when the whole program is IR. A function is lowered to bytes before the next is
built, so an inliner can only copy callees that happened to be claimed first, an effect summary
cannot be propagated bottom-up, and a dead function cannot be dropped because indices are already
assigned.

---

## 4. Against mature compilers

| Component | rustc / Go / V8 / OCaml / Zig | VL today | Matters for VL because |
|---|---|---|---|
| Whole-program or per-crate mid-end over one IR | yes | per function, in claim order | inlining, effects, DFE and mono sharing all need it |
| SSA or equivalent value numbering | yes (Go SSA, MIR, Sea of Nodes, Flambda) | mutable locals, snapshot def-use | CSE of `i * n + j`, repeated field loads, BCE beyond one loop shape |
| General inliner with a size budget | yes | leaves only | small accessors and vector math are the game inner loop |
| LICM, CSE, strength reduction | yes | none | array headers and index math reloaded per iteration |
| Escape analysis / scalar replacement | Go, V8, Flambda | `-O` only, over bytes | `vec2` temporaries become garbage, then pauses (§2.4) |
| Unboxed sums and small ints | Rust niches, OCaml immediates, V8 Smis | `i32 \| null` is a heap box; no `i31ref` | every lookup-style return allocates |
| Immutable fields declared immutable | yes | every field mutable | engines cannot hoist or CSE loads |
| Dead-function removal | yes | body stubbed, function kept | unused std pulls host imports into a module |
| Identical-code folding | linkers, binaryen | none | mono duplicates per spelling |
| Incremental or separate compilation | all | none (S5 deleted 2026-11-28) | 30 s check; the LSP re-checks the program per edit |
| Parallel front end | Go, rustc, Zig | impossible in one wasm guest | — (a ceiling; see §2.2) |
| Debug info for a debugger | DWARF, source maps | `vl-src` line table, `addr2line`, no stepping or locals | game logic is debugged, not just tested |
| User-facing profiler | all | fuel profiler exists, for the compiler only | the instrument is built; it is not a command |
| Multi-engine conformance | n/a (wasm peers: yes) | wasmtime, plus V8 via Deno; no SpiderMonkey, JSC or browser | the shipping target is a browser |
| Benchmark regression gate | Go perf dashboard, rustc-perf, V8 | none; last sweep 2026-08-03 | nothing stops codegen speed from drifting |
| Independent oracle | n/a | a subset interpreter; the arithmetic leg is report-only | a self-consistent miscompiling seed has passed the fixpoint once |
| Stable diagnostics with codes, notes, fix-its | rustc, tsc | ~14 coded of ~530 sites | inference errors at a distance need provenance |

Peers on the same target: AssemblyScript and Kotlin/Wasm run binaryen as a real optimizer by
default and get speed from it because their IR hands it shapes it understands; Dart2wasm and
MoonBit do their own whole-program tree shaking and inlining first. VL does neither by default.
MoonBit is the direct competitor (WasmGC, games and edge as stated targets, sub-second builds,
nominal ADTs, traits, a package manager), and compile speed is its headline claim.

---

## 5. Recommendations

Ordered by what they unblock. Sizes: **S** hours to a day, **M** days to two weeks, **L** longer.
Items already asked for by the earlier reviews are marked (R14) or (R27) and listed only where
this review changes their priority or adds a measurement.

### 5.1 Measure what is not measured — do these first, they are small

1. **Re-run the benchmark sweep and gate it. (S, R14, R27)** Add an `-O` column and a `V8←VL`
   column; the second separates compiler from engine for free. Then ratchet per-benchmark **guest
   fuel** in CI the way `plumb-shape-cost.vl` does: it is deterministic, costs seconds, and is the
   first gate that sees generated-code quality.
2. **Gate allocation, not only fuel. (S)** `[alloc] guest` is already printed. Add it to
   `self-compile-baseline.json` and `self-compile-time.sh` with its own threshold, and record
   collector wall time once (run a self-compile with a heap large enough to collect rarely and
   compare) so the fuel gate's blind spot has a number.
3. **Count full check passes per build. (S)** Neither earlier review nor this one has it. It
   decides whether the checker's cost is the re-check loop or the single pass.
4. **A frame-time probe in `bench/`. (S)** The §2.4 program, reporting worst frame and frames over
   budget, on `auto` and in V8. It turns "is VL fit for games" into a number that can move.
5. **Say what `-O` is. (S)** Until a rung wins on speed, document `-O` and `-O3` as size rungs in
   `vl help build` and `cli-design.md`, and name `map-string` and `struct-aos` as regressions.

### 5.2 Make the IR a whole-program mid-end — the one structural change

6. **Build every function's IR before lowering any. (M–L)** Split `claimFn` into build-all, then
   optimize, then lower-all. Function indices are assigned after optimization. This is the
   precondition for items 7–11, and it costs memory (hold the IR for the program), so measure it
   on the self-compile first. It also lets the verifier run on the optimized IR rather than only
   on the builder's output.
7. **Then, in this order, each on by default and each graded on the fuel ratchet from item 1:**
   - **Real dead-function elimination (M).** Reachability from exports and start over
     `ir_callgraph`; unreached functions are never lowered. Closes the print-import ask from
     emoji-sheep-tag and shrinks every module.
   - **Bottom-up inlining over SCC order with a size budget (M).** Replaces "claimed earlier".
   - **Effect summaries propagated bottom-up (M).** `ir_effect` classifies one right-hand side; a
     call is opaque. With summaries, a call to a pure helper stops killing BCE facts and header
     hoists (`ir_bce` ends its facts at "any call").
   - **Local value numbering over pure right-hand sides (M).** No SSA needed for a first cut:
     number within a block and across structured dominators, invalidated by writes per the effect
     class. Gives CSE of index math and makes two `c[i * n + j]` one check, which `ir_bce`'s own
     header names as its next step.
   - **List header hoisting plus LICM for pure, non-trapping nodes (M).** Load the backing array
     and length once per loop when no statement in the loop can grow the list.
8. **Identical-body folding at lowering (S–M).** Hash each lowered body; emit one function for
   equal hashes. This removes mono's duplicate instances without touching mono's keys, and is
   safe by construction (byte-equal bodies with equal signatures).
9. **Emit never-written fields as immutable (S–M).** The world is closed, so "never written after
   construction" is a whole-program fact the checker's write analysis already has. It costs
   nothing at run time and lets both engines hoist loads.
10. **Scalar replacement on the IR (L, R27).** Port the escape decision off the byte-decoding
    passes and run it by default. For games this is the pause problem as much as the speed
    problem: a non-escaping `{x, y}` that never reaches the heap is garbage the collector never
    copies.
11. **Unboxed nullable scalars and `i31ref` (M, R14, R27).** `i32 | null` as a multi-value pair or
    a sentinel-free niche. The compiler itself avoids `i32 | null` about 7,000 times because of
    this cost; fixing it removes the reason for the sentinel lint.

Retire `opt_inline_scan.vl`, `opt_multivalue.vl` and `opt_escape.vl` (9k lines) as each of their
jobs moves onto the IR. Keep binaryen as an optional size pass.

### 5.3 Compile speed

12. **The checker's data structures, in the order R27 gave (M each):** integer hole ids, then
    hash-consed types with an `assignable` memo, then an expected type in `checkNode`. Grade each
    on fuel **and** allocation.
13. **Replace re-check-everything with a worklist (L).** After a solver changes an annotation,
    re-check the functions that read it, not the program. This needs dependency edges the checker
    does not record today; item 3 says how much it would save.
14. **Finish L2, then check incrementally by module (L).** With exports frozen and one interface
    per function, a module's checked interface can be cached and an edit re-checks one module and
    the importers whose view of it changed. This is the only route to an LSP that answers in
    under 100 ms on a 30-module program, and the only route out of Crystal's corner. The deleted
    S5 work tried to cache emitted artifacts; cache **checked interfaces** first, since check is
    61% of the wall and 100% of what the editor needs.
15. **Cut allocation in the compiler (M).** 4 GB allocated for a 7 MB output. The arena-and-column
    style the architecture mandates is the right one; the profile should show which passes build
    transient records, strings and lists instead. Mono's AST cloning is the first suspect.

### 5.4 For games specifically

16. **Decide the native collector story (M, then L).** Options, cheapest first: (a) size the
    nursery so a frame's garbage is collected without touching the old generation, which needs a
    generational collector wasmtime does not have, so in practice (b) make `vl run` able to
    execute on V8 (the Deno-deprecation doc's J1 already plans a V8 executor) for games, keeping
    wasmtime for the compiler and tests; or (c) make it cheap to keep the world out of the GC heap
    (item 17). State the choice in `memory-gc-design.md` with the §2.4 numbers.
17. **Value types that are not second-class (L).** `flat` records exist only over `Buf` (linear
    memory). Games want `Vec3` in a list, in a record field and as a return value with no
    allocation. Fixed arrays `T[N]` are designed and on hold; inline record fields exist only
    under `-O`. Promote both to the default path once item 10 lands; they share its machinery.
18. **`std:vec` / `std:mat` and a deterministic PRNG and clock (M).** A game language with
    first-class numeric determinism (a real differentiator, keep it) and SIMD intrinsics has no
    vector type, no random and no time module. Route through `std-api-reviewer`.
19. **Externs that pass more than scalars (M).** A string, list or record cannot cross to the
    host, so every WebGL, WebGPU, audio and input binding is hand-built over `Buf`. At minimum:
    strings and `Buf` views as first-class extern arguments, and generated JS glue.
20. **`vl profile` (S–M).** Expose the existing guest fuel profiler for user programs, with the
    `vl-src` table for source lines. The instrument is already built.
21. **Source-level debugging (M).** Emit a standard source map (and later DWARF) so browser
    devtools can step VL source. Today a trap maps to a line; nothing maps a breakpoint or a local.
22. **A second and third engine in CI (S–M).** Run the corpus oracle's wasm on SpiderMonkey and
    JavaScriptCore shells, and one headless-browser smoke of the playground. The shipping target
    for a game is a browser and CI has never run one.

### 5.5 Language and process

23. **Hole parameters need an inlay hint (S–M).** The LSP hints `let` and return types but not an
    un-annotated parameter, because it has no single type. Show the inferred interface once L2
    has one; until then, show the instance set. In a language that hides types, the editor is the
    type annotation.
24. **Reconsider nominal variants (ruling).** L4 was refused ("unions stay structural"). The cost
    is concrete: `{code: 1, msg: "x"}` satisfies `is IoError`, `JsonError` grew a field to stop
    colliding with `Base64Error`, and the compiler's own AST uses field-name prefixes to keep
    variants apart. A tagged variant also maps directly onto WasmGC subtypes and `br_on_cast`,
    which is cheaper than the current boxed union. This can coexist with structural unions.
25. **The semantics is being written as rulings.** The decision log has about 310 sections, most of
    the last 100 of the form "an un-annotated X delivered to Y is built at Z". That is an
    inference algorithm specified by its cases. L2 is the chance to replace the cases with one
    rule and delete rulings; grade L2's steps by rulings retired, not only by tables retired.
26. **Make the arithmetic fuzz leg gate, and act on the kill matrix (S).** 22 of 51 mutants
    survived every gate row at the last reading; each surviving revert is a fix with no test.
27. **Chain the seed (S, R14).** Record each published seed's hash in git so the lineage from
    `seed-v0` is replayable. The checksum beside a mutable release proves only the download.

### 5.6 Suggested order for the fleet

- **Now, in parallel, all small:** items 1–5, 8, 9, 22, 26, 27.
- **Next, one lane, serialized through the IR:** item 6, then 7 in its listed order.
- **Alongside, the checker lane:** 12, then 3's answer decides 13, then 14 with L2.
- **After item 7 lands:** 10, 11, 17, and retiring `opt_*.vl`.
- **Rulings to ask for:** 16 (which collector story), 24 (nominal variants).

A holdout or a clause-2 refusal that item 6 or L2 would close by construction is better parked
than fixed one cell at a time; the inventory's rate (about 60 rows a day) is the cost of the
cell-at-a-time path.

---

## 6. Limits

- The seed is `seed-latest`, not a fixpoint seed of `4a31a56d`; the fuel figure is a reading.
- Benchmarks are 13 of 46, chosen to include known losses; timings include process start (about
  5 ms for `vl`, about 40 ms for Node), which flatters nothing over 500 ms.
- `V8←VL` used Node's default tiering and a minimal import shim; it was checked for equal output
  on `fib` only.
- The collector's share of self-compile wall time is inferred from collection counts, not timed.
- Other compilers' throughput figures are recalled, not measured here.
- The string gap was not profiled past the equality helper.
- Counts marked [read] come from survey passes over a 478k-line tree and were spot-checked, not
  audited.

## 7. Reproducing

```sh
scripts/fetch-seed.sh && cargo build --release --manifest-path scripts/vl-host/Cargo.toml
export PATH="$PWD/scripts/vl-host/target/release:$PATH"
export VL_WASM_OPT="$(scripts/fetch-binaryen.sh)/wasm-opt"
time VL_FUEL=1 VL_GC_STATS=1 vl build compiler/entry.vl -o /tmp/self.wasm
time vl check compiler/entry.vl
d=bench/arrays/matmul
vl build $d/main.vl -o m.wasm; vl build $d/main.vl -O -o mO.wasm; vl build $d/main.vl -O3 -o mO3.wasm
rustc -O -C target-cpu=native -o m.rs.bin $d/main.rs
time vl run m.wasm; time vl run mO.wasm; time vl run mO3.wasm; time ./m.rs.bin; time node $d/main.js
```

The V8 loader instantiates the module with every import stubbed (`__print_*__` to `console.log`)
and calls `_start`. The frame probe is the 30-line program described in §2.4, run with
`VL_GC=auto` and `VL_GC=refcount`.
