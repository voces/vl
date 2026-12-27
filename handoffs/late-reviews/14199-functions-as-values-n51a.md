# #14199, `f<i32>` and `typeof f` as values, N5.1a (Opus 5.6)
**One loss at fa33e86c**: an exported function with an untyped parameter `f`: test, `f()`, use, where the tested thing is a list element, a nested field, a `let` record, a map entry or a `const` record with a second name, and nothing writes or hands it out. Master's core and today's run it. Way out: `calls.vl:isHanded` only for parameters with a written type.
No wrong answer: 2,400 random programs (gen.py, one.sh; 350 more run than on master, 30 newly refused, all untyped), 40 hand programs, 1,200 rebuilds.
Tools: tools/late-reviews/14199/.

## Second round, at 4b434bca: OK to merge
The 30 programs that were newly refused run again; 2,400 twins without a wrong answer, 349 more run than on batch 35; 720 rebuild steps
equal. 50 programs that hand in a writing function through a variable, record, list, slot, third module or parameter: all answer right.

## Third round, at 551be8e0: OK to merge (replaces the OK of 4b434bca)
A caller is told only what the function it hands in writes (`nulls.vl:endHere`). No caller misses a write: 2,144 programs of
tools/late-reviews/14199/callers/gen.py all print 55; 2,400 random twins as before (349 more run than on batch 35, none lost);
540 steps of callers/ser.py give what batch 35 gives; 2,160 rebuild steps (bytes, output) and 480 (messages) equal fresh builds.
