# #14118 at 02b40816 (check faster after an edit): OK to merge

Built the head (r18) on master 42b6cf6e. Scenarios: tools/late-reviews/14118/scn/.

On `isSettledByText`: what could go stale is a function of an unchanged module whose answer
comes from another module without a type parameter or a default being involved. Tried, each step
with the cache carried over against a build from nothing (check, run, bytes):
- `a1` a result with no written type that comes from an imported function, whose result turns
  from `i32` to `string`, `i64`, `i32 | null` and back (6 steps);
- `a2` a parameter typed by an imported alias that changes, a module variable typed by an
  imported constant that changes, a function with a default (6 steps);
- `a3` four modules that ask about the same names; an imported function gets another result, a
  type parameter, a default; a function inside another (6 steps);
- `a4` two functions that call each other and end in an imported one, a record and a list of its
  result (5 steps).
All 23 steps equal. So do #14103's 9 scenarios (49 steps) and the 288 repo folders of several
files, cold, warm, with a comment before each of three modules and after it is taken out.

`Instances.twins` follows `list` in `addInstance` and `forget` (the last of a declaration's twins is
the last of the list when it goes); `noteGrowing` reads the same instances as before.
Not run here: random edits (the author's next step).
