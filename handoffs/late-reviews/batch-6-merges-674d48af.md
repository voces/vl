# Batch 6 (#14041, claude/batch-1225h at 674d48af): not yet, two wrong answers

Reviewer on Fable 5.2. Built the batch; compared with batch 5's core (5bf3b34a) and today's compiler.
Programs: `tools/late-reviews/batch-6/` (`rb.sh N|T file`; `CWB=<wasm> rb.sh N file` for another core).

## 1. A type parameter takes the place's type though its argument binds it (from #14034, commit 04cd035f)

```vl
function half<T>(x: T): T { return x / 2 }
const r: f64 = half(1)
print(r)            // batch 6: 0.5   batch 5 and today's: 0
function wrap<T>(x: T): T { return x + 2147483647 }
const k: i64 = wrap(1)
print(k)            // batch 6: 2147483648   batch 5 and today's: -2147483648
```

T9.6 binds `T` from the argument, and T9.5a says of a declared `<T>` "its literal stays an `i32`"; the
result is then widened. `generics.vl:boundBy` (`free`) gives `T` the place's type whenever the result is `T`,
the place is a number and every argument for `T` is a constant that fits. It shows at every place the
merge passes `want` to: a `const` or `let`, an assignment (`t41`), a `return` (`t42`), an argument
(`show(half(3))`, `t56`), a list element, a record field, a map value, `push` (`t12`, `t13`, `t25`, `t26`),
an arm of an `if` (`t4`), and with the merge also through a lambda (`ap((x) => x / 2, 1)` at an `f64`: 0.5
for 0, `t6`). A named `const` counts as written out too (`const n = 3`, `half(n)`: 1.5 for 1, `t54`), which
T9.5a rules out by name ("a name keeps its type, a `const` included").

Where the place is needed the rule is right and batch 5 was wrong: `const f: f32 = id(1.5)` runs as
today's (`t50`, `t51`). So the rule wants the condition "the argument's own type has no implicit conversion
to the place", not "the place is a number".

My OK on #14034 at f0b4cb68 missed this: none of its programs had a generic body that computes.

## 2. A lambda that is an assignment's value is built again at the call's types (the merge, `assignedValue`)

```vl
let g: (x: f64) => f64 = (x) => x / 2
const h = (g = (x) => x / 4)
print(h(1))         // batch 6: 0   batch 5 and today's: 0.25
print(g(1))         // 0.25 everywhere
```

The same in a list (`[g = (x) => x / 4][0](1)`, `t65`), a record's field (`t66`), a record's field as the
place (`t69`), and called at once (`(g = (x) => x / 4)(1)`, `t67`). With `h` annotated, or the assignment
as an argument, it is right (`t18`, `t64`).

## Held

- **Null facts and assignment values** (`n1` to `n18`): a field or variable set to null inside a value
  (`const t = (o.k = null)`, `b.k = a.k = null`, on the left of `??`, in an argument, a list, a record, a map
  value, a `while` condition, a loop's second turn, a chain inside an `if`'s condition) and read as a number
  afterwards: all 18 refused.
- `m2.vl`: 13 prints of assignments into fields and variables that may be null; the core refuses it at
  `if (z = o.k) != null { print(z + 1) }` with a type error (today's runs it: a test of an assignment's
  value shows nothing of the variable). A valid program refused, not by name.
- `m1.vl` (assignment values with function values): refused by name (a variable that holds one of
  several functions).
- #14036's and #14038's merges: not attacked beyond these runs.

# Second read, head d8e27aa7 (the fixes): OK

Built the head (its compiler is byte-equal to the one at 3e8b4c17).

- Both wrong answers are gone. Of `t1` to `t69`, every program that runs prints today's lines; `half(1)` at an
  `f64` is 0, `wrap(1)` at an `i64` is -2147483648, a named constant keeps its type, `const f: f32 = id(1.5)`
  still runs, and `h(1)` after `const h = (g = (x) => x / 4)` is 0.25, also in a list, a field and called at
  once. `t69` (a lambda assigned to a record's field and used) prints 0.25 where today's compiler fails inside.
- `n1` to `n18` (a field or variable nulled inside an assignment's value) are still all refused.
- **All 14,406 single-file repo programs, 674d48af against this head**: none lost, 5 newly right, 3 refused
  with other words.
- New programs `t80` to `t92`: what an assignment gives at `f64`, `i64`, a field, a list element and a map
  entry, chains `a = b = 5` and `j = i = 7`, a map whose key type is open when the first value arrives: as
  today's, or right where today's fails inside. A new record of another shape where null may be: refused
  (`t80`, `t82`).

Two things that master has too, so not this batch's: `f({ y: 2, x: 1, z: 3 })` at a `P | null` parameter runs
(today's refuses the extra field there, though it takes it at a plain `P`, `t93`, `t94`); `const m = Map()`,
`m["a"] = 1`, `m["b"] = 2.5` runs as a map of `f64` (today's refuses, `t83`).
