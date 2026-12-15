# Type answers for a reader (`type-query`)

[Architecture](README.md) › `type-query`

**Status:** partial

**Invariant.** The type text hover prints for a binding, a member access or a `type` name, and
the text `vl type` prints, are both `symHoverTypeAt` evaluated at the name's position over one
symbol check. The two surfaces therefore print the same type for the same name, by construction.

## Prevents by construction

A CLI that reports a type the editor does not show, or the reverse: a second renderer, a second
choice of which rung answers (binding, member access, `type` name), or a second filter for
renderings that are not types (`<error>`, `<?>`).

## How it works

**One check.** `checkSrcSym` checks the file, its imports included, with the symbol tables on and
no emit. It fills the occurrence table (`symOcc*`: each identifier's token, the binding it resolves
to, whether it is the declaration), the binding types and the member-access table. Nothing reads
the tables to decide code generation, so filling them cannot change a build.

**One ladder, keyed by the token.** `symHoverAnswerAt(line, col)` finds the entry module's word
token covering the position (`symWordTokAt`, end-inclusive) and asks `symHoverAnswerAtTok` of it.
Every rung looks its answer up by that token: the occurrence recorded at it, the member access
whose property name it is, the user `type` it spells. An answer is therefore a function of the
token, never of the column inside it, and an imported module's token at the same coordinates is
never consulted. The ladder answers with the first rung that renders a type a person could write:
the binding (which prefers a flow narrowing in force there and shows a function with its parameter
names), then the member access, then the user `type` name. Every rung renders through the
user pathway (`tyToStrUser`), never the canonical spelling, and under the reader's rendering
(`tyReaderBegin`), whose rule is [type-rendering](../internals/type-rendering.md). The seed
exports it as `hoverTypeStrAt`; the language server's hover prints that export's answer as given,
with no rung or filter of its own. The answer carries the rung that gave it, and `vl type` reads
that for the record's kind, so the label and the type come from one decision.

**Tokens from names.** `vl type` (`compiler/cli_type.vl`) adds no type logic. It turns a query
into tokens and asks the ladder at each:

- a name is matched against each entry-module value binding's dotted path, the declaration's name
  behind the names of the declarations whose nodes enclose it (`fn.local`, `foos.v`); a query
  matches a path it is a dot-separated suffix of, so a bare name finds a local too;
- `--at L:C` asks at that position directly, so a use answers as hover on it does;
- no query lists every value binding in the entry module, each with the path that names it.

Positions are 1-based lines and byte columns, as `vl check` reports them.

The record carries the name, path, kind (the binding kind the checker recorded), hover's type text
and the name's span.

## Gaps

- An exact constant: hover leads with its value, and at a use with the type that read took
  (`lbiConstUseTy`), which is not the ladder's answer.
- A builtin: hover prints its signature from the host's builtin table; `vl type` answers nothing.
- Inlay hints and completion detail render a binding's type through their own queries
  (`symInlay*`, `symBindTypeStr`), not through the ladder.
- The host keeps its own copy of the no-type sentinels (`ABSENT_TYPE_MARKERS`) for inlay hints
  and completion detail; a seed export of the test removes it.
- A `type` declaration, a record field, an imported name: not reachable by name, since the symbol
  tables record value bindings only (`--at` answers a `type` name).

## Interface

- Producer: the checker's symbol tables, under `checkSrcSym`.
- Owner of the answer: `compiler/check_query.vl:symHoverAnswerAtTok`, reached from a position
  through `compiler/check_query.vl:symWordTokAt`.
- Readers: `compiler/driver.vl:hoverTypeStrAt` (the seed export hover reads,
  `lsp/src/wasmChecker.ts`) and `compiler/cli_type.vl:typeByNames` / `compiler/cli_type.vl:typeAt`
  (`vl type`, driven by `compiler/cli.vl:cliTypeAnswer`).

## How it is checked

`tests/vl-scripts/vl_type.test.vl` pins `vl type`'s records for inferred cases (an un-annotated
lambda, a generic function, a local reached by its path, a member and a `--at` use). The LSP's
hover suite pins hover's text through the same export.
