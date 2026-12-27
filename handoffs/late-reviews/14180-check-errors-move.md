# #14180 (C168, part 2): not OK at d491d370, waits for one commit
**Correction:** I gave an OK here first, and it was wrong. CI's oracle shows that today's compiler lost the hint "redundant type annotation" (28 cases in one part). My comparison ran with `--severity info`, which leaves hints out. Run afterwards with `--severity hint` at b674447c, ten of those cases still have the hint, so I don't know yet where it is lost: on the oracle's own route, or in the three later commits. The rest below holds for errors, warnings and bytes.
Built at b674447c; the three commits after it (one recorder of warnings, the place of a compiler trap from the driver, comments) are read, 80 lines.
- 400 programs of tests/cases (every 11th, not the author's sample), both compilers: `check --json --severity info`, `check`, `build` with bytes, against the build of master b0a1f135. 2,400 comparisons, no difference.
- 67 programs around std:buffer, std:io and std:fs with 8 sets of memory options: the new core now refuses and warns where today's compiler does (211 of 211 with words, 304 silent on both). The 21 others are wrong programs whose error is worded differently, as before the PR.
- Read: `errorTokens` keeps the two old rungs in order; `redunEmptyFinish` is called at the end of the three checks that called `redunCount`, and no reader runs before them.

## The head 9b28fe15
**OK.** The lost hint was the one for empty lists and maps after a build, not after a check: those rows are decided on the first ask again (`driver.vl:redunCount`). Read, not run by me; CI's 17 checks pass, the oracle that found it among them.
