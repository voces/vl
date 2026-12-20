# Architecture-level cost census, 2026-12 (lane ARCH-PERF)

What makes the compiler scale badly at the level of representation and layout, measured on the
self-compile (`vl build compiler/entry.vl`, the 2 GiB copying heap of `scripts/self-compile-gc.sh`).
Site-level hotspots are PERF's ([`perf-review-2026-12.md`](perf-review-2026-12.md)); this page
counts what the whole pipeline holds and how the machine runs it, and ranks the structural
options (§10). The first option's mechanism page is
[`proposals/phase-life.md`](../architecture/proposals/phase-life.md).

**Commit.** Every number is master `62e018ac1c`, unless the row says otherwise. The cloud box is a
4-vCPU Xeon at 2.1 GHz (no hardware counters). Hardware counters come from a GitHub-hosted runner
that exposes a PMU: Intel Xeon 6975P-C (Granite Rapids), 4 vCPU, AWS kernel `7.0.0-1018-aws`.
Of 22 runners tried, the 3 that exposed one were all this model; the Azure AMD EPYC and Xeon
8573C runners register none (`perf_event_open` gives ENOENT).

## 0. The six hypotheses, graded

| # | hypothesis | verdict | the measurement |
| --- | --- | --- | --- |
| 1 | the node arena's object-per-node layout is costly | **partly**: real in fuel, small in stalls and bytes | `nodeAt` is 6.5% of fuel; the arena is 1.87M nodes in 2.96M objects, about 125 MB, a ninth of the live set (§4) |
| 2 | identifiers and types travel as strings | **small, CPU only** | `__str_eq__` + `__str_hash__` are 2.5% of fuel; 7.1% of `__str_eq__` calls are equal by content under distinct refs; interning every live string would save about 4 MB of a 1.24 GiB live set; type-text parse and print are under 0.2% (§7) |
| 3 | node-indexed side tables, not co-located | **confirmed in bytes** | 71 arrays of 500k+ `i32` slots hold 110.2M slots (about 440 MB, 3× the arena); 29.9% of the slots hold a value (§5) |
| 4 | whole-program phases defeat temporal locality | **minor** | IPC 3.35; cycles stalled on an outstanding L2 miss are 9.9%, on an L1d miss 11.7%, the collector's included; that is the most any layout change could buy (§1) |
| 5 | every phase's state lives to the end; retention hits the heap cap first | **confirmed** | the live set only grows (316 → 1,120 MiB walked); at payload entry 43% of it is in globals no later phase reads; a no-compiler-change prototype cuts the peak 11.5% by releasing dead lists, 24.0% with the token list too (§3, §8) |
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

**What copying only the still-read state would save.** Weighting each collection's live bytes by
the share of the walked heap no later phase reads at its phase's entry (collections assigned to
phases in order from the timeline above; the 22nd, the host's forced collection, left out):

| phase | collections | bytes copied | not read later | bytes that need not be copied |
| --- | ---: | ---: | ---: | ---: |
| `checkProgram` | 12 | 7.70 GB | 9% | 0.69 GB |
| `elabPrepare` | 3 | 2.61 GB | 26% | 0.68 GB |
| emit passes and `emitModule` | 2 | 2.36 GB | 35% | 0.83 GB |
| `buildCodePayload` | 5 | 7.05 GB | 43% | 3.03 GB |
| total | 22 | 19.71 GB | | 5.23 GB (27%) |

It is an upper bound: a mask is per global, so a global read once later keeps all its bytes.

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
under 1% (two hold no value but 0 and −1 at all).

| occupancy (slots neither 0 nor −1) | tables | dense size | those slots |
| --- | ---: | ---: | ---: |
| under 1% | 6 | 47 MiB | 0.1 MiB |
| 1–10% | 22 | 170 MiB | 6.8 MiB |
| 10–50% | 18 | 81 MiB | 25.2 MiB |
| 50% or more | 25 | 122 MiB | 93.7 MiB |

**The 28 tables under 10%, as sparse tables.** A table is sparse against one default, and many
of these mix 0 and −1: a typical one holds 1.83M slots of −1, 37k values and 231k zeros, of which
227k are the backing's capacity past the list's length. Counting, per table, every slot that
differs from its majority default, with the capacity slack taken out: **3,064,676 entries**. At
16 B an entry (an `i32` key and value at a 50% load factor) that is about 47 MiB against 217 MiB
dense; at `buildCodePayload`'s entry these tables hold 193 MiB (13% of the peak). Weighted by the
collections that copy them (their size at each phase entry times that phase's collections), they
are about 1.47 GB of the bytes copied: about 0.7 s at §2's 0.48 s per GB.

Reads (a counter per table, instrumented seed, byte-identical output): 177,069,321 reads of the 28
tables in one self-compile, very unevenly: one table under 1% full is read 72,799,594 times and
another 24,679,188 times, while eight are read under 250k times each. A keyed read is a probe of
some 20 to 30 instructions where a dense read is a bounds check and a load, so a table read tens
of millions of times stays dense (or becomes a bitset plus a keyed table) and the rarely read ones
are the cheap cut. Two groups of four tables (`global` 11115–11118 and 12171–12174) have identical
occupancy: facts written together, which one table of rows would hold. Their sizes cluster at the arena's: 30 lists
at a 2,097,152-slot backing (the arena's capacity) and 15 at 1,853,463 to 1,865,135 slots. **The
side tables weigh about 3× the node arena they index.** Flat lists (header plus one backing) of
4 MiB or more: 52, holding 385 MiB.

**Static lifetime against shallow size.** Joining `phase-life` (the `compileSrc` entry) with
`table-sizes` (shallow container bytes at the payload entry, 3,291 tables, 387 MiB): tables whose
last reader is the checker are 251 tables and 5.6 MiB (largest `sbEscaped` 1.5, `ftHandedLast` 0.7,
`ftTopStmts` 0.6); tables dead after `emitModule` are 363 tables and 13 MiB (`mfrLitState` 2.3,
`annUnionAtoms` 1.3). The ~114 MiB the checker's tables hold by §3's heap walk is retained bytes,
what their elements own, which neither figure reaches; naming it needs a heap walk per table root.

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

**Interning, measured.** A wrapper around `__str_eq__` in an instrumented seed (byte-identical
output) classifies every call of one self-compile. An operand is a *source slice* when its bytes
array is over 4 KiB (a lexeme sliced from a file) and *own* otherwise (a literal or built text):

| outcome | calls | share | bytes compared |
| --- | ---: | ---: | ---: |
| same ref (`ref.eq` fast path) | 17,195,736 | 27.8% | 0 |
| different length | 31,011,780 | 50.2% | 0 |
| equal content, distinct refs: slice–slice / slice–own / own–own | 46,288 / 2,879,447 / 1,471,603 | 7.1% | 34,816,382 |
| unequal, same length: slice–slice / slice–own / own–own | 4,946,618 / 1,876,765 / 2,344,192 | 14.8% | at most 47,269,738 |
| total | 61,771,429 | | |

Stage (i), canonical refs (the lexer interns each identifier and type-name lexeme into a table
seeded with the literal pool), turns at most the 4.40M equal-content calls into `ref.eq` hits;
the own–own ones count only where both sides are literals or lexemes, not built text. Stage (ii),
`i32` symbol ids in node fields and side tables, removes every compare between two symbols,
unequal ones included, and the hash for symbol-keyed maps. `__str_eq__` is 2.10% of fuel and
`__str_hash__` 0.42%, so 2.5% is stage (ii)'s ceiling and stage (i)'s is the byte loop of 7.1% of
the calls.

Memory: at the end of the compile, 368,935 string headers are reachable from globals: 84,198 of
them source slices, 269,252 distinct contents, 28.2 MB of content against 26.9 MB distinct. The
most repeated are type texts (`"i32[]"` 12,794 times, `"f.push"` 7,528, `"i32"` 3,539). Tokens
hold no string objects. Interning every live string would save about 100k headers and 1.25 MB
of bytes, about 4 MB of a 1.24 GiB live set: **interning is a CPU option, not a memory one.** An
intern table that a long-lived instance keeps (the LSP's, if it reuses one across edits) grows
with every distinct name seen, bounded by the workspace; it needs the same per-compile reset
point as every other table ([`phase-life`](../architecture/proposals/phase-life.md)).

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

| arm | collections | peak live after a collection (KiB) | live at compile end (KiB) | bytes copied | collector ms (two runs) | output |
| --- | ---: | ---: | ---: | ---: | --- | --- |
| keep | 21 | 1,486,779 | 1,212,917 | 19.71 GB | 10,876; 11,037 | identical |
| free dead lists | 20 | 1,316,189 (−11.5%) | 1,042,652 | — | — | identical |
| drop `P.toks` at `elabPrepare` | 21 | 1,310,453 (−11.9%) | 1,036,639 | — | — | identical |
| drop `P.toks` at `checkProgram` | 19 | 1,284,546 | 1,033,115 | — | — | **differs** |
| both (dead lists, and `P.toks` at `elabPrepare`) | 23 | 1,129,543 (−24.0%) | 866,342 (−28.6%) | 16.99 GB (−13.8%) | 10,196; 10,058 (−8%) | identical |

The bytes-copied and collector columns come from the timed host (§2), on the instrumented seed,
two interleaved rounds; "—" is not measured. **Expected against measured CPU.** At §2's slope of 0.48 s per GB
copied, the "both" arm's 2.72 GB fewer bytes copied predict 1.3 s less collection; it measured
0.68 and 0.98 s less (10,876 → 10,196 and 11,037 → 10,058 ms), because its two extra collections
each have a fixed cost the slope leaves out. Against about 55 CPU-s that is 1.2 to 1.8%. The heap policy grows the heap less for a smaller
live set, so the "both" arm collects 23 times against 21, and its collector time falls less than
its bytes copied.

**The token half does not carry over to every entry.** The self-compile takes the module
pipeline. Other entries read `P.toks` after the checker: `compileSrc`'s single-file export scan
after `elabPrepare`, the read-before-init message and a frame's `@file:line` in emit, trap-site
rows, and lint. So the dead-list arm (−11.5%) is what a release could ship now; the token half
needs those readers moved to a span table first.

The peak falls from 70.9% to 53.9% of the 2 GiB the L2 gate allows (it fails past 75%). User CPU
across two interleaved rounds: keep 57.7 and 61.5 s, both 56.6 and 58.1 s, inside this box's
noise. The arm frees less than §3's 421 MiB ceiling because it only empties mutable top-level
lists: maps, records, the immutable `let`s and the lists inside `P` stay.

A span table for `P.toks` does not release it either. `elabPrepare` re-enters the checker
(`elabPrepare` <- `fvaMakerCallRows` <- `bindGenWalk` <- `bgKeyedHole` <- `checkerForce`), so every
diagnostic and warning anchor the checker raises (`tErr*`, `mismatchData`, `fnWhoOf`, `nodeLineOf`,
`annTextOf`, ...) still reads `P.toks`: `P.toks` is live to `payload`. About 400 of its 511 sites
would move, the table would need kind and text as well as line and column, and `cliNext` is one
entry for fmt, lint and diag, so the release generator cannot free it per mode. Net saving
60 to 100 MiB, not the ~170 MiB of §3. Shrinking `Tok` is not worth it either: it is already one
object per token (kind a shared literal, lexemes of at most 4 bytes interned), so a smaller
`kind` saves at most ~14 MiB. The re-entry is not a row in `scripts/late-demands-baseline.txt`.

## 9. Reproducing

The instruments are scratch builds, not in the tree (porting the mask run to VL is the first
build step of [`phase-life`](../architecture/proposals/phase-life.md)):

- the read-mask rewrite (`wasm-dis -all`, a text rewrite of each `global.get $g` in a function
  body into a block that ORs the phase register into `$__r_g` and reads `$g`, a
  `global.set $__ph` at each phase function's entry, exports of `$g` and `$__r_g`, then
  `wasm-as -all --disable-custom-descriptors -g`);
- a `scripts/vl-host` build with additions to `arm_seed_store`'s epoch callback: the heap walk at
  each phase-register change (with the string census and the occupancy count of large `i32`
  arrays), `perf_event_open` counters read at the same points (one 4-event group per run), the
  two prototype arms, and a timer around each collection in the trace-log reader;
- a classifying wrapper around `__str_eq__` and per-table read counters, both `i64` globals the
  host reads after the compile.

## 10. Ranking

Ranked by measured ceiling × reach ÷ cost. The units differ: the objective first is heap headroom
(the L2 row fails past 75% of 2 GiB; the self-compile sits at 70.9%), then CPU.

| # | option | family | one mechanism | measured ceiling | cost |
| --- | --- | --- | --- | --- | --- |
| 1 | [`phase-life`](../architecture/proposals/phase-life.md) | retention | each table released at its last reading phase's exit through the per-compile reset's registry; a released read traps | peak −11.5% now (dead lists), −24.0% with tokens behind a span table (§8). CPU: the prototype measured 0.7 to 1.0 s less collection (1.2–1.8%); the ceiling is §3's 5.23 GB not copied × 0.48 s/GB ≈ 2.5 s, about 4.5% of 55 CPU-s, if the heap policy does not add collections | low to medium; no reader change for the dead-list half |
| 2 | sparse tables | side-table layout | one column type whose storage (dense, keyed, or dense over a smaller id space) is chosen from the table's occupancy and read count, behind one accessor | about 170 MiB of the 193 MiB the under-10% tables hold at payload entry; about 0.7 s of collector time (§5) | medium, per table; a keyed read costs fuel, so the hot sparse tables stay dense. It would edit the architecture README §3 ("parallel arrays indexed by node") |
| 3 | interning, stage (ii) | string identity | `i32` symbol ids in node fields and tables | 2.5% of fuel (§7); about 4 MB of live set | high: every name field and its readers |
| 3a | interning, stage (i) | string identity | the lexer interns lexemes into a table seeded with the literal pool | the byte loop of 7.1% of `__str_eq__` calls, a fraction of 2.1% of fuel (§7) | low; no call-site change |
| 4 | structure-of-arrays arena | arena access | parallel columns and one flat child array in place of a GC object per node | `nodeAt` 6.5% and the child walks 3.3% of fuel, of which a column read saves the variant test; 125 MB of live set; the cache side bounded by §1's 11.7% | very high: every `nodeAt` site and variant match; contradicts README §3's arena |
| 5 | function at a time | temporal locality | later phases run per function while its state is warm | part of §1's 12–14% L1d-miss stalls in the two big phases | very high; the checker cannot ([`place-solve`](../architecture/proposals/place-solve.md) solves every place from all writes before any reader) |
| — | integer types through emit | | | under 0.2% of fuel (§7): dropped | |

**Ruling (coordinator, 2026-12-06):** the ranking is accepted. `phase-life` goes first; interning
stage (i) (3a) may run beside it as a separate PR, since it is low cost and changes no call site;
options 2, 4 and 5 wait for the re-measure after `phase-life` lands.

Outside the compiler, a generational or non-moving old space would stop re-copying the arena and
tokens at every collection; collector choice is
[`memory-gc-design.md`](memory-gc-design.md)'s and the native backend's arena with bulk free is
[`native-backend-design.md`](native-backend-design.md)'s. Options 2 to 5 are re-measured after
option 1 lands.

## 11. A gate measure beside fuel

Fuel counts guest instructions and misses the collector (about 20% of CPU, §2) and stalls (§1).
The L2 row (`scripts/self-compile-time.sh`) already reports memory beside fuel: the collection
count at the pinned heap (it fails past the base's + 2), the peak live set (printed, not graded), and the
allocation count and bytes (+1%). Stalls cannot be gated: 3 of the 22 runners tried expose a PMU.

Proposed, **report-only, no new gate**: the live bytes held by tables past their last reading
phase, from the heap walk at forced collections at phase entries (§3), printed on the L2 row. It
measures `phase-life`'s invariant directly, is zero when the invariant holds, and does not depend
on when the engine's growth policy collects. The bytes the collector copies (deterministic per
seed: 20,954,084,784 in both runs) is the closer measure of the collector's CPU, but it moves in
steps of one collection's live set when the policy shifts, depends on wasmtime's trace-log text,
and the existing `collections` leg would sit at its +2 edge under option 1 (21 → 23 in the
prototype). **Ruling (coordinator, 2026-12-06):** "bytes held past last reader" is accepted as a report-only
line on the L2 row; no new gate. The collections leg stays as it is: 21 → 23 is at the +2 edge
and passes. If `phase-life` reds it, that PR previously used the retired `scripts/ratchet-ledger.d/` with
the bytes-copied drop as its reason. No leg is widened or replaced ahead of a measured red, and
bytes copied stays report-only because it depends on wasmtime's trace-log text.

## 12. `phase-life` step 1: static lifetimes, measured

**Instrument.** `scripts/perf/phase-life.vl` over the `--names` seed built from this tree's
compiler (master `285f3e5129` plus the global-name subsection, which leaves every default build
byte-identical: the compiler itself and 42 other programs, compiled by this tree's seed and by the
base's, `cmp` equal). For 14,767 tables (named user globals and `P`'s four fields) and 23,222
functions, it walks each entry's driver code in instruction order and charges a read to the
current phase level: a phase's whole call graph (other phases' entries included, since `checkProgram`
re-lexes and re-parses for deep-`is` walkers) reads at the higher of the current level and its own;
code after `return`, `unreachable` or an unconditional branch is dead to the end of its construct;
`if` arms join at their end and a branch's level reaches every enclosing construct; a loop whose
level rose is walked again from it; `pipelineReset` starts a fresh compile on its path; a recursive
cycle is iterated until its exit level holds. An indirect call reaches every address-taken function
of its canonical type (the seed's types are one rec group and no function type declares a
supertype, which the instrument checks). `P`'s field names come from `compiler/ast.vl` sorted by
name, checked against its struct type's field count. It runs in about a second.

**Sound, and small.** Against the dynamic masks of the same seed's self-compile (§3's instrument,
rerun; byte-identical output), in MiB of the walked heap at each phase entry:

| at entry of | dynamically dead | released statically, `cliNext` | released statically, `compileSrc` | released statically but read later |
| --- | ---: | ---: | ---: | ---: |
| `checkProgram` | 29 | 0.4 | 4.9 | 0 |
| `elabPrepare` | 162 | 2.6 | 31.1 | 0 |
| `runEmitPasses` | 274 | 29.1 | 57.7 | 0 |
| `emitModule` | 401 | 48.3 | 76.8 | 0 |
| `buildCodePayload` | 421 | 55.6 | 84.2 | 0 |

The static table never releases a table the run read later. On the native path (`cliNext`) it
releases 55.6 MiB of the 421 MiB the self-compile leaves dead at the payload phase, against the
170 MiB of the dynamic prototype (§8), because the payload phase can statically reach readers of
nearly every checker and elaboration table: those paths are data-dependent (generic aliases,
uncalled value slots, self-dispatch operators), the self-compile never takes them, and another
program can. A release from the dynamic masks would trap on such a program, which is why the
lifetime is static. The masks record `global.get` only, as the static walk does, so their agreement
is not evidence about a table reference kept in a local or stored elsewhere across a phase; release
therefore rebinds the table's global and never mutates the object (the proposal).

**The cut list.** `--holds --sizes`, the sizes being the dynamically dead tables at the payload
phase's entry: each table the native path keeps to the payload phase or later, grouped by the
first call out of `buildCodePayload` on the shortest static path to a reader. A table also held by
another path counts under its shortest, so a figure is what that cut releases at most. The groups
sum to 362 MiB, the 421 MiB dead less the 55.6 MiB the static table already releases.

| cut (first call from `buildCodePayload`) | tables | dead MiB | largest, and its path |
| --- | ---: | ---: | --- |
| `irFnrepDecideOnce` | 3,621 | 255 | `EPL`: `irFnrepRetype` → `monoGenericAliasFe` → `monoNamesUsedAsValue` → `elabValueSlotUncalled` → `elabSlotUncalledOmitting` → `eplSlotDelivered` |
| `renderGlobalEntries` | 521 | 32 | `cwIxUp`: `letCellSlot` → `letBindTy` → `letHeldTyOf` → `letNamedHeldTy` → `recLitOnlyDeclOf` → `recHeldDecl` → `recHeldRetDecl` → `rcwCallSites` |
| driver code | 1,420 | 28 | `gInVal` (16 MiB), the lexer's intern table |
| `prebuildAgain` | 671 | 18 | `ufcsSiteTo`: `fnFrameLayout` → `fnUnionRetSinkOk` → `retExitCount` → `stmtIsTailValue` → `ufcsAliasAtSite` → `ufcsSiteOf` |
| `prebuildStarts` | 1,674 | 16 | `fnPosMo`: `nodeTyInstEnter` → `elabKeyAt` → `fnStmtsPosOf` → `fnStmtsIndexOf` |
| `prebuildFns` | 164 | 8 | `elabGenTy`: `prebuildSlot` → (indirect) → `tyAtElabIn` → `elabNodeTy` → `elabTyIn` |
| `collectCloThunks` | 165 | 5 | `fnSlotCallArgs`: `fnSigIdxOfFn` → `cloSigKeyExt` → `fnSigKeyOf` → … → `elabHeldFnTyIn` → `fnSlotCallArgsAt` |

**Deleting a cut does not release its tables.** `phase-life.vl --holds --cut f,g` stops the named
functions' reads and callees, as if deleted, on `5b495258af` (`cliNext`, tables held to the payload
phase):

| deleted | held tables |
| --- | ---: |
| nothing | 11,106 |
| `fnrepEarlyCensus` | 11,057 |
| the FNREP decision: `irFnrepDecide`, `fnrepEarlyCensus`, `irFnrepRetype`, `irFnrepCallPlans`, `listElemDecide`, `irFnrepConvNote`, `fnrepPinCensusTake` | 10,920 |
| that, and `irFnrepDecideOnce`, `prebuildStarts`, `prebuildAgain`, `prebuildFns`, `irClaimConvThunk`, `renderGlobalEntries`, `collectCloThunks`, `irMemLogFnCode`, `instDeliveredBank` | 10,690 |

A hold moves to the next payload sub-phase: after those deletions `emitStartFnCode` holds 5,324
tables, `irF64RemFnCode` 1,695 (through `irNoteVerifyFacts`) and `emitSlotCode` 898, each through
generic checker readers (`kindOf`, `substTyDeep`, `nodeAt`-style queries). The payload phase reads the checker
throughout, so the groups above are where the walk meets a reader first, not independent re-entries
whose deletion frees their tables. Releasing the checker's tables at its end needs each payload
sub-phase to read a snapshot, which is a design, not a deletion.

A release of the lexer's intern tables at the payload entry, built and measured (L2): peak 1,365,247 KiB against
1,366,965 (−0.13%), fuel unchanged; the table's size in the cut list is not retention.

Two holds belong to no step yet. The lexer's intern table is read by `lexInternReset`, which
clears it in place when the CLI re-tokenizes a sibling file after the compile; a reset that
rebinds the table instead of clearing it in place would not read it. `renderGlobalEntries` reaches
the checker's held-record rows through a global cell's layout (`letCellSlot`).

## 13. The first closure switches on whole-program closure passes

Reported by the coordinator: one capturing lambda passed to `map` in `compiler/emit_mono.vl`
raises the L2 self-compile's fuel by about 3% while the generated code stays the same. Reproduced on
`067a723b22` by compiling a copy of the tree with `monoPinCall`'s argument loop written as
`n.callArgs.map((a) => monoPinBinOps(a, pNames, pTys))`, the same seed compiling both:

| tree | fuel |
| --- | ---: |
| as is | 130,423,823,660 |
| one capturing lambda (`emit_mono.vl`) | 134,373,817,694 (+3.95G, +3.03%) |
| and a second one (`emit_ty_seal.vl`, `canonObj`) | 134,418,806,241 (+0.045G more) |

So the cost is not per lambda: the first one switches on passes that the compiler, which today
passes no capturing lambda to a callback, never runs. Fuel-weighted guest profiles of the first two
trees (`--names` seed; the sample weights sum to each run's fuel exactly), the rise by pass:

| pass | before (G) | after (G) | rise (G) |
| --- | ---: | ---: | ---: |
| `monomorphize` (`monoProgTopOf` 0.42, `monoPruneTemplates` 0.36, `monoPinLamAtDelivery` 0.32, `fnStmtsPosOf` 0.21, `fnTagValueArms` 0.18, self 0.20) | 0.17 | 2.71 | 2.54 |
| `capCacheBuild` (capture analysis) | 0.001 | 0.54 | 0.54 |
| `collectArrNewFrames` | 1.09 | 1.44 | 0.35 |
| `cloLiftScan` | 0.001 | 0.24 | 0.24 |
| `cloSigTwinsBuild` | 0 | 0.16 | 0.16 |
| `collectCloSigs` | 0.60 | 0.73 | 0.13 |

Each is a whole-program pass gated on "the program has a closure" or "the program has an
instance", so its cost scales with the program once one closure exists, not with the closures it
serves: a fixed price of about 3% of the self-compile that every program with a lambda pays, and
that the compiler pays the day it holds one. Ranked beside §10: the ceiling is the same order as
`phase-life`'s CPU ceiling (about 3% of fuel, against about 4.5% of CPU), its reach is every program
with a closure, and its mechanism is demand: a closure or instance pass walks the closures and
instances it serves, reached from the sites that need them, instead of the program. The passes
are the monomorphizer's (the `inst` mechanism) and the function-storage ones (`fnrep`).

## 14. Self-compile by phase, fuel-weighted (2026-12-16)

`VL_FUEL=1 VL_PROFILE_GUEST_FUEL=1 VL_PROFILE_GUEST=p.json vl build compiler/entry.vl` with a `--names`
seed, then `scripts/perf/profile-phases.vl -- p.json --fuel <n> --weighted`: 170.7G fuel, one check pass
(`VL_CHECK_COST=1`), 3.8 GB allocated. Each line names the phase, its share, and one cut.

- `checkProgram`, 68.0G (43%): `if` checking 17.9% inclusive, condition narrowing
  (`ifCheckCondNarrows`) 8.1%, call checks (`checkCallOnFuncTyGo`) 9.1%. A per-type memo of
  `tyHasTyVar` and `flattenVariantsInto` is a small cut at most: types change under hole fills
  (`tyMutEpoch`), and `tyHasTyVar` already memoizes its free answers per epoch.
- `buildCodePayload`, 58.9G (36%), almost all the IR prebuild (`irPrebuildFn` 25% inclusive; the
  claim lowers the kept build, 5.6%): `exprAtPre` 12.1%, `deliver` 9.2%, `scopeTyAt` 3.6%. A
  per-unit node-to-type memo over `scopeTyAt` (about 1.9% inclusive under the builders) is no cut:
  the decided tables move within a unit, so the memo needs a generation guard, and self-compile
  fuel fell 1.82% unguarded and 1.34% guarded, under the 1.5% bar. The legacy classifier
  reads the builders make (`readRepOf`, `structIndexOfExpr`, `exprUnion`, `exprIsNulNone`,
  `binNulNameTestOf`), about 3% together, are credited to the legacy emitter's deletion, not cached.
- `runEmitPasses` 14.6G and `elabPrepare` 11.2G: the check's tag decision (`fnTagDecide` 3.4%
  inclusive, `ftDecideByRule` 2.8%) is about 3 to 4% of the run, which FNREP R4-6 deletes.
- Primitives, by self time: `nodeAt` 6.8%, `__grow_1__` 3.9%, `tyAt` 3.8%, the map helpers about 8%.
  `nodeAt` is `P.nodes[ix]`: a call, the global's field load, the array read and its bounds
  check. A range proof hoisted to a walker's entry removes only the compare; the call and loads
  stay. The profile was taken on the unoptimized `--names` seed, so the next reading is the same
  profile on an `-O` seed (`refresh-compiler.sh --optimized`), where the accessor can inline,
  before any change to the check.
  `__grow_1__`, the `i32[]` grow, is no cut: its callers are small temporary lists, 55% out-params
  and fields, 30% `[]` grown once to 4, 13% a literal then pushes (a literal presize reaches about
  0.1% of the run), arena pushes under 4%, no site over 0.5% of the run.
- Check scaling (synthetic probes, N=50 to 400): else-if chains and call chains are linear. A
  counting probe reads 2.09M node checks over 1.75M distinct nodes on the self-compile (1.19 a
  node, 16% quiet), so no quadratic re-walk there. `ifCheckCondNarrows` and `checkCallOnFuncTyGo`
  are mostly their operands' own checks. `if` nests are quadratic in depth, near-cubic for `f64`
  values (D19650); skipping an inner join's stamp is not exact, so the fix is `join-tail`.


## 15. Emit's repeated type queries and the std share (2026-12-18)

A counting probe on a scratch compiler (never the seed) reads emit's type and rep queries per
distinct (node, frame), on a 45-line `std:io` and `std:fmt` program (`typ`) and on
`compiler/wasmEmit.vl`:

| query | typ | wasmEmit.vl | the repeats agree |
|---|---|---|---|
| `scopeTyAt` | 9.5× (31,936 / 3,358) | 9.6× (4,523,470 / 472,601) | every one |
| `exprTyOf` | 2.4× | 2.1× | every one |
| `exprRepOf` | 1.3× | 1.2× | not read |
| `readRepOf` | 3.4× | 5.6× | not read |

`callNarrowTyAt` answers 99% of `scopeTyAt`'s asks on `typ` and all of them on `wasmEmit.vl`. A
per-frame memo saves 2.4 to 3.2% of build at most, so it is not built (coordinator ruling):
it would bind eight decided tables to stay frozen inside a frame, as §14's guarded
memo shows.

The lazy check's live view, measured in build fuel as the place sets stopped reading pruned
bodies and the prune mask became a dense array:

| program | before | place sets | dense mask |
|---|---|---|---|
| `import { PI } from "std:math"` | 74.21M | 68.59M | 66.72M |
| one `std:io` read | 207.91M | 207.91M | 204.41M |

On `typ` (387.5M) the build is emit 46%, the demanded check 22%, `elabPrepare` 11%, parse and
rewrite 4%, the starting set 1.7%. A demand registry for the eager passes is 3.5 to 5% of that
build at most, and not loading a module 0 to 2%, since `typ` reaches `std:fmt` and `std:io`
reaches `std:buffer`; neither is built (coordinator ruling).

Emit is linear: about 12K fuel per output byte and 2.4M per function on both programs. The std
share is the cost a cross-run cache addresses. `typ` builds at 387.9M against 378.1M for the
same std reach under a 9-line `main` (check 208.1M against 204.4M), so the user's own bodies are
2.5% of its build. The cache's mechanisms are [`std-syntax-cache`](../architecture/proposals/std-syntax-cache.md)
and [`std-body-reuse`](../architecture/proposals/std-body-reuse.md).
