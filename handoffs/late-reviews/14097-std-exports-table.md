# PR 14097 at e3bc62ce: OK to merge, four small differences for later std functions
Reviewer: "Review new core PRs before merge" (Opus 5.6). First round.

Method: a std folder with three more modules (60 exports: maps, unions, lists of lists, aliases, brands, records, functions, literals, defaults, rest, type parameters, renaming re-exports over one and two modules, an operator, a machine operation), `vl check --std-exports` on both cores. (tools/late-reviews/14097/: zza.vl, zzb.vl, zzc.vl, cmp.py; bis.py runs each function alone)
All but these rows are the same, in the same order. `spelled` and `member` gave no wrong spelling.

1. **`export function d6(self): i32 { … }` stops the compiler** (out of bounds: `sig.params[0]` is -1, so `showType(-1)`). Today's gives the name and no `recv` line. One test in `tailOf` is enough.
2. A receiver written with an alias of a plain type (`type Bytes = u8[]`, `type Key = i32 | string`, `type T9 = i32`) gets no `recv` line. Today's gives `u8[]`, `i32 | string`, `i32`. Such a std function would no longer be reached as a method without an import, with no message.
3. `string | i32 | null` gets a line here and none in today's.
4. `export const lam = (self: i32) => self` gets a `recv` line here, also when passed on under another name, and none in today's.

No std function has any of these forms now, so nothing changes today and none of it blocks.

The operator `/` is named right again (`b5.vl`), and functions and lambdas inside others keep their names.
Not run: all repo programs (the author's run: nothing lost).

# The last commit, 03272cb3: OK to merge
Read, and the three modules run again on both cores with 13 more functions (generic aliases, a readonly alias, an alias inside a list, inside a list of lists and beside null, brands behind an alias, a type that holds itself, a constant that names a function): 98 of today's 98 rows are there but for the order in `b1` (`string | i32`), and `string | i32 | null` has a row that today's leaves out. No stop.
