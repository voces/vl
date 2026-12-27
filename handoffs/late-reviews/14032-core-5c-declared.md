# #14032 (operators, getters, flat types, callsite, memory), at bc5335bb: OK once two small points in contract.vl are fixed
Reviewer: Opus 5.6.
To fix, both in contract.vl:
1. An atomic load in a getter is refused; today's core runs it (tests/cases/atomics/getter-atomic-load.vl prints 7 and 8). `valueSteps` has no arm for `RAtomic`; a store, an rmw, a notify and a fence have to stay refused.
2. `get q(self: N): boolean { return str < "zz" }` is accepted, today's refuses ("compares `string` values with `<`"). `textSteps` counts the literal's length for every comparison; today's does so for `==` only.
Can follow:
- An operator, like a method, that only the module of the type declares isn't found through a parameter with no written type: `import { W } from "./lib"`, `function s(x) { return x + x }`, `s(v)` prints 44 today and is refused here. Methods do the same on master's core already.
- `function s<T>(x: T): i32 { return x.q }` with a getter `q` runs here (4), today's refuses.
Checked:
- 97 getter bodies on both cores (getters/run.py): apart from the two above, each verdict that is not "not built yet" is the same.
- Random programs of operators, getters, `[]`, `[]=` and compound writes over records and nominal numbers, every step printing (gen.vl): 422 of 480 build on both cores, all the same. `(g[i] = e)` as a value, which today's core can't compile: 200 programs against twins that call a function instead (gent.vl), all the same. 160 with `-O`: same.
- 11,520 rebuilds of three modules there and back (reuse.test.vl): a helper that turns dear or reads a `let`, operators and getters added, taken away, made private or given another type, `flat` layouts, calls moved under `__callsite__`. Errors and bytes as in a fresh build.
- `flat` sizes and offsets, 24 memory and atomic results, labels beside `__callsite__`: same as today's.
- both-cores against claude/batch-1225e: 164 newly right, none lost.
- It conflicts with #14022 (annotations, module, records, tops, words) and #14029 (module): rerun gen.vl after that merge, since #14022 changes what an assignment gives.
