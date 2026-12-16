## Type system (Track A)

- `for field f: F in T { … }` runs once per field of the instance's record, in T9.12's order:
  `f.name` and `f.index` are each copy's constants, and `x.[f]` reads that field.
  - A call in the walk body is keyed per copy. A local, list or literal typed by the field's
    type, an interpolation, a range or list loop, a walk inside a walk, and a walk reached
    through a call all run.
  - A flat record walks in declaration order.
  - `return` and `break` in a walk body act on the enclosing function or loop.
- A walk is refused at a type that is no record (``print(count(3))``: "`for field` walks a record,
  and `i32` is not one"), and where it reads a field that holds a function.
- Still refused with D18835: a record walk literal, a store into a record under construction, a
  match or test on a walk name, and a walk over an `infer` name or a bounded type parameter.
- Refused loudly at emit with D19746: a loop over a collection typed by the walk's field type.
- Refused loudly at emit with D19753: a copy's value delivered through a reader keyed by the
  function alone, as `const u: F | null = if … { null } else { x.[f] }` at a `boolean` field.
