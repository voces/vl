## Type system (Track A)

- **D19917 narrowed:** a top-level read or write before its initializer is a check error (statements.md S3.2), an effect-free initializer moves above the read (S3.6), and a std host call such as `nowMillis()` is not host re-entry (STD2.7).
