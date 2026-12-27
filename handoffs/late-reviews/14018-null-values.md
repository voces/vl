# #14018, CORE-4 part A: `T | null` as a value, facts on variables: second review (early read)

Head 56dc1e5f against its base on `claude/batch-1225a` (d01b4c70). Reviewer on Fable 5.2.
Programs: `tools/late-reviews/14018/` (run with `VL_CORE=new`, and with today's compiler).

**Verdict: not yet. One accepted mistake that stops the program with a null reference; one valid program refused.**

## Faults

1. **A write inside the tested condition, after the test, leaves the fact standing** (`a1.vl`, `a1b.vl`, `a2.vl`,
   `b4.vl`, `b5.vl`, `b6.vl`). `stmts.vl:ifStatement` walks the condition and only then calls `shownBy`, so the
   fact is stamped with the count of writes after the condition's own write; `whileLoop` and the `if` that gives a
   value do the same, and so does the right side of `&&`.

   ```vl
   function pick(n: i32): string | null { return if n > 2 { "s" } else { null } }
   function h(v: string | null): boolean { return true }
   function f(n: i32): string {
     let x = pick(n)
     if x != null && h(x = null) { return x + "!" }
     return "none"
   }
   print(f(5))
   ```

   Today's compiler: "'x' is no longer narrowed to string: the assignment to 'x' on line 5 may reassign it".
   The core accepts it and the program stops with "wasm trap: null reference". The same with
   `const ok = x != null && h(x = null) && x > 3`, with `while x != null && h(x = null) { … x … }` and with
   `if x == null || h(x = null) { … } else { x … }`. The last two have valid forms (`x ?? 50` in the arm) that
   today's compiler runs (50, -7, -3) and the core stops on, because `??` reads `x` as known not null.
2. **A valid program is refused with a type error** (`a3.vl`): the count of writes is the walk's, not the path's, so
   a write in one arm ends what the other arm knew before the `if`.

   ```vl
   function f(n: i32, c: boolean): i32 {
     let x = pick(n)
     if x == null { return 0 }
     if c { x = null } else { return x + 1 }
     return x ?? -1
   }
   ```

   Core: "operator '+' is not defined for i32 | null and i32". Today's compiler prints -1, 6, 0.
   `knowAll(w, no)` stamps the test's own facts again for the other arm, but not those from before the `if`.

## What held

- Storage (`b1.vl`, `b2.vl`): `i32`, `f64`, `i64`, `boolean`, `string`, a record and a list that may be null, as a
  result, a parameter, a record field, a list element, a map value and a `let`; `print`, `??`, `?.`, `== null`,
  `==` with a value, a test of seven variables in one `&&`, `pop()`, `m[k]` on a missing key: 89 lines the same
  as today's compiler.
- Facts (`b3.vl`, `a4.vl`, `a5.vl`): the `if` that gives a value, `||`, `continue` after a write, `else if`
  chains, both arms writing, loops that write the variable later in the body, a `while` on the variable itself:
  35 + 3 lines the same as today's compiler.
- The repo's 14,406 programs on the core before and after: none that ran is lost or changed. 760 newly run and
  print what their `@log` lines or today's compiler say.
- `i32[]` into `(i32 | null)[]` stays refused where the list has a written type (`w1.vl`, `w3.vl`); an unwritten
  `const b = [1, 2, 3]` that goes there is a `(i32 | null)[]` everywhere (`w2.vl`), which is why
  `generics_error-return-join-fresh-list-stored-write-at-pin` now runs.

## Notes

- Three programs that today's compiler refuses on purpose now run: `inference_container-null-hole-only-null`
  ("the element type of `xs` is only ever null: annotate it", core prints 1),
  `generics_error-inferred-return-type-param-no-parameter-binds` (1, 0) and
  `objects_object-width-value-no-lowering` (4, 4). Values right by hand; whether the core keeps those refusals is
  a rule question, not this PR's.
- Not this PR's, on master's core already and now reached by `generics_hole-beside-number-at-one-type-param`
  (`t96.vl`): a literal in a record or a list beside an `f32` at one type parameter is not bound to `f32` (T9.6).
  `function pair<T>(_a: T, b: { v: T }): T { return b.v }`, `function viaRec(y) { return pair(y, { v: 0.1 }) / 3.0 }`,
  `const y: f32 = 1.0`, `print(viaRec(y))` prints 0.03333333333333333 on the core and 0.033333335 on today's
  compiler; the same through `b: T[]` with `[0.1]`.

## Head baec0df3: not yet, one fault of the same family left

Both faults above are fixed: a1, a2, a3, b5, b6 print what today's compiler prints, a1b and b4 are refused. The
repo's 14,406 programs against the first head: none lost or changed, 4 more run and match their `@log` lines.
New programs around the fixes (`c1`, `c2`, `c5`, `c6`: writes on the right of `||` and `&&`, in a value `if`'s arm,
in loops that may not turn, a write before the test in the same condition) are the same as today's compiler.

3. **A write on the right of `??` is taken as done** (`c3.vl`, `c8.vl`; on the first head too). The right side
   runs only when the left is null, but `nowHolds` leaves its fact standing after it.

   ```vl
   function id(v: i32): i32 { return v }
   function f(n: i32): i32 {
     let x: i32 | null = null
     const xs = [1, 2]
     const r = xs.get(n) ?? id(x = 5)
     return (x ?? -1) + r * 10
   }
   print(f(0))
   print(f(7))
   ```

   Today's compiler: 9, 55. The core: `f(0)` stops with a null reference, since `x ?? -1` reads `x` as an `i32`.
   The same with `pick(n) ?? (x = 5)`. `||`, `&&` and the value `if` end such a fact; `??` (and whatever else runs
   a part only sometimes: look at `?.` with a call's arguments, and `orNull`'s `take`) doesn't.
4. A valid program refused with a type error (`c7.vl`, line 15): an assignment used as a value has the variable's
   type, not the written value's. `let y: i32 | null = null`, `if o != null && id(y = o.a) > 0 { … }` with
   `id(v: i32)`: "expected i32, got i32 | null". Today's compiler runs it (9, 55, 1005, -401).

## Head 01715afa: OK to merge

Points 3 and 4 are fixed: c3, c8 and c7 print what today's compiler prints. New programs for parts that run only
sometimes (`e3.vl`: `??` inside `??`, a write in one arm of a value `if` beside a `??` in the other, a `??` on the
right of `||`, seven inputs; `e4.vl`, `e5.vl`: a write on the right of `??` inside an arm that a test guards, then
`x!` and `x ?? …`) agree with today's compiler. `e1.vl` (`?.` with a function that takes `self`) and `e2.vl`
(`.filter`) are refused by name. All 30 programs of this review answer as today's compiler or are refused.
The repo's 14,406 programs against the second head: none lost or changed, 4 more run and print their `@log` lines.
Not run here: `-O` builds.

## Commit a6b6bea0 alone: OK

Against its parent, both built here. The repo's 14,406 programs: two that compiled and printed nothing
(`lists_pop-of-a-never-written-list-is-null`, `known_D18477-get-create-grouping-idiom-un-annotated`) are refused
by name again, `types_null-unit-heap-positions` prints its `@log` lines (7 where it printed null), six refusals
changed their words, nothing else moved. My 30 programs: as before.

For the `isGone` question, 22 programs that each end in `print("end")` (`g1.vl` to `g22.vl`): `pop()`, `get`,
`m[k]` and `m.get` on a list or map that nothing is put in, as a `const`, a `let` written twice, a printed value,
under `??`, `== null`, `?.`, `!`, in an `if` and a `while` test, as an argument, a result, a record field and a list
element, and a `for` over the list. Each prints everything today's compiler prints, or is refused by name; none
loses a line. `x!` on such a value stops the program after the lines before it.

One internal error, there before this commit too and not blocking: a value `if` on a parameter whose type is
null alone, as the result of a function. `function f(v: null): i32 { return if v == null { 1 } else { 2 } }`,
`print(f(null))`: "entry#f(04:null();: rule 5 at node 1: an arm leaves v1 unwritten" (`g19c.vl`; today's
compiler prints 1). `m["k"]` bound to a `const` on a map nothing writes is refused ("not built yet: null") where
today's compiler prints true (`g6.vl`, `g17.vl`).
