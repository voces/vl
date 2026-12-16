# Name resolution by scope (`scope`)

[Architecture](../README.md) › [Proposals](README.md) › `scope`

**Status:** planned

**Invariant.** Every name use resolves to exactly one binding, decided once from the scope chain,
the module's imports and the ambient set, with the ambient names outermost
([M5.3](../../spec/modules.md#m5-3)); types and values are separate namespaces, and a declaration
binds its name in each namespace it is read in.

## Prevents by construction

A resolver or emitter rung that matches a bare primitive or ambient spelling ahead of a
declaration in scope, so a shadowing declaration is read as the ambient name.
A binding kind whose second declaration in one scope silently replaces the first.

## Interface

- **Producer:** the rename map that gives a binding named like an ambient name a spelling of its
  own, so no consumer downstream sees the shadowed spelling. It is written by
  `compiler/driver.vl:modBuildRename` per module and, in a program with no imports, by
  `compiler/driver.vl:ambientRenameSingle`, a co-producer. A body-scoped `type` is renamed by the
  parser (`compiler/parser.vl:btLookup`).
- **Namespaces:** a `type` row answers type-position lookups; a value lookup of an ambient value's
  name falls through a row whose declaration binds no value (`compiler/driver.vl:modAmbFile`:
  a function, a binding or a `flat type` binds one), so the ambient value answers it.
- **Same-scope redeclaration:** `compiler/check_scopes.vl:declLayerSharedBy` decides it from the
  environment ([S3.3](../../spec/statements.md#s3-3)); its readers are the `let` check
  (`compiler/check_statements.vl`) and the nested-function hoist
  (`compiler/check_fn_decl.vl:nestedFnHoist`), which covers a parameter and a function of one body.
  The top-level hoists in `compiler/check_top_level.vl` are co-producers, deleted when they read
  it.
  In the type namespace, a `type` is refused when the innermost scope already declares its source
  name (`compiler/parser.vl:btDeclaredInScope`): a block's own rows from `btBlockFloor`, which
  `parseBlock` and `oneStmtBlock` set, or the module's `type` names.
- **Readers:** `compiler/driver.vl:modRenamed` (value position), `modTyRenamedSeg` (type
  position), and `compiler/check_relate_core.vl:tsLeafTy`, whose primitive rungs answer only a
  spelling nothing in scope renamed. Which names are ambient types is
  `compiler/check_relate_core.vl:isAmbientTyName`, built from those same rungs.

## How it would be built

The first step is the ambient half, built: a `type` or value named like an ambient name is renamed
apart at every scope. The next step deletes the co-producer: a single-source program calls
`modBuildRename(0, root)` instead of `ambientRenameSingle`'s copy of its row builder. Two binding kinds
are not yet renamed apart: a type parameter named like a primitive (`tsLeafTy` asks the primitive
before the parameter, and `compiler/emit_base.vl` excludes such a parameter from substitution) and
an import renamed to a builtin type name with `as`. The rest of the unowned rules listed for
`scope` in [spec-coverage.md](../spec-coverage.md) join this page as their resolution is
described.

## Open questions

- Whether a type parameter is renamed apart like a declaration, or the checker and emitter both
  put the parameter ahead of the primitive.
- How a remedy or code action spells a type whose ambient name is shadowed at the site.
