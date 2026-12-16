# Typed findings (`findings`)

[Architecture](../README.md) › [Proposals](README.md) › `findings`

**Status:** planned.

**Spec it would change:** none. [diagnostics.md D3.1](../../spec/diagnostics.md#d3-1) already
defines a finding (a warning, info or hint with a stable `code`) and lists the codes; this page
decides only where a finding that needs a fact is raised.

**Invariant.** Every finding is one row of one table (code, place, message), and its severity is
read from the code. A finding whose condition reads a type or a write set is raised by the checker
where that fact is decided; the lint pass reads syntax only.

## Prevents by construction

A finding whose syntactic guess disagrees with the checker's type (a `match` advised over a subject
`match` refuses, an `f64` or a union); a finding that names a different severity on two surfaces;
a lint rule that reports differently on a checked tree and on a re-parse, since the lint pass runs
over either (`compiler/driver.vl:lintSrcRun`).

## Interface

- **Producer, typed findings:** one entry, `recordFinding(ix, code, msg)`, the generalisation of
  `compiler/check_side_rows.vl:recordTestWarning` (once per token and code, never on a generated
  token). A typed rule judges its condition outside an elaboration, as
  `compiler/check_operators.vl:fractionExactCastNote` does, so an instance raises nothing its
  template did not. Its rows are the table `recordTestWarning` fills today.
- **Producer, severity:** one table from code to severity, the codes D3.1 lists, read by every
  surface; no reader names a severity of its own.
- **Producer, syntactic findings:** `compiler/lint.vl`, unchanged, for a rule that reads syntax
  alone.
- **Readers:** the CLI's report rows (`compiler/cli.vl`, which today gives each checker side table
  a severity in its own loop), `--json`, and the LSP, through the driver's accessors.

## How it would be built

1. The checker's side tables that carry a finding (the dead-`??` and test table, the
   redundant-annotation table, the inferred-export table) fold into the one table, and the CLI's
   per-table loops into one loop over it, severity from the code.
2. A lint rule that needs a fact moves to the checker whole, at the node where the fact is
   decided; no rule is split between a syntactic guess and a typed filter.
   - `prefer-match` (`compiler/lint.vl:preferMatchVisit`) moves to the `if` chain's check, and
     reads its subject's checked type: an integer, string or char subject is advised, any other
     is not.
   - A map used as a set is raised at the map binding once its writes are known: its value type is
     `boolean`, and every write stores `true`. It reads the write enumeration of
     [`write-sites`](write-sites.md), so it waits on that page's producers.
3. A checker finding keeps the corpus's grading: `@hint`, `@info` and `@warning` already grade a
   finding by its text, whichever pass raised it. No gate is added.

## Prior art

Clippy splits its lints into early passes, over the syntax tree, and late passes, over the typed
tree, and a rule that needs a type is a late lint. typescript-eslint marks a rule that needs type
information and runs it only with the checker's program. Go's `vet` analyzers read `go/types`. Each
keeps one report format and one severity per rule.

## Cost and reversibility

A finding moved to the checker runs once per check, not per lint run, and costs what its condition
costs. The lint entry (`compiler/driver.vl:lintSrc`), where no check banked a tree, reports only
the syntactic findings. Folding the side tables is a two-way door; moving a rule is reversible rule
by rule.

## Open questions

1. Whether the lint entry should run the checker when no check banked a tree, or leave typed
   findings to `vl check` and the LSP's checked tree.
