# PR 14203 at c56a955e (a taken instance that was let go), Opus 5.6
Verdict: OK to merge. Built as a local merge with #14199's 4b434bca (no conflict).
- Master (batch 35) crashes on the PR's series and on 3 of 48 series of tools/late-reviews/14203/ser2.py (lists and second names too).
- With the PR: 480 series less 90, about 2,500 steps, bytes and output equal to fresh builds; 600 message steps equal.
- `run.makes` is the other table that keeps a taken instance (`tops.vl:madeAgain`); series with inner functions found no fault in it.
