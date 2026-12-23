# Module names and import clauses (`modules`)

[Architecture](../README.md) › [Proposals](README.md) › `modules`

**Status:** planned

**Invariant.** Each exported name has one binding, owned by its declaring module, and every import,
re-export and std alias reads that binding. The names, aliases and path of an import or re-export
clause are read from its tokens by one function, and every phase takes them from its answer.

## Prevents by construction

- The module graph and the syntax tree disagreeing about what a clause names or where it ends.
- A clause that lost its path taking the next string of the file for one.

## Interface

- **Producer:** `compiler/parser.vl:readModClause` reads one clause from a token list. The graph
  needs it before any module is parsed, so it takes tokens, not nodes.
- **Readers:** `compiler/driver.vl:modScanClause` records the import and re-export rows;
  `compiler/parser.vl:parseImport` builds the `ImportDecl`, and
  `compiler/parser.vl:parseModClause` reports the clause's faults, the tokens its form has no
  place for, and a missing path; `compiler/format.vl:fmtImport` prints the names from it.
- `compiler/driver.vl:modExportDeclName` finds the name an `export` declaration gives, for the graph
  and for `check --fix`.

## How it would be built

- The `cliImport*` functions of `compiler/cli.vl` find a clause's parts in the source text. They
  would take them from `readModClause`, and so would `compiler/dep_reach.vl:plainList`, which looks
  for the text `as`.
- The binding half replaces the import and export columns of `compiler/driver.vl` with one row per
  exported name, which an import row points at.
