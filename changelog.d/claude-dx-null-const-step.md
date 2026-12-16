## Type system (Track A)

- An un-annotated `const x = null` has the type `null`, as `const x: null = null` does, instead of an inference hole no write can fill: `x!` is refused, a compare with a literal warns `dead-null-test`, and a `??` on it warns that it always takes its default (D18724, D19706). A `null`-typed name as a value-`if` arm joined into a union now runs, where it was refused at emit.
