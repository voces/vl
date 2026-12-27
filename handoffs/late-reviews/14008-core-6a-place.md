# #14008 (CORE-6a part 2, where a mistake is reported), head 1890e456: OK to merge once CI is green
Reviewer: Opus 5.6. No fault is lost: `placeFaults` always leaves an error where a reached instance has one, by the last loop.
- 14,434 files of tests/cases and std against master's new core: no program changes between accepted and refused, and the 152 whose words moved were refused before too.
- core-tests chapter 6, programs with mistakes in functions called at several types: the right place in 360 of 800, up from 129; 262 programs moved. Nothing dropped. With one planted mistake: as before (two moved, both stopped by "not built yet").
- 26 programs by hand. All refused or accepted rightly, and most placed better than today's compiler does.
One wrong place, not blocking:
```vl
function a(x) { return x.q }
function b(x) { return a(x) }
function c(x) { return b({ q: x }) + b({ z: x }) }
print(c(1))
```
says `argument 1: no field 'q' on {z: i32}` at `c(1)`. No argument of `c` can put that right: the mistake is `{ z: x }` in line 3. `climb` asks whether `c` with nothing known of `x` still calls `b` at the same type, and `{z: UNKNOWN}` isn't `{z: i32}`. Asking whether what it calls there still has the fault gives the right answer.
