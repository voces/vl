# Divergences between the oracle and tests/cases' pins

One `<case>\t<verdict>\t<family>` line each, in one file per family (`scripts/oracle/lists.ts`),
so two changes filing different families never edit one file. `oracle.ts cases` fails on a
divergence not listed here and on a line that no longer diverges, so the list only shrinks;
`oracle.ts cases --write-baseline` rewrites the files. A family names the mechanism (`oracle:` the
oracle lacks a rule the compiler implements by a ruling, `spec:` the spec is silent, `D<id>` a
filed row, `pin:` a wrong pin). A `msg:` family is grouped by the oracle's fault message, not by
an ablation.

## Families ablated out of `msg:oracle-delivery-conversion`

Each cell was delta-debugged to a minimal witness (a line stays removed only while VL still runs
and the oracle's fault message holds), then each family was confirmed by the probe below, which VL
runs and the oracle faults on. VL is right in every one; the row or ruling it follows is named.

| family | what VL does that the oracle does not | VL follows | probe |
|---|---|---|---|
| `literal-typed-by-later-uses` | (added cells) a literal-built value is typed by every use, so a readonly or wider binding converts a copy rather than re-typing it | T2.5, D3246 | `const y = [5, 2]`, `let d: readonly f64[] = y`, `h(y)` with `h(v: i32[])` |
| `type-parameter-bound-by-destination` | (added cells) a call's `T` is bound by its destination | the existing family | `const hs: f32[] = filled(4, 0.0)` |
| `literal-through-hole-param-at-callee-type` | a literal handed through a hole parameter is typed at the callee's parameter | D3225, D3226 | `function apply(h, v) { return h(v) }` then `apply((x: f32) => x, 3)` |
| `numeric-literal-union-converts-exactly-to-float` | a numeric literal union, or a join holding a wide literal, converts to a float when every member is exact | D3516, D3530, D9492, D5712 | `type N = 1 \| 2`, `const a: N = 2`, `const v: f32 = a` |

`literal-typed-by-later-uses`, `literal-through-hole-param-at-callee-type` and
`numeric-literal-union-converts-exactly-to-float` need the oracle to read T2.5 typing; they are
larger and wait on a ruling.
