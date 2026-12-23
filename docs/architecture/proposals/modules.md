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
  `compiler/parser.vl:parseModClause` reports what the clause lacks.
- `compiler/driver.vl:modExportDeclName` finds the name an `export` declaration gives, for the graph
  and for `check --fix`.

## How it would be built

- `readModClause` has two recoveries inside `{ … }`, chosen by `graph`: the graph reads a list to its
  first `}`, and the parser counts nested braces and stops at a statement keyword. When the parser
  refuses whatever is not a name, an alias or a comma in a list, one recovery serves both.
- `compiler/format.vl:fmtImport` and the `cliImport*` functions of `compiler/cli.vl` find a clause's
  parts in the source text. Each would take them from `readModClause`; the formatter comes first,
  since it holds the tokens.
- The binding half replaces the import and export columns of `compiler/driver.vl` with one row per
  exported name, which an import row points at.

## Open questions

- Whether a clause with stray tokens between `}` and its path is refused.
