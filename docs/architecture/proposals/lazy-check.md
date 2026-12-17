# Lazy dependency check (`lazy-check`)

[Architecture](../README.md) › [Proposals](README.md) › `lazy-check`

**Status:** planned. The owner ruled it in (open-rulings.md "lazy-dependency-check"); the
coordinator set its scope and ruled on-demand checking the design.

**Spec it would change:** [diagnostics.md D4.2](../../spec/diagnostics.md#d4-2) and
[D4.7](../../spec/diagnostics.md#d4-7): a check reports its project's errors and the errors of the
dependency code it reads. [D2.4](../../spec/diagnostics.md#d2-4) is unchanged: what the check
accepts builds and runs.

**Invariant.** No pass reads a pruned body, and a body is pruned only while nothing outside the
pruned set refers to its declaration.

## Prevents by construction

A body the program can run, or a signature the program reads, that was never checked. Every
reference the checker makes to a declaration, spelled in the source or minted by the checker
(a getter for `.prop`, a template hole's renderer, a bound's witness, an overload or operator
pick, an instantiation), goes through one binder; binding a pruned declaration checks its body
first. So a skipped body cannot be called, copied, or have its inferred return read. As a
consequence, a compile stops paying to check dependency code it never reaches.

## Scope

- **Eager:** the project, every module whose root ([modules.md M3.7](../../spec/modules.md#m3-7):
  the nearest `vl.json` or `.git`) is the entry's. A module with no root belongs to the project of
  an entry with no root. Every project body is checked, so an author sees every error in the code
  they edit. VL has no package concept; the root is the boundary it already has.
- **Lazy:** a `std:` module, and a module under another root.
- **A `std:` entry is eager whole.** `scripts/lint-self.sh` checks every `std/` file as its own
  entry, so every std body is checked in CI.

## Interface

- **The mask:** `compiler/ast.vl:nodesPrune` marks every node of a function body; `nodePruned(ix)`
  answers it and `nodeUnprune(body)` clears one body. Declarations, signatures and every other
  statement stay, so name lookup, "did you mean" notes and completion see the whole dependency.
- **The starting set (a hint, not a proof):** before the check, `compiler/driver.vl:modCompile`
  runs `compiler/emit_reach_first.vl:reachFirstCompute` over the merged program in a conservative
  mode that reads only the parse tree: no check fact, no binder table. Its roots are every
  statement of an eager module and every top-level statement of a lazy one that is not a function
  declaration. A lazy function body it does not reach is pruned. A miss here costs time, never
  correctness: the demand below picks it up.
- **The demand:** `compiler/symbols.vl:identSet` and `identFromDecl` (every binding the checker or
  the binder makes, minted or spelled) and `compiler/check_scopes.vl:moduleNameTyOf` (a signature
  read by name) call `lazyDemand(decl)`. When the referring node is not pruned and the declaration's
  body is, it clears the body's mask and queues the declaration. A reference made from inside a
  pruned body demands nothing.
- **The drain:** the checker's pass 2 checks the queue after the program's statements, each body at
  the module frame through `compiler/check_fn_decl.vl:checkFuncDeclNode`, until the queue is
  empty. A return inferred on demand needs no queue: the existing forward-call path (the one D5650
  fixed) enters `checkFuncDeclNode`, which now unprunes before it checks. So an inferred return a
  kept signature reads is settled before it is read, whether or not the reach found it.
- **Readers of the mask:** `checkFuncDeclNode` skips a pruned body; every scan of the whole arena
  skips a pruned node (`reachFirstDeadAt` answers true for one, and the checker's scans test
  `nodePruned`). A lint, beside `arena-scan-outside-pass` in `compiler/lint.vl`, refuses a loop
  bounded by `P.nodes.length` or a parser side table that neither reads `nodePruned` nor is on its
  list of scans that only run before pruning or only over kept roots.
- **The interface bank:** `compiler/driver.vl:wiBankWhole` banks a module only when none of its
  bodies is pruned at bank time. Keying the bank by the mask would serve a module checked for one
  importer to another whose reach differs, and needs the mask in the key; a module with a pruned
  body is cheap to re-check lazily, so not banking it is the simpler rule.
- **The guard:** after the check, under `vl check` and every build, the driver scans the binder's
  tables once: a kept node whose binding names a declaration with a pruned body is an internal
  error naming both. It asserts the invariant; the demand makes it hold.

## Open questions

- **Rows from types, not from checked bodies.** The emitter takes the struct row of a kept
  signature's type from facts left by checking a body that builds a value of it. With those bodies
  pruned, a kept parameter of that type has no row. The emitter should take every row a kept
  signature names from the type. It lands as its own fix first.
- **Not loading a module** whose every importer is unreached is a second step. It applies only to
  a module whose top level is declarations alone, since
  [modules.md M6.1](../../spec/modules.md#m6-1) runs every imported module's top-level code first.

## How it would be built

1. Rows from types (above), as its own change.
2. The mask, the conservative starting set, the demand and drain, the mask lint, the bank rule and
   the guard, with std lazy and everything else eager. The full oracle, `regress.vl` and the LSP
   suites stay result-identical.
3. The project boundary: a module under another root is lazy.
4. Measured on a `std:io` batch, the L2 self-compile, and a cold `vl check` of a hello-world that
   imports `std:fs`; the numbers go in the PR body.
5. Not loading an unreached declaration-only module.
