# #14134 at ff64b77c, read by Opus 5.6 (base 7dfa7add)

One regression, two older faults beside it.

1. **Regression, blocks.** A `match` with three arms or more, whole and decimal, as a list element stops the compiler ("out of bounds array access"). Master and today's compiler print 2.5:

        const v: f64[] = [match 3 { 1 => 1, 2 => 2, _ => 2.5 }]
        print(v[0])

   Also into `(i32 | f64)[]`. Two arms work. 34 lines of 400 mixed programs and most programs of `nums.py` with a `match` stop on it.
2. **Older, wrong answer.** A whole number beside a nested choice becomes a decimal; today's compiler prints true:

        function k(b: boolean): boolean { return b }
        const v: (i32 | f64)[] = [if k(true) { if k(false) { 1 } else { 2 } } else { 2.5 }, 3]
        print(v[1] is i32)

   `[if k(true) { 2.5 } else { 2 }, 3]` is right, so it is the nested choice that does it.
3. **Older.** `[if k(true) { if k(true) { 1 } else { null } } else { 2.5 }]` in `(i32 | f64 | null)[]` holds a decimal; as a variable it is right.

Local types, tested empty lists and three-way lists: 150 random programs (`rest.py`) without a wrong answer; `.map`, `.filter`, `.slice` and `...` on `string[] | (string | null)[]` are still refused where today's compiler runs them (not new).

# Second look, at 35ba7a3da0: OK to merge
- Read d4944fad7a and 35ba7a3da0 (`Value.loose`, `isWritten`, `choice`). The three faults of ff64b77c are gone.
- 450 random programs (nn.py, nums.py): nothing that master's core runs right broke. 301 earlier programs run; four answers changed, each to the right one. `-O` agrees with plain on 53.
- Faults that master has too, sent to the author: a whole number becomes a decimal where a nested choice of numbers stands beside a text (`second/11`, `18`, `22`, prints `false` for `is i32`); a choice of a number and `null` is refused at `f32 | null` (`second/31`, `32`).
