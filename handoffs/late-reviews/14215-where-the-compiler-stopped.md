# PR 14215 at eca27e1ee3: OK to merge (Opus 5.6, 2026-12-26)
- Seven small programs of one and two modules (tools/late-reviews/14215), each with both planted faults and the planted trap: file, line, column and name are right, also after edits that keep the library from the build before, and after a line was put above it.
- The three test files pass on both cores (21 and 23 passed, 0 failed).
- From reading, not shown by a program: `unit.vl:buildProgram` returns early for a refusal and leaves the last function in `trapState.at`. If the same instance builds another program and stops before its first function, the report would name a function of the wrong program. `workAt(-1)` where `core_build.vl:build` empties `built` ends that. Not a reason to wait.
- A lambda without a name shows as "(top-level code)", with the right line; today's compiler words it so as well.
