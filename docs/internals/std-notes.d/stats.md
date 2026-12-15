## `std:stats`

- **Why it exists.** #13025 (a user project's feedback packet): a procedural tool computed
  medians and percentiles by hand, each with its own rounding. One module owns the one rule.
- **Which rule.** Linear interpolation between closest ranks, `h = (n - 1) p`, Hyndman and Fan's
  type 7: the default of NumPy's `percentile`, R's `quantile` and Excel's `PERCENTILE.INC`, so a
  result matches what a user checks it against. `median` is `p = 50` under the same rule, so the
  two never disagree.
- **`f64` only.** Numbers are one receiver class (modules.md M5.1), so an `i32` and an `f64`
  overload cannot coexist, and an interpolated rank of integers is not an integer anyway.
- **Traps, not null.** An empty list and a NaN element have no rank; both are caller bugs a
  `f64 | null` would push into every call site. `p` outside `[0, 100]` likewise.
- **Cost.** A sorted copy, O(n log n). A selection (O(n)) is a body change with no API change.
- **Overflow.** `a + f (b - a)` is monotone in `f` and exact at `f = 0`; when `b - a` overflows
  between two finite ends it falls back to `a (1 - f) + b f`.
