# Structural operation admission (`op-admission`)

[Architecture](../README.md) › [Proposals](README.md) › `op-admission`

**Status:** partial (index and `for` admission, and the literal-receiver rule, are built)

**Invariant.** An operation is admitted by `supports(ty, op)`, one structural relation over a type's
shape and stored form; over a union it holds iff it holds on every member's base type. A site asks
`admits(ty, op)`, which adds whether that admitted operation has a lowering.

## Prevents by construction

One admission site accepting a shape another refuses, or a union refused that every member supports.
A check-clean program the emitter cannot lower: where a shape is supported but not lowered, the
refusal names a capability gap ("not yet lowered: …"), never a rule.

## Rulings (coordinator, 2026-12-05; spec ids from DOCS-1)

1. **T3.7.** A literal type, or a literal union of one base, admits exactly its base's operators,
   and the result has the base type: `"a" | "b"` + `"x"` is `string`, `1 | 2` + 1 is `i32`. A
   literal never admits less than its base.
2. **L7.3a.** Every numeric primitive renders in an interpolation hole, `f32` included.
3. **E3.3.** Ordering is admitted when both operands are numbers whose members meet losslessly
   (`i32 | i64` at `i64`, `i32 | f64` at `f64`; `i64 | f64` refused), or both are strings, literal
   strings and their unions included. A number against a string has no meet and is refused.

Equality stays with [`eq-plan`](eq-plan.md) (E3.1, T7.2: map and set `==` order-insensitive). Keys
follow T7.3; `T | null` follows T5.1 (refused until narrowed, except `==`, `!=` and `??`).

## Interface

- **Producer:** `compiler/check_types.vl` — `supports(ty, op)`, the structural relation, an
  exhaustive match over the type's kind; `lowered(ty, op)`, the one table of what is built (a union
  lowers only where its members meet at one base); `admits(ty, op)`, their conjunction. `SOp` lists
  the operations answered so far.
- **The literal-receiver funnel** (T3.7 at a receiver): `strLitRecvTy` maps a literal or a literal
  union to `string`; `strLitRecvAt` (`compiler/check_builtin_methods.vl`) also stamps the read so the
  emitter decodes the atom there. The emitter's one predicate is `exprStrOperand`
  (`compiler/emit_classify.vl`): a string, or a literal union's atom, which a string operation reads
  at its member string; the IR builds that receiver at its string (`deliverStr`).
- **Readers so far:** the index arm and its pin floor (`indexFloorMsg`), the index operators'
  dispatch (`opIdxDeadRecv` and the three operator sites), and the `for` arm.

## How it is built, and what is left

| operation | admission | rule | status |
| --- | --- | --- | --- |
| `x[i]` | `admits(x, "index")` | array, map, string; literal at its base; union if every member | built (replaces `tyBuiltinIndexable`) |
| `for e in x` | `admits(x, "iter")` | the same | built (replaces the arm's kind test) |
| `.length`, string methods | the receiver funnel | a literal union is its string | built (the two `.length` literal-union arms deleted) |
| render | `tplUnionRendersTy` | every member renders | left: a mixed union's render is per-arm dispatch, [`union-arms`](../union-arms/README.md) (D18484) |
| `as%` | per member | every integer member wraps | built in #11857; joins `admits` with its next consumer |
| order | E3.3 | the members' lossless meet | left, with its consumer |
| `==` | `isEquatable` | eq-plan | ISSUES-8 |
| key | `mapKeyTySupported` | T7.3 | left, with the maps owner |

`lowered` is false for a mixed union (`string | i32[]`): UNION-1's per-arm dispatch (U7b) flips its
cells as it lowers each operation, and each cell has a capability probe
(`scripts/capability-probes/index-over-mixed-union-of-string-and-list.vl`,
`for-in-over-mixed-union-of-string-and-list.vl`). Acceptance: the string-literal-union matrix
(`scripts/capability-probes/matrix/strlit-union-ops.matrix.vl`) runs 82 of 82; D18483, D18487 and
D18492 run; D18486, D18179 and D18484 are UNION-1's once `lowered` flips; D18147 and D18054 are
ISSUES-8's and the maps owner's; D18214 is a delivery rule, not an operation.

## Open questions

- Whether "hashable" is a structural property of the type or a ruled list of kinds (T7.3 lists kinds).
