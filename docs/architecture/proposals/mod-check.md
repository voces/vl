# A module's check, kept across compiles (`mod-check`)

[Architecture](../README.md) › [Proposals](README.md) › `mod-check`

**Status:** proposed; nothing built. It is the phase-products plan's step 7 (the memo)
([design](../../internals/refactor-notes/2026-11-14-phase-products-design.md) §2.4), applied to
`Checked` and scheduled ahead of the rest of that step, because the std a program imports is its
largest repeated cost. Its step 1 needs that plan's step 4 (lifetimes are records). Steps 2 and 3
need its steps 5 and 6 (a frozen `Parsed`, `SymId`s) and L2's [modules.md M7.1](../../spec/modules.md#m7-1).

**Spec it rests on:** [M7.1](../../spec/modules.md#m7-1): a module's declarations are typed from
that module alone, and an importer's use never changes them. Its Status says this is not built: an
importer's use still types an export. Until it is built, each channel through which an importer
still types an export declines a serve (§ How it works). [diagnostics.md D2.4](../../spec/diagnostics.md#d2-4)
is unchanged.

**Invariant.** A module's check has one producer: the checker, run on that module. A kept check is
a memo of it. A compile that reads it gets exactly the diagnostics, hint rows, node facts and
emitted bytes that a fresh check of the same graph produces.

## Prevents by construction

A program that re-pays for the std it imports. Today a compile checks every module of its import
graph as one merged program, so each program re-checks the std it reaches.

## The cost it removes

Guest fuel, `vl check`, with the compile cache off, on master `08dd325d1b`:

| program | check fuel | 150 such cells, one `--batch` | 150 cells, separate runs |
|---|---|---|---|
| `print(n)` | 1.8M | 87.6M, 0.11 s | 3.6 s |
| `stdout.writeLine(n)` (`std:io`) | 215.6M | 27.7G, 9.07 s | 15.3 s |
| `import { stdout } from "std:io"`, unused | 157.8M | — | — |
| `import { Buf } from "std:buffer"`, unused | 104.3M | — | — |

An unused import costs 73% of a `writeLine` program, and four `writeLine` instances cost 5.6M more
than one. Almost all of the cost does not depend on the importer. A guest profile of the unused
`std:io` check puts 77% of the check in the merged `checkProgram` and 11% in loading, parsing and
renaming. 38% of the run is std function bodies (`fnDeclCheckBody`), and 20% is `elabPrepare`, which
runs inside `vl check` too. A `--batch` shares nothing between cells (185M per cell), so the 150 cells
re-check `std:io`, `std:buffer` and `std:fmt` 150 times.

## How it works

- **The product.** `Checked(m)`, on the `Session`'s per-module `ModSlot` (phase-products §2), holds
  what the checker produces for module `m`:
  1. its interface, `ModIface(m)`: each export's `SymId` and type, the shapes of its exported types,
     and each un-annotated export's L2 `Iface` (its scheme and bounds);
  2. the node facts later phases read for `m`'s nodes: node types, pins, call bindings, narrowing,
     and the site tables lazy-check records;
  3. `m`'s findings: diagnostics, hint rows and lint sites;
  4. `m`'s contributions to whole-program facts: the writes to its places, and its functions' write,
     effect, escape and capture summaries;
  5. `m`'s instantiation demands: the instance keys `(template, TyId vector)` that its own bodies
     demand at closed types.
- **What is not in it.** An instance that an importer demands of `m`'s generic belongs to the
  importer's program product (`Elaborated`), keyed by its `InstId`. So does any whole-program join
  over `m`'s contributions and the importers'. Under M7.1 nothing an importer does is written into
  `Checked(m)`.
- **The key.** `m`'s module key, its source bytes, the seed's identity, and the check flags that
  reach `m`. For each import `i`, the key adds the hash of what `m`'s check read from `i`: its read log
  (phase-products §2.4). Until that log exists, the import half is `ModIface(i)`'s hash (S5's
  interface hash), and verify mode guards it. An edit to an import's body that leaves its interface
  unchanged therefore keeps `m`'s check, as an OCaml `.cmi` does.
- **What crosses the boundary.** From `m` to an importer: `ModIface(m)`, then node facts and
  contributions for elaboration. From an importer to `m`: nothing under M7.1. Three channels cross
  today, and each one's producer declines the serve when its target lies in a served module:
  - an importer's use typing an export (record adoption, the Status of M7.1);
  - an importer's write to an exported `let` that one of `m`'s own facts read, where it should have
    read the program-level join;
  - a reference that unprunes a lazy body. A served module checks every body once, so a served
    `m` has nothing left to unprune.

  Unknown channels are caught by the differential gate below, not assumed away.
- **Generics.** The template's checked terms are in `Checked(m)`. An instance's node type is
  `subst(templateTy(node), args)` ([`inst`](../inst/README.md)), computed in the importer's
  `Elaborated`. An instance re-check (`bindTemplateRow`) writes only instance-keyed tables. A served
  `ModSlot` is read-only, and a write to one is an internal error, the way
  [`phase-life`](phase-life.md) traps a read after release. Instance keys hold session `TyId`s, so
  two programs in one instance share them. A stored product writes its types in
  [`ty-canon`](../ty-canon.md)'s canonical form and its names as `SymId`s.
- **A miss is an ordinary check.** Verify mode re-checks every serve and compares diagnostics, hint
  rows and the built module's bytes. CI runs it on the whole corpus, with each cell served from a
  shared std product.

## Fit with what exists

- **S5's served check** (`checkSkipArm`, the sk/wi banks) serves an edited graph's dependents, and
  banks their diagnostics only. This page serves a graph's dependencies with every fact the
  importer's check reads. Phase-products step 7 deletes the banks, so this page adds nothing to them.
- **[`std-syntax-cache`](std-syntax-cache.md)** keeps `Parsed`, and its measured ceiling calls
  keeping `Checked` "the real win". This page is that half. Its step 3 (add `Checked`) moves here.
- **[`std-body-reuse`](std-body-reuse.md)** keeps `Lowered`. `vl run` and `vl build` still pay for
  elaborating and emitting the std they reach (incremental design S6). This page serves `vl check`
  and the check half of every compile.
- **[`lazy-check`](lazy-check.md)** stays for a miss and for modules that are not served. The
  unused-import rows above show that its starting set keeps most std bodies of an imported module.
  Cutting that is an independent lever, and it is measured before step 1.
- **The compile cache (S1)** keys a whole action. Each distinct program misses it, so it is no help here.
- **[README §4](../README.md)** says no fact survives from one compilation to the next. If this page
  is accepted, §4 is amended as `std-body-reuse` proposes: a stored fact is allowed only as a memo
  under a complete key, and a read through it equals the rebuild.

## Steps

0. **The instrument.** `scripts/perf/mod-check-cost.vl` reports the table above: the 150 `std:io` and
   `print` cells as one `--batch` and as separate runs, in fuel and wall time. It also reports L2
   self-compile fuel and peak live after a collection in the batch. It also lists the bodies
   lazy-check's starting set keeps for an unused import.
1. **In memory, one import closure.** On an instance that checks several programs (`--batch`, the
   LSP), the first check of an import closure made only of `std:` modules runs that closure as its
   own program. At its end the instance snapshots every compile-lifetime record (phase-products
   step 4 makes a reset `x = fresh()`, and a restore `x = copy(snapshot)`). A later program with the
   same closure key restores the snapshot and checks only its own modules. Each whole-program pass
   gets a per-module half and a join, so the passes do not walk std again. The unit is the closure,
   not the module, because no product is relocatable before `SymId`s exist. Gate: verify mode over the
   corpus, with 0 mismatches. Win: the batch row should fall toward one closure check plus 150 entry
   checks. That is a target, not a measurement.
2. **In memory, per module.** After phase-products steps 5 and 6, `Checked(m)` lives in its
   `ModSlot` and any closure composes from the modules it holds. The closure snapshot is deleted.
3. **The file cache.** `Checked(m)` and `std-syntax-cache`'s `Parsed` are stored under the key, and a
   fresh instance loads them. This is the step that serves separate runs, and so the 150-cell CI
   row. The seed keeps its GC objects in a wasmtime GC heap, so a host-side memory snapshot cannot
   stand in for a codec.

## Open questions

1. Is the owner's Q1 (B) of the incremental design (record adoption crosses module boundaries)
   superseded by M7.1? This page assumes it is, and keys `Checked(m)` without importer demands.
2. Step 1's unit: a closure snapshot now (recommended: nothing has to relocate), or wait for the
   per-module `ModSlot` of step 2?
3. Step 1 serves only `std:` closures. Their diagnostics are empty, and their source changes only
   with the seed or `$VL_STD`. Does a served user dependency report all of its bodies' errors, or only
   those the importer reads? That is diagnostics.md D4.2 and D4.7, and the question waits for step 2.
4. The CI row the coordinator measured is separate runs, and only step 3 serves those. Should step 3
   come before step 1, given that a test file is a fresh instance under the test-isolation ruling?
