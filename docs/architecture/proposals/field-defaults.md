# Optional and default record fields (`field-defaults`)

[Architecture](../README.md) › [Proposals](README.md) › `field-defaults`

**Status:** planned. Raised by #13025 ("optional or default record fields").

**Spec it would change:** [records.md T4.4](../../spec/records.md#t4-4) (literal omission),
read with [T4.1](../../spec/records.md#t4-1) (structural identity), [T4.5](../../spec/records.md#t4-5)
(fresh delivery), [T4.6](../../spec/records.md#t4-6) (width subtyping), and
[functions.md T8.2](../../spec/functions.md#t8-2) / [expressions.md E11.3](../../spec/expressions.md#e11-3)
(what a parameter default may be).

**Invariant.** A field's omission is decided only at an object literal, against the record type
the literal is delivered to. A field type, a record's layout and every delivery of an existing
record are unchanged: nothing outside a literal ever reads or fills a missing field.

## Proposed rules

1. **`f?: T` is a spelling of `f: T | null`.** The two are the same type: same identity under
   T4.1, same layout, same `==`. T4.4 already lets a literal leave out a field whose type admits
   `null`, so `f?: T` adds no semantics, only the TypeScript spelling. `f?: T | null` is the same
   type again. A field marked `?` whose `T` is `void` or `never` is refused as for `T | null`.
2. **`f: T = e` is a field default.** The field's type is `T`, not nullable, so every read is a
   `T`. An object literal delivered to a record type with a default may leave the field out; the
   literal is then built with `e`, evaluated at the literal. `e` is what a parameter default may
   be (E11.3): a literal, a module-level `const`, or `__callsite__`, so one value fills every
   literal everywhere, and no default reads another field.
3. **A default is part of a declared record type, not of its structure.** Two record types that
   differ only in a default are the same type (T4.1); a default is read only from the type the
   literal's expected type names. Where the expected type is a union with two record arms that
   leave the choice open, or there is no expected type, the literal has no defaults and must give
   the field: a fill is never inferred.
4. **Only a literal is filled.** A record value that lacks the field is not delivered to the type
   with the default: width subtyping (T4.6) still needs every target field present, and a fresh
   record (T4.5) is filled only when it is written as the literal at that delivery. So `{ b }`
   bound to a `const` and passed later is refused, as today, naming the missing field.

## How it reads with structural typing and inference

- **Structural.** Rule 1 changes nothing structural; rule 3 keeps defaults out of the type
  relation, so subtyping, `is`, `==`, map keys and mono keys do not see them, and no view or
  conversion is added (T4.6's "no copy" holds).
- **Inference.** An un-annotated literal infers the fields it writes, as today. A default is used
  only under an expected type (an annotation, a parameter, a return type, a field, an element).
  Nothing infers a default from use.
- **Literals.** Missing-field refusals name the field and, when the type has a default, say where
  it is declared. A default never hides a misspelt key: an unknown key is refused as today.

## Prior art

TypeScript: `f?: T` is optional presence (`undefined`), and object types carry no defaults; VL has
no `undefined`, so absent is `null` (rule 1). Zig: struct field defaults `a: i32 = 0`, filled at
an initializer and not part of the type's identity, which rules 2 and 3 follow. Kotlin data classes
and Swift memberwise initialisers: defaults are constructor-site, as here. Rust: no field defaults;
`..Default::default()` copies from a value, which rule 4 declines (a fill from a value is a copy).
OCaml: none.

## Cost and reversibility

Parser: `?` before `:` and `= e` after the field type in a record type. Checker: the literal's
delivery check reads the expected type's defaults; the elaborator writes `e` into the literal.
No runtime cost beyond the written value. Rule 1 is a one-way door (dropping it refuses `f?:`);
rule 2 is too. Rule 4 is a door that can open later (filling non-literal deliveries) without
breaking a program.

## Open questions

1. Take rule 1 alone, rules 1 and 2, or neither.
2. Rule 3: defaults only on a `type` declaration's record, or also on an inline record type.
