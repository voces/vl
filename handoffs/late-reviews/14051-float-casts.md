# #14051 (new core: casts of floats to whole types take today's time) at 4d0207c7, as it is in batch 8: OK

Reviewer on Fable 5.2. Run on batch 8's compiler (#14053 at 5a4dfed2). Programs: tools/late-reviews/14051/.

**OK to merge. Nothing found.**

- **735 casts, one program each** (`g-735-casts.tgz`): `x as! T`, `trunc(x) as! T`, `floor(x)`, `ceil(x)`,
  `nearest(x)` for `T` in `i32`, `i64`, `u8`, from `f64` and `f32`, over 33 values: both zeros, halves, the
  last value inside and the first outside each type on both sides (2147483647.5, -2147483648.9, 255.9, -0.9,
  2^63, -2^63, 2^63 - 1024, -2^63 - 2048), 2^53 + 1, 1e19, 1e300, NaN and both infinities. The first line
  of each run, a number or the report of the failed cast with its value and reason, is the same on the new
  core and today's: 346 numbers, 389 reports.
- **`uncut`** takes back only a `trunc` that nothing else reads: `const t = trunc(x)`, `t as! i32`, `t`
  read after; `let t` written later; `trunc(trunc(x))`; a `trunc` behind a call, a lambda, an `if`, a list
  element or a field; in loops; printed before and after the cast (`k5` to `k8`, `k15` to `k17`). As today's.
- A getter with `trunc(self.x) as! i32` runs, and reports when the value is out of range (`k14`).

Not tested: `as?` from a float (refused by name, "a cast that gives null"), `-O`, the time itself.
