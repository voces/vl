# #14170 at 14e09750: OK to merge (Opus 5.6)
1,200 random programs of two or three modules against JavaScript twins (fn.py): none wrong; 1,127 right, about 32 refused as "not built yet", the rest have no twin (endless recursion or syntax). 68 hand programs (hand.py): a type parameter that stands for a generic function, a `let` of functions of which some give nothing, facts that end at a call through such a variable, inner functions read by name; none wrong. 600 rebuild steps equal a fresh build in answer and bytes; 57 of 60 the same with `-O`, 3 refused.
Not from this PR, on its base b6741fb3 and not at 2c217cef: facts/ (e1 to e6, f1 to f5) are refused although today's compiler runs most of them. What `const g = () => x + 1` knew of `x` is lost when another inner function reads `g` as a value. Suspected: #14161, not bisected. Told to CORE-4b.
Tools: tools/late-reviews/14170/.

Join in batch 32 (9f2d9083: `exprs.vl:store`, `asked.vl`, `words.vl`): right by reading.
