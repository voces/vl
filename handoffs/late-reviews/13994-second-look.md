# #13994, second look, head cfd32510
Finding 1 (wrong output) is fixed: w1, w2 and w3 print what they should. 2a is fixed. Early reads: 10 programs, one and two modules, give the same verdict as today's compiler on each (13994-2/early).
Edit fuzzer: 12,200 builds, 3 differ, all in refused programs, no wrong bytes.
Still open, none of it a wrong output, so it does not block: internal errors where the message should say "not built yet".
- A list that its module leaves empty and another module uses (13994-2/e1 to e3, with a.vl). Today's compiler runs all three. `export let xa = []`, then in the importer `c.push(xa)  c.push(["u"])`: "a push of a non-element".
- "reads temp v5 before its definition" (b.vl), where today's compiler refuses.
- "the types of 'f' do not settle" on an uncalled function (d.vl), as on master.
My first verdict called the internal errors blocking. CORE-RULES only blocks on wrong output and accepted mistakes, so I take that back.

## Newest head, b5dab864 (master, type parameters and maps merged in): OK to merge once CI is green
- w1 to w3, 2a and the "do not settle" refusals are right. The edit fuzzer's internal errors went from 100 to 3 in 1,600 programs. 12,800 builds, 3 differ, in programs that are refused both ways.
- Read: d7cf9f4e (constants, number functions, guesses) in full. The merges themselves only through tests.
- By hand: 8 programs with generic functions, open maps, sets and constants across modules. Same output as today's compiler, except an exported `let open = Map()` that an importer fills (early/c3.vl), which is refused with "expected nothing, got string"; today's compiler runs it. A module closes its open parts (M7.1), so I read that as meant, but the message should say so.
- tools/core-tests with VL_CORE=new: 1,200 draws of chapters 3 to 6 and 3,000 of chapter 2, no wrong output that today's compiler doesn't share (one: a radix literal shifted by a constant expression, where the model says otherwise). 624 edits of chapter 2's tool: the one failure is "not built yet".
- CI at 21:25Z: failing are lint-self + fmt, 3 tests of `checks (scripts)`, and ci-cost (2).
