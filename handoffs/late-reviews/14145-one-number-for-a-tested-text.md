# #14145 at 694e53ba (one number for a text that several tests ask about) — OK

Second review, Fable 5.2, 2026-12-26. The other reader's part (600 random programs, keys.py) is in tools/late-reviews/14145/; mine is in tools/late-reviews/14145/second/. Base: master with batch 27.

Read: `text_keys.vl` whole (`textKeys`, `firstHolder`, `placesOf`, `firstOf`, `isBefore`, `tellOf`, `makeKey`).

Claim 1, nothing sets the variable between the number and a test:
- a1 to a4, b6: variables set in `while` and `for` bodies before, between and after tests; a snapshot `const c = cur` tested while `cur` moves on; copies of copies; a module variable changed by a function called between tests; a variable written by a lambda and by a local function between tests; two variables swapped in a loop. All as today's compiler, plain and `-O`.
- gen.py, seeds 9 and 2024, 400 programs with answers worked out in the generator: a snapshot per loop turn with the next text from a `match`, assignments inside the test chain, nullable elements with `continue` and a copy tested after the loop, a parameter tested in two loops and between. 400 of 400 right, plain and `-O`.
- b5: the number must not be made where the variable may still be null or a number: tests of a nullable text spread over several statements of the function body (`if x != null && x == "aab"` three times, `x == "aab"` on the nullable itself, a field and a map entry copied first). Right for null too.
- c1 to c3, the other reader's open point (a unit read below `shortest` when a test not counted ruled the short texts out): the short texts ruled out by a guard function, by `is` in a generic function, by `as?`, by `as!` behind a length test, and by a guard on a map entry, with the tests spread over statements so the number is made before all of them. All right with the short and empty texts.

Claim 2, no two texts share a number a test asks for:
- h6 to h10: six texts that need all five units (the file is smaller than on batch 27, so the number is used), seven that need six (falls back, same size), bytes 0xC3 0xBF and emoji so that five multiplications overflow, texts of 0 to 5 emoji, 81-byte texts that differ in one byte. All right, plain and `-O`.

Rebuilds: scn/t1, 6 steps where only the module with the type changes its texts (more texts, a one-byte text, another first byte) and a second importer changes its tests: every step equals a fresh build in check, run, plain and `-O` bytes.

Repo: 14,406 answers identical to batch 27.
