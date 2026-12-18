# A module's parse, kept across compiles (`std-syntax-cache`)

[Architecture](../README.md) › [Proposals](README.md) › `std-syntax-cache`

**Status:** proposed; nothing built. The phase-products plan's "Cache std" track, ahead of its
step 7 (the memo). Steps 2 to 4 below wait on that plan's open steps: step 5 (the frozen `Parsed`)
and step 7 (the read log), both held by lane L5 after the rest of its step 2 (explicit `FnCtx`);
[architecture-target](../../internals/architecture-target-2026-10.md) carries L5's status.

**Invariant.** A module's parse has one producer, the parser. A kept parse is a memo of it: a read
through it returns exactly what a parse returns for the same key, at the indices it would assign.

## Prevents by construction

A parse served for a source it was not built from. The cost cut, a compile that stops re-parsing an
unchanged std module, follows from it.

## How it works

- **The key is a stand-in for [`std-body-reuse`](std-body-reuse.md)'s read log.** Before the log
  exists, the parse's inputs can be listed in full: the module key, its source bytes and the
  compiler's identity (the seed hash). The parse flags (`parseFlagsNow`) are an output, stored with
  the parse. The parser reads nothing else that a replay does not re-apply when it serves (its place
  in this compile: the module's extern tag, the arena and token ends). Step 3's read log replaces
  the list, leaving one key model.
- **The store is the parse bank, persisted.** `compiler/parse_bank.vl` already keeps one module's
  parse per (module key, source) on a reused instance, and replays it with every index moved onto the
  current arena ends. This page writes that bank to disk under the key above. Its lifetime is the
  phase-products design's `Session` record (step 4), not a new module `let`. A parse that raised a
  diagnostic is never kept, as today.
- **A miss is an ordinary parse.** Any module may hit; std hits most because its source is stable.
- **Verify mode re-parses every hit and compares** until the matrix proves the key. The matrix
  mutates one input at a time (a byte of the source, the module key, the compiler) and requires a miss.
- **It amends a stated principle.** [`README` §4](../README.md) says no fact survives from one
  compilation to the next. If accepted, §4 is amended in place, as `std-body-reuse` proposes: a
  stored fact is allowed only as a memo under a complete key whose read-through equals the rebuild.

## What waits for later steps

- **The binder's rows and the match hoist** (`Resolved`). Both run inside the check, over an arena
  the checker has already rewritten (the paren collapse, intrinsic wrapping, the shape detach), and
  the binder runs more than once. They wait for step 5's frozen `Parsed` and its overlay, or for
  step 7's read log.
- **The write scan and the checked top-level facts** (`Checked`): an export's type, an inferred
  return, a `let`'s width, an adopted record, a holder's tag. They read types or the importer's code,
  so they wait for step 7.
- **Elaboration and emit:** `std-body-reuse`'s half.

## The measured ceiling

This is a gross upper bound, not a saving. Guest fuel, a `vl build` with the cache off, measured with the
[`lazy-check`](lazy-check.md) starting set and its pure-global rule on. It does not subtract
the cost of loading and relocating a stored parse (`pbNode` copies every node), and the lexer still
runs before a serve.

| program | build | parse (the most this page removes) |
|---|---|---|
| unused `import { toString } from "std:fmt"` | 93.5M | about 9.7M |
| `stdout.writeLine("hi")` | 395M | about 14.6M |
| `print("hi")` | 2.0M | none |

This page cannot bring an unused import near `print`. The parse is about a tenth of an unused
`std:fmt` build and under a twentieth of a `writeLine` build; the rest waits for step 7 together with
`std-body-reuse`. The real win is keeping the check's products, and its path is step 5's frozen
`Parsed`: that is what lets `Resolved`, then `Checked`, be kept the way this page keeps the parse.

## Owed before any code

1. Store location as ruled for `std-body-reuse` (a user cache directory, a corrupt or partial
   entry a miss); growth, eviction and concurrent writers.
2. The seed hash in the key, so a rebuilt compiler misses.
3. A disk codec covering every `Node` and `PbSide` field, as `pbNode` copies them, or a reuse of
   `compiler/parse_image.vl`'s rebased image.
4. Acceptance rows: the class "a parse served for a source it was not built from", one witness per
   mutation above; a parse that raised a lossless-recovery diagnostic is never stored.

## Steps

1. Persist the parse bank under the key above, with verify mode on. Measure the parse share net of
   the load.
2. At step 5, bank `Resolved` (the binder's rows, the match hoist) over the frozen `Parsed`.
3. At step 7, move the key onto the read log. Keeping `Checked` is [`mod-check`](mod-check.md)'s.
4. Measure step 3 alone, before `std-body-reuse` step 2: a warm second build of a 45-line
   `std:io` and `std:fmt` program and of `compiler/wasmEmit.vl`, in fuel, wall and RSS, including
   the read of the store from disk. That reading decides whether `std-body-reuse` step 2 is built
   (coordinator ruling). The user's own bodies are a small share of such a build ([perf notes
   §15](../../internals/arch-perf-2026-12.md)), so the ceiling is set by the passes that read the
   whole program.
