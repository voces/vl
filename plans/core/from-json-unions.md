# `fromJson` for unions of records: what the second step takes (C137)

2026-12-26. Follows from-json.md, parts 4 and 9. Nothing here is built. The names and sizes are my estimate.

**Short version.** It needs one new piece of language, a way to go through the members of a union in a type match. std can't do it with what the spec has. So it is Robert's call, not a std change. I'd do it, but after the switch: doing it by hand works meanwhile, and the new form would otherwise be built for one user.

## What is read
```vl
type Shape = { kind: "circle", r: f64 } | { kind: "rect", w: f64, h: f64 }
const s = fromJson<Shape[]>(text)
```
A union is read when one field holds a different string literal in every member. Then a text fits at most one member. Any other union of records stays refused.

## By hand, until then (runs on the new core)
```vl
function shape(j: Json | JsonError): { value: Shape } | JsonError {
  if j is JsonError { return j }
  if j.at("kind") == "circle" {
    const c = j.fromJsonValue<Circle>()
    return if c is JsonError { c } else { { value: c.value } }
  }
  const r = j.fromJsonValue<Rect>()
  return if r is JsonError { r } else { { value: r.value } }
}
```
What is unpleasant about it:
- The record has to be wrapped again: `{ value: Circle }` is not a `{ value: Shape }`, since records don't widen.
- `{"kind": "blob"}` says "missing /h", unless the program tests for it.
- A list of shapes, or a record that holds one, can't be read in one call.

## The new form
```vl
// in std's read<T>:
tagged => readTagged<T>(p, depth)

function readTagged<T>(p: Scan, depth: i32): T | null {
  for member m: M in T {            // once for each record of the union
    if tag == m.value { return readRecord<M>(p, depth) }
  }
  …                                 // mismatch at the tag's field
}
```
- **`tagged`**, a kind beside `record` and `function`: fits a union of records that a literal field tells apart.
- **`for member m: M in T`**, only where `T` fits `tagged`: `M` is the member, `m.tag` the field's name (`"kind"`), `m.value` its literal in `M` (`"circle"`). Its body is walked once a member, as a field walk's is once a field.
- Order: by the literal, in byte order, so it doesn't depend on how the type is written. With two fields that qualify, the first by name is the tag.

**Without new language?** I looked for three ways and found none that keeps the rule:
- Trying the members in turn needs the members, which no pattern gives.
- A pattern that takes one member off a union, `(infer M) | (infer R)`, can't say whether *all* members are told apart, so a union that must be refused would be read wrongly.
- A list of member types in the call, `fromJson<Circle, Rect>`, needs a function for each count, and doesn't reach a union inside a record.

## Cost
| Part | Lines, about |
|---|---:|
| Parser and formatter (shared with today's compiler, which refuses the form) | 60 |
| `compiler/core`: the pattern in `kinds.vl`, the walk in `walks.vl` | 180 |
| `std/json.vl`, both readers | 90 |
| Spec: T9.11b, T9.12, STD3.10 | 50 |
| Tests | 200 |

In the text reader the tag may come last, so the object is read twice up to its tag. With the tag first, as writers mostly put it, that is one member.

**Who else would use it:** a `toJson` for typed values, and a printer, need to go through a value's members. A plain `match` does that by hand today.
