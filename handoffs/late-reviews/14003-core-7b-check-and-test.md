# #14003 (CORE-7b part 3, `vl check` and `vl test` on the new core), head 320eb05d: OK to merge
- `vl check` against `vl build` with VL_CORE=new on 4,500 random programs of tests/cases, refused and "not built yet" ones included (14003/cmp.sh): same verdict, errors, places and order on all but one, lint/unreachable-after-return.vl. There `check` is silent and `build` reports the internal error that known.txt already lists; `check --codegen` reports it too, and #13994 builds the program.
- By hand on both cores: `--concise`, `--json --batch`, a directory, `--codegen`, `--fix`, a parse error, two modules, `vl test` with a passing, an empty and a refused file. The core used is the one asked for each time.
- VL_CORE unset: `arm_core` does nothing, and `otherBuild` stays null. Compile-cache keys hold every VL_* variable, so no answer of one core is served to the other, `vl test`'s compile pool included.
- Read: the whole diff. I did not run both-cores.vl --warnings.
- `compileCore` and `core_build.vl:build` change in #13994 too (it takes the parsed modules). The one that lands second has to carry `emit` through, after the check for broken writes.
