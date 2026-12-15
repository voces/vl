## `std:stats`

- **Which clause admits it.** `std-design.md` D2 (c), a domain library a named consumer needs (coordinator ruling):
  the user project of #13025 (medians and percentiles by hand, each with its own rounding), with
  `scripts/perf/wall-ab.vl` as the in-tree consumer (its private `median` is ported here). The
  Consumers-list entry is the coordinator's (only the coordinator edits `ROADMAP.md`).
- **Which rule.** Linear interpolation between closest ranks, `h = (n - 1) p`, Hyndman and Fan's
  type 7, `h = (n - 1) (p / 100)` as NumPy and R compute it: the default of NumPy's `percentile`, R's `quantile` and Excel's `PERCENTILE.INC`, so a
  result matches what a user checks it against. `median` is `p = 50` under the same rule, so the
  two never disagree.
- **`f64` only.** Numbers are one receiver class (modules.md M5.1), so an `i32` and an `f64`
  overload cannot coexist, and an interpolated rank of integers is not an integer anyway.
- **Null, NaN and a trap, each where STD2.4 puts it** (coordinator ruling): an empty list is an
  expected absence, so `f64 | null`; a NaN element propagates as NaN, as f64 arithmetic does
  (NumPy's `median` answers nan too); `p` outside `[0, 100]` is a caller bug and traps.
- **Cost.** A sorted copy, O(n log n). A selection (O(n)) is a body change with no API change.
- **Overflow.** `a + f (b - a)` is monotone in `f` and exact at `f = 0`; when `b - a` overflows
  between two finite ends it falls back to `a (1 - f) + b f`; equal ends (two equal infinities
  included) return that end, and opposite infinities give NaN, as the arithmetic does.
