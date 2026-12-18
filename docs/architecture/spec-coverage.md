# Spec coverage

[Architecture](README.md) › spec coverage

This page maps every normative rule of the language spec (`docs/spec/`, each rule anchor) to the
mechanism that implements it. It answers two questions: which rules no mechanism owns, and which
mechanism each such rule belongs to. Look a rule up under [Rules](#rules), a mechanism under
[By mechanism](#by-mechanism); a change that moves a rule edits both. A change's spec rules
and mechanisms can be read off the rows it touches. `tests/vl-scripts/spec_coverage.test.vl` fails when a spec rule has
no row here, when a row names a rule that no longer exists, or when a row's mechanism and status
disagree with the mechanism table, or when the two lookups disagree.

## Status

- **owned**: the mechanism's invariant decides the rule's fact. The rule may still have open
  defects; they are holes in that invariant.
- **partial**: the mechanism carries part of the rule (usually its lowering or representation),
  and no page states the producer of the rest (usually the check-side decision).
- **planned**: the owning mechanism is a proposal. Status here follows where the mechanism's page
  lives, not how much of it is built; the mechanism table in the README gives the build status.
- **unowned**: no page states the rule. The mechanism column names the one that should own it,
  an existing page to extend or an id under [To propose](#to-propose).
- **review**: a std contract held by the std review (`docs/internals/std-api-review.md`), not by a
  compiler mechanism.

A rule moves from unowned to owned in the change that states it on its mechanism's page.

## <a id="to-propose"></a>To propose

Mechanisms that unowned rules need and that have no page yet, each with the invariant it would
hold. Each becomes a proposal under [`proposals/`](proposals/README.md), and its row leaves this
list in the same change.

| id | invariant |
|---|---|
| `syntax` | every token sequence is lexed and parsed by one lexer and one parser, and a program the grammar refuses is refused there with a parse error naming the rule |
| `capture` | a binding a closure captures is one cell that every reader and writer shares, and a binding declared in a loop body gets a fresh cell per iteration |
| `modules` | each exported name has one binding, owned by its declaring module, and every import, re-export and std alias reads that binding |
| `exit-codes` | a command's exit code is a function of its diagnostics, its gate and the program's own `exit`, decided in one place |

## <a id="by-mechanism"></a>By mechanism

Each mechanism with every rule the table gives it, in spec order. A rule's status is in its row
under [Rules](#rules).

| mechanism | rules |
|---|---|
| [`assign`](proposals/assign.md) | [T4.4](../spec/records.md#t4-4), [T4.5](../spec/records.md#t4-5), [T4.9](../spec/records.md#t4-9), [T9.2](../spec/functions.md#t9-2) |
| [`built-ty`](proposals/built-ty.md) | [T8.3](../spec/functions.md#t8-3) |
| [`call-bind`](proposals/call-bind.md) | [T8.2](../spec/functions.md#t8-2), [E11.1](../spec/expressions.md#e11-1), [E11.2](../spec/expressions.md#e11-2), [E11.3](../spec/expressions.md#e11-3), [E15.3](../spec/expressions.md#e15-3) |
| `capture` ([to propose](#to-propose)) | [E14.2](../spec/expressions.md#e14-2), [S5.4](../spec/statements.md#s5-4), [S5.8](../spec/statements.md#s5-8) |
| [`collections`](collections/README.md) | [T1.3](../spec/types.md#t1-3), [T6.1](../spec/records.md#t6-1), [T6.2](../spec/records.md#t6-2), [T7.1](../spec/records.md#t7-1), [T7.2](../spec/records.md#t7-2), [T7.4](../spec/records.md#t7-4), [E2.6](../spec/expressions.md#e2-6), [E12.1](../spec/expressions.md#e12-1), [E15.1](../spec/expressions.md#e15-1), [S5.5](../spec/statements.md#s5-5), [S5.6](../spec/statements.md#s5-6) |
| [`effects`](effects.md) | [N5.1](../spec/narrowing.md#n5-1), [N5.3](../spec/narrowing.md#n5-3) |
| [`eq-plan`](proposals/eq-plan.md) | [L9.2](../spec/lexical.md#l9-2), [T4.3](../spec/records.md#t4-3), [T7.3](../spec/records.md#t7-3), [T8.4](../spec/functions.md#t8-4), [E3.1](../spec/expressions.md#e3-1), [E3.4](../spec/expressions.md#e3-4) |
| `exit-codes` ([to propose](#to-propose)) | [D4.1](../spec/diagnostics.md#d4-1), [D5.1](../spec/diagnostics.md#d5-1), [D5.2](../spec/diagnostics.md#d5-2) |
| [`findings`](proposals/findings.md) | [M3.6](../spec/modules.md#m3-6), [D1.1](../spec/diagnostics.md#d1-1), [D1.2](../spec/diagnostics.md#d1-2), [D1.3](../spec/diagnostics.md#d1-3), [D3.1](../spec/diagnostics.md#d3-1), [D3.2](../spec/diagnostics.md#d3-2), [D3.3](../spec/diagnostics.md#d3-3), [D4.2](../spec/diagnostics.md#d4-2), [D4.3](../spec/diagnostics.md#d4-3), [D4.4](../spec/diagnostics.md#d4-4), [D4.5](../spec/diagnostics.md#d4-5), [D4.6](../spec/diagnostics.md#d4-6), [D7.1](../spec/diagnostics.md#d7-1), [STD2.6](../spec/std.md#std2-6) |
| [`fnrep`](fnrep/README.md) | [E14.1](../spec/expressions.md#e14-1) |
| [`hole-infer`](hole-infer/README.md) | [T9.5](../spec/functions.md#t9-5), [T9.6](../spec/functions.md#t9-6), [T9.7](../spec/functions.md#t9-7), [T9.8](../spec/functions.md#t9-8), [T9.9](../spec/functions.md#t9-9), [T9.10](../spec/functions.md#t9-10) |
| [`host-floor`](host-floor.md) | [STD2.7](../spec/std.md#std2-7), [STD3.5](../spec/std.md#std3-5), [STD3.6](../spec/std.md#std3-6), [STD3.7](../spec/std.md#std3-7) |
| [`init-order`](proposals/init-order.md) | [S3.6](../spec/statements.md#s3-6) |
| [`inst`](inst/README.md) | [T9.1](../spec/functions.md#t9-1), [N2.7](../spec/narrowing.md#n2-7) |
| [`ir-closed`](ir-closed/README.md) | [T1.2](../spec/types.md#t1-2), [E2.3](../spec/expressions.md#e2-3), [E2.4](../spec/expressions.md#e2-4), [E7.1](../spec/expressions.md#e7-1), [S4.1](../spec/statements.md#s4-1), [S5.1](../spec/statements.md#s5-1), [S5.2](../spec/statements.md#s5-2), [S6.1](../spec/statements.md#s6-1), [S6.2](../spec/statements.md#s6-2), [S6.3](../spec/statements.md#s6-3), [S7.1](../spec/statements.md#s7-1), [S8.1](../spec/statements.md#s8-1), [D6.1](../spec/diagnostics.md#d6-1), [D6.2](../spec/diagnostics.md#d6-2), [D6.3](../spec/diagnostics.md#d6-3) |
| [`is-width`](proposals/is-width.md) | [S7.4](../spec/statements.md#s7-4), [N2.2](../spec/narrowing.md#n2-2), [N2.4](../spec/narrowing.md#n2-4) |
| [`lazy-check`](proposals/lazy-check.md) | [D4.7](../spec/diagnostics.md#d4-7) |
| [`list-elem-fact`](proposals/list-elem-fact.md) | [E15.2](../spec/expressions.md#e15-2) |
| `modules` ([to propose](#to-propose)) | [M1.1](../spec/modules.md#m1-1), [M1.2](../spec/modules.md#m1-2), [M2.1](../spec/modules.md#m2-1), [M2.2](../spec/modules.md#m2-2), [M2.3](../spec/modules.md#m2-3), [M2.4](../spec/modules.md#m2-4), [M2.5](../spec/modules.md#m2-5), [M3.1](../spec/modules.md#m3-1), [M3.2](../spec/modules.md#m3-2), [M3.4](../spec/modules.md#m3-4), [M3.5](../spec/modules.md#m3-5), [M4.1](../spec/modules.md#m4-1), [M4.2](../spec/modules.md#m4-2), [M4.3](../spec/modules.md#m4-3), [M4.4](../spec/modules.md#m4-4), [M4.5](../spec/modules.md#m4-5), [M6.1](../spec/modules.md#m6-1), [M6.2](../spec/modules.md#m6-2), [M7.1](../spec/modules.md#m7-1), [STD3.2](../spec/std.md#std3-2) |
| [`narrow`](proposals/narrow.md) | [S7.2](../spec/statements.md#s7-2), [S7.3](../spec/statements.md#s7-3), [S7.5](../spec/statements.md#s7-5), [S7.6](../spec/statements.md#s7-6), [S7.7](../spec/statements.md#s7-7), [S8.2](../spec/statements.md#s8-2), [N1.1](../spec/narrowing.md#n1-1), [N1.2](../spec/narrowing.md#n1-2), [N2.1](../spec/narrowing.md#n2-1), [N2.3](../spec/narrowing.md#n2-3), [N2.5](../spec/narrowing.md#n2-5), [N2.6](../spec/narrowing.md#n2-6), [N3.1](../spec/narrowing.md#n3-1), [N3.2](../spec/narrowing.md#n3-2), [N3.3](../spec/narrowing.md#n3-3), [N3.4](../spec/narrowing.md#n3-4), [N3.5](../spec/narrowing.md#n3-5), [N4.1](../spec/narrowing.md#n4-1), [N4.2](../spec/narrowing.md#n4-2) |
| [`num-lits`](num-lits.md) | [L5.4](../spec/lexical.md#l5-4), [T2.1](../spec/types.md#t2-1), [T2.2](../spec/types.md#t2-2), [T2.3](../spec/types.md#t2-3), [T2.4](../spec/types.md#t2-4), [T2.5](../spec/types.md#t2-5), [T2.6](../spec/types.md#t2-6), [E2.2](../spec/expressions.md#e2-2), [E6.2](../spec/expressions.md#e6-2), [E9.1](../spec/expressions.md#e9-1), [S2.4](../spec/statements.md#s2-4), [S5.3](../spec/statements.md#s5-3), [D2.3](../spec/diagnostics.md#d2-3), [D6.4](../spec/diagnostics.md#d6-4) |
| [`op-admission`](proposals/op-admission.md) | [L7.3a](../spec/lexical.md#l7-3a), [T1.6](../spec/types.md#t1-6), [T3.7](../spec/types.md#t3-7), [T5.2a](../spec/records.md#t5-2a), [E2.1](../spec/expressions.md#e2-1), [E2.5](../spec/expressions.md#e2-5), [E2.7](../spec/expressions.md#e2-7), [E3.2](../spec/expressions.md#e3-2), [E3.3](../spec/expressions.md#e3-3), [E4.1](../spec/expressions.md#e4-1), [E6.1](../spec/expressions.md#e6-1), [E7.2](../spec/expressions.md#e7-2), [E7.3](../spec/expressions.md#e7-3), [E8.1](../spec/expressions.md#e8-1), [E8.2](../spec/expressions.md#e8-2), [E8.3](../spec/expressions.md#e8-3), [E8.4](../spec/expressions.md#e8-4), [E8.5](../spec/expressions.md#e8-5), [E8.7](../spec/expressions.md#e8-7), [E8.8](../spec/expressions.md#e8-8), [STD1.4](../spec/std.md#std1-4) |
| [`place-sig`](proposals/place-sig.md) | [T9.3](../spec/functions.md#t9-3), [T9.14](../spec/functions.md#t9-14), [T9.15](../spec/functions.md#t9-15), [S2.5](../spec/statements.md#s2-5) |
| [`for-patterns`](for-patterns.md) | [S2.6](../spec/statements.md#s2-6) |
| [`place-solve`](proposals/place-solve.md) | [T2.7](../spec/types.md#t2-7), [T2.8](../spec/types.md#t2-8), [T5.3](../spec/records.md#t5-3), [S2.2](../spec/statements.md#s2-2), [S2.3](../spec/statements.md#s2-3) |
| [`reach-writes`](proposals/reach-writes.md) | [N5.2](../spec/narrowing.md#n5-2) |
| [`records`](records/README.md) | [T4.1](../spec/records.md#t4-1), [T4.2](../spec/records.md#t4-2), [T4.6](../spec/records.md#t4-6), [T4.8](../spec/records.md#t4-8) |
| [`recv-lookup`](proposals/recv-lookup.md) | [E11.4](../spec/expressions.md#e11-4), [E17.1](../spec/expressions.md#e17-1), [E17.2](../spec/expressions.md#e17-2), [M5.4](../spec/modules.md#m5-4) |
| [`refusals`](refusals.md) | [L4.1](../spec/lexical.md#l4-1), [D2.1](../spec/diagnostics.md#d2-1), [D2.4](../spec/diagnostics.md#d2-4), [D2.5](../spec/diagnostics.md#d2-5), [D2.6](../spec/diagnostics.md#d2-6), [D2.7](../spec/diagnostics.md#d2-7), [D3.4](../spec/diagnostics.md#d3-4) |
| [`rep`](rep/README.md) | [T1.1](../spec/types.md#t1-1), [T1.4](../spec/types.md#t1-4), [T1.5](../spec/types.md#t1-5), [T4.7](../spec/records.md#t4-7) |
| [`scope`](proposals/scope.md) | [E11.5](../spec/expressions.md#e11-5), [E11.6](../spec/expressions.md#e11-6), [E11.7](../spec/expressions.md#e11-7), [S1.3](../spec/statements.md#s1-3), [S2.1](../spec/statements.md#s2-1), [S3.1](../spec/statements.md#s3-1), [S3.2](../spec/statements.md#s3-2), [S3.3](../spec/statements.md#s3-3), [S3.4](../spec/statements.md#s3-4), [S9.1](../spec/statements.md#s9-1), [S9.2](../spec/statements.md#s9-2), [M5.1](../spec/modules.md#m5-1), [M5.2](../spec/modules.md#m5-2), [M5.3](../spec/modules.md#m5-3), [STD1.3](../spec/std.md#std1-3), [STD3.1](../spec/std.md#std3-1) |
| [`shape-walk`](proposals/shape-walk.md) | [T9.11](../spec/functions.md#t9-11), [T9.12](../spec/functions.md#t9-12), [T9.13](../spec/functions.md#t9-13) |
| [`stackify`](proposals/stackify.md) | [E4.2](../spec/expressions.md#e4-2), [E10.1](../spec/expressions.md#e10-1), [E10.2](../spec/expressions.md#e10-2) |
| [`std-resolve`](std-resolve.md) | [M3.3](../spec/modules.md#m3-3), [M3.7](../spec/modules.md#m3-7), [STD1.1](../spec/std.md#std1-1), [STD1.2](../spec/std.md#std1-2) |
| [`typeof`](typeof.md) | [T11.1](../spec/functions.md#t11-1), [T11.2](../spec/functions.md#t11-2), [T11.3](../spec/functions.md#t11-3), [T11.4](../spec/functions.md#t11-4), [T11.5](../spec/functions.md#t11-5), [D3.5](../spec/diagnostics.md#d3-5) |
| [std review](../internals/std-api-review.md) | [STD2.1](../spec/std.md#std2-1), [STD2.2](../spec/std.md#std2-2), [STD2.3](../spec/std.md#std2-3), [STD2.4](../spec/std.md#std2-4), [STD2.5](../spec/std.md#std2-5), [STD3.3](../spec/std.md#std3-3), [STD3.4](../spec/std.md#std3-4) |
| [`strings`](strings.md) | [L7.3](../spec/lexical.md#l7-3), [L7.3b](../spec/lexical.md#l7-3b), [T1.7](../spec/types.md#t1-7), [S5.7](../spec/statements.md#s5-7) |
| `syntax` ([to propose](#to-propose)) | [L1.1](../spec/lexical.md#l1-1), [L1.2](../spec/lexical.md#l1-2), [L2.1](../spec/lexical.md#l2-1), [L2.2](../spec/lexical.md#l2-2), [L3.1](../spec/lexical.md#l3-1), [L3.2](../spec/lexical.md#l3-2), [L3.3](../spec/lexical.md#l3-3), [L4.2](../spec/lexical.md#l4-2), [L4.3](../spec/lexical.md#l4-3), [L4.4](../spec/lexical.md#l4-4), [L5.1](../spec/lexical.md#l5-1), [L5.2](../spec/lexical.md#l5-2), [L5.3](../spec/lexical.md#l5-3), [L6.1](../spec/lexical.md#l6-1), [L7.1](../spec/lexical.md#l7-1), [L7.2](../spec/lexical.md#l7-2), [L7.4](../spec/lexical.md#l7-4), [L8.1](../spec/lexical.md#l8-1), [L9.1](../spec/lexical.md#l9-1), [T6.3](../spec/records.md#t6-3), [T6.4](../spec/records.md#t6-4), [E1.1](../spec/expressions.md#e1-1), [E1.2](../spec/expressions.md#e1-2), [E1.3](../spec/expressions.md#e1-3), [E1.4](../spec/expressions.md#e1-4), [E1.5](../spec/expressions.md#e1-5), [E16.1](../spec/expressions.md#e16-1), [E16.2](../spec/expressions.md#e16-2), [E16.3](../spec/expressions.md#e16-3), [E17.3](../spec/expressions.md#e17-3), [S1.1](../spec/statements.md#s1-1), [S1.2](../spec/statements.md#s1-2), [S3.5](../spec/statements.md#s3-5), [D2.2](../spec/diagnostics.md#d2-2) |
| [`ty-canon`](ty-canon.md) | [T3.5](../spec/types.md#t3-5), [T8.1](../spec/functions.md#t8-1), [T9.4](../spec/functions.md#t9-4), [T10.1](../spec/functions.md#t10-1), [T10.2](../spec/functions.md#t10-2) |
| [`union-arms`](union-arms/README.md) | [T3.1](../spec/types.md#t3-1), [T3.2](../spec/types.md#t3-2), [T3.3](../spec/types.md#t3-3), [T3.4](../spec/types.md#t3-4), [T5.1](../spec/records.md#t5-1), [E8.6](../spec/expressions.md#e8-6) |
| [`value-join`](proposals/value-join.md) | [T3.6](../spec/types.md#t3-6), [T4.10](../spec/records.md#t4-10), [T5.2](../spec/records.md#t5-2), [E5.1](../spec/expressions.md#e5-1), [E13.1](../spec/expressions.md#e13-1), [E13.2](../spec/expressions.md#e13-2), [E13.3](../spec/expressions.md#e13-3), [E13.4](../spec/expressions.md#e13-4), [S6.4](../spec/statements.md#s6-4) |
| [`wasm-embed`](proposals/wasm-embed.md) | [STD3.8](../spec/std.md#std3-8) |

## <a id="rules"></a>Rules

By rule, in spec order.

| rule | mechanism | status |
|---|---|---|
| [L1.1](../spec/lexical.md#l1-1) | `syntax` ([to propose](#to-propose)) | unowned |
| [L1.2](../spec/lexical.md#l1-2) | `syntax` ([to propose](#to-propose)) | unowned |
| [L2.1](../spec/lexical.md#l2-1) | `syntax` ([to propose](#to-propose)) | unowned |
| [L2.2](../spec/lexical.md#l2-2) | `syntax` ([to propose](#to-propose)) | unowned |
| [L3.1](../spec/lexical.md#l3-1) | `syntax` ([to propose](#to-propose)) | unowned |
| [L3.2](../spec/lexical.md#l3-2) | `syntax` ([to propose](#to-propose)) | unowned |
| [L3.3](../spec/lexical.md#l3-3) | `syntax` ([to propose](#to-propose)) | unowned |
| [L4.1](../spec/lexical.md#l4-1) | [`refusals`](refusals.md) | partial |
| [L4.2](../spec/lexical.md#l4-2) | `syntax` ([to propose](#to-propose)) | unowned |
| [L4.3](../spec/lexical.md#l4-3) | `syntax` ([to propose](#to-propose)) | unowned |
| [L4.4](../spec/lexical.md#l4-4) | `syntax` ([to propose](#to-propose)) | unowned |
| [L5.1](../spec/lexical.md#l5-1) | `syntax` ([to propose](#to-propose)) | unowned |
| [L5.2](../spec/lexical.md#l5-2) | `syntax` ([to propose](#to-propose)) | unowned |
| [L5.3](../spec/lexical.md#l5-3) | `syntax` ([to propose](#to-propose)) | unowned |
| [L5.4](../spec/lexical.md#l5-4) | [`num-lits`](num-lits.md) | owned |
| [L6.1](../spec/lexical.md#l6-1) | `syntax` ([to propose](#to-propose)) | unowned |
| [L7.1](../spec/lexical.md#l7-1) | `syntax` ([to propose](#to-propose)) | unowned |
| [L7.2](../spec/lexical.md#l7-2) | `syntax` ([to propose](#to-propose)) | unowned |
| [L7.3](../spec/lexical.md#l7-3) | [`strings`](strings.md) | partial |
| [L7.3a](../spec/lexical.md#l7-3a) | [`op-admission`](proposals/op-admission.md) | planned |
| [L7.3b](../spec/lexical.md#l7-3b) | [`strings`](strings.md) | unowned |
| [L7.4](../spec/lexical.md#l7-4) | `syntax` ([to propose](#to-propose)) | unowned |
| [L8.1](../spec/lexical.md#l8-1) | `syntax` ([to propose](#to-propose)) | unowned |
| [L9.1](../spec/lexical.md#l9-1) | `syntax` ([to propose](#to-propose)) | unowned |
| [L9.2](../spec/lexical.md#l9-2) | [`eq-plan`](proposals/eq-plan.md) | planned |
| [T1.1](../spec/types.md#t1-1) | [`rep`](rep/README.md) | owned |
| [T1.2](../spec/types.md#t1-2) | [`ir-closed`](ir-closed/README.md) | partial |
| [T1.3](../spec/types.md#t1-3) | [`collections`](collections/README.md) | partial |
| [T1.4](../spec/types.md#t1-4) | [`rep`](rep/README.md) | partial |
| [T1.5](../spec/types.md#t1-5) | [`rep`](rep/README.md) | partial |
| [T1.6](../spec/types.md#t1-6) | [`op-admission`](proposals/op-admission.md) | planned |
| [T1.7](../spec/types.md#t1-7) | [`strings`](strings.md) | owned |
| [T2.1](../spec/types.md#t2-1) | [`num-lits`](num-lits.md) | owned |
| [T2.2](../spec/types.md#t2-2) | [`num-lits`](num-lits.md) | owned |
| [T2.3](../spec/types.md#t2-3) | [`num-lits`](num-lits.md) | owned |
| [T2.4](../spec/types.md#t2-4) | [`num-lits`](num-lits.md) | owned |
| [T2.5](../spec/types.md#t2-5) | [`num-lits`](num-lits.md) | owned |
| [T2.6](../spec/types.md#t2-6) | [`num-lits`](num-lits.md) | owned |
| [T2.7](../spec/types.md#t2-7) | [`place-solve`](proposals/place-solve.md) | planned |
| [T2.8](../spec/types.md#t2-8) | [`place-solve`](proposals/place-solve.md) | planned |
| [T3.1](../spec/types.md#t3-1) | [`union-arms`](union-arms/README.md) | owned |
| [T3.2](../spec/types.md#t3-2) | [`union-arms`](union-arms/README.md) | owned |
| [T3.3](../spec/types.md#t3-3) | [`union-arms`](union-arms/README.md) | partial |
| [T3.4](../spec/types.md#t3-4) | [`union-arms`](union-arms/README.md) | owned |
| [T3.5](../spec/types.md#t3-5) | [`ty-canon`](ty-canon.md) | unowned |
| [T3.6](../spec/types.md#t3-6) | [`value-join`](proposals/value-join.md) | planned |
| [T3.7](../spec/types.md#t3-7) | [`op-admission`](proposals/op-admission.md) | planned |
| [T4.1](../spec/records.md#t4-1) | [`records`](records/README.md) | owned |
| [T4.2](../spec/records.md#t4-2) | [`records`](records/README.md) | owned |
| [T4.3](../spec/records.md#t4-3) | [`eq-plan`](proposals/eq-plan.md) | planned |
| [T4.4](../spec/records.md#t4-4) | [`assign`](proposals/assign.md) | planned |
| [T4.5](../spec/records.md#t4-5) | [`assign`](proposals/assign.md) | planned |
| [T4.6](../spec/records.md#t4-6) | [`records`](records/README.md) | owned |
| [T4.7](../spec/records.md#t4-7) | [`rep`](rep/README.md) | partial |
| [T4.8](../spec/records.md#t4-8) | [`records`](records/README.md) | owned |
| [T4.9](../spec/records.md#t4-9) | [`assign`](proposals/assign.md) | planned |
| [T4.10](../spec/records.md#t4-10) | [`value-join`](proposals/value-join.md) | planned |
| [T5.1](../spec/records.md#t5-1) | [`union-arms`](union-arms/README.md) | owned |
| [T5.2](../spec/records.md#t5-2) | [`value-join`](proposals/value-join.md) | planned |
| [T5.2a](../spec/records.md#t5-2a) | [`op-admission`](proposals/op-admission.md) | planned |
| [T5.3](../spec/records.md#t5-3) | [`place-solve`](proposals/place-solve.md) | planned |
| [T6.1](../spec/records.md#t6-1) | [`collections`](collections/README.md) | owned |
| [T6.2](../spec/records.md#t6-2) | [`collections`](collections/README.md) | owned |
| [T6.3](../spec/records.md#t6-3) | `syntax` ([to propose](#to-propose)) | unowned |
| [T6.4](../spec/records.md#t6-4) | `syntax` ([to propose](#to-propose)) | unowned |
| [T7.1](../spec/records.md#t7-1) | [`collections`](collections/README.md) | owned |
| [T7.2](../spec/records.md#t7-2) | [`collections`](collections/README.md) | owned |
| [T7.3](../spec/records.md#t7-3) | [`eq-plan`](proposals/eq-plan.md) | planned |
| [T7.4](../spec/records.md#t7-4) | [`collections`](collections/README.md) | owned |
| [T8.1](../spec/functions.md#t8-1) | [`ty-canon`](ty-canon.md) | partial |
| [T8.2](../spec/functions.md#t8-2) | [`call-bind`](proposals/call-bind.md) | planned |
| [T8.3](../spec/functions.md#t8-3) | [`built-ty`](proposals/built-ty.md) | planned |
| [T8.4](../spec/functions.md#t8-4) | [`eq-plan`](proposals/eq-plan.md) | planned |
| [T9.1](../spec/functions.md#t9-1) | [`inst`](inst/README.md) | owned |
| [T9.2](../spec/functions.md#t9-2) | [`assign`](proposals/assign.md) | planned |
| [T9.3](../spec/functions.md#t9-3) | [`place-sig`](proposals/place-sig.md) | planned |
| [T9.4](../spec/functions.md#t9-4) | [`ty-canon`](ty-canon.md) | unowned |
| [T9.5](../spec/functions.md#t9-5) | [`hole-infer`](hole-infer/README.md) | owned |
| [T9.6](../spec/functions.md#t9-6) | [`hole-infer`](hole-infer/README.md) | owned |
| [T9.7](../spec/functions.md#t9-7) | [`hole-infer`](hole-infer/README.md) | owned |
| [T9.8](../spec/functions.md#t9-8) | [`hole-infer`](hole-infer/README.md) | owned |
| [T9.9](../spec/functions.md#t9-9) | [`hole-infer`](hole-infer/README.md) | owned |
| [T9.10](../spec/functions.md#t9-10) | [`hole-infer`](hole-infer/README.md) | owned |
| [T9.11](../spec/functions.md#t9-11) | [`shape-walk`](proposals/shape-walk.md) | planned |
| [T9.12](../spec/functions.md#t9-12) | [`shape-walk`](proposals/shape-walk.md) | planned |
| [T9.13](../spec/functions.md#t9-13) | [`shape-walk`](proposals/shape-walk.md) | planned |
| [T9.14](../spec/functions.md#t9-14) | [`place-sig`](proposals/place-sig.md) | planned |
| [T9.15](../spec/functions.md#t9-15) | [`place-sig`](proposals/place-sig.md) | planned |
| [T10.1](../spec/functions.md#t10-1) | [`ty-canon`](ty-canon.md) | partial |
| [T10.2](../spec/functions.md#t10-2) | [`ty-canon`](ty-canon.md) | unowned |
| [T11.1](../spec/functions.md#t11-1) | [`typeof`](typeof.md) | owned |
| [T11.2](../spec/functions.md#t11-2) | [`typeof`](typeof.md) | owned |
| [T11.3](../spec/functions.md#t11-3) | [`typeof`](typeof.md) | owned |
| [T11.4](../spec/functions.md#t11-4) | [`typeof`](typeof.md) | owned |
| [T11.5](../spec/functions.md#t11-5) | [`typeof`](typeof.md) | owned |
| [E1.1](../spec/expressions.md#e1-1) | `syntax` ([to propose](#to-propose)) | unowned |
| [E1.2](../spec/expressions.md#e1-2) | `syntax` ([to propose](#to-propose)) | unowned |
| [E1.3](../spec/expressions.md#e1-3) | `syntax` ([to propose](#to-propose)) | unowned |
| [E1.4](../spec/expressions.md#e1-4) | `syntax` ([to propose](#to-propose)) | unowned |
| [E1.5](../spec/expressions.md#e1-5) | `syntax` ([to propose](#to-propose)) | unowned |
| [E2.1](../spec/expressions.md#e2-1) | [`op-admission`](proposals/op-admission.md) | planned |
| [E2.2](../spec/expressions.md#e2-2) | [`num-lits`](num-lits.md) | owned |
| [E2.3](../spec/expressions.md#e2-3) | [`ir-closed`](ir-closed/README.md) | partial |
| [E2.4](../spec/expressions.md#e2-4) | [`ir-closed`](ir-closed/README.md) | partial |
| [E2.5](../spec/expressions.md#e2-5) | [`op-admission`](proposals/op-admission.md) | planned |
| [E2.6](../spec/expressions.md#e2-6) | [`collections`](collections/README.md) | partial |
| [E2.7](../spec/expressions.md#e2-7) | [`op-admission`](proposals/op-admission.md) | planned |
| [E3.1](../spec/expressions.md#e3-1) | [`eq-plan`](proposals/eq-plan.md) | planned |
| [E3.2](../spec/expressions.md#e3-2) | [`op-admission`](proposals/op-admission.md) | planned |
| [E3.3](../spec/expressions.md#e3-3) | [`op-admission`](proposals/op-admission.md) | planned |
| [E3.4](../spec/expressions.md#e3-4) | [`eq-plan`](proposals/eq-plan.md) | planned |
| [E4.1](../spec/expressions.md#e4-1) | [`op-admission`](proposals/op-admission.md) | planned |
| [E4.2](../spec/expressions.md#e4-2) | [`stackify`](proposals/stackify.md) | planned |
| [E5.1](../spec/expressions.md#e5-1) | [`value-join`](proposals/value-join.md) | planned |
| [E6.1](../spec/expressions.md#e6-1) | [`op-admission`](proposals/op-admission.md) | planned |
| [E6.2](../spec/expressions.md#e6-2) | [`num-lits`](num-lits.md) | owned |
| [E7.1](../spec/expressions.md#e7-1) | [`ir-closed`](ir-closed/README.md) | partial |
| [E7.2](../spec/expressions.md#e7-2) | [`op-admission`](proposals/op-admission.md) | planned |
| [E7.3](../spec/expressions.md#e7-3) | [`op-admission`](proposals/op-admission.md) | planned |
| [E8.1](../spec/expressions.md#e8-1) | [`op-admission`](proposals/op-admission.md) | planned |
| [E8.2](../spec/expressions.md#e8-2) | [`op-admission`](proposals/op-admission.md) | planned |
| [E8.3](../spec/expressions.md#e8-3) | [`op-admission`](proposals/op-admission.md) | planned |
| [E8.4](../spec/expressions.md#e8-4) | [`op-admission`](proposals/op-admission.md) | planned |
| [E8.5](../spec/expressions.md#e8-5) | [`op-admission`](proposals/op-admission.md) | planned |
| [E8.6](../spec/expressions.md#e8-6) | [`union-arms`](union-arms/README.md) | owned |
| [E8.7](../spec/expressions.md#e8-7) | [`op-admission`](proposals/op-admission.md) | planned |
| [E8.8](../spec/expressions.md#e8-8) | [`op-admission`](proposals/op-admission.md) | planned |
| [E9.1](../spec/expressions.md#e9-1) | [`num-lits`](num-lits.md) | owned |
| [E10.1](../spec/expressions.md#e10-1) | [`stackify`](proposals/stackify.md) | planned |
| [E10.2](../spec/expressions.md#e10-2) | [`stackify`](proposals/stackify.md) | planned |
| [E11.1](../spec/expressions.md#e11-1) | [`call-bind`](proposals/call-bind.md) | planned |
| [E11.2](../spec/expressions.md#e11-2) | [`call-bind`](proposals/call-bind.md) | planned |
| [E11.3](../spec/expressions.md#e11-3) | [`call-bind`](proposals/call-bind.md) | planned |
| [E11.4](../spec/expressions.md#e11-4) | [`recv-lookup`](proposals/recv-lookup.md) | planned |
| [E11.5](../spec/expressions.md#e11-5) | [`scope`](proposals/scope.md) | planned |
| [E11.6](../spec/expressions.md#e11-6) | [`scope`](proposals/scope.md) | planned |
| [E11.7](../spec/expressions.md#e11-7) | [`scope`](proposals/scope.md) | planned |
| [E12.1](../spec/expressions.md#e12-1) | [`collections`](collections/README.md) | owned |
| [E13.1](../spec/expressions.md#e13-1) | [`value-join`](proposals/value-join.md) | planned |
| [E13.2](../spec/expressions.md#e13-2) | [`value-join`](proposals/value-join.md) | planned |
| [E13.3](../spec/expressions.md#e13-3) | [`value-join`](proposals/value-join.md) | planned |
| [E13.4](../spec/expressions.md#e13-4) | [`value-join`](proposals/value-join.md) | planned |
| [E14.1](../spec/expressions.md#e14-1) | [`fnrep`](fnrep/README.md) | owned |
| [E14.2](../spec/expressions.md#e14-2) | `capture` ([to propose](#to-propose)) | unowned |
| [E15.1](../spec/expressions.md#e15-1) | [`collections`](collections/README.md) | owned |
| [E15.2](../spec/expressions.md#e15-2) | [`list-elem-fact`](proposals/list-elem-fact.md) | planned |
| [E15.3](../spec/expressions.md#e15-3) | [`call-bind`](proposals/call-bind.md) | planned |
| [E16.1](../spec/expressions.md#e16-1) | `syntax` ([to propose](#to-propose)) | unowned |
| [E16.2](../spec/expressions.md#e16-2) | `syntax` ([to propose](#to-propose)) | unowned |
| [E16.3](../spec/expressions.md#e16-3) | `syntax` ([to propose](#to-propose)) | unowned |
| [E17.1](../spec/expressions.md#e17-1) | [`recv-lookup`](proposals/recv-lookup.md) | planned |
| [E17.2](../spec/expressions.md#e17-2) | [`recv-lookup`](proposals/recv-lookup.md) | planned |
| [E17.3](../spec/expressions.md#e17-3) | `syntax` ([to propose](#to-propose)) | unowned |
| [S1.1](../spec/statements.md#s1-1) | `syntax` ([to propose](#to-propose)) | unowned |
| [S1.2](../spec/statements.md#s1-2) | `syntax` ([to propose](#to-propose)) | unowned |
| [S1.3](../spec/statements.md#s1-3) | [`scope`](proposals/scope.md) | planned |
| [S2.1](../spec/statements.md#s2-1) | [`scope`](proposals/scope.md) | planned |
| [S2.2](../spec/statements.md#s2-2) | [`place-solve`](proposals/place-solve.md) | planned |
| [S2.3](../spec/statements.md#s2-3) | [`place-solve`](proposals/place-solve.md) | planned |
| [S2.4](../spec/statements.md#s2-4) | [`num-lits`](num-lits.md) | owned |
| [S2.5](../spec/statements.md#s2-5) | [`place-sig`](proposals/place-sig.md) | planned |
| [S2.6](../spec/statements.md#s2-6) | [`for-patterns`](for-patterns.md) | partial |
| [S3.1](../spec/statements.md#s3-1) | [`scope`](proposals/scope.md) | planned |
| [S3.2](../spec/statements.md#s3-2) | [`scope`](proposals/scope.md) | planned |
| [S3.3](../spec/statements.md#s3-3) | [`scope`](proposals/scope.md) | planned |
| [S3.4](../spec/statements.md#s3-4) | [`scope`](proposals/scope.md) | planned |
| [S3.5](../spec/statements.md#s3-5) | `syntax` ([to propose](#to-propose)) | unowned |
| [S3.6](../spec/statements.md#s3-6) | [`init-order`](proposals/init-order.md) | planned |
| [S4.1](../spec/statements.md#s4-1) | [`ir-closed`](ir-closed/README.md) | partial |
| [S5.1](../spec/statements.md#s5-1) | [`ir-closed`](ir-closed/README.md) | partial |
| [S5.2](../spec/statements.md#s5-2) | [`ir-closed`](ir-closed/README.md) | partial |
| [S5.3](../spec/statements.md#s5-3) | [`num-lits`](num-lits.md) | unowned |
| [S5.4](../spec/statements.md#s5-4) | `capture` ([to propose](#to-propose)) | unowned |
| [S5.5](../spec/statements.md#s5-5) | [`collections`](collections/README.md) | owned |
| [S5.6](../spec/statements.md#s5-6) | [`collections`](collections/README.md) | owned |
| [S5.7](../spec/statements.md#s5-7) | [`strings`](strings.md) | owned |
| [S5.8](../spec/statements.md#s5-8) | `capture` ([to propose](#to-propose)) | unowned |
| [S6.1](../spec/statements.md#s6-1) | [`ir-closed`](ir-closed/README.md) | partial |
| [S6.2](../spec/statements.md#s6-2) | [`ir-closed`](ir-closed/README.md) | partial |
| [S6.3](../spec/statements.md#s6-3) | [`ir-closed`](ir-closed/README.md) | partial |
| [S6.4](../spec/statements.md#s6-4) | [`value-join`](proposals/value-join.md) | planned |
| [S7.1](../spec/statements.md#s7-1) | [`ir-closed`](ir-closed/README.md) | partial |
| [S7.2](../spec/statements.md#s7-2) | [`narrow`](proposals/narrow.md) | planned |
| [S7.3](../spec/statements.md#s7-3) | [`narrow`](proposals/narrow.md) | planned |
| [S7.4](../spec/statements.md#s7-4) | [`is-width`](proposals/is-width.md) | planned |
| [S7.5](../spec/statements.md#s7-5) | [`narrow`](proposals/narrow.md) | planned |
| [S7.6](../spec/statements.md#s7-6) | [`narrow`](proposals/narrow.md) | planned |
| [S7.7](../spec/statements.md#s7-7) | [`narrow`](proposals/narrow.md) | planned |
| [S8.1](../spec/statements.md#s8-1) | [`ir-closed`](ir-closed/README.md) | partial |
| [S8.2](../spec/statements.md#s8-2) | [`narrow`](proposals/narrow.md) | planned |
| [S9.1](../spec/statements.md#s9-1) | [`scope`](proposals/scope.md) | planned |
| [S9.2](../spec/statements.md#s9-2) | [`scope`](proposals/scope.md) | planned |
| [N1.1](../spec/narrowing.md#n1-1) | [`narrow`](proposals/narrow.md) | planned |
| [N1.2](../spec/narrowing.md#n1-2) | [`narrow`](proposals/narrow.md) | planned |
| [N2.1](../spec/narrowing.md#n2-1) | [`narrow`](proposals/narrow.md) | planned |
| [N2.2](../spec/narrowing.md#n2-2) | [`is-width`](proposals/is-width.md) | planned |
| [N2.3](../spec/narrowing.md#n2-3) | [`narrow`](proposals/narrow.md) | planned |
| [N2.4](../spec/narrowing.md#n2-4) | [`is-width`](proposals/is-width.md) | planned |
| [N2.5](../spec/narrowing.md#n2-5) | [`narrow`](proposals/narrow.md) | planned |
| [N2.6](../spec/narrowing.md#n2-6) | [`narrow`](proposals/narrow.md) | planned |
| [N2.7](../spec/narrowing.md#n2-7) | [`inst`](inst/README.md) | owned |
| [N3.1](../spec/narrowing.md#n3-1) | [`narrow`](proposals/narrow.md) | planned |
| [N3.2](../spec/narrowing.md#n3-2) | [`narrow`](proposals/narrow.md) | planned |
| [N3.3](../spec/narrowing.md#n3-3) | [`narrow`](proposals/narrow.md) | planned |
| [N3.4](../spec/narrowing.md#n3-4) | [`narrow`](proposals/narrow.md) | planned |
| [N3.5](../spec/narrowing.md#n3-5) | [`narrow`](proposals/narrow.md) | planned |
| [N4.1](../spec/narrowing.md#n4-1) | [`narrow`](proposals/narrow.md) | planned |
| [N4.2](../spec/narrowing.md#n4-2) | [`narrow`](proposals/narrow.md) | planned |
| [N5.1](../spec/narrowing.md#n5-1) | [`effects`](effects.md) | owned |
| [N5.2](../spec/narrowing.md#n5-2) | [`reach-writes`](proposals/reach-writes.md) | planned |
| [N5.3](../spec/narrowing.md#n5-3) | [`effects`](effects.md) | partial |
| [M1.1](../spec/modules.md#m1-1) | `modules` ([to propose](#to-propose)) | unowned |
| [M1.2](../spec/modules.md#m1-2) | `modules` ([to propose](#to-propose)) | unowned |
| [M2.1](../spec/modules.md#m2-1) | `modules` ([to propose](#to-propose)) | unowned |
| [M2.2](../spec/modules.md#m2-2) | `modules` ([to propose](#to-propose)) | unowned |
| [M2.3](../spec/modules.md#m2-3) | `modules` ([to propose](#to-propose)) | unowned |
| [M2.4](../spec/modules.md#m2-4) | `modules` ([to propose](#to-propose)) | unowned |
| [M2.5](../spec/modules.md#m2-5) | `modules` ([to propose](#to-propose)) | unowned |
| [M3.1](../spec/modules.md#m3-1) | `modules` ([to propose](#to-propose)) | unowned |
| [M3.2](../spec/modules.md#m3-2) | `modules` ([to propose](#to-propose)) | unowned |
| [M3.3](../spec/modules.md#m3-3) | [`std-resolve`](std-resolve.md) | partial |
| [M3.4](../spec/modules.md#m3-4) | `modules` ([to propose](#to-propose)) | unowned |
| [M3.5](../spec/modules.md#m3-5) | `modules` ([to propose](#to-propose)) | unowned |
| [M3.6](../spec/modules.md#m3-6) | [`findings`](proposals/findings.md) | planned |
| [M3.7](../spec/modules.md#m3-7) | [`std-resolve`](std-resolve.md) | partial |
| [M4.1](../spec/modules.md#m4-1) | `modules` ([to propose](#to-propose)) | unowned |
| [M4.2](../spec/modules.md#m4-2) | `modules` ([to propose](#to-propose)) | unowned |
| [M4.3](../spec/modules.md#m4-3) | `modules` ([to propose](#to-propose)) | unowned |
| [M4.4](../spec/modules.md#m4-4) | `modules` ([to propose](#to-propose)) | unowned |
| [M4.5](../spec/modules.md#m4-5) | `modules` ([to propose](#to-propose)) | unowned |
| [M5.1](../spec/modules.md#m5-1) | [`scope`](proposals/scope.md) | planned |
| [M5.2](../spec/modules.md#m5-2) | [`scope`](proposals/scope.md) | planned |
| [M5.3](../spec/modules.md#m5-3) | [`scope`](proposals/scope.md) | planned |
| [M5.4](../spec/modules.md#m5-4) | [`recv-lookup`](proposals/recv-lookup.md) | planned |
| [M6.1](../spec/modules.md#m6-1) | `modules` ([to propose](#to-propose)) | unowned |
| [M6.2](../spec/modules.md#m6-2) | `modules` ([to propose](#to-propose)) | unowned |
| [M7.1](../spec/modules.md#m7-1) | `modules` ([to propose](#to-propose)) | unowned |
| [D1.1](../spec/diagnostics.md#d1-1) | [`findings`](proposals/findings.md) | planned |
| [D1.2](../spec/diagnostics.md#d1-2) | [`findings`](proposals/findings.md) | planned |
| [D1.3](../spec/diagnostics.md#d1-3) | [`findings`](proposals/findings.md) | planned |
| [D2.1](../spec/diagnostics.md#d2-1) | [`refusals`](refusals.md) | partial |
| [D2.2](../spec/diagnostics.md#d2-2) | `syntax` ([to propose](#to-propose)) | unowned |
| [D2.3](../spec/diagnostics.md#d2-3) | [`num-lits`](num-lits.md) | owned |
| [D2.4](../spec/diagnostics.md#d2-4) | [`refusals`](refusals.md) | owned |
| [D2.5](../spec/diagnostics.md#d2-5) | [`refusals`](refusals.md) | owned |
| [D2.6](../spec/diagnostics.md#d2-6) | [`refusals`](refusals.md) | owned |
| [D2.7](../spec/diagnostics.md#d2-7) | [`refusals`](refusals.md) | owned |
| [D3.1](../spec/diagnostics.md#d3-1) | [`findings`](proposals/findings.md) | planned |
| [D3.2](../spec/diagnostics.md#d3-2) | [`findings`](proposals/findings.md) | planned |
| [D3.3](../spec/diagnostics.md#d3-3) | [`findings`](proposals/findings.md) | planned |
| [D3.4](../spec/diagnostics.md#d3-4) | [`refusals`](refusals.md) | partial |
| [D3.5](../spec/diagnostics.md#d3-5) | [`typeof`](typeof.md) | owned |
| [D4.1](../spec/diagnostics.md#d4-1) | `exit-codes` ([to propose](#to-propose)) | unowned |
| [D4.2](../spec/diagnostics.md#d4-2) | [`findings`](proposals/findings.md) | planned |
| [D4.3](../spec/diagnostics.md#d4-3) | [`findings`](proposals/findings.md) | planned |
| [D4.4](../spec/diagnostics.md#d4-4) | [`findings`](proposals/findings.md) | planned |
| [D4.5](../spec/diagnostics.md#d4-5) | [`findings`](proposals/findings.md) | planned |
| [D4.6](../spec/diagnostics.md#d4-6) | [`findings`](proposals/findings.md) | planned |
| [D4.7](../spec/diagnostics.md#d4-7) | [`lazy-check`](proposals/lazy-check.md) | planned |
| [D5.1](../spec/diagnostics.md#d5-1) | `exit-codes` ([to propose](#to-propose)) | unowned |
| [D5.2](../spec/diagnostics.md#d5-2) | `exit-codes` ([to propose](#to-propose)) | unowned |
| [D6.1](../spec/diagnostics.md#d6-1) | [`ir-closed`](ir-closed/README.md) | partial |
| [D6.2](../spec/diagnostics.md#d6-2) | [`ir-closed`](ir-closed/README.md) | partial |
| [D6.3](../spec/diagnostics.md#d6-3) | [`ir-closed`](ir-closed/README.md) | partial |
| [D6.4](../spec/diagnostics.md#d6-4) | [`num-lits`](num-lits.md) | owned |
| [D7.1](../spec/diagnostics.md#d7-1) | [`findings`](proposals/findings.md) | planned |
| [STD1.1](../spec/std.md#std1-1) | [`std-resolve`](std-resolve.md) | owned |
| [STD1.2](../spec/std.md#std1-2) | [`std-resolve`](std-resolve.md) | partial |
| [STD1.3](../spec/std.md#std1-3) | [`scope`](proposals/scope.md) | planned |
| [STD1.4](../spec/std.md#std1-4) | [`op-admission`](proposals/op-admission.md) | planned |
| [STD2.1](../spec/std.md#std2-1) | [std review](../internals/std-api-review.md) | review |
| [STD2.2](../spec/std.md#std2-2) | [std review](../internals/std-api-review.md) | review |
| [STD2.3](../spec/std.md#std2-3) | [std review](../internals/std-api-review.md) | review |
| [STD2.4](../spec/std.md#std2-4) | [std review](../internals/std-api-review.md) | review |
| [STD2.5](../spec/std.md#std2-5) | [std review](../internals/std-api-review.md) | review |
| [STD2.6](../spec/std.md#std2-6) | [`findings`](proposals/findings.md) | planned |
| [STD2.7](../spec/std.md#std2-7) | [`host-floor`](host-floor.md) | partial |
| [STD3.1](../spec/std.md#std3-1) | [`scope`](proposals/scope.md) | planned |
| [STD3.2](../spec/std.md#std3-2) | `modules` ([to propose](#to-propose)) | unowned |
| [STD3.3](../spec/std.md#std3-3) | [std review](../internals/std-api-review.md) | review |
| [STD3.4](../spec/std.md#std3-4) | [std review](../internals/std-api-review.md) | review |
| [STD3.5](../spec/std.md#std3-5) | [`host-floor`](host-floor.md) | partial |
| [STD3.6](../spec/std.md#std3-6) | [`host-floor`](host-floor.md) | partial |
| [STD3.7](../spec/std.md#std3-7) | [`host-floor`](host-floor.md) | partial |
| [STD3.8](../spec/std.md#std3-8) | [`wasm-embed`](proposals/wasm-embed.md) | planned |
