## Types & semantics

- **A union compare reads each operand's members under their own tags and owes no retag
  (proposed by the EQ-UNION lane, 2026-12-05, reviewed by architecture-reviewer; for the
  coordinator's ruling).** The eq-plan target first read a box of another union type through
  `unionRetagOf`. Tags are module-wide (`assignTags`, `scalarTagOfKind`), so `(i32|string)` and
  `(i64|string)` already tag their `string` members alike and their numbers by kind. `$eq` reads
  each side's member at that side's own tag, then compares the pair at its wider kind
  (expressions.md §E3.1). A retag belongs to a delivery, and a compare delivers neither operand,
  so routing it through `unionRetagOf` would decide a second time a fact the layout already
  holds.
