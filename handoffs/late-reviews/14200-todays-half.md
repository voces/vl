# PR 14200 at 3a1b0dc8 (today's half of driver.vl moves to today_build.vl), Opus 5.6
Verdict: answers unchanged; one repair before the merge.
- `today_build.vl` 3795 and 3797: `(_key, _sites) => null` and `(_key, _src) => null` have no written result type, so the checker makes
  a second full pass over the compiler (`VL_CHECK_COST=1 vl build`: `passes 2`, `pin:lamRet 1`). CI: self-compile fuel +44.30%.
  Repair: write the result types. Shown on a small program (2 passes to 1), not by a whole build.
- Same as master (1f83858f) on both cores: messages, warnings, hints of 9,661 programs (60 per instance), output of 1,208 in batches,
  bytes, `vl type`, `--fix`, `-O` of about 600, the instrument reports, 4,000 rebuild steps, 251 editor and instance tests in node.
