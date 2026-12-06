# Representation and layout across the pipeline (`arch-perf`)

[Architecture](../README.md) › [Proposals](README.md) › `arch-perf`

**Status:** planned

**Invariant.** A fact the compiler stores lives no longer than the last phase that reads it, and
is stored at the density of its key space: dense where most keys hold a value, keyed where few do.

This page ranks the structural options for the compiler's own cost, at the level of what the
pipeline holds and how it is laid out. Site-level cuts are PERF's. The measurements, the
instruments and their commit are [`arch-perf-2026-12.md`](../../internals/arch-perf-2026-12.md);
every number here is quoted from it.

## Prevents by construction

A self-compile whose live set reaches the heap cap because a finished phase's tables are still
reachable, and collector time that grows with tables no later phase reads.

## What the measurements say the cost is

On master `62e018ac1c`, about 55 CPU-s for one self-compile (cloud box):

- **The collector is about 20% of CPU and fuel cannot see it.** 22 collections take 10.8 and
  11.5 s in two runs and copy 20.95 GB. A collection's time tracks the live bytes it copies (about
  0.48 s per GB), not the object count.
  On a quiet runner, halving the collections (a 4 GiB first heap) saves 7.6% of cycles.
- **Memory stalls are a minor cost.** On a Granite Rapids runner the core retires 3.35
  instructions a cycle; cycles stalled on an outstanding L1d miss are 11.7%, on an L2 miss 9.9%,
  the collector's included. 11.7% is the most any cache-layout change could buy.
- **The live set only grows.** 381 MiB at `checkProgram`'s entry, 1,084 MiB at
  `buildCodePayload`'s, a peak of 1,486,779 KiB after a collection (70.9% of the 2 GiB the L2
  gate allows). At `buildCodePayload`'s entry, 421 MiB (43%) of the walked heap is in globals no
  later phase reads.
- **The side tables outweigh the arena.** 71 node- or token-indexed `i32` arrays hold about
  440 MB against the arena's 125 MB; 28 of them are under 10% full and hold 217 MiB for 6.9 MiB
  of values.
- **In fuel**, the arena accessor `nodeAt` is 6.5%, hash maps 7.8%, list growth 4.2%, string
  equality and hashing 2.5%, type text under 0.2%.

## The options, ranked

Ranked by measured ceiling × reach ÷ cost. Each names the family it serves and its one
mechanism.

### 1. Phase-scoped state (`phase-life`) — recommended first

- **Family:** retention. Every table outlives its last reader, so the live set is the sum of all
  phases and each collection re-copies finished phases' state.
- **Mechanism:** each module-level table declares the last phase that reads it; the driver
  releases (resets to empty) every table whose phase has ended, at that phase's exit, through
  one registry. The parser's token list is one such table: nothing after `checkProgram` reads it
  on the self-compile, but a diagnostic raised later may; that is the open question below.
- **Measured prototype** (the host empties the dead mutable top-level lists at each phase entry
  and drops `P.toks` at `elabPrepare`'s; no compiler change; the output stays byte-identical):
  peak live 1,486,779 → 1,129,543 KiB (−24.0%, from 70.9% to 53.9% of the gate's 2 GiB), end
  live −28.6%, bytes copied 19.71 → 16.99 GB (−13.8%), collector time −8% (the heap policy grows
  the heap less for a smaller live set, so collections rose 21 → 23).
- **Ceiling:** 43% of the walked heap at `buildCodePayload`'s entry, 35% at the emit passes',
  26% at `elabPrepare`'s. Copying only what a later phase reads would cut the bytes copied by
  about a quarter (the report's §3 table weighted by each phase's collections).
- **Reach:** every phase boundary; 3,241 module-level array and map `let`s.
- **Cost:** low to medium. One registry and one reset call per boundary; a lifetime per table,
  derived from the read masks and kept honest by them (below). No reader changes.
- **Verification:** the read-mask instrument becomes a check: a debug build traps on a read of a
  released table, and the corpus run under it proves the lifetimes. A wrong lifetime is a
  trap in that build, never a wrong value in a release build: a released table reads as empty, so
  the check is what makes a too-short lifetime loud.

### 2. Density-chosen fact storage (`fact-density`)

- **Family:** side-table layout. A fact few nodes carry is stored at full node density, and is
  copied by every collection at that size.
- **Mechanism:** a fact table names its key space (node, token, declaration, call, type) and is
  stored dense only where most keys hold a value; a sparse fact goes in a keyed table over its
  holders, or a dense table over a smaller id space (declarations, calls) that the node maps to.
  The choice is made per table from its measured occupancy; readers go through the table's
  accessor, which most already have.
- **Ceiling:** the 28 tables under 10% full hold 217 MiB at the end for 6.9 MiB of values, and
  193 MiB at `buildCodePayload`'s entry (13% of the peak). Weighted by the collections that copy
  them (12 in `checkProgram`, 3 in `elabPrepare`, 1 in the emit passes, 5 in the payload), they
  are about 1.47 GB of the 20.95 GB copied: about 0.7 s, 1.3% of CPU. Fuel moves the other way for
  a keyed read (a probe instead of a load), so a table stays dense where a hot reader reads it.
- **Reach:** the 71 big arrays and their accessors.
- **Cost:** medium, per table, independent tables. Collides with no proposal.

### 3. A structure-of-arrays node arena (`arena-soa`)

- **Family:** arena access. A node is a GC object reached by a bounds check, a load and a
  variant test; its children are lists of their own.
- **Mechanism:** the arena becomes parallel `i32` columns (kind, up to three operand slots, a
  string id, a span) and one flat child array with a start and a count per node; `nodeAt` and the
  child walks read columns.
- **Ceiling:** `nodeAt` is 6.5% of fuel and the child walks 3.3%; the arena is 125 MB of the live
  set in 2.96M objects. A column read saves the variant test, not the bounds check, so the fuel
  ceiling is a fraction of the 9.8%; the cache side is bounded by the 11.7% of cycles stalled on
  an L1d miss, of which the arena is one reader among many.
- **Reach:** all of it: 9,884 `nodeAt` sites and every variant `match`.
- **Cost:** very high. Not before options 1 and 2 have landed and their effect is re-measured.

### 4. Function-at-a-time phases (`fn-at-a-time`) — parked

- **Family:** temporal locality and per-function retention.
- **Mechanism:** a later phase runs per function while the earlier phase's per-function state
  is still in cache, and that state is released after the function.
- **Measured:** a minor CPU cost on this hardware. IPC is 3.35; `checkProgram` and
  `buildCodePayload`, 76% of the cycles, stall on an outstanding L1d miss 12–14% of their cycles,
  so locality could recover part of that and no more. Its retention benefit for whole-phase state
  is option 1's at a far lower cost.
- **Collides** with [`place-solve`](place-solve.md): every un-annotated place is solved from all its
  writes before any reader, which needs the whole program checked first. Emit-side passes could go
  per function later; the checker cannot.

### 5. Lexer-interned symbols (`lex-sym`) — low

- **Family:** string identity. **Measured:** `__str_eq__` 2.1% and `__str_hash__` 0.4% of fuel;
  the name-keyed registries were converted by the interning arc (`compiler/symbols.vl`). The
  remaining compares are spread over callers. Ceiling under 2.5% of fuel; not ranked further.

### 6. Integer types through emit — dropped

Type text is printed and parsed for under 0.2% of fuel on this head (`tyToStr*` 0.13% inclusive,
the parser's type parsing 0.06%). There is no `parseTy` function on master any more.

### Outside the compiler

The copying collector re-copies long-lived data (the arena and tokens, about 300 MB) at every
collection. A generational or non-moving old space in the host would remove that copy without a
compiler change; it is a host and engine question, not this page's mechanism, and is listed so the
coordinator can route it.

## The gate measure beside fuel

Fuel counts guest instructions; it misses the collector (about 20% of CPU) and memory stalls.
Stalls cannot be gated: most GitHub runners expose no PMU (3 of the 22 tried did, all AWS Xeon 6975P-C).

**Proposed: the bytes the collector copies, on the existing L2 row, report-only.** The host
already reads each collection's live bytes from wasmtime's trace log for `$VL_GC_STATS`; their sum
is the bytes copied. It is deterministic: 20,954,084,784 in both runs of the same seed. It moves
with retention and with the live set's size, which is what options 1 and 2 change and what fuel
does not see. It **replaces** the `collections` reading on the L2 row (a coarser view of the same
cost: 21 against 23 collections moved opposite to the copied bytes in the prototype), so no gate
is added. The coordinator rules whether it is report-only or takes the fuel row's tier.

## How it would be built

Option 1 first: a phase registry in `compiler/driver.vl` (the phases already have one entry
each), a lifetime per table, and the read-mask instrument ported to VL as a seed rewrite under
`scripts/perf/` with a mode that traps on a released read. Then re-measure, then option 2 per
table, most-empty first. Option 3 waits on both re-measurements.

## Open questions

- Whether a released table reads as empty (a release build) and traps only in the check build,
  or traps in both. The first keeps a release build alive on a wrong lifetime; the second makes a
  wrong lifetime loud everywhere.
- Diagnostics after `checkProgram` that name a token span: keep a compact span table (start,
  end, line per node) past the checker and release the token list, or keep the token list.
- Lifetimes per command: `vl check` runs `lintGraph` after the checker, `vl build` runs
  elaboration and emit. A table's last reader can differ between the two pipelines, so the
  registry's lifetime is per pipeline, and the read masks are taken on both.
- Whether the copied-bytes reading is report-only or takes the fuel row's tier.
