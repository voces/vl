# Emitted-body reuse (`std-body-reuse`)

[Architecture](../README.md) › [Proposals](README.md) › `std-body-reuse`

**Status:** proposed; nothing built.

**Invariant.** The lowering of a function body has one producer, the lowering itself. A store of
lowerings is a memo of that producer: a read through it returns exactly what a rebuild returns for
the same key, and no reader can tell which one answered.

## Prevents by construction

A wrong body served from a stale entry, and the opposite failure, a compile that rebuilds the same
lowering for the same inputs every time, so that the cost of a program tracks the code it reaches
instead of the code it wrote.

## How it works

- **The memo is not a second producer.** Every fact in a stored body (node types, bindings, reps,
  function storage) is produced by the lowering that ran when the entry was made. Readers of a hit
  function's signature and representation still read the check's facts; the store replaces only the
  construction of the body's IR. A hit is therefore sound only where the check ran for the function,
  so this page alone does not shorten the check. Skipping the check for a hit body is
  [`lazy-check`](lazy-check.md)'s and the per-module memo's to decide, and the key must then carry what
  they read.
- **The key is the transcript of the lowering's reads.** Every product the lowering reads while
  building a body goes through the accessor wall, and the key is the log of those reads, each with
  its content hash. A stored body is reused when none of its logged inputs changed hash, the same
  rule the phase-products plan gives its product reuse. No list of inputs is written down, so no
  input can be left off it. The log covers what a hand list would miss: the module's other uses of an
  unannotated `let`, which type it; record adoption from importers' deliveries, which makes a body
  importer-dependent until the export-freeze ruling; function-storage holder decisions made by other
  bodies; the callee closure's signatures and representations; type arguments as content hashes;
  address-taken versus direct-call; the compile mode; and the compiler's identity.
- **The value is `Lowered`, not wasm bytes.** Every operand in `Lowered` is a session id, so
  serialising it is separate compilation. Symbols are the phase-products plan's
  `SymId`, proposed for the symbol-id step as (module key hash, local ordinal). A type is the content
  hash of its interned structural
  type, and a load re-interns. Functions, globals, union tags, the string pool and table slots stay
  symbolic in the stored IR and are numbered at emit, because a program-order id may not be held by
  a stored value. An instance's identity is the hash of its generic's `SymId`, its body hash and
  its type arguments' content hashes. A `SymId`'s ordinal is assigned from the declaration's own
  content, not its position, so inserting an unrelated declaration leaves it unchanged; the
  structural type hash includes a named type's declaring-module `SymId`, so same-named types from
  two modules cannot collide. The natural producer is the step that writes `Lowered` per
  instance.
- **A hit and a rebuild are identical because the key is the complete read set, once the wall
  exists.** A read outside the wall must trap; that trap is owed with the wall below ([`phase-life`](phase-life.md)
  today traps only reads after a phase boundary), so a body cannot depend on an unlogged input. Verify
  mode rebuilds every hit and compares, which checks the wall, and stays on until the wall is proven; the matrix mutates one input at a time
  (a callee's body, a flag, a type argument, an address-taken use) and requires a miss.
- **A miss rebuilds and emits the same diagnostics.** A refusal or lint a body raises on a miss is part
  of the entry and is replayed on a hit, so a cold and a warm compile print the same.
- **One mechanism, every module, no list.** User code and std use the same store; there is no set of
  cached modules and no annotation. This is why it is not a saved std snapshot: any module hits, a
  miss is an ordinary build, and nothing marks std as isolated. Std hits most because its demand is
  stable.
- **It amends a stated principle.** [`README` §4](../README.md) says no fact survives from one compilation
  to the next, and [`phase-life`](phase-life.md) releases every table at its phase boundary and traps a
  read after. If the idea is accepted, §4 is amended in place: a stored fact is allowed only as a
  memo under a complete key with a read-through equal to the rebuild. phase-life is unaffected: the
  store is read at a body's construction, before the phase that releases the tables a rebuild
  would have read.

## The whole-program reads a body's lowering makes today

Each row is a class the read log must record, and a mutation the verify matrix must cover. The
list is the witness set, not the key: a read the log misses is a trap at the wall, not a stale hit.
Today every emitted body carries final indices (no relocation step), so the classes marked
*numbered* become symbolic in `Lowered` and are numbered at emit; the others are reads the log
records, and a changed one is a miss.

| class | read through | how the store treats it |
|---|---|---|
| callee function index | `fnLiveRank` (whole-program reach), tail helpers minted in emission order (`tailHelpPush`) | symbolic, numbered at emit |
| type index | `mAssignTypeIndices`, late function types, `typeOrderRun`'s module-wide reorder | symbolic, numbered at emit |
| string, data segment, atom | `gStrPoolIx`, `gStrDataIx`, `litSegOf`, `internAtom` | symbolic, numbered at emit |
| global | `gCellIdx` (`computeGlobalPromotion`), `synthConstRefIdx`, literal hoists | symbolic, numbered at emit |
| table slot, thunk | `fnTableSlot`, `cloThunkOf` | symbolic, numbered at emit |
| union tag | `uTags` (rank among the program's variants), `scalarTagOfKind` | symbolic, numbered at emit |
| function storage | `irFnrepDecideOnce`, `irFnrepParamHolds` (every caller's arguments), `fnTagDecide`, `fnTagLeafId` | logged read |
| instance | type arguments, callers' narrowed arguments (`monoNarrowedPinName`), baked callbacks | logged read |
| caller-set pins | `unionInstParams` from callers' arguments, the width rewrite making a parameter generic | logged read |
| callee results | `callNarrowTyAt` reads the callee instance's closed result | logged read |
| other bodies' summaries | `fnWriteEffects`, a record adopted from an importer's deliveries | logged read |
| inlined callees | `ir_inline` copies a callee's body | logged read |
| compile mode and layout | `gOptimized`, `gLowMemUnused`, `gMapDeletes`, shape-interned record rows | logged read |

## What it measures, and what it cannot reach

The measurements are in the PR body that carries this page. The claim they support: std demand is
nearly constant across programs and almost every emitted std body repeats one already emitted, under
a normalisation looser than the key, so the repeat share is an upper bound on the hit rate, taken
from a sample of the corpus that is not shown to represent user code. The build's lowering share,
build minus check by guest fuel, is the most this mechanism can remove; the check share of the same
std bodies stays until the check skips them. Wall time is not assumed proportional to fuel.

## Owed before any code

1. The accessor wall covering every read the lowering makes, with the read log as its output; a
   read of a numbered class inside the lowering traps at the wall, since it is resolved at emit and
   never logged; the export-freeze ruling for importer-dependent bodies.
2. The rendered-spelling key family gone, or step 2 gated on it: a store keyed over type text is a
   second producer of type identity.
3. Store location: a user cache directory, never the checkout; every key carries the compiler's
   hash; a corrupt or partial entry is a miss, never an error (coordinator ruling).
   Growth, eviction and concurrent writers are still owed.
4. Acceptance rows: the class "a wrong body served because a read was not logged", each witness one of
   the mutations above.

## Steps

1. Land (see the [phase-products design](../../internals/refactor-notes/2026-11-14-phase-products-design.md); its read log and ids are unbuilt) the read log and the `SymId`; the content-hash type ids come from the type interner, which must survive a restart.
   This page adds
   no key of its own.
2. A read-through store of `Lowered` with verify mode on, reached by the general path for any module;
   gated on owed item 2, and built only if [`std-syntax-cache`](std-syntax-cache.md)'s kept check
   products, measured alone on a warm run, leave the lowering worth it (coordinator ruling: the
   numbered classes re-add a layer the compiler deleted, so it earns its place with numbers). The
   ceiling is the IR build alone; the whole-program emit passes and the lowering still run
   ([perf notes §15](../../internals/arch-perf-2026-12.md)).
3. Measure the `std:io` set; the reading names which of the lowering and the check moved, the cost of the log itself, and
   the miss rate (a coarse hash makes spurious misses; a per-read hash may cost more than it saves).
