# #14110 at 0f57841d (late reads of a flat list's fields, float casts that trap): OK to merge

Built the head (r10). Programs and scripts: tools/late-reviews/14110/.

## Late reads (`ir_flat_late.vl`)

Read for a stale value: what is between the first read and the moved one must not change the list,
the index or the list's variable. `quiet` leaves out calls, list writes, walks and raw operations;
`writesOf` the index and the list's variable; `endOf` stops at the first statement that gives one of
the element's variables another value, so each copy of an unrolled loop keeps its own reads.
`fieldUses` gives up where the record is used for anything but a field read or a copy (so a write
to its field never meets a moved read), and a use outside the walked body stays on the first read.
I found no path past these.

Run, plain against `-O`, both on the head's new core:
- 700 random loop bodies (`gen.py`, `gen2.py`; three runs each, the second list an alias or not):
  reads in nested `if`s with and without `else`, arms that leave by `continue`, `break` and `return`,
  writes of `xs[i]`, `xs[i + 1]`, an alias, a swap, `push`, the list's variable, the index and a saved
  index, calls and a lambda that write, a second read into the same variable, copies of the record,
  an inner loop of two turns. All 700 print the same. About a quarter of the bodies get a moved
  read (bytes of the `-O` build differ from a compiler without the PR in 13 of 50 sampled).
- 9 written by hand (`p1` to `p9`): a field write through the list and through a second read of the
  same element, a write between two nested `if`s, an unrolled loop that sets an outer variable, the
  list in a record's field replaced between reads, two lists swapped in an arm, a labelled block
  left early, an index moved in an arm, `pop` and `push`, a walk with its index. Same as plain and
  as today's compiler.
- All 14,406 repo programs: plain and `-O` answer the same.

## Casts (`casts.vl`)

`c1.vl`: 24 values at and around both ends of `i32` (±2^31, the halves beside them, the next
`f64` above and below, ±0, ±2^32, 2^53, 1e300), NaN and both infinities, each through `as?` plain
and after `floor`, `ceil`, `nearest`, `trunc`, to `i32` and `i64`: the same in four modes (today's
and the new core, plain and `-O`). `t1` to `t12`: `as!` at the ends runs, one past them, NaN,
infinity and a fraction stop with the cast's own message in every mode, never with the
instruction's trap. `c2`: `as?` in a helper and under a condition in a loop, `f32` sources.
