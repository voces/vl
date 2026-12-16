## Type system (Track A)

- **D19625 closed:** a cast whose operand already fits its target (a record holding every field of a record target) is refused in every form as a cast that does nothing, as the same-type cast was; `as!` and `as?` no longer answer the operand's own type (expressions.md E8.7).
