## Type system (Track A)

- **D19618 narrowed:** a `void` value's error names the callee's missing `return` at an index, an interpolation hole, a spread, a `!`, a called value and a match scrutinee too, and for a generic function, a lambda a `const` holds and a method call (diagnostics.md D2.6); a `!` over a `void` value is now one error.
