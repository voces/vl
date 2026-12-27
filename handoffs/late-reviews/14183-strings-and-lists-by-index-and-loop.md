# PR 14183 (CORE-4c, part fourteen): strings and lists of several types by index and in a loop

Read at 68e606d446 (on master bfe55d03) by the second reviewer, Fable 5.2, 2026-12-26 18:12Z.

**Verdict: OK to merge at 722ee03153** (second head, read 19:02Z; last section). The first head was NOT YET for finding 1, repaired since.

Programs: tools/late-reviews/14183/ (ops.py and hand.py are the other reviewer's, who saw
finding 1 in the code before a build was there; mine/ has the three programs below).

## 1. A loop over `string | i32[]` walks the string's bytes, not its code points (mine/cp1.vl)

```
function f(x: string | i32[]) { for e in x { print(e) } }
f("aé")
f([7])
```

head: `97 195 169 7`. S5.7: a loop over a string walks its code points, so `97 233 7`; the same build prints
`97 233` for `for e in "aé"` and for the loop under `if s is string` (cp2.vl). Master's core says "not built yet:
a loop over a value of this type", today's "not yet lowered", so this is a new wrong answer. With an index
(`for e, i in x`, cp3.vl) "é€b" gives six turns, 195 0 … 98 5, where a string's own loop gives three. The PR's test
has "ab" only. `x.length` and `x[i]` go by bytes as a string's own do (6 and 169 for "é€b"): those are right.

## What held

214 programs of ops.py (32 operations on six unions of a string and lists, with the loop answers as bytes) and
hand.py (functions chosen for a union of function types, a field that is one of two lists, records told apart by
functions): 169 right, 45 refused by name (list methods and spread on a string beside lists: "no method '.map' on
string | i32[]"), none wrong, no internal error.

## The repaired head, 722ee03153: OK

- cp1 to cp3 print code points (`97 233 7`; "é€b" with an index: `233 0 8364 1 98 2`), and `x.length`, `x[i]` stay
  bytes.
- **60 new programs** (mine/t/gen.py, t.sh): ten loop bodies (one and two names, `continue`, `break`, nested over
  the same value, the names captured by lambdas, counting, a loop beside a `while` by index, `return` from inside,
  two loops in a row) on `string | L` for six list types (`i32[]`, `string[]`, `f64[]`, `i32[][]`,
  `i32[] | string[]`, `i32[] | null`), each called with ten strings (empty, one to four bytes a code point, the
  edges U+7F, U+80, U+7FF, U+800, U+FFFF, U+10000, U+10FFFF, ten three-byte ones). Each program prints the union's
  loop and the same loop in a function over `string`: equal for all 600 pairs, and the list calls are right.
- The 214 programs of ops.py and hand.py: as on the first head but for the loops over "abé", which now give
  `97 98 233`. My a1 to a8 (literal strings beside a list, `null` beside both, `??`, in a list and a map, a
  readonly list, a choice between two such unions, a write under `is i32[]`): right.
- **Repo, 16,557 programs against a build of the base (bfe55d03):** 9 differ. 8 run now and print what their
  files expect (four are known cases whose `@want` they now give: D20320, D20321, D18486, D19911). One refusal has
  other words, see the note. 384 folders and `_aux` programs: the same.
- **Kept builds:** scn/u1, five edits around `walk(x: string | i32[])` in a module of its own (the text, a second
  loop name, a list of such values, a third member): cached as fresh, and the sums are right by hand. 29 steps of
  four older sequences: equal.

Note, not blocking, older than the PR: lists/record-list-into-a-union-of-a-nullable-list-and-a-readonly-view.vl
(`@run`) is refused on both. The base said "cannot index string | (AB | null)[] | readonly A[]"; the head says
"no field 'a' on i32 | A | AB | null — `e[0]` may be `null` here", inside `if e is readonly A[]`. The test is not
applied to the index on either build, and the new words advise a null test that would not help.
