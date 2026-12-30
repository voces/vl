# Spec coverage

[Architecture](README.md) › spec coverage

This page maps every rule anchor of the language spec (`docs/spec/`) to the mechanism that implements
it, or that should. The rows a change touches name its spec rules and mechanisms. `tests/vl-scripts/spec_coverage.test.vl`
fails when a spec rule has no row here, or a row names a missing rule or disagrees with the mechanism table.

## Status

- **owned**: the mechanism's invariant decides the rule's fact. The rule may still have open
  defects; they are holes in that invariant.
- **partial**: the mechanism carries part of the rule (usually its lowering or representation),
  and no page states the producer of the rest (usually the check-side decision).
- **planned**: the owning mechanism is a proposal. Status here follows where the mechanism's page
  lives, not how much of it is built; the mechanism table in the README gives the build status.
- **unowned**: no page states the rule. The mechanism column names the one that should own it,
  an existing page to extend or an id under [To propose](#to-propose).
- **review**: a std contract held by the std review (`docs/internals/std-api-review.md`), not by a compiler mechanism.

A rule moves from unowned to owned in the change that states it on its mechanism's page.

## <a id="to-propose"></a>To propose

Mechanisms that unowned rules need and that have no page yet, each with the invariant it would hold. Each becomes a
proposal under [`proposals/`](proposals/README.md), and its row leaves this list in the same change.

| id | invariant |
|---|---|
| `syntax` | every token sequence is lexed and parsed by one lexer and one parser, and a program the grammar refuses is refused there with a parse error naming the rule |
| `capture` | a binding a closure captures is one cell that every reader and writer shares, and a binding declared in a loop body gets a fresh cell per iteration |
| `exit-codes` | a command's exit code is a function of its diagnostics, its gate and the program's own `exit`, decided in one place |

## <a id="rules"></a>Rules

By rule, in spec order. A sub-rule with the same mechanism and status can share its rule's row.

| rule | mechanism | status |
|---|---|---|
| [L1.1](../spec/lexical.md#l1-1) | `syntax` ([to propose](#to-propose)) | unowned |
| [L1.2](../spec/lexical.md#l1-2) | `syntax` ([to propose](#to-propose)) | unowned |
| [L2.1](../spec/lexical.md#l2-1) | `syntax` ([to propose](#to-propose)) | unowned |
| [L2.2](../spec/lexical.md#l2-2) | `syntax` ([to propose](#to-propose)) | unowned |
| [L3.1](../spec/lexical.md#l3-1) | `syntax` ([to propose](#to-propose)) | unowned |
| [L3.2](../spec/lexical.md#l3-2) | `syntax` ([to propose](#to-propose)) | unowned |
| [L3.3](../spec/lexical.md#l3-3) | `syntax` ([to propose](#to-propose)) | unowned |
| [L4.1](../spec/lexical.md#l4-1) | [`core`](core/README.md) | partial |
| [L4.2](../spec/lexical.md#l4-2) | `syntax` ([to propose](#to-propose)) | unowned |
| [L4.3](../spec/lexical.md#l4-3) | `syntax` ([to propose](#to-propose)) | unowned |
| [L4.4](../spec/lexical.md#l4-4) | `syntax` ([to propose](#to-propose)) | unowned |
| [L5.1](../spec/lexical.md#l5-1) | `syntax` ([to propose](#to-propose)) | unowned |
| [L5.2](../spec/lexical.md#l5-2) | `syntax` ([to propose](#to-propose)) | unowned |
| [L5.3](../spec/lexical.md#l5-3) | `syntax` ([to propose](#to-propose)) | unowned |
| [L5.4](../spec/lexical.md#l5-4) | [`core`](core/README.md) | partial |
| [L6.1](../spec/lexical.md#l6-1) | `syntax` ([to propose](#to-propose)) | unowned |
| [L7.1](../spec/lexical.md#l7-1) | `syntax` ([to propose](#to-propose)) | unowned |
| [L7.2](../spec/lexical.md#l7-2) | `syntax` ([to propose](#to-propose)) | unowned |
| [L7.3](../spec/lexical.md#l7-3) | [`strings`](strings.md) | partial |
| [L7.3a](../spec/lexical.md#l7-3a) | [`core`](core/README.md) | partial |
| [L7.3b](../spec/lexical.md#l7-3b) | [`strings`](strings.md) | unowned |
| [L7.4](../spec/lexical.md#l7-4) | `syntax` ([to propose](#to-propose)) | unowned |
| [L8.1](../spec/lexical.md#l8-1) | `syntax` ([to propose](#to-propose)) | unowned |
| [L9.1](../spec/lexical.md#l9-1) | `syntax` ([to propose](#to-propose)) | unowned |
| [L9.2](../spec/lexical.md#l9-2) | [`core`](core/README.md) | partial |
| [T1.1](../spec/types.md#t1-1) | [`rep`](rep/README.md) | owned |
| [T1.2](../spec/types.md#t1-2) | [`core`](core/README.md) | partial |
| [T1.3](../spec/types.md#t1-3) | [`collections`](collections/README.md) | partial |
| [T1.4](../spec/types.md#t1-4) | [`rep`](rep/README.md) | partial |
| [T1.5](../spec/types.md#t1-5) | [`rep`](rep/README.md) | partial |
| [T1.6](../spec/types.md#t1-6) | [`core`](core/README.md) | partial |
| [T1.7](../spec/types.md#t1-7) | [`strings`](strings.md) | owned |
| [T2.1](../spec/types.md#t2-1) | [`core`](core/README.md) | partial |
| [T2.2](../spec/types.md#t2-2) | [`core`](core/README.md) | partial |
| [T2.3](../spec/types.md#t2-3) | [`core`](core/README.md) | partial |
| [T2.3a](../spec/types.md#t2-3a) | [`core`](core/README.md) | partial |
| [T2.3b](../spec/types.md#t2-3b) | [`core`](core/README.md) | partial |
| [T2.4](../spec/types.md#t2-4) | [`core`](core/README.md) | partial |
| [T2.5](../spec/types.md#t2-5) | [`core`](core/README.md) | partial |
| [T2.6](../spec/types.md#t2-6) | [`core`](core/README.md) | partial |
| [T2.7](../spec/types.md#t2-7) | [`core`](core/README.md) | partial |
| [T2.8](../spec/types.md#t2-8) | [`core`](core/README.md) | partial |
| [T3.1](../spec/types.md#t3-1) | [`core`](core/README.md) | partial |
| [T3.1a](../spec/types.md#t3-1a) | [`core`](core/README.md) | partial |
| [T3.2](../spec/types.md#t3-2) | [`core`](core/README.md) | partial |
| [T3.3](../spec/types.md#t3-3) | [`core`](core/README.md) | partial |
| [T3.4](../spec/types.md#t3-4) | [`core`](core/README.md) | partial |
| [T3.5](../spec/types.md#t3-5) | [`core`](core/README.md) | unowned |
| [T3.6](../spec/types.md#t3-6) | [`core`](core/README.md) | partial |
| [T3.7](../spec/types.md#t3-7) | [`core`](core/README.md) | partial |
| [T4.1](../spec/records.md#t4-1) | [`core`](core/README.md) | partial |
| [T4.2](../spec/records.md#t4-2) | [`core`](core/README.md) | partial |
| [T4.3](../spec/records.md#t4-3) | [`core`](core/README.md) | partial |
| [T4.4](../spec/records.md#t4-4) | [`core`](core/README.md) | partial |
| [T4.5](../spec/records.md#t4-5) | [`core`](core/README.md) | partial |
| [T4.5a](../spec/records.md#t4-5a) | [`core`](core/README.md) | partial |
| [T4.5b](../spec/records.md#t4-5b) | [`core`](core/README.md) | partial |
| [T4.6](../spec/records.md#t4-6) | [`core`](core/README.md) | partial |
| [T4.7](../spec/records.md#t4-7) | [`rep`](rep/README.md) | partial |
| [T4.8](../spec/records.md#t4-8) | [`core`](core/README.md) | partial |
| [T4.9](../spec/records.md#t4-9) | [`core`](core/README.md) | partial |
| [T4.10](../spec/records.md#t4-10) | [`core`](core/README.md) | partial |
| [T5.1](../spec/records.md#t5-1) | [`core`](core/README.md) | partial |
| [T5.2](../spec/records.md#t5-2) | [`core`](core/README.md) | partial |
| [T5.2a](../spec/records.md#t5-2a) | [`core`](core/README.md) | partial |
| [T5.3](../spec/records.md#t5-3) | [`core`](core/README.md) | partial |
| [T6.1](../spec/records.md#t6-1) | [`collections`](collections/README.md) | owned |
| [T6.1a](../spec/records.md#t6-1a) | [`collections`](collections/README.md) | owned |
| [T6.2](../spec/records.md#t6-2) | [`collections`](collections/README.md) | owned |
| [T6.2a](../spec/records.md#t6-2a) | [`collections`](collections/README.md) | owned |
| [T6.3](../spec/records.md#t6-3) | `syntax` ([to propose](#to-propose)) | unowned |
| [T6.4](../spec/records.md#t6-4) | `syntax` ([to propose](#to-propose)) | unowned |
| [T7.1](../spec/records.md#t7-1) | [`collections`](collections/README.md) | owned |
| [T7.2](../spec/records.md#t7-2) | [`collections`](collections/README.md) | owned |
| [T7.3](../spec/records.md#t7-3) | [`core`](core/README.md) | partial |
| [T7.4](../spec/records.md#t7-4) | [`collections`](collections/README.md) | owned |
| [T7.5](../spec/records.md#t7-5) | [`collections`](collections/README.md) | owned |
| [T8.1](../spec/functions.md#t8-1) | [`core`](core/README.md) | partial |
| [T8.2](../spec/functions.md#t8-2) | [`core`](core/README.md) | partial |
| [T8.3](../spec/functions.md#t8-3) | [`core`](core/README.md) | partial |
| [T8.4](../spec/functions.md#t8-4) | [`core`](core/README.md) | partial |
| [T9.1](../spec/functions.md#t9-1) | [`core`](core/README.md) | partial |
| [T9.2](../spec/functions.md#t9-2) | [`core`](core/README.md) | partial |
| [T9.3](../spec/functions.md#t9-3) | [`core`](core/README.md) | partial |
| [T9.4](../spec/functions.md#t9-4) | [`core`](core/README.md) | unowned |
| [T9.5](../spec/functions.md#t9-5) | [`core`](core/README.md) | partial |
| [T9.5a](../spec/functions.md#t9-5a) | [`core`](core/README.md) | partial |
| [T9.5b](../spec/functions.md#t9-5b) | [`core`](core/README.md) | partial |
| [T9.6](../spec/functions.md#t9-6) | [`core`](core/README.md) | partial |
| [T9.6a](../spec/functions.md#t9-6a) | [`core`](core/README.md) | partial |
| [T9.6b](../spec/functions.md#t9-6b) | [`core`](core/README.md) | partial |
| [T9.7](../spec/functions.md#t9-7) | [`core`](core/README.md) | partial |
| [T9.8](../spec/functions.md#t9-8) | [`core`](core/README.md) | partial |
| [T9.9](../spec/functions.md#t9-9) | [`core`](core/README.md) | partial |
| [T9.10](../spec/functions.md#t9-10) | [`core`](core/README.md) | partial |
| [T9.11](../spec/functions.md#t9-11) | [`core`](core/README.md) | partial |
| [T9.11a](../spec/functions.md#t9-11a) | [`core`](core/README.md) | partial |
| [T9.11b](../spec/functions.md#t9-11b) | [`core`](core/README.md) | partial |
| [T9.11c](../spec/functions.md#t9-11c) | [`core`](core/README.md) | partial |
| [T9.11d](../spec/functions.md#t9-11d) | [`core`](core/README.md) | partial |
| [T9.11e](../spec/functions.md#t9-11e) | [`core`](core/README.md) | partial |
| [T9.11f](../spec/functions.md#t9-11f) | [`core`](core/README.md) | partial |
| [T9.11g](../spec/functions.md#t9-11g) | [`core`](core/README.md) | partial |
| [T9.12](../spec/functions.md#t9-12) | [`core`](core/README.md) | partial |
| [T9.13](../spec/functions.md#t9-13) | [`core`](core/README.md) | partial |
| [T9.14](../spec/functions.md#t9-14) | [`core`](core/README.md) | partial |
| [T9.14a](../spec/functions.md#t9-14a) | [`core`](core/README.md) | partial |
| [T9.15](../spec/functions.md#t9-15) | [`core`](core/README.md) | partial |
| [T10.1](../spec/functions.md#t10-1) | [`core`](core/README.md) | partial |
| [T10.2](../spec/functions.md#t10-2) | [`core`](core/README.md) | unowned |
| [T11.1](../spec/functions.md#t11-1) | [`core`](core/README.md) | partial |
| [T11.2](../spec/functions.md#t11-2) | [`core`](core/README.md) | partial |
| [T11.3](../spec/functions.md#t11-3) | [`core`](core/README.md) | partial |
| [T11.4](../spec/functions.md#t11-4) | [`core`](core/README.md) | partial |
| [T11.5](../spec/functions.md#t11-5) | [`core`](core/README.md) | partial |
| [E1.1](../spec/expressions.md#e1-1) | `syntax` ([to propose](#to-propose)) | unowned |
| [E1.2](../spec/expressions.md#e1-2) | `syntax` ([to propose](#to-propose)) | unowned |
| [E1.3](../spec/expressions.md#e1-3) | `syntax` ([to propose](#to-propose)) | unowned |
| [E1.4](../spec/expressions.md#e1-4) | `syntax` ([to propose](#to-propose)) | unowned |
| [E1.5](../spec/expressions.md#e1-5) | `syntax` ([to propose](#to-propose)) | unowned |
| [E2.1](../spec/expressions.md#e2-1) | [`core`](core/README.md) | partial |
| [E2.2](../spec/expressions.md#e2-2) | [`core`](core/README.md) | partial |
| [E2.3](../spec/expressions.md#e2-3) | [`core`](core/README.md) | partial |
| [E2.4](../spec/expressions.md#e2-4) | [`core`](core/README.md) | partial |
| [E2.5](../spec/expressions.md#e2-5) | [`core`](core/README.md) | partial |
| [E2.6](../spec/expressions.md#e2-6) | [`collections`](collections/README.md) | partial |
| [E2.7](../spec/expressions.md#e2-7) | [`core`](core/README.md) | partial |
| [E3.1](../spec/expressions.md#e3-1) | [`core`](core/README.md) | partial |
| [E3.1a](../spec/expressions.md#e3-1a) | [`core`](core/README.md) | partial |
| [E3.2](../spec/expressions.md#e3-2) | [`core`](core/README.md) | partial |
| [E3.3](../spec/expressions.md#e3-3) | [`core`](core/README.md) | partial |
| [E3.4](../spec/expressions.md#e3-4) | [`core`](core/README.md) | partial |
| [E4.1](../spec/expressions.md#e4-1) | [`core`](core/README.md) | partial |
| [E4.2](../spec/expressions.md#e4-2) | [`stackify`](stackify.md) | owned |
| [E5.1](../spec/expressions.md#e5-1) | [`core`](core/README.md) | partial |
| [E6.1](../spec/expressions.md#e6-1) | [`core`](core/README.md) | partial |
| [E6.2](../spec/expressions.md#e6-2) | [`core`](core/README.md) | partial |
| [E7.1](../spec/expressions.md#e7-1) | [`core`](core/README.md) | partial |
| [E7.2](../spec/expressions.md#e7-2) | [`core`](core/README.md) | partial |
| [E7.3](../spec/expressions.md#e7-3) | [`core`](core/README.md) | partial |
| [E8.1](../spec/expressions.md#e8-1) | [`core`](core/README.md) | partial |
| [E8.1a](../spec/expressions.md#e8-1a) | [`core`](core/README.md) | partial |
| [E8.2](../spec/expressions.md#e8-2) | [`core`](core/README.md) | partial |
| [E8.2a](../spec/expressions.md#e8-2a) | [`core`](core/README.md) | partial |
| [E8.3](../spec/expressions.md#e8-3) | [`core`](core/README.md) | partial |
| [E8.4](../spec/expressions.md#e8-4) | [`core`](core/README.md) | partial |
| [E8.4a](../spec/expressions.md#e8-4a) | [`core`](core/README.md) | partial |
| [E8.5](../spec/expressions.md#e8-5) | [`core`](core/README.md) | partial |
| [E8.6](../spec/expressions.md#e8-6) | [`core`](core/README.md) | partial |
| [E8.6a](../spec/expressions.md#e8-6a) | [`core`](core/README.md) | partial |
| [E8.7](../spec/expressions.md#e8-7) | [`core`](core/README.md) | partial |
| [E8.8](../spec/expressions.md#e8-8) | [`core`](core/README.md) | partial |
| [E9.1](../spec/expressions.md#e9-1) | [`core`](core/README.md) | partial |
| [E9.1a](../spec/expressions.md#e9-1a) | [`core`](core/README.md) | partial |
| [E10.1](../spec/expressions.md#e10-1) | [`stackify`](stackify.md) | owned |
| [E10.2](../spec/expressions.md#e10-2) | [`stackify`](stackify.md) | owned |
| [E11.1](../spec/expressions.md#e11-1) | [`core`](core/README.md) | partial |
| [E11.2](../spec/expressions.md#e11-2) | [`core`](core/README.md) | partial |
| [E11.3](../spec/expressions.md#e11-3) | [`core`](core/README.md) | partial |
| [E11.3a](../spec/expressions.md#e11-3a) | [`core`](core/README.md) | partial |
| [E11.4](../spec/expressions.md#e11-4) | [`core`](core/README.md) | partial |
| [E11.5](../spec/expressions.md#e11-5) | `modules` | unowned |
| [E11.6](../spec/expressions.md#e11-6) | `modules` | unowned |
| [E11.7](../spec/expressions.md#e11-7) | `modules` | unowned |
| [E12.1](../spec/expressions.md#e12-1) | [`collections`](collections/README.md) | owned |
| [E13.1](../spec/expressions.md#e13-1) | [`core`](core/README.md) | partial |
| [E13.2](../spec/expressions.md#e13-2) | [`core`](core/README.md) | partial |
| [E13.2a](../spec/expressions.md#e13-2a) | [`core`](core/README.md) | partial |
| [E13.3](../spec/expressions.md#e13-3) | [`core`](core/README.md) | partial |
| [E13.4](../spec/expressions.md#e13-4) | [`core`](core/README.md) | partial |
| [E14.1](../spec/expressions.md#e14-1) | [`core`](core/README.md) | partial |
| [E14.2](../spec/expressions.md#e14-2) | `capture` ([to propose](#to-propose)) | unowned |
| [E15.1](../spec/expressions.md#e15-1) | [`collections`](collections/README.md) | owned |
| [E15.2](../spec/expressions.md#e15-2) | [`collections`](collections/README.md) | unowned |
| [E15.3](../spec/expressions.md#e15-3) | [`core`](core/README.md) | partial |
| [E16.1](../spec/expressions.md#e16-1) | `syntax` ([to propose](#to-propose)) | unowned |
| [E16.2](../spec/expressions.md#e16-2) | `syntax` ([to propose](#to-propose)) | unowned |
| [E16.3](../spec/expressions.md#e16-3) | `syntax` ([to propose](#to-propose)) | unowned |
| [E17.1](../spec/expressions.md#e17-1) | [`core`](core/README.md) | partial |
| [E17.2](../spec/expressions.md#e17-2) | [`core`](core/README.md) | partial |
| [E17.3](../spec/expressions.md#e17-3) | `syntax` ([to propose](#to-propose)) | unowned |
| [S1.1](../spec/statements.md#s1-1) | `syntax` ([to propose](#to-propose)) | unowned |
| [S1.2](../spec/statements.md#s1-2) | `syntax` ([to propose](#to-propose)) | unowned |
| [S1.3](../spec/statements.md#s1-3) | `modules` | unowned |
| [S2.1](../spec/statements.md#s2-1) | `modules` | unowned |
| [S2.2](../spec/statements.md#s2-2) | [`core`](core/README.md) | partial |
| [S2.3](../spec/statements.md#s2-3) | [`core`](core/README.md) | partial |
| [S2.3a](../spec/statements.md#s2-3a) | [`core`](core/README.md) | partial |
| [S2.4](../spec/statements.md#s2-4) | [`core`](core/README.md) | partial |
| [S2.5](../spec/statements.md#s2-5) | [`core`](core/README.md) | partial |
| [S2.6](../spec/statements.md#s2-6) | [`for-patterns`](for-patterns.md) | partial |
| [S2.7](../spec/statements.md#s2-7) | `modules` | unowned |
| [S3.1](../spec/statements.md#s3-1) | `modules` | unowned |
| [S3.2](../spec/statements.md#s3-2) | `modules` | unowned |
| [S3.2a](../spec/statements.md#s3-2a) | `modules` | unowned |
| [S3.3](../spec/statements.md#s3-3) | `modules` | unowned |
| [S3.4](../spec/statements.md#s3-4) | `modules` | unowned |
| [S3.5](../spec/statements.md#s3-5) | `syntax` ([to propose](#to-propose)) | unowned |
| [S3.6](../spec/statements.md#s3-6) | [`core`](core/README.md) | partial |
| [S4.1](../spec/statements.md#s4-1) | [`core`](core/README.md) | partial |
| [S5.1](../spec/statements.md#s5-1) | [`core`](core/README.md) | partial |
| [S5.2](../spec/statements.md#s5-2) | [`core`](core/README.md) | partial |
| [S5.3](../spec/statements.md#s5-3) | [`core`](core/README.md) | partial |
| [S5.4](../spec/statements.md#s5-4) | `capture` ([to propose](#to-propose)) | unowned |
| [S5.5](../spec/statements.md#s5-5) | [`collections`](collections/README.md) | owned |
| [S5.6](../spec/statements.md#s5-6) | [`collections`](collections/README.md) | owned |
| [S5.7](../spec/statements.md#s5-7) | [`strings`](strings.md) | owned |
| [S5.8](../spec/statements.md#s5-8) | `capture` ([to propose](#to-propose)) | unowned |
| [S6.1](../spec/statements.md#s6-1) | [`core`](core/README.md) | partial |
| [S6.2](../spec/statements.md#s6-2) | [`core`](core/README.md) | partial |
| [S6.3](../spec/statements.md#s6-3) | [`core`](core/README.md) | partial |
| [S6.4](../spec/statements.md#s6-4) | [`core`](core/README.md) | partial |
| [S7.1](../spec/statements.md#s7-1) | [`core`](core/README.md) | partial |
| [S7.2](../spec/statements.md#s7-2) | [`core`](core/README.md) | partial |
| [S7.3](../spec/statements.md#s7-3) | [`core`](core/README.md) | partial |
| [S7.4](../spec/statements.md#s7-4) | [`core`](core/README.md) | partial |
| [S7.4a](../spec/statements.md#s7-4a) | [`core`](core/README.md) | partial |
| [S7.5](../spec/statements.md#s7-5) | [`core`](core/README.md) | partial |
| [S7.6](../spec/statements.md#s7-6) | [`core`](core/README.md) | partial |
| [S7.7](../spec/statements.md#s7-7) | [`core`](core/README.md) | partial |
| [S8.1](../spec/statements.md#s8-1) | [`core`](core/README.md) | partial |
| [S8.2](../spec/statements.md#s8-2) | [`core`](core/README.md) | partial |
| [S8.2a](../spec/statements.md#s8-2a) | [`core`](core/README.md) | partial |
| [S9.1](../spec/statements.md#s9-1) | `modules` | unowned |
| [S9.2](../spec/statements.md#s9-2) | `modules` | unowned |
| [N1.1](../spec/narrowing.md#n1-1) | [`core`](core/README.md) | partial |
| [N1.2](../spec/narrowing.md#n1-2) | [`core`](core/README.md) | partial |
| [N2.1](../spec/narrowing.md#n2-1) | [`core`](core/README.md) | partial |
| [N2.2](../spec/narrowing.md#n2-2) | [`core`](core/README.md) | partial |
| [N2.2a](../spec/narrowing.md#n2-2a) | [`core`](core/README.md) | partial |
| [N2.2b](../spec/narrowing.md#n2-2b) | [`core`](core/README.md) | partial |
| [N2.3](../spec/narrowing.md#n2-3) | [`core`](core/README.md) | partial |
| [N2.4](../spec/narrowing.md#n2-4) | [`core`](core/README.md) | partial |
| [N2.5](../spec/narrowing.md#n2-5) | [`core`](core/README.md) | partial |
| [N2.6](../spec/narrowing.md#n2-6) | [`core`](core/README.md) | partial |
| [N2.7](../spec/narrowing.md#n2-7) | [`core`](core/README.md) | partial |
| [N3.1](../spec/narrowing.md#n3-1) | [`core`](core/README.md) | partial |
| [N3.2](../spec/narrowing.md#n3-2) | [`core`](core/README.md) | partial |
| [N3.3](../spec/narrowing.md#n3-3) | [`core`](core/README.md) | partial |
| [N3.4](../spec/narrowing.md#n3-4) | [`core`](core/README.md) | partial |
| [N3.5](../spec/narrowing.md#n3-5) | [`core`](core/README.md) | partial |
| [N4.1](../spec/narrowing.md#n4-1) | [`core`](core/README.md) | partial |
| [N4.2](../spec/narrowing.md#n4-2) | [`core`](core/README.md) | partial |
| [N4.3](../spec/narrowing.md#n4-3) | [`core`](core/README.md) | partial |
| [N5.1](../spec/narrowing.md#n5-1) | [`core`](core/README.md) | partial |
| [N5.1a](../spec/narrowing.md#n5-1a) | [`core`](core/README.md) | partial |
| [N5.2](../spec/narrowing.md#n5-2) | [`core`](core/README.md) | partial |
| [N5.3](../spec/narrowing.md#n5-3) | [`core`](core/README.md) | partial |
| [M1.1](../spec/modules.md#m1-1) | `modules` ([to propose](#to-propose)) | unowned |
| [M1.2](../spec/modules.md#m1-2) | `modules` ([to propose](#to-propose)) | unowned |
| [M2.1](../spec/modules.md#m2-1) | `modules` ([to propose](#to-propose)) | unowned |
| [M2.2](../spec/modules.md#m2-2) | `modules` ([to propose](#to-propose)) | unowned |
| [M2.3](../spec/modules.md#m2-3) | `modules` ([to propose](#to-propose)) | unowned |
| [M2.3a](../spec/modules.md#m2-3a) | `modules` ([to propose](#to-propose)) | unowned |
| [M2.4](../spec/modules.md#m2-4) | `modules` ([to propose](#to-propose)) | unowned |
| [M2.5](../spec/modules.md#m2-5) | `modules` ([to propose](#to-propose)) | unowned |
| [M3.1](../spec/modules.md#m3-1) | `modules` ([to propose](#to-propose)) | unowned |
| [M3.2](../spec/modules.md#m3-2) | `modules` ([to propose](#to-propose)) | unowned |
| [M3.3](../spec/modules.md#m3-3) | [`std-resolve`](std-resolve.md) | partial |
| [M3.4](../spec/modules.md#m3-4) | `modules` ([to propose](#to-propose)) | unowned |
| [M3.5](../spec/modules.md#m3-5) | `modules` ([to propose](#to-propose)) | unowned |
| [M3.6](../spec/modules.md#m3-6) | [`core`](core/README.md) | partial |
| [M3.7](../spec/modules.md#m3-7) | [`std-resolve`](std-resolve.md) | partial |
| [M4.1](../spec/modules.md#m4-1) | `modules` ([to propose](#to-propose)) | unowned |
| [M4.2](../spec/modules.md#m4-2) | `modules` ([to propose](#to-propose)) | unowned |
| [M4.3](../spec/modules.md#m4-3) | `modules` ([to propose](#to-propose)) | unowned |
| [M4.4](../spec/modules.md#m4-4) | `modules` ([to propose](#to-propose)) | unowned |
| [M4.5](../spec/modules.md#m4-5) | `modules` ([to propose](#to-propose)) | unowned |
| [M5.1](../spec/modules.md#m5-1), [M5.1a](../spec/modules.md#m5-1a) | `modules` | unowned |
| [M5.2](../spec/modules.md#m5-2) | `modules` | unowned |
| [M5.3](../spec/modules.md#m5-3), [M5.3a](../spec/modules.md#m5-3a), [M5.3b](../spec/modules.md#m5-3b) | `modules` | unowned |
| [M5.4](../spec/modules.md#m5-4) | [`core`](core/README.md) | partial |
| [M6.1](../spec/modules.md#m6-1) | `modules` ([to propose](#to-propose)) | unowned |
| [M6.2](../spec/modules.md#m6-2) | `modules` ([to propose](#to-propose)) | unowned |
| [M7.1](../spec/modules.md#m7-1) | `modules` ([to propose](#to-propose)) | unowned |
| [D1.1](../spec/diagnostics.md#d1-1) | [`core`](core/README.md) | partial |
| [D1.2](../spec/diagnostics.md#d1-2) | [`core`](core/README.md) | partial |
| [D1.3](../spec/diagnostics.md#d1-3) | [`core`](core/README.md) | partial |
| [D2.1](../spec/diagnostics.md#d2-1) | [`core`](core/README.md) | partial |
| [D2.2](../spec/diagnostics.md#d2-2) | `syntax` ([to propose](#to-propose)) | unowned |
| [D2.3](../spec/diagnostics.md#d2-3) | [`core`](core/README.md) | partial |
| [D2.4](../spec/diagnostics.md#d2-4) | [`core`](core/README.md) | partial |
| [D2.5](../spec/diagnostics.md#d2-5) | [`core`](core/README.md) | partial |
| [D2.6](../spec/diagnostics.md#d2-6) | [`core`](core/README.md) | partial |
| [D2.7](../spec/diagnostics.md#d2-7) | [`core`](core/README.md) | partial |
| [D3.1](../spec/diagnostics.md#d3-1), [D3.1a](../spec/diagnostics.md#d3-1a), [D3.1b](../spec/diagnostics.md#d3-1b), [D3.1c](../spec/diagnostics.md#d3-1c), [D3.1d](../spec/diagnostics.md#d3-1d), [D3.1e](../spec/diagnostics.md#d3-1e), [D3.1f](../spec/diagnostics.md#d3-1f) | [`core`](core/README.md) | partial |
| [D3.2](../spec/diagnostics.md#d3-2) | [`core`](core/README.md) | partial |
| [D3.3](../spec/diagnostics.md#d3-3) | [`core`](core/README.md) | partial |
| [D3.4](../spec/diagnostics.md#d3-4) | [`core`](core/README.md) | partial |
| [D3.5](../spec/diagnostics.md#d3-5) | [`core`](core/README.md) | partial |
| [D4.1](../spec/diagnostics.md#d4-1) | `exit-codes` ([to propose](#to-propose)) | unowned |
| [D4.2](../spec/diagnostics.md#d4-2) | [`core`](core/README.md) | partial |
| [D4.3](../spec/diagnostics.md#d4-3) | [`core`](core/README.md) | partial |
| [D4.4](../spec/diagnostics.md#d4-4) | [`core`](core/README.md) | partial |
| [D4.5](../spec/diagnostics.md#d4-5) | [`core`](core/README.md) | partial |
| [D4.6](../spec/diagnostics.md#d4-6) | [`core`](core/README.md) | partial |
| [D4.7](../spec/diagnostics.md#d4-7) | [`core`](core/README.md) | partial |
| [D5.1](../spec/diagnostics.md#d5-1) | `exit-codes` ([to propose](#to-propose)) | unowned |
| [D5.2](../spec/diagnostics.md#d5-2) | `exit-codes` ([to propose](#to-propose)) | unowned |
| [D6.1](../spec/diagnostics.md#d6-1) | [`core`](core/README.md) | partial |
| [D6.2](../spec/diagnostics.md#d6-2) | [`core`](core/README.md) | partial |
| [D6.3](../spec/diagnostics.md#d6-3) | [`core`](core/README.md) | partial |
| [D6.4](../spec/diagnostics.md#d6-4) | [`core`](core/README.md) | partial |
| [D6.5](../spec/diagnostics.md#d6-5) | [`collections`](collections/README.md) | owned |
| [D7.1](../spec/diagnostics.md#d7-1) | [`core`](core/README.md) | partial |
| [STD1.1](../spec/std.md#std1-1) | [`std-resolve`](std-resolve.md) | owned |
| [STD1.2](../spec/std.md#std1-2) | [`std-resolve`](std-resolve.md) | partial |
| [STD1.3](../spec/std.md#std1-3) | `modules` | unowned |
| [STD1.4](../spec/std.md#std1-4) | [`core`](core/README.md) | partial |
| [STD2.1](../spec/std.md#std2-1) | [std review](../internals/std-api-review.md) | review |
| [STD2.2](../spec/std.md#std2-2) | [std review](../internals/std-api-review.md) | review |
| [STD2.3](../spec/std.md#std2-3) | [`core`](core/README.md) | partial |
| [STD2.4](../spec/std.md#std2-4), [STD2.4a](../spec/std.md#std2-4a) | [std review](../internals/std-api-review.md) | review |
| [STD2.5](../spec/std.md#std2-5) | [std review](../internals/std-api-review.md) | review |
| [STD2.6](../spec/std.md#std2-6) | [`core`](core/README.md) | partial |
| [STD2.7](../spec/std.md#std2-7) | [`host-floor`](host-floor.md) | partial |
| [STD3.1](../spec/std.md#std3-1) | `modules` | unowned |
| [STD3.2](../spec/std.md#std3-2) | `modules` ([to propose](#to-propose)) | unowned |
| [STD3.3](../spec/std.md#std3-3) | [std review](../internals/std-api-review.md) | review |
| [STD3.4](../spec/std.md#std3-4) | [std review](../internals/std-api-review.md) | review |
| [STD3.5](../spec/std.md#std3-5) | [`host-floor`](host-floor.md) | partial |
| [STD3.6](../spec/std.md#std3-6), [STD3.6a](../spec/std.md#std3-6a), [STD3.6b](../spec/std.md#std3-6b) | [`host-floor`](host-floor.md) | partial |
| [STD3.7](../spec/std.md#std3-7) | [`host-floor`](host-floor.md) | partial |
| [STD3.8](../spec/std.md#std3-8), [STD3.8a](../spec/std.md#std3-8a) | [`host-floor`](host-floor.md) | unowned |
| [STD3.9](../spec/std.md#std3-9) | [std review](../internals/std-api-review.md) | review |
| [STD3.10](../spec/std.md#std3-10) | [std review](../internals/std-api-review.md) | review |
| [STD3.11](../spec/std.md#std3-11) | [std review](../internals/std-api-review.md) | review |
