## Type system (Track A)

- **D19372 closed:** a hole lambda whose returns differ (`if c { return {f: a} } return {f: b}`) now answers as the named function with the same body: the call and the instance both read the one fold (`holeRetTyOf`), so `g(true, 1, 2.5).f` is `f64`.
