# std functions with named arguments
Robert approved this ("Sure", 2026-12-27 00:31Z): options become named parameters, the second functions go, no aliases.

## Part 1: PR #14229 (branch claude/project-thread-76q9az)
`runProgram(cwd:, stdin:, env:)`, `readFile(offset:, length:)`, `startsWith(at:)`, regex `find(from:)`, defaults for `padStart`, `padEnd`, `times`.
- Gone: `runProgramWith`, `ProcessOptions`, `readFileRange`, `startsWithAt`, regex `findFrom`. A PR that lands around it and still uses one fails: rename its calls.
- The one CI failure so far (host_agreement: `EFBIG` is now named by std) is fixed in 0520d02f39. See the PR for its present state.
- docs/spec/std.md STD3.5 is rewritten; that section is Robert's to review.
- Its lookup change (`compiler/check_demands.vl:homeModuleAt`) changes no program that compiles today: std exports no built-in method's name for the same kind of value yet.

## Part 2: not started in the repo. Needs a SEED RELEASE that holds part 1
Why wait: an older seed refuses plain `s.indexOf("x")` in every module that loads std:str once std:str exports `indexOf`.
What it holds (the last three are the coordinator's decision, 2026-12-27 01:21Z):
1. `s.indexOf(x, from: n)` in std:str in place of `indexOfFrom` (about 77 files).
2. `readFileInto(path, dst, dstOff: 0, offset: n)` in place of `readFileRangeInto`.
3. `indexOf(from:)` for lists in std:array.
4. std:fmt `padLeft` removed; callers use std:str `padStart`. `writeFileRange` stays.
5. E11.6 wording: a built-in method goes before std's function only if it takes the call as written. Robert ruled on 2026-12-24 that E11.6 stays; the coordinator said go ahead (01:23Z) and tells him, so he may object. If he does, drop item 1; `indexOfFrom` stays and 2 to 4 still stand.
   Only calls refused today change: `"banana".indexOf("a", 2)` is an error now and would give 3.

Steps for item 1, with patches and a codemod: tools/named-args/README.md. Both patches apply on part 1's head.
Also better: the message for `s.indexOf("a", 1, 2)` says std's function "shadows the built-in, rename it", which a user can't do.

## Traps
- Inside std:str the built-in `indexOf` is reached only through a local variable named `indexOf`. A search written in VL was 1.3 to 2 times slower, so keep it, and time plain `s.indexOf("x")` on both cores before and after.
- A default value can't be a list: use `T[] | null = null`.
- After a std edit: `vl run scripts/gen-std.vl`, a host build, then `scripts/refresh-compiler.sh --quick`.
- Run tests/vl by file (`bash scripts/vl-test.sh "" "" <files>`); the whole folder beside another heavy job runs out of memory in 15 GB.
- A new errno constant in std/fs.vl must leave `HOST_ONLY` in tests/vl/host_agreement.test.vl.
