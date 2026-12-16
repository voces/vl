## Type system (Track A)

- **A string method on a char literal is told what a char literal is:** `'a'.toString()` and `'a'.charCodeAt(0)` name the code point and `fromCodePoint(c)`, instead of offering `std:fmt`'s `toString`, which would render `97` (diagnostics.md D2.7).
