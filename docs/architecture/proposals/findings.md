# Findings (`findings`)

[Architecture](../README.md) › [Proposals](README.md) › `findings`

**Status:** planned. Built: the severity table (`compiler/finding_sev.vl:findingSeverity`) over
the `rcoal` codes, refused for an unlisted code at `compiler/check_side_rows.vl:recordTestWarningAt`,
read by the CLI's row for that table and by the LSP (`lsp/src/wasmChecker.ts`) through the seed's
`rcoal*` and `findingSev*` exports; `prefer-match` in the checker
(`compiler/check_match.vl:preferMatchJudge`). The redundant-annotation, inferred-export and `isval`
tables and the lint's literals keep their own severities, and the other rules are not moved.

**Spec it would change:** [diagnostics.md D3.1](../../spec/diagnostics.md#d3-1)'s code table gains
`same-type-members`, `test-cannot-tell`, `deep-record-compare`, `non-home-to-string` and
`collapsed-arm-value-test`, each with a severity (spec-reviewer applies). D3.1 defines a finding
(a warning, info or hint with a stable `code`) and lists the codes;
[D1.3](../../spec/diagnostics.md#d1-3) says taking a finding's advice never changes what a program
means. This page decides where a finding is decided and how its severity is set.

**Invariant.** A finding is decided once, by the phase that decides the fact its condition reads,
and its severity is a function of its code.

[`refusals`](../refusals.md) owns errors and the report's ordering; this page owns how a non-error
finding is produced and how its severity is set.

## Prevents by construction

A finding whose syntactic guess disagrees with the checker's fact (a `match` advised over a subject
`match` refuses, an `f64` or a union); a finding that names a different severity on two surfaces;
a rule that reports differently on a checked tree and on a re-parse, since the lint pass runs over
either (`compiler/driver.vl:lintSrcRun`).

## Interface

- **Producer, a finding the checker decides:** one entry, `recordFinding(ix, code, msg)`, the
  generalisation of `compiler/check_side_rows.vl:recordTestWarning` (once per token and code, never
  on a generated token), into one table. A typed rule judges its condition outside an elaboration,
  as `compiler/check_operators.vl:fractionExactCastNote` does. Its rows roll back with a speculative
  check, as the `rcoal` rows do today.
- **A finding over a binding's values** is decided once every function's names are bound
  (`compiler/check_operators.vl:settleFractionCasts`), and reads the binding's write set from
  [`write-sites`](write-sites.md) (`cwBindingWrittenValues`), never a list of its own. The casts it
  holds do not roll back with a speculative check; the per-token dedup makes a revisit harmless.
- **Producer, a finding the syntax decides:** `compiler/lint.vl`, once the rules below that read a
  checked fact leave it.
- **Producer, severity:** one table from code to severity. A code it does not list is a defect the
  table refuses, so every code a finding carries is listed in D3.1.
- **Readers:** the CLI's report rows (`compiler/cli.vl:cliStreamRows` and the row-text reader
  `compiler/driver.vl:wiRowTextsIn`), `--json`, and the LSP through driver accessors over the one
  table. A null-handling finding's condition is read from [`narrow`](narrow.md); a write set's from
  [`write-sites`](write-sites.md).
- **Not advised:** a finding whose condition a producer answers "unknown" (an open subject, a write
  the enumeration cannot evaluate) is not raised, so taking its advice cannot change meaning (D1.3).

## How it would be built

1. The LSP reads the one table through new driver accessors first. Today it reads only the lint
   sink and the error stream (`lsp/src/wasmChecker.ts`), so a rule moved before this step would lose
   its editor surface.
2. The checker's four finding tables fold into one, with the CLI's per-table loops in
   `cliStreamRows` into one loop, severity from the code:
   - `rcoal`, written by `recordTestWarning` and directly (`dead-coalesce-default` in
     `compiler/check_coal.vl`; `dead-non-null-assertion`, `dead-null-test` and
     `recordDeepRecordEq` in `compiler/check_side_rows.vl`, the last deduplicated per token alone);
   - the redundant-annotation table, suppressed in a pre-pass (`compiler/check_top_level.vl`);
   - the inferred-export table;
   - the `isval` table, whose code is re-derived from whether its message is empty.
3. Every place that names a severity of its own reads the table: the lint call sites' literals and
   the CLI's default for an empty one, `fix-declined` in `compiler/cli.vl`, the hints
   `lsp/src/moduleGraph.ts` mints, and `asSeverity`'s fallback in `lsp/src/wasmChecker.ts`. The codes
   `rcoal` and `isval` carry beyond D3.1's list (`same-type-members`, `test-cannot-tell`,
   `deep-record-compare`, `non-home-to-string`, `collapsed-arm-value-test`) are listed there,
   which is a spec change.
4. A lint rule that reads a checked fact moves to the checker whole, at the node where the fact is
   decided; none is split between a syntactic guess and a typed filter:
   - the rules over the banks `compiler/driver.vl:plusLinksFor` hands the lint
     (`lintSetPlusLinks` for `prefer-interpolation`, `lintSetStrIndexes` for
     `byte-as-code-point`, `lintSetScalarReads` for `unused-pure-expression`), each with the
     syntactic stand-in it uses when no check banked a tree, and the never-returning calls the lint
     reads by declaration (`markNeverCallsByDecl`);
   - `prefer-match` (`compiler/check_match.vl:preferMatchJudge`), judged at a chain's head where
     `compiler/check_match.vl:matchLitPatAdmits` admits each literal in the vocabulary the `match`
     dispatch picks for the subject (`matchArmVocab`, a narrowed single member taking its own
     literal patterns; the hint asks with no type arm), with the integer arm's own fit test
     (`intArmLitFits`). Not `compiler/check_match.vl:matchScrutKindOk`, which also admits a union
     whose patterns are types. An open subject (a hole or a type parameter) is not advised;
   - a map used as a set, raised at the map binding: its value type is `boolean` and every write
     [`write-sites`](write-sites.md) enumerates stores `true`. A map any write leaves unknown (an
     escape, a write through a call, another module's write) is not advised. It waits on that
     page's producers.
5. A checker finding keeps the corpus's grading: `@hint`, `@info` and `@warning` grade a finding by
   its text, whichever pass raised it. No gate is added.

## Prior art

Clippy splits its lints into early passes, over the syntax tree, and late passes, over the typed
tree, and a rule that needs a type is a late lint. typescript-eslint marks a rule that needs type
information and runs it only with the checker's program. Go's `vet` analyzers read `go/types`. Each
keeps one report format and one severity per rule.

## Cost and reversibility

A finding moved to the checker runs once per check, not per lint run, and costs what its condition
costs. The lint entry (`compiler/driver.vl:lintSrc`), where no check banked a tree, reports only the
syntactic findings. Folding the tables is a two-way door; moving a rule is reversible rule by rule.

## Open questions

1. Whether the lint entry should run the checker when no check banked a tree, or leave the checker's
   findings to `vl check` and the LSP's checked tree. Today it leaves them: the lint entry no longer
   reports `prefer-match`.
