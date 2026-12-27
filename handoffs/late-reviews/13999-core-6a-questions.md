# #13999 (CORE-6a, what is wrong as a question with named facts), head 7a6c928d7e: OK to merge
Read against its base c7948e34d0 (#13987's head), which has to land first.

- Read every changed line. Each of the converted reports names the same facts as the old list, including the two orders that were easy to swap: old counts were [least, got, most], and the old "narrow" was [written, own] and is now `from`, `to`.
- Built both heads and compared the whole output (message, place, order, bytes): 332 small programs aimed at the questions (in 13999/, cut at each line), and 900 random programs of tests/cases. No difference.
- Questions my programs did not reach, checked by reading only: "range" of a small integer in a map, "outside loop", "endless" through several functions, "novalue" in some positions, "unsettled".

Older than this PR, can wait, words only:
- A bound with an unknown name for a result or field says "no method `scale` that gives never" and "no field `n: never`" (z3.vl, z7.vl). It should say the name is not known, as it does for a parameter.
- A `return` without a value where one is wanted says "not all code paths return a value in ''", with an empty name (z12.vl). The function's name is known there.
