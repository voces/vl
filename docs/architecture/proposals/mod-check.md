# A module's check, kept across compiles (`mod-check`)

[Architecture](../README.md) › [Proposals](README.md) › `mod-check`

**Status:** step 1 in part: the closure is checked and settled first, each pass. Not built: the
seal; the closure's own lazy-check starting set, so a closure body demand reaches is still settled
with the rest's; and a node-to-root map, so a statement is placed by position. It is the
phase-products plan's step 7 (the memo) ([design](../../internals/refactor-notes/2026-11-14-phase-products-design.md) §2.4), applied to
`Checked`. It is scheduled ahead of the rest of that step because the std a program imports is its
largest repeated cost. The order of the steps and what each depends on are in § Steps.

**Spec it rests on:** [modules.md M7.1](../../spec/modules.md#m7-1): a module's declarations are
typed from that module alone, and an importer's use never changes them. Step 1 builds it for the
`std:*` modules; L2's step S6 builds it for user modules. Serving a module's check is the door M7.1
opens. Until it is built for a module, a serve of it that an importer's use
would have changed is a write that the uncached path makes too, never a different result (the guard,
§ How it works).
[diagnostics.md D2.4](../../spec/diagnostics.md#d2-4) is unchanged.

**Invariant.** A compile that reads a kept check of a module set gets exactly what the uncached path
produces for the same graph, and no phase writes into a kept check. The uncached path checks that
set as a program of its own before the rest of the graph. Every body that can decide a type the set
exports is checked in the set's own run; any other body is checked on demand against that run's
settled declarations, so the check equals an eager one (M7.1).

## Prevents by construction

A check served for a graph it was not built from: a kept fact, diagnostic or emitted byte that
differs from what the uncached path produces. The cost cut follows from it: a program no longer
re-pays for the std it imports.

A served closure that holds a fact an earlier program's check, elaboration or emit wrote
(§ How it works, the guard).

## The cost it removes

Guest fuel for `vl check`, with the compile cache off. Step 0's instrument re-reads this table.

| program | check fuel | 150 such cells, one `--batch` | 150 cells, separate runs |
|---|---|---|---|
| `print(n)` | 1.8M | 87.6M, 0.11 s | 3.6 s |
| `stdout.writeLine(n)` (`std:io`) | 215.6M | 27.7G, 9.07 s | 15.3 s |
| `import { stdout } from "std:io"`, unused | 157.8M | — | — |
| `import { Buf } from "std:buffer"`, unused | 104.3M | — | — |

- An unused import costs 73% of a `writeLine` program, and three more `writeLine` instances add
  5.6M. Almost none of the cost depends on the importer.
- In a guest profile of the unused `std:io` check, the merged `checkProgram` takes 77% of the
  check. Loading, parsing and renaming take 11%.
- Of the whole run, std function bodies (`fnDeclCheckBody`) take 38%. `elabPrepare` takes 20%; it
  runs inside `vl check` too (`compiler/driver.vl:modCompile`).
- A `--batch` shares nothing between cells: each costs 185M.

## How it works

- **The product.** `Checked(m)` lives on the `Session`'s per-module `ModSlot` (phase-products §2) and
  holds what the checker produces for module `m`:
  1. its interface, `ModIface(m)`: each export's `SymId` and type, the shapes of its exported
     types, each un-annotated export's L2 `Iface`, and each exported function's write, effect,
     escape and capture summaries;
  2. the node facts later phases read for `m`'s nodes: node types, pins, call bindings, narrowing,
     and lazy-check's site tables;
  3. `m`'s findings: diagnostics, hint rows and lint sites;
  4. `m`'s per-module half of each whole-program pass, which the program joins (§ Steps, step 1);
  5. `m`'s instantiation demands: the instance keys that `m`'s own bodies demand at closed types.
- **What is not in it.** An instance that an importer demands of `m`'s generic belongs to the
  importer's `Elaborated`, keyed by its `InstId`, and so does each whole-program join. Under M7.1
  nothing an importer does is written into `Checked(m)`.
- **The key.**
  - In step 2, a closure is keyed by each module's key with its source bytes, the seed's identity,
    the whole compile options record (the snapshot reaches into `elabPrepare`) and `$VL_STD`.
  - From step 3, a module is keyed by its module key, its source bytes, the seed, the flags, and for
    each import the hash of what `m`'s check read from it: the read log (phase-products §2.4).
  - Until the log exists, step 3's import half is `ModIface(i)` with its summaries, plus each
    reason in §2.4's table that the bank keys today. Only with the summaries in the interface does a
    body edit that leaves an import's interface unchanged keep `m`'s check, as an OCaml `.cmi` does.
- **The guard is a construction, not a list.**
  - In step 2 every program starts from values decoded fresh from the closure's snapshot (§ Steps,
    step 2). The snapshot is bytes no program writes, so a write by one program's check,
    elaboration or emit, below the snapshot point or above it, reaches only that program's decoded
    copy. No setter, log or seal is needed, and nothing a program does is read by the next.
  - Equality rests on the snapshot being complete: one generated classification feeds the
    per-compile reset and the codec, so a record the reset restarts is also encoded or rebuilt at
    decode, by construction. A test checks the closure, encodes it, decodes it in a fresh instance,
    checks a program both ways and compares every output.
  - From step 3 a served `ModSlot` is shared and read-only, and a write to one is an internal error,
    the way [`phase-life`](phase-life.md) traps a read after release.
  - Under M7.1 an importer never writes into the served set. Until then, these are the known writes:
    an importer's use typing an export (record adoption, the Status of M7.1); an importer's write to
    an exported `let` that one of `m`'s facts reads; and an instance re-check (next bullet). In step
    2 the uncached path makes the same writes to its own copy, so a served program still equals it;
    each must be gone before step 3 for its module.
- **Generics.**
  - The template's checked terms are in `Checked(m)`, and an instance's node type is
    `subst(templateTy(node), args)` ([`inst`](../inst/README.md)).
  - Today an instance re-check (`monoRecheckBegin`) checks the template's own nodes in a quiet run,
    and `monoRecheckEnd` rolls back only the `RB_MONO` families. Writes outside them stay on the
    template's nodes. In step 2 they reach only the program's decoded copy, as on the uncached
    path; they run in `elabPrepare` and emit, after the check, so step 3's trap covers every phase,
    not only check. A closure body checked on demand after such a write can read it, so until
    step 3 the result depends on order there.
  - Step 3 needs phase-products step 3 (`CheckRun`), where the re-check becomes a child run that
    writes instance-keyed tables only.
  - Types and names: today the checker's type arena (`checkerResetPassTables`, `T.tys`), the symbol
    space (`sidReset`) and the emitter's hash-cons table (`hcReset`) restart for every compile, and
    per module in the lint graph's loop. So step 2's snapshot includes the type arena and the symbol
    space, a decode happens at each `modCompile` start, and the importer's ids follow the decoded ones.
  - Ids shared by modules across programs need lane H's session-lifetime interner (phase-products
    §2.1). A stored product writes its types in [`ty-canon`](../ty-canon.md)'s canonical form and its
    names as `SymId`s.
- **Verify mode** compares every serve with the uncached path: diagnostics, hint rows and the built
  module's bytes, like with like, and re-encodes each decode to compare with its bytes. CI runs it
  on the whole corpus, with each cell served from a shared std product twice: from memory, and from
  a file a fresh instance loads.

## Interface

- **Producer:** the checker, run on the served set as its own program (the uncached path).
- **Readers:** the importer's check and elaboration, and each whole-program join, through the
  decode (step 2) or the `ModSlot` read (step 3). Verify mode and step 3's trap check the fact.
- **Entry point:** `compiler/driver.vl:modCompile`, before the merged check of the entry's modules.
- **Co-producer of "served" until phase-products step 7:** S5's `checkSkipArm` bank. It serves an
  edited graph's dependents from their banked diagnostics, lint sites and scalar rows. It is the
  opposite direction from this page, which serves dependencies with every fact their importer's check
  reads. Step 2 does not arm while the bank is armed. Phase-products step 7 deletes the bank, and
  this page adds nothing to it.

## Fit with what exists

- **[`std-syntax-cache`](std-syntax-cache.md)** keeps `Parsed`, and its measured ceiling calls
  keeping `Checked` "the real win". This page is that half, and that page keeps only the parse.
- **[`std-body-reuse`](std-body-reuse.md)** keeps `Lowered`. `vl run` and `vl build` still elaborate
  and emit the std they reach (incremental design S6).
- **[`lazy-check`](lazy-check.md)** changes its roots for a served set. The set's own check keeps
  every body that can decide a type the set declares, since M7.1 settles an export's type before
  any importer: each function with an unwritten parameter or result type, each body that refers to
  such a declaration (a call, a lambda handed to it), each writer `lazyWritersBuild` indexes for an
  un-annotated binding of the set, and each body that adopts into one of its containers. Any other
  body stays pruned until demand reaches it. Then it is checked against the set's settled
  declarations alone and decides none of them, which is why the result equals an eager check and
  does not depend on the importer. Checking whole std modules
  eagerly costs more than the lazy check saves, so a fully eager served set would make the
  uncached path slower.
- **The compile cache (S1)** keys a whole action. Each distinct program misses it.
- **[README §4](../README.md)** says no fact survives from one compilation to the next. If this page
  is accepted, §4 is amended as `std-body-reuse` proposes: a stored fact is allowed only as a memo
  under a complete key, and a read through it equals the rebuild.

## Steps

0. **The instrument.** `scripts/perf/mod-check-cost.vl` reports the table above. It adds L2
   self-compile fuel, the batch's peak live after a collection, and the bodies lazy-check's
   starting set keeps for an unused import. It counts, over the corpus and the 150-cell batch, the
   compiles that write into the served set (the writes step 3's trap would refuse), and lists every
   check-lifetime record the generated classification misses.
1. **The uncached path: the closure checked first.**
   - The merge gives two roots: the closure, which is every `std:` module in the graph (std imports
     no user module), and the rest. The program root lists the closure's statements first.
   - Each check pass checks the closure root and settles it (hole defaults, open joins, held pins;
     its held union arms wait for the rest's uses), then checks and settles the rest's root. The tables a root's check adds to reset once per
     pass, before the first root; a root's pre-passes read only that root's declarations. A
     table holding type indices is valid only in the type arena that filled it, which every pass
     starts again.
   - Emit preparation reads and rewrites every node (canonical type names, synthesized
     declarations, init order, inferred-return records), so it runs once, after the last root.
   - Each pass partitions the program root's statements again. A statement that lowering or a pin
     round inserted belongs to the root of the next original statement, else to the rest's.
   - A closure body that demand reaches during the rest's run is checked alone, against the
     closure's settled declarations; it never reorders the rest's statements.
   - A pin restart checks both roots again, in the same order. A table holding a type index
     resets with the arena it indexes, at a restart as at a compile's start, or keeps only the
     entries below the arena's re-seeded prefix. The adoption terms are the gap: they hold type indices
     and outlive a restart, because the next pass does not record every term again; recording
     them each pass closes it, before step 2's first decode. No snapshot here.
   - The declaration seal follows in the same step, in its own change: after the closure's settle, a link,
     adoption or widening recorded into a closure declaration is an internal error, because every
     body that could record one ran before it. With it this builds M7.1 for std exports.
   - Gate: the corpus and regress, read as any check-order change is; each program that runs today
     and would stop running is named before the step ships. Cost gate: the uncached check of a
     one-import program stays within 5% of the single-root check.
2. **One closure, decoded per program, in memory and on file.**
   - The snapshot point is the end of the closure root's check and settle in a check pass. There
     the first program with a given key encodes every classified record. A later program with the
     same key decodes the closure into fresh values instead of parsing and checking it, then parses
     and checks its own modules. Each point where the uncached path checks the closure root again,
     a later check pass or a pin restart, decodes it again. A closure body the rest's demand
     reaches is checked after the snapshot point, as on the uncached path, against decoded values.
   - Decode, not a cut back to a mark: the rest's check writes below the snapshot point in every
     kind of record (memos and epochs, scope stacks it pushes and pops, per-node facts on closure
     nodes, node and type records changed in place). A fresh decode is immune to all of them; its
     cost is the closure's state, not the rest's writes.
   - The records are classified by one generator, a VL script, that reads each global's
     declaration in source, as `phase-life`'s release scan does, and checks it against the seed's
     name section; it shares that scan but not its filters: every global the check reaches, `let`
     or `const`, whatever its initial value. It refuses to run on a global it cannot classify or a
     name two modules declare. A record is encoded, or derivable (a memo, stamp or epoch cache),
     which decode does not carry and instead invalidates by advancing its epoch. The per-compile
     reset is generated from the same list, so reset and codec cannot disagree. Each
     instance-lifetime record the closure check reads (the parse bank, for one) is classified too.
     The quiet probes' rollback keeps its narrower families.
   - The codec walks nested values (node, type and symbol records, structs of tables) and keeps
     sharing: a value reached twice decodes to one value, so an in-place write through one path is
     seen through the other, as on the uncached path. A registered record with no encoding fails to
     build.
   - Home modules are decided before the merge. Today a method call whose home module the merge
     held out makes `modCompile` parse, merge and check again with the home merged. In step 2 the
     import scan adds each home module whose methods a `.name(` call in the graph could reach, a
     syntactic over-approximation, so the closure and its key are fixed before the check and the
     rerun is deleted. A home merged but unused costs its declarations; lazy check keeps its bodies
     pruned.
   - Prerequisite: the snapshot point is the closure's frontier for the front-end records too. The
     driver orders the closure's modules ahead of the rest's, parses and checks the closure, then
     parses the rest; the uncached path uses this order too, so the closure's nodes, types and
     symbols, minted ones included, precede every rest id and a decode renumbers nothing.
   - The file cache is keyed by the closure's content hash: each module's key and source bytes, the
     seed's identity, the compile options record and `$VL_STD`. A cold run writes the file only when
     no valid one exists for its key, so the encode is paid once per std or compiler change; every
     later run, CLI or served, decodes. A host that checks several programs (`--batch`, the LSP)
     keeps the encoded bytes resident, not decoded values. The seed keeps its GC objects in a
     wasmtime GC heap, so a host-side memory snapshot cannot stand in for the codec.
   - The file carries its key and a checksum, compared on load, and is written to a temp file then
     renamed, so concurrent writers cannot tear it. A load decodes into fresh values and swaps them
     in only on success. A key miss, a checksum mismatch or a decode failure leaves no partial
     restore, runs the uncached path and rewrites the file. A corrupt file is a test row.
   - Cost: three lines, the first run (check and encode), a later cold run (file read and decode)
     and a served program (decode). Target: a decode costs at most a fifth of the closure's check,
     and a cold run with no file is not worse than step 1. Win: the batch row toward one closure
     check plus 150 entry checks. Ceiling: `checkProgram` and `elabPrepare`. These are targets, not
     measurements.
3. **Per module.** It needs phase-products steps 3, 5 and 6 (`CheckRun`, a frozen `Parsed`,
   `SymId`s) and lane H's session interner. `Checked(m)` lives in its `ModSlot`, in memory and in
   the file cache next to `std-syntax-cache`'s `Parsed`; any set composes from the modules it holds,
   and the closure snapshot is deleted.

## Open questions

1. Step 2 serves only `std:` closures. Their source is in the key and their diagnostics are empty.
   For a served user dependency, is every body's error reported, or only those the importer reads
   (diagnostics.md D4.2, D4.7)? This waits for step 3.
