## Type system (Track A)

- **D19917 narrowed:** a top-level read or write before its initializer is a check error (statements.md S3.2), and an effect-free initializer moves above the read (S3.6); of 41 corpus cells that trapped, 28 are refused and 13 run.
- **std host functions are not host re-entry:** calling `nowMillis`, `monotonicNanos` or `entropyU64` at the top level no longer counts as the host calling an export back (std.md STD2.7, statements.md S3.2); a program's own `extern` still does.
