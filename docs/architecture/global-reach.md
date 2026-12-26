# Global reach (`global-reach`)

[Architecture](README.md) › `global-reach`

**Status:** partial

**Invariant.** A top-level declaration with nothing to run but its own value (a function, or a
global with a pure initialiser at a scalar or a list of scalars) is emitted only when reached code
reads it; such a global, reached, is built exactly once, at start.

## How it works

**One reach decides what a program keeps.** Before the emitter collects anything,
`compiler/emit_reach_first.vl:reachFirstCompute` walks the merged program's top level. Its roots
are every statement that is not one of those declarations, and every declaration the entry
exports. A reached statement reaches the top-level declarations a merged name it spells keys
(`compiler/modid.vl:modReachKey`, the name through its `$m<id>`: that module's alone) plus the
unmerged ones of its stem (std:fmt's `toString` hook), else each whose stem a name spells or an
import alias renames. A member, getter or operator spelling goes by stem, and so does every read
under a generic or hole-typed function at any depth, lambdas included (`rfOpenBody`), where the
elaboration picks a target per instance in any module.
A read the binder resolved to a declaration that is neither a function nor top-level reaches none
(`rfLocalRead`). The emitter's own reach (`dfeLiveSlots`) keys a name through the same two helpers
(`compiler/reach_key.vl`: `rfIndexName`, `rfNameKeys`). A declaration reached only from a dead one is
dead too, since the walk starts only from roots. `reachFirstLive` drops the dead statements from
the list the emitter collects from, so the global section, the start function and its per-module
init windows never see them.
The emitter narrows the program's root to that list in place, so the root keeps its arena index: a
node past it was minted since the parse, which is how `compiler/emit_local_scope.vl:lfFnAt` places a
read. `compiler/today_build.vl:modCompile` empties each module's own `Program` once the merged program and the
lazy check's starting set have read it.

**A global joins the reach as a function does.** A `let` or `const` is filed by name, not rooted,
when `compiler/global_reach.vl:rfDeclName` files it: its initialiser is pure (`rfPureInit`: a literal, or a list,
record, sign, parenthesis or operator over literals, where the checker binds no operator site to a
declaration, `compiler/check_callee.vl:opSiteDecls`, so building it runs no program code), and its
type is a scalar or a list of scalars. A global at any other type is a root,
since its declared type can shape a record's or a union's layout that reached code reads (an
unread `const u: R | Q = …` registers the union `R`'s row is boxed in). A reached global is a
global as before: one cell, built once at start, so a shared mutable list is still one list. A
read of its name keeps it, a stem collision with an unmerged spelling included, which only keeps more.

## Interface

- **Producer:** `compiler/emit_reach_first.vl:reachFirstCompute` (the reach), over
  `compiler/global_reach.vl:rfDeclName` and `rfPureInit` (which globals join it).
- **Readers:** `compiler/emit_reach_first.vl:reachFirstLive` (the kept top level, which
  `compiler/emit_collect.vl:collectFns` collects from), `reachFirstDeadAt` (an arena scan's
  dead-code filter, which each scan opts into on its own; `compiler/fnrep_call_keys.vl:exprNamesFn`
  asks it whether a name is a dropped function's).
- **Read:** `compiler/check_callee.vl:opSiteDecls`, the checker's binding of an operator site.
- **Co-producer:** the union and record row registration (`compiler/emit_collect.vl:registerReachRows`,
  over every arena node, and `compiler/emit_collect.vl:collectUnionAndHeldRows`), which counts
  declarations outside the reach's live set (see the gaps).

## Entry points

- `compiler/emit_reach_first.vl:reachFirstCompute`: the reach over the top level.
- `compiler/global_reach.vl:rfDeclName`: the name a declaration joins the reach under, "" for a root;
  the lazy check's starting set also asks it before the check, where only a literal global is named
  (`rfPreCheckSet`).
- `compiler/emit_reach_first.vl:reachFirstLive`: the top level without the dead declarations.

## How it is checked

- `tests/cases/globals/unread-pure-global-not-built.vl` pins a program whose unread list global is
  left out and whose read one is built once and shared.
- `tests/cases/maps/for-pair-value-union-arm-record.vl` pins an unread union-typed global kept for
  its layout.
- `tests/cases/globals/unread-global-operator-overload-runs.vl` pins an unread global whose
  initialiser applies a declared operator: it runs.
- `tests/vl/global_reach.test.vl` pins the bytes: an unread list adds none (in the new core,
  whose rule is [`core-walk`](core/walk.md)'s, at most its type), and `std:math`'s
  tables cost an importer of `sqrt` none.

## Prevents by construction

A program paying at start for a table no reached code reads, a dependency's tables included; a
dropped global's initialiser keeping a function alive; a global built twice or not at all where
reached code reads it; a copied read taken for a source read because the reach dropped a function; a
rewrite landing in a module's own `Program`, which the program is not built from.

## Status

Partial. Built for functions and for pure globals at scalar and list-of-scalar types, at the top
level only.
The two roots the check splits a graph into (`compiler/check_program.vl:ckRootsSplit`) still list
their statements at emit, until the check's split is dropped once the check ends.
The open defects are the known cases that name this mechanism:
`grep -rl "^// Mechanism: global-reach$" tests/cases/known`.
