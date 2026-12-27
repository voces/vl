# #14163 (C152), at 4802cf9f: no fault found, waits for its new version
The author merges master (two files conflict) and adds a piece; read that head before the merge.
- 3,610 rebuilds (ser.py, ser2.py, older series) against fresh builds: output, bytes (except the 350 with `-O`), refusals; 1,300 of them `vl check` with warnings. No difference.
- Look at in the new head: `program.vl:said` over `run.funcs`, `closures.vl:newFunction` with `asKept` and `formObjects` on a function walked again, `readBodiesFrom` with #14175's rule for counts.
