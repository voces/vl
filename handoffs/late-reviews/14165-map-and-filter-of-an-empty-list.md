# #14165 at 08aa26dc: OK to merge, one repair to follow (Opus 5.6)
Built at 2c217cef; 08aa26dc changes one test line only.
Checked: 3,000 random programs with worked-out answers, all right (of the first 400, master's core refuses 238); 400 of them the same with `-O`; 31 hand programs (start order, captures, writes to the list inside the callback, facts after the callback, effects of the list and callback expressions, recursion), answers right; 720 steps of edits over three modules equal a fresh build in answer and bytes (150 of them refused); 240 of those programs against today's compiler: 92 the same, 103 only the new core runs, 45 both refuse, no difference.
Repair to follow: mistakes in the callback that have nothing to do with the element are not reported.
    const xs = []
    print(xs.map((e) => { const q: i32 = "s"; return 1 }).length)   // prints 0
    print(xs.map((e) => 1 + true).length)                           // prints 0
    print(xs.filter((e) => 5).length)                               // prints 0
Today's compiler reports `q`: expected i32, got "s". The new core reports it too in `for x in xs { const q: i32 = "s" }`, in an uncalled lambda, and when `xs` is `i32[]`; `xs.some((e) => 5)` is reported as well. Master's core refuses all three as "not built yet".
Tools: tools/late-reviews/14165/ (none.py, hand.py, ser.py with 14149's lane.sh, c.sh).
