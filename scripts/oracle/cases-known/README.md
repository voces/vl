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
| `user-type-shadows-builtin-name` | a declared `type Set` or `type Map` names the declaration, not the builtin | D1582, D3605 | `type Set = { a: i32 }` then `const s: Set = { a: 5 }` |
| `type-param-named-as-builtin-binds-nothing` | an alias parameter spelled as a builtin type binds nothing, so the application substitutes nothing | the cases' own pins | `type BoxI<i32> = { v: i32 }` then `const a: BoxI<string> = { v: 1 }` |
| `builtin-indexable-ignores-user-index-operator` | a list, string or map index never consults a declared `"[]"` or `"[]="` | D5590 | `function "[]"(self: AnyBox, i: i32): i32 {…}` then `[10, 20, 30][1]` |
| `literal-typed-by-later-uses` | (added cells) a literal-built value is typed by every use, so a readonly or wider binding converts a copy rather than re-typing it | T2.5, D3246 | `const y = [5, 2]`, `let d: readonly f64[] = y`, `h(y)` with `h(v: i32[])` |
| `type-parameter-bound-by-destination` | (added cells) a call's `T` is bound by its destination | the existing family | `const hs: f32[] = filled(4, 0.0)` |
| `literal-through-hole-param-at-callee-type` | a literal handed through a hole parameter is typed at the callee's parameter | D3225, D3226 | `function apply(h, v) { return h(v) }` then `apply((x: f32) => x, 3)` |
| `numeric-literal-union-converts-exactly-to-float` | a numeric literal union, or a join holding a wide literal, converts to a float when every member is exact | D3516, D3530, D9492, D5712 | `type N = 1 \| 2`, `const a: N = 2`, `const v: f32 = a` |
| `record-literal-takes-tagged-arm-by-tag` | a record literal at a union whose arms share a field at different numeric types takes the arm its tag names | D14540 | `type P = { k: "a", n: f64 } \| { k: "b", n: i32 }` then `const p: P = { k: "b", n: 9 }` |
| `literal-write-under-narrowing-takes-field-arm` | a literal written to a narrowed union field takes the field's own arm | D2627, D2629 | `if w.f is f64 { w.f = 5; u(w.f) }` with `w.f: f64 \| i32`, `u(v: i32)` |
| `as-opt-tests-function-arm` | `as?` to a function type tests the value's function arm | D4018 | a `(x: string) => string` value `as? (x: i32) => i32` is null |
| `absent-optional-param-reads-null` | an absent `n?: i32` reads `null` | the case's own pin | `function tag(n?: i32) { print(n == null) }` then `tag()` |

`literal-typed-by-later-uses`, `literal-through-hole-param-at-callee-type` and
`numeric-literal-union-converts-exactly-to-float` need the oracle to read T2.5 typing; they are
larger and wait on a ruling.
