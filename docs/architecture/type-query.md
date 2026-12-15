# Type answers for a reader (`type-query`)

[Architecture](README.md) › `type-query`

**Status:** built

**Invariant.** Every person-facing answer to "what type is the name here" (editor hover and
`vl type`) is one function of one symbol check: the ladder `symHoverTypeAt` evaluated at the
name's position. The two surfaces therefore print the same type text for the same name, by
construction.

## Prevents by construction

A CLI that reports a type the editor does not show, or the reverse: a second renderer, a second
choice of which rung answers (binding, member access, `type` name), or a second filter for
renderings that are not types (`<error>`, `<?>`).

## How it works

**One check.** `checkSrcSym` checks the file, its imports included, with the symbol tables on and
no emit. It fills the occurrence table (`symOcc*`: each identifier's token, the binding it resolves
to, whether it is the declaration), the binding types and the member-access table. Nothing reads
the tables to decide code generation, so filling them cannot change a build.

**One ladder.** `symHoverTypeAt(line, col)` answers with the first rung that renders a type a
person could write: the binding under the cursor (`symTypeStrAt`, which prefers a flow narrowing
in force there and shows a function with its parameter names), then the member access
(`symMemTypeStrAt`), then the user `type` name (`symTypeAliasAt`). Every rung renders through the
user pathway (`tyToStrUser`), never the canonical spelling. The seed exports it as
`hoverTypeStrAt`; the language server's hover reads that export, and only the rungs that are not
types (an exact constant's value, a builtin's signature) stay in the host.

**Positions from names.** `vl type` (`compiler/cli_type.vl`) adds no type logic. It turns a query
into positions and asks the ladder at each:

- a name is matched against each entry-module declaration's dotted path, the declaration's name
  behind the names of the declarations whose nodes enclose it (`fn.local`, `foos.v`); a query
  matches a path it is a dot-separated suffix of, so a bare name finds a local too;
- `--at L:C` asks at that position directly, so a use answers as hover on it does;
- no query lists every declaration in the entry module, each with the path that names it.

The record carries the name, path, kind (the binding kind the checker recorded), hover's type text
and the name's span.

## Interface

- Producer: the checker's symbol tables, under `checkSrcSym`.
- Owner of the answer: `compiler/check_query.vl:symHoverTypeAt`.
- Readers: `compiler/driver.vl:hoverTypeStrAt` (the seed export hover reads,
  `lsp/src/wasmChecker.ts`) and `compiler/cli_type.vl:typeByNames` / `compiler/cli_type.vl:typeAt`
  (`vl type`, driven by `compiler/cli.vl:cliTypeAnswer`).

## How it is checked

`tests/vl-scripts/vl_type.test.vl` pins `vl type`'s records for inferred cases (an un-annotated
lambda, a generic function, a local reached by its path, a member and a `--at` use). The LSP's
hover suite pins hover's text through the same export.
