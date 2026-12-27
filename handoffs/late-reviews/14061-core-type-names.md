# #14061 (a type's name is part of what calls share), read at 4ed64c08 and b4f33c9d: OK to merge
Reviewer: Opus 5.6. No answer that was right before is wrong now, as far as these show.
- gen.py: two libraries with types of one shape and methods of one name, 28 ways a value goes (un-annotated, generic, element, field, map, closure, return, ...), each program in two orders of its calls: 500 at 4ed64c08, 400 at b4f33c9d. No answer depends on the order. Today's core takes the first call's method for the second in about 1 of 3; the new one doesn't. ("own" lines count as WRONG in the script, wrongly: a function in scope comes first, E11.4.)
- Functions inside generic functions (n1 to n4), since the new key leaves out written types: right.
- 1,600 rebuilds where libraries swap which type has which name and body (reuse.test.vl): as fresh, on both heads. 67 programs with -O as plain (first head only).
Gaps, all there before this PR:
1. A record captured by a function value that is returned. d1.vl: `function ca(x) { const f = () => x.show(); return f }`, `ca(mkP1())()` is refused; d2.vl, a list in a record: wrong answer, `true` for `false` (today's core too). A list captured directly works.
2. A named union with a record in it, narrowed in an un-annotated function: k1.vl, refused; the same union written out (k2.vl) works.
3. The parameter of an un-annotated lambda handed to `<T, U>(x: T, f: (T) => U)` has no name: c6.vl gives the built-in's answer (today's too).

# Taken back for b4f33c9d
The author's run over all repo programs found an endless `namesKey` on a union that is one type (`T | null`, `T` null): 22 crashes, 2 of them right before. My programs had no such union. The fix is awaited.
# 84e5250c (crash fix, merged with batch 10): not OK
- t8.vl, t7.vl, t12.vl: a generic function that calls itself on part of its argument, whose written type is a union that is one type (`Li<null>` with `v: T | null`): out of memory. Right on batch 9. Cause (author): an open part, named after its instance, counts as a declared name in `namesKey`. Fix awaited.
- Held: all 14,214 repo programs (none lost), 250 random programs, 1,600 rebuilds (differ 0), the first crash's fix, the merge by reading.
# f896ea09: OK to merge
Both faults are fixed. o1.vl (growing arguments, mutual generic calls) and p1 to p4 (an empty list used before it gets a named element type) are right; 170 random programs show only gaps 1 and 3; 1,600 rebuilds differ 0. The run over all repo programs on this commit is the author's.
# Batch 11, b5b92f77 (holds f896ea09 beside #14064): one fault, fix awaited
My OK at f896ea09 missed it: a recursion that wraps its value in a named type of the same shape (`Maybe<T> = T | null`, `Id<T> = T`, `Ph<T> = { x: i32 }`) has a new name at each step. Refused as growing on the batch, never ends on f896ea09, right on batch 9 and today's (g01, g02, g04, g06, g07, g09, h2, i1). i3.vl gives no answer on the batch.
Held there: 14,214 repo programs (none lost), 150 random programs, 1,600 rebuilds, the merge in growth.vl by reading.
