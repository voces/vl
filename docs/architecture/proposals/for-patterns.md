# Destructuring in `for` and `const` (`for-patterns`)

[Architecture](../README.md) › [Proposals](README.md) › `for-patterns`

**Status:** planned. Raised by #13025 ("destructuring in `for` (`for [dx, dy] in …`), with tuple
types").

**Spec it would change:** [records.md T6.3](../../spec/records.md#t6-3) ("no tuples and no
destructuring", owner 2026-09-29 (B)), [statements.md S5](../../spec/statements.md) (`for`),
[OPEN-QUESTIONS Q16](../../spec/OPEN-QUESTIONS.md#q16) (tuple types, owner note 2026-12-05, "we
don't need to build it now"), `docs/internals/open-rulings.md` A-destructure (open).

**Invariant.** A pattern binds names to fields read from one value, and is checked against that
value's type: it never constructs a type, never tests, and never fails at run time.

## What is ruled and who ruled it

- No tuple types and no tuple syntax: the **owner**, 2026-09-29 (B) (T6.3), restated as an owner
  note on 2026-12-05 (Q16). A lane or the coordinator cannot reopen it; `for [dx, dy] in …` with a
  tuple element type needs the owner.
- Object, array and parameter destructuring: **open** (A-destructure), with list destructuring
  bounded by the no-tuples ruling. This part the coordinator can rule.

## Proposal

A **record pattern** `{ a, b: name }` where a `const`, a `let` or a `for` binds a name:

```vl
const DIRS = [{ dx: 0, dy: 1 }, { dx: 1, dy: 0 }]
for { dx, dy } in DIRS { print(dx + dy) } // prints 1, 1
const { dx: ex, dy: ey } = DIRS[0]
print(ex) // prints 0
```

- `{ a }` binds `a` to the value's field `a`; `{ a: n }` binds `n`. The value's static type must
  have each named field: a record, a named record, or a union whose every arm has it, read as
  `.a` reads it (so the binding's type is the field read's type, narrowing included). A pattern
  naming a field the type lacks is refused at the pattern, naming the field.
- No nesting, no defaults, no rest, no list patterns in this step (each is a later, separate
  door). `let { a } = v` makes `a` a mutable local; it does not write back to `v`.
- The value is evaluated once, then fields are read left to right (`stackify`'s order).
- It is sugar: `for { dx, dy } in xs { B }` is `for e in xs { const dx = e.dx; const dy = e.dy; B }`
  with `e` unnameable, so inference, narrowing and codegen see only field reads.

List patterns `[a, b]` stay out: on a `T[]` the length is not static, so a pattern would either
trap on a short list (a run-time failure from a binding form) or need a fixed-length type, which
T6.4 holds (D3804) and Q16 leaves to the owner.

## Prior art

TypeScript object destructuring (`const { a, b: n } = v`) is the surface. Rust and Swift patterns
are irrefutable in `let`/`for` exactly when no test is needed, which the record-only rule keeps;
Rust and Swift tuple patterns are what the owner's no-tuples ruling declines. OCaml record patterns
(`let { a; b = n } = v`) and Kotlin's `componentN` destructuring of data classes are the record
form.

## Cost and reversibility

Parser: a pattern where `const`, `let` and `for` take a name. Binder: one binding per field.
Checker and everything after: nothing new (it desugars to field reads). A one-way door once
built; list patterns and nesting stay openable.

## Open questions

1. Rule A-destructure: record patterns in `const`, `let`, `for` (this proposal); parameter
   patterns out of this step.
2. Put tuple types (Q16) to the owner, or leave Q16 on demand.
