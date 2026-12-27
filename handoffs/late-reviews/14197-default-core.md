# #14197, the compiler holds which core is the default (Opus 5.6)
**OK to merge at b69e3bc9**, with one small repair advised (older compilers).
Tried with the PR's own host and compiler: `VL_CORE` unset, empty, `old`, `new`, `foo`, for `run`, `check`, `build`, with the PR's compiler, an older one with both cores (aad5d5bc) and the default seed, and the host of batch 35 with both; `vl test` over 7 files with 1 and 4 workers; the editor's checker over the same settings. One cache folder served all settings of a pair and never mixed the cores (every `VL_*` variable is in the key).
**The repair:** an older compiler's `setCoreNew` reads any number but 0 as "on" and always answers 0. Under the new host, and in the editor:
- unset or empty: the new core answers unasked (`setCoreNew(-1)`);
- `VL_CORE=new`: the new core answers, but the host believes today's does, so no module records are kept and the editor asks none of the core's questions.
Way out: call `setCoreNew` only where a core is named, and ask which one answers through a new export; where that is missing, the new one answers only for `VL_CORE=new`.
Also: the editor takes a wrong word (`VL_CORE=foo`) for "unset", where the commands refuse it.
Not tried: the switched default (`isNew = true`), the playground, the row `new core builds itself`.
## Batch 35 (claude/batch-1226zd)
program.vl join: fault at 20c75084 (a lambda held by a `const` of a kept file is shown as "function"; from #14186, missed by me), OK at 486fc239: 960 new edits (tools/late-reviews/batch-1226zd/ser.py) and 1,320 older ones agree.
