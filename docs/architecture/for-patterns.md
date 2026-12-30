# Record patterns in `const`, `let` and `for` (`for-patterns`)

[Architecture](README.md) › `for-patterns`

**Status:** built

**Spec:** [statements.md S2.6](../spec/statements.md#s2-6).

**Invariant.** A pattern is a spelling of field reads of one value, evaluated once: each name is
bound exactly as `const n = v.f` (or `let`, or a `for` element) would bind it.

## How it works

The parser keeps a pattern as written (`compiler/parser.vl:parseLetPattern`,
`compiler/parser.vl:parsePatternFields`), and `compiler/lower_syntax.vl:lowerSyntax` lowers it at the
end of the parse. A pattern becomes one temporary and one ordinary `kw name = temp.field` declaration
for each name, anchored at the name's token (`compiler/ast.vl:mkDeclNameTok`). The temporary is spelled
as the pattern, whose braces and blanks no user name can have.

- A `const` or `let` pattern is `RecPat`; its bindings go right after its statement in every statement
  list, a recovered body of one statement included. A `for` pattern is `ForPat`; its bindings go at the
  head of the loop's body.
- Under `export`, the bindings are exported and never the temporary. The driver's scan of the tokens
  records the names (`compiler/driver.vl:modExportPattern`).

Every pass after the parser sees only the lowered form. `vl fmt` alone reads the written one, on the
tree before it is lowered (`compiler/format.vl:letViewOf`, `compiler/format.vl:forViewOf`). Lints that
reason about one binding skip the generated ones (`prefer-const`).

## Prevents by construction

A pattern name whose type or narrowing differs from the field read it stands for; a binding that
can fail; a hidden temporary that captures or is captured by a user name.
