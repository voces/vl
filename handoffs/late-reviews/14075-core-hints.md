# #14075 (seven more warnings), read at bb047d65: OK to merge
Reviewer: Opus 5.6. Tools in tools/late-reviews/14075/.
- chain.py: `prefer-match` on 21 variable types x 24 sets of constants, each hinted chain rewritten as a `match` and run. True, but for `n == (3)`.
- a1 to a8: the other hints and the linter's sites by hand, against today's compiler. 9,040 rebuilds: findings, sites and bytes as fresh. All repo programs with --warnings: none lost.
- Notes, not blocking: `joins text` never says no, so `prefer-interpolation` can fire where another caller's `+` is its own (a8.vl); a constant in parentheses; `n == 3000000000` for an i32.
