# Fields that are only read (`core-readonly`)

[Architecture](../README.md) › [`core`](README.md) › `core-readonly`

**Status:** partial. What is refused though a rule allows it is listed under Gaps.

**Invariant.** A `readonly` field gives, for every record that its place may hold, the value that the record has there, as
the type that the place names ([T4.9](../../spec/records.md#t4-9)), and nothing writes it through that place. The record
itself stays as it is stored.

**Class prevented.** A field read as another type than the record stores, and a record changed through a place that only
reads it.

## Interface

| Asks | Of | Read by |
|---|---|---|
| whether a field stored as one type is read as another | `compiler/core/fits.vl:standsInPart` | `fits.vl:records`, `deliver.vl:agrees` |
| the code of such a read | `compiler/core/unit.vl:partOf`, `compiler/core/boxes.vl:crossed` | every read of a field of several layouts |
| whether a write is one of a `readonly` field | `compiler/core/records.vl:writeField`, `compiler/core/grants.vl:isUnwritable` for a type parameter | `exprs.vl` |
| what a bound names, and which of it is only read | `compiler/core/grants.vl:grantsOf` | `grants.vl:grantOf`, `isUnwritable` |

## How it works

- The parser hands both cores one spelling: the type of a `readonly` field stands inside `RO_FIELD` (`compiler/ast.vl`).
  `compiler/core/annotations.vl:addField` makes it a mark of the record's node, and `readonly R` marks every field.
  Today's core refuses the wrapper by name (`compiler/check_relate_core.vl:roFieldFail`).
- A place of a record with `readonly` fields holds records of several layouts, as a slot that takes records with more
  fields does ([containers](containers.md)). The function that reads the field knows the layout, so it can convert a
  number, put a value in a box or take `null` as any reference that may be null. `standsInPart` allows what
  `boxes.vl:crossed` has code for: a list or a map in the field goes where it would as an element of a `readonly` list.
- In a box, a number takes the box's one number type. With two that it could be, nothing says which, and it is refused.
- A field that isn't `readonly` keeps the rule of a place that writes, also inside a `readonly` one.
- **Equality and hashes** read a field that the place names as the type that it is there, and the others as they are
  stored. `equals.vl:shownAs` finds the type that the place knows a value at, and `shownIn` logs the value's own layout
  for it, so that the function that compares the two knows every layout it can meet.
- A getter meets a bound's `readonly` field, as it is read alone (`generics.vl:fieldIn`). The body of a function with a
  bound is walked at its own type parameters, and a write of a field that the bound names as `readonly` is refused there,
  whatever calls it.

## Gaps

- Refused: a function in a field read as a union that is in a box, and a number in a field that is read as a union with
  two number types that take it.
- A bound's `readonly` field takes what goes to the asked type as it is: an `i32` field doesn't meet `{ readonly n: f64 }`.
- A write in a function declared inside a generic one is refused only at the types that a call gives, not where it is
  written. So is one by another generic function that the value is handed on to.

## How it is checked

`tests/vl/core/linked/readonly_fields.vl` reads, writes, compares and hashes such fields for each pair of stored and
named type, and as bounds.
