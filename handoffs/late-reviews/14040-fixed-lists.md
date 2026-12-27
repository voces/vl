# #14040 (C158, small records and short constant lists make no objects in the new core) at 8591a9be: OK

Reviewer on Fable 5.2. Base master 4110a952. Programs: `tools/late-reviews/14040/`
(`rf.sh N|NO|B|T file`: the head's core plain and `-O`, master's core, today's compiler).

**OK to merge. Nothing found.**

- **Changing a module's `const` list unseen** (`a1` to `a12`, `c1` to `c3`, `mf/`): `K[0] += 10`, `K[0]++`,
  `-=`, `*=`, a write in a loop over itself, through `{ K }` in a record, through a parameter's default
  `xs: i32[] = K`, through a record's field and a map, by a swap in a function, `K.length = 1`, an
  exported list written by its importer, a nominal list with a method. Each sum after the write is
  today's (16, 55 and 62, 65, 7 3 9, 15, 84, 1396 and 1196), so every such list is still read. Destructuring,
  a declared `[]` and a getter `length` on a list are refused by the language.
- **Kinds of number** (`b8`, 25 prints, twice): `f64[]` written with whole numbers, `i64[]`, 5000000000, `u8[]`,
  `i8[]`, `f32[]`, `-0.0`, hex, `readonly`, 16 and 17 elements, one element, literals in the loop.
- **Loops** (`b9`, `c4`, `b19`): `break`, `continue`, `return` from two loops, index variables, the loop
  variable copied and changed, recursion in the body, a loop in a `while`, `K[i]` and `K.length` beside the
  walk, a list declared below the function, top-level loops, a trap inside a written-out loop (same
  message and line).
- **Records set in one arm or in a loop's copies** (`b20`, `c5`, 16 prints): a `let` set in one arm, set late
  in every arm, the best of a list, two records swapped over three turns, a record pushed and then
  changed, nested records, a record or null, strings and `i64` fields, `continue` between two sets.
- Plain, `-O` and today's compiler agree on all of them; the builds differ in size from master's, so the new
  path is in use. 400 programs of `tools/c158/fixed.vl` (seed 914275) through `copycmp.sh`: 400 built, no
  difference plain or `-O`.

Not tested: the editor's path, and a build that reuses an earlier one (`Answer.list` in `reuse.vl`).
