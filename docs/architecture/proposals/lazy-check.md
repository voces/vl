# Lazy dependency check (`lazy-check`)

[Architecture](../README.md) › [Proposals](README.md) › `lazy-check`

**Status:** planned. Ruled in by the owner (open-rulings.md "lazy-dependency-check", 2026-12-17);
its scope by the coordinator. A prototype is on `claude/dx-lazy-dep-check`. On the 150-cell
`std:io` batch of D19758 its output matches master's and the batch takes 13.22 s against 16.15 s.

**Spec it would change:** [diagnostics.md D4.2](../../spec/diagnostics.md#d4-2) reports "its whole
module graph's errors"; under this page it reports its project's errors and the errors of the
dependency code it reaches, as [D4.7](../../spec/diagnostics.md#d4-7) states (spec-reviewer applies).
[D2.4](../../spec/diagnostics.md#d2-4) is unchanged: what the check accepts builds and runs.

**Invariant.** A dependency's function body is checked exactly when something the program runs or
the compiler may choose can reach it; a body left out is read by no pass.

## Prevents by construction

A program that pays, in every compile, to check dependency code it never calls (D19758, D19759:
`std:fs` +88 ms, `std:io` +64 ms on a 16 ms baseline); and, through the one mask every pass reads,
a pass that reads a body the check left out (a stray shape row reported as an error, a write
scan that meets unresolved names).

## Scope

- **Eager:** the project, which is every module whose root ([modules.md M3.7](../../spec/modules.md#m3-7):
  the nearest `vl.json` or `.git`) is the entry's. A module with no root belongs to the project of
  an entry with no root. Every body of the project is checked, so an author sees every error in the
  code they edit. VL has no package concept today; the root is the boundary it already has.
- **Lazy:** a `std:` module, and a module under another root.
- **A `std:` entry is eager whole**, and `scripts/lint-self.sh` checks every `std/` file as its own
  entry, so every std body is checked in CI.

## Interface

- **Producer, the reach:** `compiler/emit_reach_first.vl:reachFirstCompute`, run once over the merged
  program before the check (`compiler/driver.vl:modCompile`, after `modMergeRoots`). Its roots:
  every statement of an eager module, every top-level statement that is not a function or pure
  global, and the entry's exports. A reached node reaches every top-level declaration whose name
  stem it spells, as today. Three calls the source does not spell are rooted where the reach meets
  their cause:
  - a getter, named `Recv.prop`, is also filed under `prop`, so a read of `.prop` reaches it;
  - a reached `toString` stem reaches `toStringI64Into`, which a template hole picks by its
    operand's type;
  - a reached generic's bounds (`compiler/ast.vl:fnTpBoundAnns`) reach every member they name, the
    witnesses `compiler/check_call_bounds.vl:witnessOf` resolves.
  A stem shared by several declarations reaches all of them, so the reach over-approximates every
  overload, home method, operator and renderer pick.
- **Producer, the mask:** `compiler/ast.vl:nodesPrune` marks every node of each lazy module's
  unreached function body; `nodePruned(ix)` answers it. Declarations, signatures and every other
  statement stay, so name lookup, "did you mean" notes and completion see the whole dependency.
- **Readers:**
  - `compiler/check_fn_decl.vl:checkFuncDeclNode` returns at once for a pruned body; its hoisted
    signature stands.
  - Every scan of the whole arena skips a pruned node, as the emitter's scans skip what its own reach
    leaves out: `compiler/emit_reach_first.vl:reachFirstDeadAt` answers true for one. The checker's
    scans: `compiler/check_write_scan.vl:cwIxBuild` and `compiler/check_shape_decl.vl:shapeUnownedRows`
    in the prototype; every scan the `arena-scan-outside-pass` lint lists is audited for it.
- **Guard:** `compiler/driver.vl` refuses, as an internal error naming the function, an emitted
  function whose body is pruned (`emitProgramRun`). It is the check that the reach before the check
  is a superset of the reach after it.

## Open questions

- **Rows from types, not from checked bodies.** The emitter takes the struct row of a kept
  function's signature type from facts a body's check leaves. `std:fs` `writeFile` keeps
  `std:buffer`'s `getF32(self: F32View, …)` through the `[]` stem, and with the bodies that build an
  `F32View` pruned, its parameter has no row ("ref valtype with no interned shape"). The fix belongs
  to the emitter: every type a kept signature names gets its row from the type. Until it lands, the
  full oracle is not result-identical.
- **Not loading a module** whose every importer is unreached (the ruling's second clause) is a
  second step. It applies only to a module with no top-level statement but declarations, since
  [modules.md M6.1](../../spec/modules.md#m6-1) runs every imported module's top-level code first.

## How it would be built

1. The reach before the check, its three roots, the mask and its readers, and the guard, with std
   lazy and everything else eager.
2. Rows from types (above), then the full oracle, `regress.vl` and the LSP suites result-identical.
3. The project boundary: a module under another root is lazy.
4. Measured on the 150-cell `std:io` batch, the L2 self-compile and a cold `vl check` of a
   hello-world importing `std:fs` (106 → 70 ms in the prototype).
5. Not loading an unreached declaration-only module.
