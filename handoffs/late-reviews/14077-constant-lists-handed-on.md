# #14077 at 779fee29 (the new core writes out a loop over a constant list that functions also read), on master fec44dc6

**Verdict: OK to merge. No wrong answer.**

Base (master fec44dc6) and head were both built.

- 30 programs (`tools/late-reviews/14077/l1.vl` to `l20.vl`, `p1.vl` to `p10.vl`), each on today's compiler and
  on the head's core, plain and `-O`: all print the same. Every one where something changes the list by
  a route other than its name builds to the same bytes as on the base, so the list is not taken as
  constant: a callee three calls down, a recursion that swaps its two list parameters, a stored lambda
  run by another function, a lambda handed in, a function inside the callee, a record that takes the
  list, a function that hands it back, a rest parameter, a second module variable, a default value,
  a method, a generic function, a union parameter, `sort`, `reverse`, `clear`, `push` inside the
  loop over it, a write through `xs[xs.length - 1] +=`.
- Where the head does write the loop out (`p1` to `p3`, `l1` to `l4`, `l18`: other bytes than the base) the
  numbers are right. `l1` to `l4` are for `unit.vl:listsIn`: a local that holds another list first and the
  constant one later, in a branch and in a loop, keeps its own length and elements before the change
  (536, 535 and 306, 614, 7042, as today's compiler).
- Kept builds across modules (`14077/scn/k1` to `k3`, 17 steps): the importer starts to push, to write
  through a function of its own, to write through a renamed import; a callee in another module starts to
  write an element, to push, to write through a helper, to keep the list and write it later, to push from
  a lambda; the list's own numbers and length change. A kept cache gives what a build from nothing gives
  at every step, and the numbers are right by hand.
- The repo's 14,406 programs, head against base, plain: every output and refusal is the same. 819 of
  them have a module variable that is a list of number literals; 17 build to other bytes on the head,
  and those 17 print the same with `-O` on base and head, and the same as plain.

By reading `fixed_lists.vl:onlyRead`: a use of the list counts as a read only if it is its length, a bounds
check, an element read, a copy into another variable or an argument of a call whose code is at hand,
and anything else ends the answer, so a route it does not know costs speed and not a wrong number.
`needsOf` puts the numbers in the key of every function that reads the variable.

Note, not blocking: `p4.vl` (the list is handed to a function that another, changed list is handed to as
well, and that only reads) is not written out, though nothing changes it.
