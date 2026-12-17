# A std module's syntax products, kept across compiles (`std-syntax-cache`)

[Architecture](../README.md) › [Proposals](README.md) › `std-syntax-cache`

**Status:** proposed; nothing built. The "Cache std" track of #13283, ahead of its step 7.

**Invariant.** A module's syntax products have one producer each (the parse, the binder's resolution
of its names, the match hoist). A kept product is a memo of that producer. A read
through it returns exactly what a rebuild returns for the same key, at the indices the rebuild would
assign.

## Prevents by construction

A compile that re-derives, for every program, the same products from the same std source. Before step 7,
this is the only part of std's per-module work whose inputs can be named in full without a read log.

## How it works

- **The key is [`std-body-reuse`](std-body-reuse.md)'s model, read conservatively.** That page keys a
  product by the log of what its producer read. Before step 7 there is no log. These three producers
  read only parse trees and their imports' names (the phase-products design's `Parsed` and
  `Resolved`), so the module's **source closure** covers every input they read. The closure
  is the content hash of the module's source and of every module it imports, transitively, plus the
  compiler's identity and the compile flags the parse reads. A syntax pass reads nothing a check
  writes, which is what makes the closure complete. A product whose producer reads a checked fact is
  not on this page.
- **The store is the parse bank, persisted.** `compiler/parse_bank.vl` already keeps one module's
  parse per (module key, source) on a reused instance, and replays it with every index moved onto the
  current arena ends. This page writes that bank to disk under the closure key, and extends the same
  relocation to the binder's rows and the match hoist's rewrites. A product is taken after the
  merge's rewrite and before the check's in-place rewrites (the paren collapse, `const` lets), which
  run on every compile, a hit included; so step 5's overlay does not change what is relocated. The
  bank's lifetime is the phase-products design's `Session` record (step 4), not a new module `let`. A row
  naming another module's node relocates by that module's base, which the closure fixes. Step 6's
  `SymId` later replaces the relocation; the key is unchanged.
- **A miss is an ordinary compile.** Any module may hit, std or not, as on `std-body-reuse`. Std
  hits most because its source is stable. A parse that raised a diagnostic is never kept, as today.
- **Verify mode rebuilds every hit and compares**, until the matrix proves the key. The matrix
  mutates one input at a time (a byte of the module, a byte of an imported module, a flag, the
  compiler) and requires a miss.

## What must wait for step 7

- **The write scan.** Its columns (`cwIx*`) are `Checked` in the phase-products design: it reads
  node types, and the checker writes its index.

- **Checked top-level facts:** an export's type, an inferred return, a `let`'s width (statements.md
  S2.2), a record a delivery adopts (incremental-compilation-design §3.3, Q1 B), a holder's function
  tag. These read the importer's code, so the source closure does not cover them, and caching them
  needs step 7's read log or the export-freeze ruling.
- **Elaboration and emit:** [`std-body-reuse`](std-body-reuse.md)'s half, keyed the same way.

## The measured ceiling

Guest fuel, a `vl build` with the cache off, on the lazy check's branch (`lazy-check` steps B and C).
The cacheable share is parse, rewrite, binder and match hoist.

| program | build | cacheable here | after step 7 |
|---|---|---|---|
| unused `import { toString } from "std:fmt"` | 93.5M | about 22M (parse 9.7M, rewrite 3.1M, binder 3.8M, match hoist 5.2M) | the rest: the write scan about 11M, check facts about 25M, elaboration about 23M, emit about 9M |
| `stdout.writeLine("hi")` | 395M | about 26M (parse 14.6M, rewrite 5.2M, binder 6.4M, plus the match hoist) | check about 100M, elaboration about 73M, emit and the rest |
| `print("hi")` | 2.0M | none | none |

This page alone cannot bring an unused import near `print`. It removes under a quarter of an unused
`std:fmt` build and under a tenth of a `writeLine` build. The rest is step 7 together with
`std-body-reuse`.

## Owed before any code

1. Store location, growth, eviction and concurrent writers: shared with `std-body-reuse` (one
   coordinator ruling for both).
2. The compiler's identity in the key: the seed hash, so a rebuilt compiler misses.
3. The merge's renamed spellings (`name$m<id>`): the key carries the module ids they use (stable since
   incremental-compilation-design §3.2), or a product names a binding another graph numbers differently.
4. Acceptance rows: the class "a product served for a source it was not built from", one witness per
   mutation above.

## Steps

1. Persist the parse bank under the closure key, with verify mode on. Measure the parse share.
2. Bank the binder's rows and the match hoist's rewrites beside it, through the same relocation.
3. At step 7, move the key onto the read log and add the write scan and the checked top-level facts.
