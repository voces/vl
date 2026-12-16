## Parser (Track G — complete)

- **Record patterns (S2.6):** `const { a, b: n } = v`, `let { a } = v` and `for { dx, dy } in xs` bind each name to what `v.a` reads; `vl fmt` keeps the pattern; a list pattern is refused with its contract (#13025).
