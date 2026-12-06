# Architecture-level cost census, 2026-12 (lane ARCH-PERF)

What makes the compiler scale badly at the level of representation and layout, measured on the
self-compile (`vl build compiler/entry.vl`, the 2 GiB copying heap of `scripts/self-compile-gc.sh`).
Site-level hotspots are PERF's ([`perf-review-2026-12.md`](perf-review-2026-12.md)); this page
counts what the whole pipeline holds and how the machine runs it. The ranking it feeds is
[`proposals/arch-perf.md`](../architecture/proposals/arch-perf.md).

**Commit.** Every number is master `62e018ac1c`, unless the row says otherwise. The cloud box is a
4-vCPU Xeon at 2.1 GHz (no hardware counters). Hardware counters come from a GitHub-hosted runner
that exposes a PMU: Intel Xeon 6975P-C (Granite Rapids), 4 vCPU, AWS kernel `7.0.0-1018-aws`.
Of 22 runners tried, the 3 that exposed one were all this model; the Azure AMD EPYC and Xeon
8573C runners register none (`perf_event_open` gives ENOENT).

## 0. The six hypotheses, graded

| # | hypothesis | verdict | the measurement |
| --- | --- | --- | --- |
| 1 | the node arena's object-per-node layout is costly | **partly**: real in fuel, small in stalls and bytes | `nodeAt` is 6.5% of fuel; the arena is 1.87M nodes in 2.96M objects, about 125 MB, a ninth of the live set (§4) |
| 2 | identifiers and types travel as strings | **mostly refuted** on this head | `__str_eq__` + `__str_hash__` are 2.5% of fuel; type-text parse and print are under 0.2% (§7). Interning already shipped (`compiler/symbols.vl`, perf-program §9) |
| 3 | node-indexed side tables, not co-located | **confirmed in bytes** | 71 arrays of 500k+ `i32` slots hold 110.2M slots (about 440 MB, 3× the arena); 29.9% of the slots hold a value (§5) |
| 4 | whole-program phases defeat temporal locality | **minor** | IPC 3.35; cycles stalled on an outstanding L2 miss are 9.9%, on an L1d miss 11.7%, the collector's included; that is the most any layout change could buy (§1) |
| 5 | every phase's state lives to the end; retention hits the heap cap first | **confirmed** | the live set only grows (316 → 1,120 MiB walked); at payload entry 43% of it is in globals no later phase reads; a no-compiler-change prototype cuts the peak 24% (§3, §8) |
| 6 | fuel cannot see memory cost | **confirmed, and the cost is mostly the collector** | the collector is about 20% of CPU (10.8 and 11.5 s of about 55 s); CPU per fuel unit rises 37% from a 2G-fuel compile to the self-compile (§2) |

## 1. Stalls: hardware counters

**Instrument.** The scratch host opens counters with `perf_event_open` on the compiling thread
when it instantiates the seed, and reads them at each change of §3's phase register, so each
phase's row includes the collections that ran in it. Each run opens cycles and instructions (the
fixed counters) and one group of four events (A: `CYCLE_ACTIVITY` stalls; B: `MEM_LOAD_RETIRED`
misses and completed dTLB walks; C: top-down slots and retired loads; D: generic L1d and dTLB read
misses). Every reading is scaled by enabled over running time; the VM time-shares even a 6-event
set, but two runs of each set agree within about 1%. Granite Rapids issues 6 slots a cycle.
`CYCLE_ACTIVITY.STALLS_L3_MISS` and the `LONGEST_LAT_CACHE` events read 0 on this VM and are not
used. Runner: Intel Xeon 6975P-C, the probe branch at `62e018ac1c`'s compiler source, plain seed.

Whole self-compile, two runs per set:

| measure | run 1 | run 2 | share |
| --- | ---: | ---: | --- |
| cycles | 134.6G | 134.5G | |
| instructions | 451.5G | 450.9G | IPC 3.35 |
| cycles stalled, any cause (`STALLS_TOTAL`) | 43.8G | 44.0G | 32.6% of cycles |
| cycles stalled with an L1d miss outstanding | 15.68G | 15.71G | 11.7% of cycles |
| cycles stalled with an L2 miss outstanding | 13.24G | 13.41G | 9.9% of cycles |
| top-down slots | 816.7G | 813.6G | |
| backend-bound slots | 241.1G | 238.0G | 29.4% of slots |
| memory-bound slots | 197.6G | 194.7G | 24.1% of slots (L1-hit latency included) |
| loads retired | 112.6G | 112.5G | |
| retired loads that missed L1 / L2 | 485M / 77M | 488M / 78M | 0.43% / 0.07% of loads |
| L1d read misses (generic event) | 756M | 756M | |
| dTLB read misses; completed load walks | 28.3M; 28.7M | 28.6M; 27.8M | walks under 1% of cycles at about 30 cycles each |

Per phase (the phase-register seed; mean of two runs per set):

| phase | cycles (G) | IPC | L1d-miss stall % | L2-miss stall % | memory-bound slots % | L1d read misses per 1k loads |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| front end | 4.1 | 3.88 | 8.3 | 7.4 | 14.8 | 3.98 |
| `checkProgram` | 50.3 | 3.25 | 14.4 | 10.4 | 24.4 | 7.48 |
| `elabPrepare` | 14.8 | 3.18 | 21.6 | 12.8 | 37.9 | 6.38 |
| `runEmitPasses` | 10.6 | 3.48 | 16.7 | 10.8 | 25.3 | 4.24 |
| `emitModule` | 3.9 | 4.19 | 10.5 | 9.1 | 16.1 | 2.80 |
| `buildCodePayload` | 52.2 | 3.27 | 12.1 | 8.9 | 20.8 | 7.20 |

**The stall share of time.** The core retires 3.35 instructions a cycle. Cycles stalled on an
outstanding L1d miss are 11.7% and on an outstanding L2 miss 9.9%, collections included. That
11.7% bounds what a cache-layout change could buy; part of it is the collector's copy loop, which
a smaller live set shortens anyway (§2). The 24% memory-bound slots include load-to-use latency on
L1 hits, which a layout change does not remove. `elabPrepare` is the most memory-bound phase
(37.9% of slots, 21.6% L1d-miss stalls) but holds 11% of the cycles. The two big phases,
`checkProgram` and `buildCodePayload`, sit at 12–14% L1d-miss stalls.

## 2. Scaling: CPU per fuel unit

User CPU seconds over guest fuel, two interleaved rounds on the cloud box, the self-compile's
GC settings for every row (`VL_GC_STATS=1` bypasses the compile cache; the fixed cost of one
`vl build` of a one-line program is 0.03 s):

| input | fuel | user s (round 1, 2) | collections | ns per fuel unit |
| --- | ---: | --- | ---: | ---: |
| `compiler/check_types.vl` | 1.84G | 0.61, 0.56 | 0 | 0.30 |
| `compiler/parser.vl` | 2.62G | 0.72, 0.86 | 0 | 0.29 |
| `compiler/check_pins.vl` | 62.8G | 25.77, 25.35 | 11 | 0.41 |
| `compiler/entry.vl` | 129.2G | 50.91, 53.81 | 21 | 0.41 |

The two large compiles pay 37% more per instruction than the two small ones. The small ones never
collect and touch a heap under 100 MB; the large ones collect a live set of 0.8 to 1.4 GiB.
**The collector, timed directly.** The scratch host times each collection from wasmtime's
"Begin copying collection" trace line to its "After collection" line. Two self-compiles (plain
seed, cloud box): 10,777 ms and 11,509 ms of collection in 51.3 + 4.0 and 52.5 + 3.7 CPU-s, about
20%. Bytes left live by the collections sum to 20,954,084,784 in both runs (22 collections; the
22nd is the host's forced collection at compile end). Per collection, 278 to 311 ms while
`checkProgram` runs (489 to 763 MB live), 593 to 765 ms in `buildCodePayload` (1.24 to 1.52 GB
live), one 1,292 ms outlier. Fitting the time per collection against objects and bytes live gives
about 0.48 s per GB and no measurable per-object term: **collection time tracks live bytes**.

**The same, from the counters** (Granite Rapids runner, quiet, three rounds): at a 4 GiB first heap
the self-compile collects 11 times instead of 21; it retires 422.7G instructions against 451.6G
and spends 127.3–127.6G cycles against 137.1–138.5G (−7.6%), user 37.5 s against 40.2–40.5 s
(one 4 GiB round read 66.8 s user and 50.5 s wall, an outlier the other two do not repeat).
Memory-bound slots fall from 205.4G to 171.1G: the collector is about a sixth of them.

## 3. The live set, phase by phase

**Instrument.** Two scratch tools, neither in the tree (§9):

- a rewrite of the `--names` seed (`wasm-dis`, then a text rewrite, then `wasm-as`) that keeps, per
  wasm global, a bitmask of the phases whose code read it (a `global.get` in a function body),
  sets a phase register at the entry of `checkProgram`, `elabPrepare`, `emitProgram`,
  `runEmitPasses`, `emitModule` and `buildCodePayload`, and exports every reference-typed global.
  **The rewritten seed emits a byte-identical compiler** (`cmp` against the plain seed's output);
- a host build whose epoch callback, on each change of the phase register, forces a collection
  and walks every exported global's object graph through wasmtime's GC API, deduplicated by GC
  reference, so each object is charged to the first global that reaches it. Payload bytes are the
  field and element sizes; the table adds 16 B of header per object. The walk accounts for about
  90% of the collector's own live count; the rest is reachable only from the stack.

Phase order in the self-compile: front end (lex, parse, rename), `checkProgram`, `elabPrepare`,
`emitProgram`, `runEmitPasses`, `emitModule`, `buildCodePayload`.

| at entry of | GC live (MiB) | walked (MiB) | objects | read at or after this phase | read by no later phase |
| --- | ---: | ---: | ---: | ---: | ---: |
| `checkProgram` | 381 | 316 | 6.44M | 287 | 29 (9%) |
| `elabPrepare` | 725 | 630 | 7.14M | 467 | 162 (26%) |
| `emitProgram` | 881 | 781 | 9.13M | 504 | 277 (35%) |
| `runEmitPasses` | 882 | 779 | 9.13M | 505 | 274 (35%) |
| `emitModule` | 1,047 | 943 | 9.24M | 543 | 401 (42%) |
| `buildCodePayload` | 1,084 | 979 | 9.38M | 558 | 421 (43%) |
| end of compile | 1,243 | 1,120 | 9.82M | — | — |

A forced collection once a second, labelled by the guest stack, gives the same shape: 240 MiB
after parse, 367 → 662 MiB across `checkProgram`, 692 → 841 MiB in `elabPrepare`, 851 →
1,001 MiB in the emit passes, a peak of 1,478 MiB inside `buildCodePayload`, 1,223 MiB at the end.
**Nothing a phase builds is released before the compile ends.**

The read masks are per global, not per element, so "read by a later phase" is an upper bound on
what a later phase needs. Phases and the globals they read (10,372 reference globals are read at
least once; bytes are each global's size at the end):

| phase | globals read | their bytes at end (MiB) |
| --- | ---: | ---: |
| front end (driver setup included) | 8,379 | 364 |
| `checkProgram` | 1,133 | 605 |
| `elabPrepare` | 279 | 559 |
| `runEmitPasses` | 824 | 664 |
| `emitModule` | 618 | 487 |
| `buildCodePayload` | 1,337 | 699 |

1,304 globals holding 804 MiB are read in two or more phases. Of the 816 checker-owned globals
(owner: the file whose functions `global.set` it) the self-compile reads, 229 holding 175 MiB are
read again in elaboration or emit; 114 MiB of checker state is never read after `checkProgram`.

The end-of-compile walk by owning file group: no owner, that is a `let` the program never
reassigns (the parser's `P` among them) 403 MiB; emit and IR 332 MiB; checker 289 MiB; front end
37 MiB. By the last phase that reads them: `buildCodePayload` 699 MiB, `checkProgram` 134,
`runEmitPasses` 126, `elabPrepare` 112, front end 27, `emitModule` 20.

## 4. The node arena and the tokens

`P` (the parser's state) is one global holding 248 MiB in 6.36M objects at the end of the compile.
Walked by field:

| field | length (capacity) | objects | payload bytes | per element, with headers |
| --- | --- | ---: | ---: | ---: |
| `nodes` | 1,870,080 (2,097,152) | 2,964,387 | 78.3M | 67 B |
| `toks` | 3,407,614 (4,194,304) | 3,481,583 | 117.8M | 51 B |

A node is one variant struct (the variant tag is its first field); 489,530 arrays and about
605k further structs are its child lists (`callArgs`, `blkStmts`, …) and strings, about 1.6
objects per node. The most frequent variant is 584,300 nodes (31%); the next are 201,484,
144,816, 129,109 and 115,774. That is about 3.6 nodes and 6.5 tokens per source line.

**Both lists live until the compile ends**, and both are read by every phase through `P`.
Dropping `P.toks` at `elabPrepare`'s entry (§8) leaves the emitted compiler byte-identical, so on
this input nothing after the checker reads a token; dropping it at `checkProgram`'s entry changes
the output.

## 5. Side tables

Module-level array and map `let`s in `compiler/*.vl` (a declaration whose type ends `[]`, names a
`Map`, or whose initializer is a list or map literal): **3,241**, of which 134 are nested
(`T[][]` or a map of lists) and 1,159 exported. By type: `i32[]` 2,178, `string[]` 487,
`boolean[]` 142, `i32[][]` 83. By owning group: checker 1,194, emit 772, lint 204, IR 183. The
emit side imports 1,016 distinct checker exports at 2,544 import sites, mostly query functions,
so which checker state emit needs cannot be read statically; §3's masks read it dynamically.

At the end of the self-compile, the arrays of 500k or more `i32` slots:

| | count | slots | bytes (4 per slot) |
| --- | ---: | ---: | ---: |
| `i32` arrays of 500k+ slots | 71 | 110,168,380 | about 440 MB |
| slots holding neither 0 nor −1 | | 32,950,143 (29.9%) | |

Occupancy: 25 tables are 50% full or more, 18 between 10% and 50%, 22 between 1% and 10%, and 6
under 1% (four hold no value but 0 and −1 at all). Their sizes cluster at the arena's: 30 lists
at a 2,097,152-slot backing (the arena's capacity) and 15 at 1,853,463 to 1,865,135 slots. **The
side tables weigh about 3× the node arena they index.** Flat lists (header plus one backing) of
4 MiB or more: 52, holding 385 MiB.

## 6. The type arena

`VL_CHECK_COST=1` on the self-compile: `passes 1`, `arena rows 122323 distinct 30381 solved 11790`.
Four rows per distinct type; in bytes it is a few MiB, too small to rank.

## 7. Fuel by primitive

Fuel-weighted guest profile (`VL_PROFILE_GUEST_FUEL=1`, `scripts/profile-rank.vl`), self time:

| function | % of fuel | what it is |
| --- | ---: | --- |
| `nodeAt` | 6.54 | the arena accessor: bounds check, load, return the variant ref |
| `__grow_0__` | 4.15 | list backing growth |
| `tyAt` | 3.76 | the type arena accessor |
| `__map_*` (entry, resize, get, set, probe) and `__str_hash__` | 7.8 | hash maps |
| `__str_eq__` | 2.10 | string equality |
| `unwrapParen`, `nodeKidsOf`, `nodeChildren` | 3.25 | generic child walks |
| `tyToStr*` and the parser's type parsing | under 0.2 inclusive | type text |

Time against fuel, per phase, two time-weighted profiles against one fuel-weighted profile:
`checkProgram` 36.1–38.7% of time and 36.5% of fuel; `buildCodePayload` 33.2–35.7% against
34.9%; `elabPrepare` 6.7–7.4% against 7.7%; the emit passes 9.3–10.2% against 8.6%. Per function
the ratio of time share to fuel share runs from 0.6 to 1.65, and `nodeAt` reads 0.94. No phase or
accessor is stall-heavy relative to the rest.

## 8. Prototypes

Both are host-side, on the instrumented seed, with no compiler change. Each arm compiles
`compiler/entry.vl` and is checked byte-identical to the plain seed's output.

**Free at phase entry.** At each phase's entry the host replaces, with a fresh empty list, every
mutable top-level list global whose read mask has no bit for this phase or a later one
(`Global::set`; the old list object is untouched, so any other holder still sees it). It empties
1,506 globals at the front end (never read at all in this compile) and 2,264 in total by
`buildCodePayload`.

| arm | collections | peak live after a collection (KiB) | live at compile end (KiB) | output |
| --- | ---: | ---: | ---: | --- |
| keep | 21 | 1,486,779 | 1,212,917 | identical |
| free dead lists | 20 | 1,316,189 (−11.5%) | 1,042,652 | identical |
| drop `P.toks` at `elabPrepare` | 21 | 1,310,453 (−11.9%) | 1,036,639 | identical |
| drop `P.toks` at `checkProgram` | 19 | 1,284,546 | 1,033,115 | **differs** |
| both (dead lists, and `P.toks` at `elabPrepare`) | 23 | 1,129,543 (−24.0%) | 866,342 (−28.6%) | identical |

The peak falls from 70.9% to 53.9% of the 2 GiB the L2 gate allows (it fails past 75%). User CPU
across two interleaved rounds: keep 57.7 and 61.5 s, both 56.6 and 58.1 s, inside this box's
noise. The arm frees less than §3's 421 MiB ceiling because it only empties mutable top-level
lists: maps, records, the immutable `let`s and the lists inside `P` stay.

## 9. Reproducing

The instruments are scratch builds, not in the tree:

- the read-mask rewrite (`wasm-dis -all`, a text rewrite of each `global.get $g` in a function
  body into a block that ORs the phase register into `$__r_g` and reads `$g`, a
  `global.set $__ph` at each phase function's entry, exports of `$g` and `$__r_g`, then
  `wasm-as -all --disable-custom-descriptors -g`);
- a `scripts/vl-host` build with three additions to `arm_seed_store`'s epoch callback: the heap
  walk at each phase-register change, `perf_event_open` counters read at the same points (one
  4-event group per run, so nothing multiplexes), and the two prototype arms.

Landing the heap walk behind an environment flag is part of the gate proposal on the proposal page.
