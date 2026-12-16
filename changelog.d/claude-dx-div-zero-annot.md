## Type system (Track A)

- An integer `/` or `%` by an annotated `const` equal to 0 (`const Z: i32 = 0`) or by a cast of 0 (`0 as i64`) is refused like a literal zero divisor, where it trapped at run time (D19710).
