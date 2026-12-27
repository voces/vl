# #14229: std, named parameters in place of second functions (head 90a27259 on master bee98e0a)

Second review, 2026-12-27 01:46Z, Fable 5.2. Head and base built; every check on both cores (today's and `VL_CORE=new`). Programs: tools/late-reviews/14229/.

**Verdict: OK to merge. No program that compiles today changes its answer or is refused through the lookup rule.** It changes docs/spec/std.md (owner-locked) and std/, so a release follows.

## The lookup change (`check_demands.vl:homeModuleAt`)

- By reading: the rule skips the std home module only where the receiver's built-in takes the call as written and the named type's own module doesn't export the name. Today no std home module (std:array, std:str, std:math) exports a `self` function with a built-in's name for the same receiver (lists have no built-in `indexOf` or `includes`), so the rule has nothing to change until std:str gets `indexOf`. The `driver.vl:homeSureMask` change only picks which compile runs first.
- lookup/ (63 programs): own `self` functions named `indexOf`, `includes`, `charCodeAt`, `cpAt`, `isCharBoundary`, `slice`, `cpLen`, `bytes`, `push`, `pop`, `get`, `clear`, `map`, `filter`, `has`, `keys`, `add`, with the built-in's parameter count, one more, one more with a default, and for another receiver type; the same from a named type's module, imported and not; std's home functions with and without an import; strings, string literal types, lists, maps, sets, numbers, a type parameter, a union after a test; with and without named arguments. **0 of 63 differ between base and head on either core.**
- Repo, 16,557 programs on each core: 16,553 the same on both. The 4 that differ are my older copies of std cases that use the removed names; the PR's own text of those cases, and three more it changed, print their wanted lines on both cores.

## The std side, old functions on the base against new ones on the head (std/)

- `readFile(p, offset:, length:)` against `readFileRange` and a sliced `readFile`: 5 paths (ten bytes, empty, missing, a directory, "") by 9 offsets (0 to past the end, 2^31, 2^40, -1) by 8 lengths (none, 0 to 100, -1): the same on both cores, at and past the end too. One intended difference: a negative offset with no length answers EINVAL before the file is opened, so a missing file with offset -1 says EINVAL, not ENOENT.
- `startsWith(x, at:)` against `startsWithAt`: 4 strings by 7 prefixes by 11 positions (negative, past the end, the largest and smallest i32, inside "é"), free and dotted: the same. `padStart`/`padEnd` with the default pad equal the old calls with " ".
- `find(t, from:)` against `findFrom`: 6 patterns (an empty one, `^`, a word edge) by 4 texts by 12 positions: the same on the new core, and on today's core in the dotted form. `times` without `prefer` equals `"most"`.
- `runProgram(c, a, cwd:, stdin:, env:)` against `runProgramWith`: 9 calls, each parameter alone and together, in another order, a bad `env` name, a missing program, an exit code: the same on both cores.

## Note, not a fault of this PR

On today's core a free call with a named argument on a `Regex` is refused with words from inside std: `find(literal("a"), "999", from: 2)` gives "a Draft cannot be delivered as Regex here: a handle to it reaches find(…) … at std:regex:262". The base does the same for `findFrom(literal("a"), "999", from: 2)`, so it is older. It matters a little more now, because the free form of the new spelling runs into it; `re.find(t, from: 2)`, `find(re, t, 2)` and the new core all work (regex-named/).
