## Types & semantics

- **Record width has one set, keyed by the runtime tag (coordinator ruled, 2026-12-05; proposals
  `is-width`, `arm-lead`).** `is-width`'s width set becomes keyed by the box's runtime tag: every
  module variant assignable to the pattern. Its static per-(operand, pattern) answer is that set
  read at a statically known tag. `arm-lead`'s box that keeps a wider record's own tag reads the
  same set. A second set was refused: two enumerations of which shapes are a record's width are
  two producers of one fact.
