# PR 14001 (C117 part B: `-O` units pass and return records as their fields), second review

Head read: e9cabed8, against master 6b4fcdbf; the later head e11180c5 adds a shortened comment and a merge of master. Verdict: OK to merge once CI and the author's own byte comparison are green. Nothing found. This review is thinner than the others on one side, said below.

## Checked

- **Today's output is the same.** Both compilers built from their trees; wasm bytes at `-O` (wasm-opt left out) for 4,300 programs of tests/cases (every fourth, and all 3,085 that declare or pass a record type), plain for 1,060: all the same, or the same refusal. Five known cases trap the compiler on both.
- **The random-module test with other seeds.** `tests/vl/ir_unit_plan.test.vl` with `seedAt`'s constant changed (55501 for 20261224), 300 rounds: passes, so 300 more modules print the same whole and at `-O`.
- **A function value the producer forgot to list.** The test "leaves a function whole that a value or the host may call" without `c.slots`: the module is refused ("an index in the code has no name"), so a function can't be both open to the plan and called through a value.
- **`irDuSetFirst`, read.** It only counts an `SAssign` at the same level before the read, or an `if` whose two arms each hold one; a set inside a block, a loop or a switch arm doesn't count, and a read that comes round a loop before its set isn't let through. An arm that leaves early (`br`) before its set can't reach a read after the `if` in the same body. I found no read before a set that it accepts.
- **`unitFacts`, read.** A function is open only if it isn't `umIntText`, exported or in the table; records reach the host through import calls, `call_ref` where the table holds an import, exported functions' parameters and results, and host globals. Records put into lists, maps or other records are whole there. Written or compared heap types are ruled out by `recWritesNote` as in today's builds.

## Not checked

I built no modules by hand beyond the one above, so the ten planted faults and the hand-written tests are the author's evidence, not mine. Two assumptions the plan rests on that no check enforces, as far as I read: the table itself is never exported (`umExports` lists functions only), and every host-visible global is in `umHostGlobals`. Both are the producer's to keep.
