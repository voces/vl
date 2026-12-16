# Structural operation admission (`op-admission`)

[Architecture](../README.md) › [Proposals](README.md) › `op-admission`

**Status:** partial

**Invariant.** Every admission site asks `admits(ty, op)`, which is `supports(ty, op)` — one
structural relation over a type's shape, holding over a union iff it holds on every member's
base — and `lowered(ty, op)`; no site or emitter reader keeps its own kind table or literal arm.

## Prevents by construction

One admission site accepting a shape another refuses, or a union refused that every member supports,
or accepted though a member is a container.
A step after `?.` refused though the plain step is admitted at the guarded type, or one that
absorbs a `null` other than the one its `?.` met. A check-clean program the emitter cannot lower:
where a shape is supported but not lowered, the refusal names a capability gap ("not yet lowered: …"), never a rule. A runtime check the program
asked for (`x!`, `as!`) that traps without its located reason, or prints its place two ways.

## Rulings

The operator cells follow types.md T3.7 (a literal at its base), lexical.md L7.3a (every numeric
primitive renders), expressions.md E3.3 (ordering) and records.md T5.1, T7.2, T7.3. Each cell
follows an existing rule rather than a new one: a literal type has its base's operators, and
ordering and `==` over a numeric union dispatch per member pair. Equality stays with
[`eq-plan`](eq-plan.md). Key admission is structural ([records.md §T7.3](../../spec/records.md#t7-3)):
a key is a type `==` accepts whose every part is itself a key type, and a storage type is never
one, so key equality is one compositional relation and a record holding NaN is found.
`print`'s argument is an admission site too ([std.md §STD1.4](../../spec/std.md#std1-4)): it is
admitted where `admits(ty, "print")` holds, which over a union is on every member, so a container
member refuses the union.

## Interface

- **Producer:** `compiler/check_types.vl` — `supports(ty, op)`, the structural relation, an
  exhaustive match over the type's kind; `lowered(ty, op)`, the one table of what is built (a union
  lowers only where its members meet at one base); `admits(ty, op)`, their conjunction. `SOp` lists
  the operations answered so far. `litUnionBaseTy(ty)` is the one encoding of a literal at its
  base, which `supports`, `lowered` and the receiver funnel all read.
- **The literal-receiver funnel** (T3.7 at a receiver): `strLitRecvTy` maps a literal or a literal
  union to `string` for member, index and walk; `strLitRecvAt` (`compiler/check_builtin_methods.vl`)
  also stamps the read so the emitter decodes the atom there; `strLitMethodRecvAt` does so for a
  built-in method only, a `self`-function taking the literal itself.
- **The emitter's receiver read type:** `compiler/emit_ty_canon.vl:readContainerTyAt`, for the walk,
  which maps a literal or a literal union to its base through `litUnionBaseTy`; index, built-in
  method, order and template operands ask `compiler/emit_classify.vl:exprStrOperand`, a string or a
  literal union's atom. The IR builds such a receiver at its string through
  `compiler/ir_build.vl:strPartAt`.
- **Readers so far:** the index arm and its pin floor (`indexFloorMsg`), the index operators'
  dispatch (`opIdxDeadRecv` and the three operator sites), the `for` arm, both bindings, and the
  `Map`/`Set` key gates (`builtinCollAppTy`, the two `{[K]: V}` arms, `collCtorTyArgsTy`,
  `annUnresolvedErr`, `checkInferredMapKey`). `compiler/check_access.vl:checkIndexHole` reads the
  concrete key table (`mapKeyTySupported`) on purpose: it classifies a hole receiver by its index,
  and a type-variable index may be an `i32` at an instance, so it is no admission site.

## How it is built, and what is left

| operation | admission | rule | status |
| --- | --- | --- | --- |
| `x[i]` | `admits(x, "index")` | array, map, string; literal at its base; union if every member | built |
| `for e in x`, `for i, e in x` | `admits(x, "iter")` | the same | built |
| `.length`, string methods | the receiver funnel | a literal union is its string | built |
| render | `tplUnionRendersTy` | every member renders | left: a mixed union's render is per-arm dispatch, [`union-arms`](../union-arms/README.md) |
| `as%` | per member | every integer member wraps | built; joins `admits` with its next consumer |
| a step after `?.` | the same step at the guarded receiver's type | types.md T5.2a; a struct-field link keeps its per-link read | partial |
| `x!` | every operand but `null` alone | the type without `null`; an operand `tyProvesNonNull` holds of is `dead-non-null-assertion`, still lowered | partial: `checkNonNullAssert` decides it outside `admits` |
| order | E3.3 | per member pair | left, with its consumer |
| `==` | `isEquatable` | eq-plan | left, with [`eq-plan`](eq-plan.md) |
| key | `admits(k, "key")` | T7.3; a type variable at each instance (T9.1) | partial |
| `print` argument | `tyPrintsAsRef`, `printUnionRefusal` | STD1.4: every member printable | left: decided in `check_calls` and `check_demands` outside `admits`; joins it with its next consumer |

`x!` ([expressions.md §E8.8](../../spec/expressions.md#e8-8)) is decided and lowered in one place,
`compiler/check_operators.vl:checkNonNullAssert`. Every `x!` is rewritten in place to the value
form `as!`'s record cast takes (`castFitAt`, through `luValueAt`): `{ const $nn = x; if $nn != null
{ $nn } else { __trap__("! at <line>:<col>: null") } }`. The emitter and the IR see only a null test,
which their dead-test fold removes where the type proves non-null, and the existing `__trap__`
reason path. The result type is narrowing's `compiler/check_type_shape.vl:nonNullNarrowTy`, in the
quiet pass and through the `!= null` test alike. The warning reads `tyProvesNonNull`, the dead null
test's predicate, and so decides a diagnostic only, never whether the check runs. The trap reason
is a per-site string, not an `__as_fail__` row: the rewrite runs before monomorphization, and
`__as_fail__` is keyed on the emitter's `AsExpr`.

A step after `?.` ([records.md §T5.2a](../../spec/records.md#t5-2a)) is admitted where the same step
without the guard is admitted at the value the chain reached, and lowered in one place,
`compiler/check_opt_chain.vl:optStepLower`, to the same value form, re-checked at once:
`{ const $oq = <head receiver>; if $oq == null { null } else { $oq<links><step> } }`. The binding is
the receiver of the nearest `?.` (`optChainBaseAt`), and every link after it, a guarded `.`, an
index, a call or an earlier lowered step, is rebuilt as a plain read (`optPlainFrom`), so a link's
own `null` is refused by that read at the template and at every instance alike. A lowered step, and
a method call staged through a binding of its receiver (`checkOptCallNode`), keeps a copy of itself
as written (`optStepNote`) for the steps after it to read the chain through; the pre-check hoist
leaves a guarded `.` off a call or index of its own chain to this lowering. The null test is dropped
only off a head receiver known not to be `null`. A step is a guarded link when its receiver is one
with no parenthesis or `!` between (`optChainLinkAt`). The member, index and call arms hand it every
such step except a `.` or method link off a struct field directly on the chain, which keeps its
per-link read and its own-null floor. The rewrite runs at the template only: a guarded `.` off a
hole is lowered there, since an instance's re-check shares the body and does not rewrite it.

A union `as!` ([expressions.md §E8.2](../../spec/expressions.md#e8-2)) is rewritten by the same
`castFitAt` value form, `{ const $rc = x; if $rc is T { const $rh: T = $rc; $rh } else {
__trap__("as! T at <line>:<col>: not exact") } }`, so its hit is delivered at `T` and its miss
traps with the reason `x!`'s does, both spelled by `trapReasonAt`. A target holding a list or map is
left to the emitter, since a narrowed collection is not delivered whole through a binding. That a
rewritten site is still a cast is one fact: `castFitAt` notes it as it rewrites
(`compiler/ast.vl:castSiteNote`), and readers ask `compiler/ast.vl:castSiteAt`, which also answers
for an `as` node; the redundant-annotation rule's tail walk (`castTailLeaves`) stops there.

`lowered` is false for a mixed union (`string | i32[]`): per-arm dispatch
([`union-arms`](../union-arms/README.md)) flips its cells as it lowers each operation, and each cell
has a capability probe (`scripts/capability-probes/index-over-mixed-union-of-string-and-list.vl`,
`for-in-over-mixed-union-of-string-and-list.vl`). Acceptance: the string-literal-union matrix
(`scripts/capability-probes/matrix/strlit-union-ops.matrix.vl`); the rows filed under
`Mechanism: op-admission` close as their operations move onto `admits`, the mixed-union ones once
`lowered` flips; a nullable field widening is a delivery rule, not an operation.

## Status and gaps

Partial. Co-producers the mechanism has not yet absorbed, each with the step that removes it:

- Member reads over a union keep their own per-member arm (`checkMemberUnionTy`, "not on every
  member"): removed when member access joins `SOp`.
- `exprStrOperand` and the other `exprIsLitAtom` callers outside `strPartAt` decide the atom's
  read from its rep: removed as each moves onto `readContainerTyAt`.
- Render, order and equality admission have their own predicates: removed as each joins `SOp`.
- Key admission re-decides a type-variable key per instance at the constructor and inferred readers
  only: an annotation's map type is admitted once at the template, and a `{[K]: V}` parameter is
  lowered by its template spelling; removed when instance re-validation asks `admits` over every
  map type. Structural keys (a record, a list) are not built: `mapKeyRepTy` is the scalar table.
- A guarded step has three stagings: the per-link `?.` read and emit plan of a struct-field `.`
  or method link (`checkOptMemberRead`, `checkOptCallNodeGo`), kept for N2.6's narrowing of
  `x?.y`; the `$oc` binding of a method's own receiver (`checkOptCallNode`), which decides the
  value when the method is the chain's last step; and `optStepLower`. The
  `$oc` staging is removed when a method step is lowered by `optStepLower` from the chain's head,
  and the per-link read when N2.6 reads `x?.y` as the place `x.y` off the head's binding. Until
  then such a method step in an inferred body is refused at a nullable instance, a first-link
  `?.` off a hole is read through the hole demand rather than lowered, a chain off a receiver
  only ever `null` at an instance is refused past its first link, and `optStepLower` refuses at
  an instance's re-check rather than rewrite the shared body.
- `x!` admits by `checkNonNullAssert`'s own `null`-only test: removed when it joins `SOp` as
  `"nonnull"` over `tyProvesNonNull`.
- The located trap place has two producers: `compiler/check_operators.vl:trapReasonAt`, which
  `x!` and every union `as!` that `castFitAt` lowers read, and `__as_fail__` (`irAsFailFnCode`)
  for numeric `as!`. A union `as!` the checker leaves to the emitter traps with no reason: a
  type-parameter target, a gradual union parked on its parameter, a type parameter pinned at a
  union, an instance-only miss (`asInstMissNote`), and a target holding a list or map. Removed by
  one located-trap producer read at the instance, which also replaces the per-site reason literal
  with `__as_fail__`'s three constants.

