# #14014 (CORE-7b part 3, traps name functions and lines), head f2b5a6a1: OK to merge once CI is green
Reviewer: Opus 5.6. Read: the whole diff.
- Indexes of several bytes: a trap in the last of 40, 150, 400 and 9,000 functions, called from `__start__`: both frames name the right line each time.
- Kept code: 4,800 random edits of programs of 3 to 10 modules (2,933 of them valid), and 2,400 of the lookup edits (58 valid): the entries, names and rows of a build that takes from the one before equal a fresh build's, byte range by byte range.
- 480 repo programs with a trap in their name: of those the new core builds, every innermost line is today's but for the two named in the PR (a store in a loop, and below).
- Nine programs by hand (nested calls, a trap in a loop, in a condition over several lines, recursion, maps): the innermost line is today's or, for an expression over two lines, the line its statement starts on.
**Worth fixing soon, not blocking:** an index in the argument of a small inlined call names the function's first line.
```vl
function wrap(v) { return v }
function run(xs: i32[]) {
  print(1)
  const e = wrap(xs[4])     // new core: line 2; today's: line 4
  xs.push(3)
  print(e)
}
run([1])
```
It is the Gaps line of walk.md, but `f(xs[i])` is a common shape.
## Second read, head 8811b61c ("names the call's line"): OK to merge once CI is green
The program above now names line 4. Five more with traps in the arguments of inlined calls (nested ones, over two lines, in a loop, a division) name today's line or the first line of the same statement.
