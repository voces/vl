# Type answers for a reader (`type-query`)

[Architecture](README.md) › `type-query`

**Status:** partial

**Invariant.** The type text hover prints for a binding, a member access, a record field
declaration, a `type` name or a builtin, and the text `vl type` prints, are both
`symHoverAnswerAtTok` of the name's token over one symbol check. The two surfaces therefore print
the same type for the same name, by construction.

## Prevents by construction

A CLI that reports a type the editor does not show, or the reverse: a second renderer, a second
choice of which rung answers (binding, member access, `type` name), or a second filter for
renderings that are not types (`<error>`, `<?>`).

## How it works

**One check.** `checkSrcSym` checks the file, its imports included, with the symbol tables on and
no emit. It fills the occurrence table (`symOcc*`: each identifier's token, the binding it resolves
to, whether it is the declaration), the binding types and the member-access table. A read the
walk answers without visiting its name (from a narrowed path, in a dead branch) takes the
declaration the binder gave it (`symSettle` over `identDeclOf`). `symIsDecl` also marks a token
that names a record's field and a variable at once (`{ a }`), which rename reads. Nothing reads
the tables to decide code generation, so filling them cannot change a build.

**One ladder, keyed by the token.** `symHoverAnswerAt(line, col)` finds the entry module's word
token covering the position (`symWordTokAt`, end-inclusive) and asks `symHoverAnswerAtTok` of it.
Every rung looks its answer up by that token: the occurrence recorded at it, the member access
whose property name it is, the record field it declares (`symFieldOwnerOfTok`, recorded by the
checker's declaration pass), the user `type` it spells, the builtin it names (`builtinDetailOf`,
the table completion lists). An answer is therefore a function of the
token, never of the column inside it, and an imported module's token at the same coordinates is
never consulted. The ladder answers with the first rung that renders a type a person could write:
the binding (which prefers a flow narrowing in force there and shows a function with its parameter
names), then the member access, then the record field declaration, then the user `type` name,
then the builtin. Every rung renders through the user pathway (`tyToStrUser`), never the canonical spelling, and
under the reader's rendering (`tyReaderBegin`/`tyReaderEnd`, entered only by `symHoverAnswerAt`):
- unfilled inference holes print as letters (`A`, `B`, …), consistent per hole within one answer (diagnostics/inlay/completion keep `_`);
- functions include parameter names (declared, callback annotation, lambda-bound) and explicit `<T>` generics;
- renderings longer than 100 characters break before the outermost `=>`;
- un-annotated string `const`s render as `string` (exact value belongs to hover's constant line); no elision.
The seed exports it as `hoverTypeStrAt`; the language server's hover prints that export's answer as given,
with no rung or filter of its own. The answer carries the rung that gave it, and `vl type` reads
that for the record's kind, so the label and the type come from one decision.

**One listing per file.** `vl type` (`compiler/cli_type.vl`) adds no type logic. After the check
it writes the file's listing: one row per entry word token the ladder answers for or that declares
a name (a binding's declaration, a `type` declaration or one of its fields, whose path is
`Type.field`), holding the ladder's answer at that
token, the token's span, and the path and kind of the declaration it names. A path is the
declaration's name behind the names of the declarations whose nodes enclose it (`fn.local`,
`foos.v`). Every query is a filter over the rows:

- a name selects the declaration rows whose path it is a dot-separated suffix of, so a bare name
  finds a local too;
- `--at L:C` selects the row whose token covers the position, end-inclusive, which is the token
  hover's position form finds, so a use answers as hover on it does;
- no query selects every declaration row.

Positions are 1-based lines and byte columns, as `vl check` reports them.

**The new core makes its own rows** (`VL_CORE=new`). `compiler/core_listing.vl` asks `core/editor.vl:saidAt` of each
name, which is what a hover shows there, and takes the paths and kinds from the syntax tree
(`core/declared.vl`). The listing's text, its filters and its words are the same. `driver.vl:checkedTypeRows` gives the
command line the rows of the core in use; today's are `check_type_rows.vl:typeRows`.

**The listing is cached per file, by the seed.** The listing depends on the file and its import
closure, never on the query. The seed asks the host for it first (`CMD_CACHE_GET`, kind `type`,
keyed on the file as given; the host adds the seed, the root and the cwd). A hit is filtered
directly. On a miss the host records every module read while the seed checks the file and writes
the listing, and the seed hands it back (`CMD_CACHE_PUT`) to be stored under those reads, then
filters it. With the cache off every lookup misses, so a cached answer and a fresh one are the same
rows through one path, and verify mode compares a hit with the listing a fresh check writes. The
host serves the effect and decides nothing.

## Gaps

- A member call on a type parameter (`x.tag()`) is recorded as a use of the function `tag`, though
  a caller's record may answer it with a field `tag`. Renaming the function renames that call.
- An exact constant: hover leads with its value, and at a use with the type that read took
  (`lbiConstUseTy`), which is not the ladder's answer.
- Inlay hints and completion detail render a binding's type through their own queries
  (`symInlay*`, `symBindTypeStr`), not through the ladder.
- The host keeps its own copy of the no-type sentinels (`ABSENT_TYPE_MARKERS`) for inlay hints
  and completion detail; a seed export of the test removes it.
- An imported name, a `type` declared inside a function: not reachable by name, since neither is a
  declaration row (no rung answers at a local type's name; an import's name is its module's). A
  local type's fields are, behind its function's path (`f.Loc.lx`).
- A field of a generic, intersected, union-member, array-suffixed or nested inline record body: no
  rung answers at its declaration, so it has no row, since only a concrete `{…}` body's fields are
  recorded.
- The builtin rung answers a word spelled like a builtin whatever it is (an object key `print`),
  as hover's host-side rung did before it moved into the ladder; a builtin the checker resolved
  would answer only where the name means the builtin.

## Interface

- Producer: the checker's symbol tables, under `checkSrcSym`.
- Owner of the answer: `compiler/check_query.vl:symHoverAnswerAtTok`, reached from a position
  through `compiler/check_query.vl:symWordTokAt`.
- Readers: `compiler/driver.vl:hoverTypeStrAt` (the seed export hover reads,
  `lsp/src/wasmChecker.ts`) and `compiler/check_type_rows.vl:typeRows`. `cli_type.vl:typeListing` writes its rows, and
  `compiler/cli_type.vl:typeByNames` and `compiler/cli_type.vl:typeAt` filter them (`vl type`,
  driven by `compiler/cli.vl:cliTypeServe`).

## How it is checked

`tests/vl-scripts/vl_type.test.vl` pins `vl type`'s records for inferred cases (an un-annotated
lambda, a generic function, a local reached by its path, a type, a member, a builtin and a `--at`
use), and that an imported module's token never answers for the entry.
`tests/vl/compile_cache_check.test.vl` pins the listing's cache: another query on the file hits,
verify mode agrees, and an edited import misses. The LSP's hover suite pins hover's text through
the same export.
