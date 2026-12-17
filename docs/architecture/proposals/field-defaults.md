# Optional and default record fields (`field-defaults`)

[Architecture](../README.md) › [Proposals](README.md) › `field-defaults`

**Status:** deferred: awaiting demand (owner, 2026-12-15).

**Spec it would change:** [records.md T4.1](../../spec/records.md#t4-1) (structural identity),
[T4.4](../../spec/records.md#t4-4) (literal omission), read with
[T4.5](../../spec/records.md#t4-5), [T4.6](../../spec/records.md#t4-6),
[functions.md T8.1](../../spec/functions.md#t8-1) and [T8.2](../../spec/functions.md#t8-2) (a
parameter's `?` and default), [expressions.md E11.3](../../spec/expressions.md#e11-3). These rules
are owner-set, so the owner signs off on any of this.

**Invariant.** A field's default is part of the record type's structure, interned with it, so
every reader that asks "may this literal leave out `f`, and with what" reads one fact off the type
id. Nothing outside an object literal reads or fills a missing field.

## Proposed rules

1. **`f?: T` is `f: T | null = null`**, as a declared parameter's `b?: T` is `b: T | null = null`
   (T8.2): a record type is the declaration of its fields, so its `?` takes the declaration's
   reading, not the function type's (where `?` marks an argument the callee fills). It adds no
   semantics to T4.4, which already lets a literal leave out a field that admits `null`.
2. **`f: T = e` is a field default.** The field's type is `T`; every read is a `T`. A literal
   delivered to the type may leave the field out and is built with `e`. `e` is a literal of a
   scalar, a string, `null`, or a module `const` of one of those: never a list, map, record or
   function, so no two records share one mutable default. No default reads another field.
3. **A default is structure.** `{ x: i32 = 0 }`, `{ x: i32 = 1 }` and `{ x: i32 }` are three types,
   as T8.1 makes two function types that differ only in a parameter mark two types. They store
   alike, so a value of one may be delivered to another (the default concerns literals only). A
   union with two arms that differ only in defaults is refused at the annotation: `is` cannot tell
   them apart.
4. **Only a literal is filled.** A record value without the field is not delivered to a type that
   has it (T4.6 unchanged). An un-annotated literal infers only the fields it writes; a default
   is used only under an expected type.

```vl
import { stdout } from "std:io"
type Opts = { depth: i32 = 3, name?: string }
const o: Opts = {}
stdout.writeLine(o.depth) // prints 3
stdout.writeLine(o.name == null) // prints true
```

```vl
type Opts = { depth: i32 = 3 }
const raw = { verbose: true }
const o: Opts = raw // refused: `raw` leaves out `depth`; only an object literal takes a default
```

## Prevents by construction

Two same-shape type names giving one literal two fillings (the default is on the type id, not a
name); a default observed outside a literal; a mutable default shared between records.

## Interface

- **Producer:** the record type's field rows in [`ty-canon`](../ty-canon.md) gain a default-value
  column, part of the interned key.
- **Readers:** the object-literal check (`compiler/check_container_lits.vl:checkObjLitNode` and
  the omission message beside `compiler/check_bare_brace.vl:bareBraceRequiredMsg`), which fills the
  omitted field; the [`assign`](assign.md) relation, which ignores the column; union formation,
  which refuses two arms equal but for it.

## Prior art

TypeScript `f?: T` (optional presence; object types carry no defaults). Zig struct field defaults
(`a: i32 = 0`, filled at an initializer), Kotlin and Swift constructor defaults: all nominal, so
the default rides the type's name there; in VL's structural types it rides the structure, as
T8.1's marks do. Rust has none (`..base` copies from a value, which rule 4 declines). OCaml and
PureScript records have none.

## Cost and reversibility

Parser: `?` before `:` and `= e` after a field type. Checker: one column, one literal fill. No
run-time cost beyond the written value. Rules 1 and 2 are one-way doors once built; rule 3 is
one-way too (merging the three types later would change which literals check). Rule 4 can open
later.

## Open questions

1. Take rule 1 alone, rules 1 to 4, or neither.
