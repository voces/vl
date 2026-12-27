# CORE-4's element rule at 466180af (a store at another written key and a push keep what is known of `xs[0]`)

Verdict: **not yet**, one fault: an accepted mistake that stops on a null at run time.
Base: batch 15 at 539aa350. Reviewer on Fable 5.2, first round.
Programs: tools/late-reviews/element-rule/ (i*, j*, n*, k*, m*, q*, r*, s*).

## Finding 1 (blocks): two written keys that are one `f32` count as two places

`keyAt` names a written number by its bits as an `f64`. On a map whose keys are `f32`, two literals
with different `f64` bits can be the same key, so the store reaches the tested entry and the fact
stays. Smallest program (`s4.vl`):

```
function f(m: Map<f32, i32 | null>): i32 {
  if m[0.1] != null {
    m[0.10000000149011612] = null
    return m[0.1] + 1 }
  return -1
}
const mm = Map<f32, i32 | null>()
mm[0.1] = 5
print(f(mm))
```

Today's compiler: type error at `m[0.1] + 1`. Head: builds, then "wasm trap: null reference".
Same through a type name (`s13.vl`, `type Km = f32`, 0.3 and 0.30000001) and with a string value
returned (`s4d.vl`, 1.1 and 1.100000001). `m[0.1]` then `m[0.2] = null` rightly runs (`s4c.vl`).
The name has to come from the key as the container's key type holds it (round to `f32` first, or
count a written float key on an `f32` map under "[at]").

What does not have the fault: `f64` maps (`1` / `1.0` / `1e0` / `10e-1` / `3.0 / 2.0`, `0.0` / `-0.0`,
0.1 and 0.1000000000000000055), `i64` keys past 2^53, `i32` keys in hex, with `_`, with a leading
zero, `-0`, a char literal, `i32 | string` keys, strings with escapes (`"a\x20b"`, `"\u{23}1"`,
`"\{"a"}"`), a `const` as the key, lists at `[0x0]`, `[00]`, `[(0)]`, `[1 - 1]`, `[-1]`, `[-0]`:
each is one name or ends the fact.

## What was tried

- **199 programs**, each on today's compiler, the base's core and the head's (`two.sh` prints where
  base and head differ). 151 are the same on both. 45 run on the head where the base refused, and each
  prints today's answer, or the answer by hand where today's compiler refuses or traps (`k11`, `m5`,
  `j7`, `j12`, `k8b`, `s7`: today's stops with a cast failure on `xs[00] = null` and on a string key
  written with an escape; the head refuses or runs them right). The other three are finding 1.
  - stores whose value is used or that stand inside a value: `xs[1] = xs[2] = null`, `const v = xs[1]
    = null`, a store in a condition, in an index, in an argument of `push`, in a record literal, on
    the right of `&&`, `||`, `??`, in one arm of an `if` or a `match`: the fact ends exactly where the
    tested key is written;
  - the same list under another name: a second parameter, `const ys = xs`, `[xs]`, a field, an
    `if` that gives one of two lists, a row that stands twice in a list of lists, one list at two
    keys of a map, a module-level list replaced by a callee;
  - closures and inner functions that write the tested key, made before or after the test, called
    directly, through another name, through `map`, or handed to a function;
  - loops: a store of the tested key later in the body than the read, behind `continue`, in a
    `while` whose condition is the test (`q9`–`q9g`);
  - `push` of one, several, a spread, with a store in its argument, while the fact is on `xs[-1]`;
    `pop`, `fill`, `clear`, `insert`, `removeAt`, `delete`, `set`;
  - elements that are records, strings, `f64`, `i64`, a three-member union (`s1c`, `s2` now run).
- **Kept builds, 21 steps** (`scn/k1`: a callee in another module that pushes, stores at the tested
  key, at another key, through a copy of the name, on the map; `scn/k2`: the caller's own store
  rewritten ten ways): each step equals a fresh build, and the caller goes from running to refused
  and back at the right steps.
- **Repo programs** against the base: the 14,406 in the old spelling: 1 newly right, the rest
  identical. The 2,241 files of the tree that write `Map<`: all identical.

## Notes (none blocks)

- Valid programs that the head still refuses with the type error, as the base does: a `delete` of
  another key (`j6`), a store or a push inside a loop (`k13`, `k24`), a closure that writes another
  key and is called (`k11b`), `g[0].push(null)` and `g.push(…)` on a list of lists (`k12`), a store
  of a whole record at another index of a list of records (`r5`). Conservative, and the rule as
  stated says so for calls; say if any should be "not built yet" instead.
- Older than this branch, same on the base: after `if us[0] == null { return -1 }` on a
  `(i32 | string | null)[]`, `const u = us[0]` followed by `if u is i32 { u } else { u.length }` is
  refused with "no field 'length' on null" (`s1b.vl`, no store in it). Today's prints 40 and 4.

## Second round: head e378da09 (the repair, and three additions): OK to merge

Built and run against batch 15 (539aa350), reviewer on Fable 5.2.

- **The repair** (`keyAt` names a written number at `f32`): `s4`, `s13`, `s4d` are refused again;
  the other 196 programs of the first round give the same as at 466180af. On an `f32` map a store at
  `m[1.0]` keeps what is known of `m[0.5]` and ends `m[1]` (`second/k1`, `k2e`); keys that only meet
  at `f32` (1e-46 and 0.0 on an `f64` map, 16777217 and 16777216 on an `i64` map) end each other,
  which refuses one valid program (`second/k6`, as the base does) and accepts none.
- **A function declared `never` whose end is reached**: refused with today's words in a plain
  function, a lambda, a generic function, an inner function that nothing calls, behind a `while`
  with a condition and in one arm of a `match` (`second/n1e`–`n10e`; the base accepted all six and
  printed 1). Functions that do end in `panic` or `while true` still run (`n2`, `n3`, `n8`).
  One internal message beside the right one, does not block: `function f(c: boolean): never { if c {
  return f(false) } }` gives "compiler bug: the types of 'f' do not settle" and then the `never`
  error (`second/n1e.vl`).
- **A module `const` with a written type compared inside a function**: `MODE == "slow"` with
  `const MODE: "fast" | "slow" = "fast"` runs in a function, a lambda, a `while`, a `match` and at
  module level and prints today's answers (`second/c1`, `c7`); a parameter, an inner `const` and a
  loop variable of the same name hide it (`c2`); a literal outside the written type is still
  refused (`c4e`); `i32 | null`, `i64` and `"a" | 1` constants compare as today's (`c3`, `c8`).
- Kept builds: the 21 steps of the first round equal fresh builds on this head too.
- Repo programs against the base: old spelling 2 newly right, 1 refused in other words, the rest
  identical; `Map<` files 2,240 identical and `literal-unions/is-litunion-arm-non-ident-receivers`
  newly runs and prints what today's prints.

## Third round: head 2d9652e7 (two small additions on e378da09): OK to merge, one finding left

Reviewer on Fable 5.2. Programs: tools/late-reviews/element-rule/third/.

- `function f(c: boolean): never { if c { return f(false) } }` gives the one right error now
  (`n1e`). A wrong `never` function called from another function is still refused (`n3e`, `n5e`),
  and a ring of two that both end in `panic` still runs (`n4`).
- **Finding (does not block, the base accepts more):** a ring of two `never` functions where one
  can reach its end is not refused. With nothing calling it the program builds and runs (`n2e.vl`,
  `n6e.vl`; today's: "`b` is declared `never` but can return"):
  ```
  function a(c: boolean): never { return b(c) }
  function b(c: boolean): never { if c { return a(false) } }
  print(1)
  ```
  Called from another function it is refused, but with an internal message: "entry#b(07:boolean();:
  rule 5 at node 2: a return's value does not match the function's result" (`n7e.vl`, `n8e.vl`).
- A `return` in an arm that a fact rules out counts toward the result: `let x: i32 | null = n; x =
  7; if x == null { return "s" }; return x` then `f(7) + 1` is refused as today's refuses it, also
  in a generic function and where the dead `return` gives a list or a lambda (`r10e`, `r11e`; both
  ran before). A `return` that the parameter's own type rules out still says nothing, as the note
  says (`r9e`, `r8`: runs, today's refuses).
- What a result is made of is not claimed wrongly: a function whose live `return` hands back its
  parameter and whose dead one makes a new list or record still counts as the same object for the
  caller's element and field facts (`r6e`, `r7e` refused), and the reverse stays a new list (`r8`).
- The 222 programs of the first two rounds give the same as at e378da09 (but `n1e`). Repo programs,
  old spelling: all 14,406 identical to e378da09.

## Fourth round, 1a1afb5d (a call of a function written `never` ends its path, whatever is wrong in it): OK to merge

Read: `04295c68..1a1afb5d`, 4 lines in `calls.vl` and a test. Programs: `tools/late-reviews/element-rule/third/`
and `fourth/`.

- The finding of the third round is repaired: `n2e`, `n6e` (a ring of two `never` functions, one
  can return, never called) are refused, and `n7e`, `n8e` (the same, called) give the one error
  today's gives in place of the internal "rule 5 at node 2". The other 15 programs of the third
  round are unchanged.
- **A wrong function written `never`, called before code with its own mistake** (`w1e` to `w4e`,
  `w10e` to `w13e`, `w15e`): a wrong `const` type, an undeclared name, a wrong write to a module
  variable, a wrong return, a callee with a mistake of its own, all after the call, in the same
  function, in a lambda and at module level. Every mistake is still reported, beside the one
  "declared `never` but can return": the same errors as today's compiler in each. The internal
  "the types of 'bad' do not settle" that batch 16 printed first in nine of them is gone.
- **A written result type that does not resolve** (`w5e` to `w8e`: an unknown type, a generic type
  without its argument): the same errors as today's, the code after the call is still checked.
- A ring of three (`w14e`), a generic `never` function at two types (`w16e`), and valid `never`
  functions that end a path (`w9`): today's answers.
- **Repo programs**, 14,406 in the old spelling: identical to batch 16.

No finding.
