## Type system (Track A)

- `x is {[string]: K[]}` over `{[string]: u8[]} | i32` (and a list beside a non-null kind) reads the container's contents instead of settling false: the one container member is tested, then its values (D19885).
