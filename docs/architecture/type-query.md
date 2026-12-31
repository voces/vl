# Type answers for a reader (`type-query`)

[Architecture](README.md) › `type-query`

**Status:** partial

**Invariant.** The type text that hover prints for a binding, a member access, a record's field, a `type` name or a
builtin, and the text that `vl type` prints, are both `compiler/core/editor.vl:saidAt` of the name's token over one
checked program. So the two print the same type for the same name.

## Prevents by construction

A command line that reports a type the editor does not show, or the reverse: a second renderer, or a second choice of
what a name at a place means.

## How it works

**The core makes the rows.** `compiler/core_listing.vl` asks `saidAt` of each name of the file, which is what a hover
shows there ([what the editor asks](core/editor.md)), and takes the paths and kinds from the syntax tree
(`compiler/core/declared.vl`), so a declaration that no walk meets has a row too, with no type. A path is the declaration's name behind the names of the declarations that enclose it
(`fn.local`, `foos.v`, `Type.field`).

**One listing per file.** `vl type` (`compiler/cli_type.vl`) adds no type logic. Every query is a filter over the rows:

- a name selects the declaration rows whose path it is a dot-separated suffix of, so a bare name
  finds a local too;
- `--at L:C` selects the row whose token covers the position, end-inclusive, which is the token that
  hover's position form finds, so a use answers as hover on it does;
- no query selects every declaration row.

Positions are 1-based lines and byte columns, as `vl check` reports them.

**The listing is cached per file, by the seed.** The listing depends on the file and its import
closure, never on the query. The seed asks the host for it first (`CMD_CACHE_GET`, kind `type`,
keyed on the file as given; the host adds the seed, the root and the cwd). A hit is filtered
directly. On a miss the host records every module read while the seed checks the file and writes
the listing, and the seed hands it back (`CMD_CACHE_PUT`) to be stored under those reads, then
filters it. With the cache off every lookup misses, so a cached answer and a fresh one are the same
rows through one path, and verify mode compares a hit with the listing a fresh check writes. The
host serves the effect and decides nothing.

## Gaps

- An imported name and a `type` declared inside a function are not reachable by name, since neither is a declaration row.
- The host keeps its own copy of the no-type sentinels (`ABSENT_TYPE_MARKERS`) for inlay hints
  and completion detail; a seed export of the test removes it.

## Interface

- **Producer:** `compiler/core/editor.vl:saidAt`.
- **Readers:** `compiler/core_ask.vl:coreHoverAt` (hover, through `lsp/src/wasmChecker.ts`) and `compiler/core_listing.vl`.
  `compiler/cli_type.vl:typeByNames` and `compiler/cli_type.vl:typeAt` filter the rows (`vl type`, driven by
  `compiler/cli.vl:cliTypeServe`).

## How it is checked

`tests/vl-scripts/vl_type.test.vl` pins `vl type`'s records for inferred cases (an un-annotated
lambda, a generic function, a local reached by its path, a type, a member, a builtin and a `--at`
use), and that an imported module's token never answers for the entry.
`tests/vl/compile_cache_check.test.vl` pins the listing's cache: another query on the file hits,
verify mode agrees, and an edited import misses. The LSP's hover suite pins hover's text through
the same export.
