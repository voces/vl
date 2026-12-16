## Codegen, memory & runtime (Track B)

- A `==` or `!=` between a name typed `null` and a value never `null` (`x == "a"` with `x: null`, or a generic instance at `null`) answers its constant instead of being refused at emit or trapping the compiler inside a `match`; its warning names the `null` side (D19690).
