## Type system (Track A)

- An undeclared name that a `std` export spells with a capitalised suffix suggests it and its import (`cos` → `cosF64`), and `T.m` on a union of string literals names the literal to write (`FileKind.Dir` → `"dir"`) (diagnostics.md D2.7, #13025).
