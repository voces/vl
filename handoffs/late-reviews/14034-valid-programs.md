# #14034, four kinds of valid program that the new core refused (operators now come from #14032): second review

Head f0b4cb68, read as its difference from #14032's bc5335bb. Reviewer on Fable 5.2. Programs:
`tools/late-reviews/14034/` (`rop.sh`; `t*`, `u*`, `s*`, `p*`).

**Verdict: OK to merge once CI is green. One note on what `isApart` now refuses.**

- **`assignedValue`, `rightSide`** (`t1.vl`, 22 prints, each worked out by hand since today's compiler stops on
  the file): the value of `fs[0] = 3` into an `f64[]`, of a `let` at `f64` and `i64`, of a field at `f64`, `i64`
  and `string`, of a `u8[]` slot, of a list slot (the same list, not a copy), as a result, as an argument, twice
  in one sum, into a `let` that may be null, into a map: each is the right side at its own type and the place
  holds the stored one. A declared `[]=` whose value is used (`t2.vl`): one write, no extra read, as #14032's head.
- **`checkShared`** (`s1` to `s7`, `p4` to `p6`): ten pairs of same-named functions and operators are allowed or
  refused as today's compiler does. Two records of one shape under two names with `+` each ran on #14032's head
  and are refused now, as today's refuses them.
- **`rise`, "slot"** (`t3.vl`): an empty list pushed into a typed list of lists, held in a record that goes into
  a typed list, put into a typed map, and one that got a number before its place: each takes the place's type,
  the same before and after.
- **All 14,406 repo programs** against your first head: none lost. 6 more print what today's prints and 71 more
  what their `@log` lines say (most from the merge); objects/error-operator-typaram-self-never-dispatches.vl,
  which ran where its case wants an error, is refused now.
- **Note, `isApart`:** beside the radix case that printed a wrong number, it refuses forms that printed the right
  one before: a decimal literal past 32 bits beside a float literal in a value `if`
  (`if c { 5000000000 } else { 2.5 }`, also with `3000000000` and `0.5`, or `2.5 + 0.0`) and in a list literal
  (`[5000000000, 2.5]`), `u1`, `u7`, `u9`, `u10`. Each is refused by name ("a value of several types", "a list of
  several types"), and with a written `f64` it runs. No repo program has the form.
