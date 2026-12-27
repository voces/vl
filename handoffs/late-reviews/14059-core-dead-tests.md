# #14059 (dead-test, test-cannot-tell, same-type-members; #14048's repairs), at 604f02e5: OK to merge
Reviewer: Opus 5.6. No fault in it.
- `is`: 30 types with their values against 28 tested types, as a const, a parameter, in `f<T>` and in an un-annotated function; then 9,000 draws of a value stored in a wider place (parameter, field, element, map, generic) and tested. Where both cores run, the answers differ only in ways that aren't from this PR: today's is wrong for `"s" | 1` tested for `i32 | string` and for `D | null` tested for `A | null`; the new core's two are below.
- 400 random programs (rnd.py: loops, writes, early leaves, `match`, generic callers): 1,331 warnings, none against what the program printed; no output differs from today's.
- One more call at other types takes no warning away in a generic or un-annotated function (gen2.py, 129 programs that check both ways).
- Rebuilds: #14048's 1,600 (202 differed) and 1,600 with type tests: none differ. `--fix` on nested blocks as today's.
- A build with the seed of 12-24 runs out of memory: fetch the current one.
Older than this PR (batch 9 at 685b8ba3 answers the same), wrong answers of the new core:
1. `const m: Map<string, i64>` holding 1, `const s: 1 | 2`: `(m["a"] ?? s) is 1` is false; today's true, and `c is 1` for a plain `i64` 1 is true (j.vl, j2.vl).
2. `const s: F`, `const r: Map<string, F | i32>` holding it: `(r["a"] ?? s) is F` is false; today's true (wide.py, j3.vl).
