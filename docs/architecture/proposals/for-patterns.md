# Record patterns in `const`, `let` and `for` (`for-patterns`)

[Architecture](../README.md) › [Proposals](README.md) › `for-patterns`

**Status:** planned

**Spec it would change:** [records.md T6.3](../../spec/records.md#t6-3) (no tuples; no
destructuring), [statements.md](../../spec/statements.md) S2 (declarations), S3.3 (one binding per
name in a scope) and S5.4/S5.5 (`for`), [OPEN-QUESTIONS Q16](../../spec/OPEN-QUESTIONS.md#q16)
(tuple types). T6.3's "no tuple syntax" is owner-set and stays; its "no destructuring" half is
not owner-set, so it is this proposal's to change.

**Invariant.** A pattern is a spelling of field reads of one value, evaluated once: each name is
bound exactly as the plain spelling `const n = v.f` (or `let`, or a `for` element) would bind it,
to what `v.f` reads. It never constructs a type, never tests, and never fails at run time.

## Proposed rule

A **record pattern** `{ a, b: n }` may stand where `const`, `let` or `for` binds a name.

```vl
const DIRS = [{ dx: 0, dy: 1 }, { dx: 1, dy: 0 }]
for { dx, dy } in DIRS { print(dx + dy) } // prints 1, 1
const { dx: ex } = DIRS[0]
print(ex) // prints 0
```

```vl
const p = { x: 1 }
const { z } = p // refused: no field 'z' on {x: i32}
```

```vl
const [a, b] = [1, 2] // refused: there are no list patterns; a list's length is not part of its type
```

- `{ a }` binds `a` to `v.a`; `{ a: n }` binds `n`. In a pattern `:` renames; it never annotates.
  A type goes after the whole pattern: `const { a }: P = v`.
- A name reads exactly what `.a` reads: a field, a getter (E11.5), a list's `length`. A union
  reads as `.a` does: "field 'n' is not on every member of A | B — narrow with `is` first".
- Binding kind is the plain spelling's: `const` and `let` as written; in `for`, each name is the
  element variable's kind (assignable, S5.5). Assigning one never writes back to the value.
- The value is evaluated once, before any binding; names are bound left to right. Two equal names
  in one pattern, or a name already bound in the scope, are refused as S3.3 refuses them.
- A name bound from a discriminant does not narrow the value it came from, as `const k = s.kind`
  does not today.
- No nesting, no defaults, no rest, no list or tuple patterns in this step; `{ a, b } = p` as an
  assignment stays refused with its existing message.

Why a second spelling of `const a = v.a`: a loop over a list of small records reads the same two
or three fields on every line, and the pattern names them once at the loop head; it adds no
meaning, so it costs nothing to read.

## Prevents by construction

A pattern name whose type or narrowing differs from the field read it stands for; a binding that
can fail; a hidden temporary that captures or is captured by a user name.

## Interface

- **Producer:** the parser keeps a pattern node (`compiler/parser.vl:parseFor` and the declaration
  parser), so `vl fmt`, hover and rename see what was written.
- **Readers:** the binder (`compiler/bind.vl:bindProgram`) desugars it to one binding of an
  unnameable temporary plus one field read per name, the temporary declared in the scope so no
  user name resolves to it; the checker, narrowing and codegen see only the field reads.

## Prior art

TypeScript object destructuring is the surface (by name; `:` renames). Rust struct patterns and
OCaml record patterns bind by name and are irrefutable in `let` and `for`, as here. Kotlin
destructures positionally (`componentN`), Swift's `let` takes tuple patterns only, and Zig
destructures tuples, arrays and vectors: the tuple camp, which T6.3 declines. TypeScript 4.6
narrows a destructured discriminant's siblings; VL does not.

## Cost and reversibility

Parser and binder only. One-way once built (removing it refuses `const { dx } = DIRS[0]`); list
patterns, nesting and parameter patterns stay openable.

## Open questions

1. Rule record patterns in `const`, `let` and `for`; parameter patterns stay out of this step.
2. Tuple types (Q16) stay with the owner, on demand.
