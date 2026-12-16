## Type system (Track A)

- `for field f: F in T { … }` runs once per field of the instance's record, in T9.12's order:
  `f.name` and `f.index` are each copy's constants, and `x.[f]` reads that field.
  - A call in the walk body is keyed per copy. A local typed by the field's type, a walk inside a
    walk, and a walk reached through a call all run.
  - `return` and `break` in a walk body act on the enclosing function or loop.
- A walk is refused at a type that is no record (``print(count(3))``: "`for field` walks a record,
  and `i32` is not one"), and where it reads a field that holds a function.
- Still refused with D18835: a record walk literal, a store into a record under construction, a
  match or test on a walk name, and a walk over an `infer` name or a bounded type parameter.
