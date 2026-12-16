# Global reach (`global-reach`)

[Architecture](README.md) › `global-reach`

**Status:** built

**Invariant.** A top-level declaration with nothing to run but its own value (a function, or a
global with a pure initialiser at a scalar or a list of scalars) is emitted only when reached code
reads it, and a reached one is built exactly once, at start.

## How it works

**One reach decides what a program keeps.** Before the emitter collects anything,
`compiler/emit_reach_first.vl:reachFirstCompute` walks the merged program's top level. Its roots
are every statement that is not one of those declarations, and every declaration the entry
exports. A reached statement reaches each top-level declaration whose stem one of its names
spells, or that an import alias it spells renames; a declaration reached only from a dead one is
dead too, since the walk starts only from roots. `reachFirstLive` drops the dead statements from
the list the emitter collects from, so the global section, the start function and its per-module
init windows never see them.

**A global joins the reach as a function does.** A `let` or `const` is filed by name, not rooted,
when `compiler/global_reach.vl:rfDeclName` files it: its initialiser is pure (`rfPureInit`: a literal, or a list,
record, sign, parenthesis or operator over literals, so building it runs nothing and fails
nothing), and its type is a scalar or a list of scalars. A global at any other type is a root,
since its declared type can shape a record's or a union's layout that reached code reads (an
unread `const u: R | Q = …` registers the union `R`'s row is boxed in). A reached global is a
global as before: one cell, built once at start, so a shared mutable list is still one list. A
read through any spelling of its name keeps it, a stem collision included, which only keeps more.

## Interface

- **Producer:** `compiler/emit_reach_first.vl:reachFirstCompute` (the reach), over
  `compiler/global_reach.vl:rfDeclName` and `rfPureInit` (which globals join it).
- **Readers:** `compiler/emit_reach_first.vl:reachFirstLive` (the kept top level, which
  `compiler/emit_collect.vl:collectFns` collects from), `reachFirstDeadAt` (an arena scan's
  dead-code filter).

## Entry points

- `compiler/emit_reach_first.vl:reachFirstCompute`: the reach over the top level.
- `compiler/global_reach.vl:rfDeclName`: the name a declaration joins the reach under, "" for a root.
- `compiler/emit_reach_first.vl:reachFirstLive`: the top level without the dead declarations.

## How it is checked

- `tests/cases/globals/unread-pure-global-not-built.vl` pins a program whose unread list global is
  left out and whose read one is built once and shared.
- `tests/cases/maps/for-pair-value-union-arm-record.vl` pins an unread union-typed global kept for
  its layout.

## Prevents by construction

A program paying at start for a table no reached code reads, a dependency's tables included; a
dropped global's initialiser keeping a function alive; a global built twice or not at all where
reached code reads it.

## Status and gaps

Built for functions and for pure globals at scalar and list-of-scalar types.

- A global of a record, map or union type, or with a call in its initialiser, is always built.
- The reach goes by name stem, so a local spelled like a global keeps the global.
- An optimised build's own dead-global removal (wasm-opt) overlaps this one; the default build
  relies on it alone.
