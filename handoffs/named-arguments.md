# std functions with named arguments
Robert approved this ("Sure", 2026-12-27 00:31Z): options become named parameters, the second functions go, no aliases.

## Part 1: PR #14229, merged 2026-12-27 01:48Z
`runProgram(cwd:, stdin:, env:)`, `readFile(offset:, length:)`, `startsWith(at:)`, regex `find(from:)`, defaults for `padStart`, `padEnd`, `times`.
- Gone: `runProgramWith`, `ProcessOptions`, `readFileRange`, `startsWithAt`, regex `findFrom`. A PR that lands around it and still uses one fails: rename its calls.
- The one CI failure so far (host_agreement: `EFBIG` is now named by std) is fixed in 0520d02f39. See the PR for its present state.
- docs/spec/std.md STD3.5 is rewritten; that section is Robert's to review.
- Its lookup change (`compiler/check_demands.vl:homeModuleAt`) changes no program that compiles today: std exports no built-in method's name for the same kind of value yet.

## Part 2: PR #14239 (branch claude/project-thread-76q9az)
String and list `indexOf(from:)`, `readFileInto(path, dst, dstOff: 0, offset: n)`, `padLeft` gone, E11.6 and its neighbours reworded. Needs the seed of 2026-12-27 02:02Z or later. State, reviews and proof are in the PR.
- NOT to be merged before Robert answers on E11.6 (integrator, 02:53Z; silence isn't a yes). The coordinator asks him. The example is at the top of the PR.
- CI is green on ca1742256a. Yes: merge it. No: string `indexOf(from:)` drops out and `indexOfFrom` stays; the PR lists which files belong to it. The rest stands.

## Found on the way, not fixed
- A name on an argument of a built-in method is not checked, on both cores: `m.set(value: "V", key: "K")` stores under the key `V`; `s.slice(end: 3, start: 1)` ignores the names on the new core and is refused only at build time on today's. Best fix: refuse any name there.
- The new core reuses a caller's saved record after a change in the body of a std function it calls. `calls.vl:looksInto` reads that body, and the record does not seem to list it. Seen when I edited std:array `indexOf` between runs of tests/cases/narrowing/unwritten-list-looked-into-by-std-in-two-arms.vl: a stale wrong answer that `VL_NO_CACHE=1` cures. The cause is a guess from reading.
- `looksInto` does not see through a helper: a std list function that hands its list to another function fixes an empty list's type. Keep such loops in one function.
- The error for a removed std name does not say what to use (STD2.3, STD3.2 Status).

## Traps
- Inside std:str the built-in `indexOf` is reached only through a local variable named `indexOf`. A search written in VL was 1.3 to 2 times slower.
- A default value can't be a list: use `T[] | null = null`.
- After a std edit: `vl run scripts/gen-std.vl`, a host build, then `scripts/refresh-compiler.sh --quick`.
- A new example in docs/spec shifts the numbers of the later ones of its rule in scripts/both-cores/right.txt.
- A new errno constant in std/fs.vl must leave `HOST_ONLY` in tests/vl/host_agreement.test.vl.
