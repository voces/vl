# PR 14172 (CORE-4): a typed write keeps a fact only where the field's name is once on its way; a map's method; lengths

Read by the second reviewer, Fable 5.2, 2026-12-26. Builds of all three heads: e758f4473, c36735b60 (adds the
length commit) and 27817dad0 (repairs the finding below). Programs: tools/late-reviews/14172/
(run.sh runs them; throwaway Python wrote the c_, ok_ and k_ sets, nothing vl lacks).

**Verdict at 27817dad0, 17:21Z: OK to merge**, for the whole PR: the typed writes, the map methods and the lengths.
No wrong answer, no accepted mistake, no invalid module, no internal error. One finding on the second head, repaired
in the third.

## What was tried on 27817dad0

- **Mistakes, 310, all refused.**
  - A field name twice on a tested path (a01 to a18, a10b, n1): ten of them trapped or printed a wrong value on
    #14168's head, among them a record seen through a narrower type (`H = { next }` given an `N`).
  - A bad write on one path and a good one later in the text (c_*, 78): if/else in both orders, `match`, value
    blocks, `&&`, `||`, loops with `break` and `continue`, labelled blocks, lambdas and inner functions called
    between two writes. The 26 twins with only good writes (ok_*) answer as on #14168's head; the 14 that run
    were worked out by hand.
  - Members that a test looks inside, literal members, functions, lists, `new` types, generic boxes, compound
    writes (`+=`, `*=` after `p.f == 1`), a value from a choice, a variable, a callee, a lambda (b*, d*, j*).
  - Map methods through another name, in a field, in a list, in a loop, in a callee, on a set (m*): the mistakes
    keep a type error's words.
  - Lengths (k_*, kt*, kv*, L*): 21 object forms under four tests, aliases, `new` types, recursive lists, a map,
    a set, strings as elements and entries.
- **Valid programs:** v01, v03, v04, kv3, kv4 give the worked-out answers; the author's member-write/c.vl and f.vl
  and len/v1, v2 run. m12 (a map of another type is cleared), kt12 and f1.vl of #14168's file now say
  "not built yet" where they had a type error's words.
- **The 97 programs of #14168's review:** the same answers, but n1 (refused now) and f1 (named now).
- **Repo:** all 16,557 programs on the second head against #14168's: nothing lost, every difference is another
  merged PR's and is in known.txt or right.txt. The third head changes only what reads `.length`, so the 4,720
  programs that do were run again on it: every answer as on the second head.
- **Folders and `_aux` programs:** 383 of 384 as before; the other differs in a trap's addresses.
- **Kept builds:** 35 steps of four scenarios, cached equal to fresh.

## Notes

- m15.vl: a `readonly Map<string, i32 | string>` view of a `Map<string, i32>` whose `delete` really ends the fact
  now says "not built yet". The page lists it under Gaps.
- v02.vl (`p.f is B`, then `q.f = b` with `b: B`, where every `B` is also an `A` by its fields) is still refused
  with "no field 's' on A | B"; today's compiler refuses it too.
- A store through another name (`o["k"] = "abc"`) after `m["k"] != null` says "not built yet" (kt12; today's
  runs it and prints 3). Older.

## Finding on c36735b60, repaired in 27817dad0: a length fact still stood where the list is an element or a map entry

`nulls.vl:spotOf` gives no part for `length` where `typeOf` says the object is a list, a map or a set. For an object
that is itself an element or an entry it still gives one, and nothing ends the fact when another name of that list grows:

```
function g(xss: i32[][], ys: i32[]): i32 {
  if xss[0].length == 2 {
    ys.push(3)
    const two: 2 = xss[0].length
    return two
  }
  return 0
}
const a = [1, 2]
print(g([a], a))          // prints 3: a value of type `2` holds 3
```

12 of my 84 length programs still run with a wrong answer, in three object forms, each under four tests
(`== 2`, `!= 0 && == 2`, a one-arm `match`, an early return):

| files | object of `.length` | change | prints |
|---|---|---|---|
| k_elem2_*.vl | `xss[0]` of `i32[][]` | `ys.push(3)`, `ys` the same list | 3 (match: 22) |
| k_entry_*.vl | `m["k"]` of `Map<string, i32[]>` under `m["k"] != null` | `ys.push(3)` | 3 (22) |
| k_listrec_*.vl | `rs[0].xs` of `{ xs: i32[] }[]` | `ys.push(3)` | 3 (22) |

The other 72 are refused with today's words: a parameter, an alias, a field, a field of a field, a nullable field, a
union with a string or with a record that has `length`, a readonly view, a map, a set, a map in a field, strings, a
store at `ys.length`, a callee and a lambda that push, a generic `T[]` (kv9), and your L1 to L6. `k_elem_*` (the
change is `xss[0].pop()` itself) is refused too, so it is the alias that gets through.

This fault is older than the PR (batch 29 has it for every form). On 27817dad0 all 84 are refused, and so are
kt7 (`p.w[0].inner.length`) and the string elements kt9, kt10.
