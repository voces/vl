# #14015, new core: completion in the editor (C155 part 2): second review

Head 24567b44 against master a3e95630. Reviewer on Fable 5.2. Tools: `tools/late-reviews/14015/`
(copy `asktool3.vl` and `probe.test.vl` to `tests/vl/<any folder>/`; `vl run asktool3.wasm -- check 7 FILES`).

**Verdict: OK to merge by the integrator's rule (no trace, no wrong offer, no wrong hover found). One crash and
one lost answer are worth fixing first or straight after; three gaps.**

## What held

- **No trace.** `asktool3.vl` changes one word of a statement (a name to another name of the file or to an unknown
  one; a number to a string, a float, a list, `null`, `true`), takes it as an edit, asks `saidAt` and
  `namesAt` / `membersAt` at every name in it, and compares the whole state of the run (every instance's opens,
  asks, raised, uses, writes, code calls; `run.opens`, `run.cells`, counts), then the built bytes and the bytes of
  the next build that reuses this run. 1,475 programs of C155's list, 20,306 edits, 276,022 questions: all the same.
  That covers `imports`, `exports`, `reading`, `held` and `names` as far as a build or a later walk reads them.
- **Offers** (`probe.test.vl`, group B): a name declared after the place, in a closed block or by a finished loop
  is not offered; a block's own name hides the parameter of that name with its own type; a private function and a
  private constant of another module are not offered; `boxed(self: Box)` is offered on a `Box` and on a wider record
  and not on a `Leaf`; `firstOf<T>(self: T[])` on lists only; `wide(self: f64)` on an `i32` is right (`n.wide()`
  compiles on both compilers). Every built-in method offered for strings, lists, maps and sets compiles on today's
  compiler with the type shown (`str.vl`, `list.vl`, `map.vl`, `set.vl`).
- **Functions that nothing calls** (group C, 30 names): what is shown is right (`T`, `T[]`, `{p: T, q: U}`, `i32`),
  the rest is blank: a parameter without a type and everything made of it, `a + b` and `a == b` of a `T`, a field of
  a `T: R`. No `never` is shown.
- The walk without a listener: 5,038 repo programs give the same output before and after.

## To fix

1. **Crash.** A function being typed that has type parameters where the checked one had none, or that is new,
   traps "index 0 is out of range for length 0" at the first question:
   `takeEdit(q, m, -1, <function fresh<T>(a: T) { return zq }>)`, then `namesAt` at `zq`. The same for
   `function g(v: Leaf, w: Box, n: i32)` typed again as `function g<T>(v: Leaf, w: Box, n: T)` (B15, B16, B18).
   A new function without type parameters is fine (B13, B14).
2. **Lost answers after another question** (test A1). `heard` is kept by `i.key`, and the copies that `takeEdit`
   makes of the top level have the key of the real instance. In a top-level line being typed, once any question
   went to another top-level name (`saidAt`, or `namesAt`, whose `topText` asks `saidAt`), the edited line is answered
   from the real instance's walk, which has none of its tokens: nothing after a dot, no hover.
   `"let total = 0\nconst p = { x: 1 }\n…\nprint(p.x)"`, edit the last line to `print(p.zq)`, ask `saidAt` at `total`,
   then `membersAt` at `zq`: "" where "x: i32" is expected. In the other order, answers for the checked text come
   from the edited copy.

## Gaps (missing, not wrong)

- In a function being typed, a module-level variable has no type where it is read: nothing after `xs.`, `mm.`,
  `lf.` (`const lf: Leaf = …`), `const loc = xs` is offered as `loc: ` and `loc.` has nothing; in the body of
  `for k in xs { … }` no parameter and no `k` is offered (with `for k in [1, 2]` all are). At the top level they
  work. `namesAt` shows `xs: i32[]` in the same place (B2, B3, B4, B5, B12).
- Uncalled: `function two<T, U>(t: T, u: U, n: i32) { const w = if n > 0 { t } else { u } … }` shows `w` as `T`,
  not `T | U`. The core doesn't build a value of several types yet, so this may settle with chapter 4; look again then.
- A parameter whose written type doesn't exist is shown as `never` in the function's text (`size: (p: never, …)`).

## Also seen, from #14005 (same before this PR)

- `tests/cases/distilled/unwritten_map_coal_list_pin.vl`: hover on `cc` (`const cc = Map()`, read with a string key
  by the caller) says `Map<nothing, nothing> | Map<string, {r: i32[]}[]>`, and `const zq = []` that nothing writes
  says `nothing[]`.

## Head b63a7ce3

Since 24567b44 only the rename of `kind` to `standing` and import order changed (diff read). Everything above stands, the two faults included.

## Head 178b8acd: OK to merge

The commit since b63a7ce3 read (`takeEdit`, `giveCells`, `heardOf`, `signature`).

- The crash is gone: a new function with type parameters and one that gains them answer (B15, B16, B18:
  `a: T`, `g: <T>(v: Leaf, w: Box, n: T) => ?`).
- A1 passes: the typed top-level line answers after other questions.
- The first gap is closed: `lf.`, `xs.`, `mm.`, `const loc = xs` and the body of `for k in xs` have their types
  and locals in a function being typed.
- `asktool3` again: 1,524 programs, 20,331 one-word edits, 276,161 questions; state, answers to the checked text,
  built bytes and the next reusing build are the same every time. Left out: `bitwise/shift-mask-fold.vl` (836
  lines; my tool reads the file again for each edit and runs out of memory there, on the first head too) and about
  15 programs of the batches it stopped.
- Still open, as its author says: uncalled or typed-again `if c { t } else { u }` shows `T` where the value is
  `T | U` or `T | i32` (18 names now say `T` where the checked program says `T | i32`). That is a wrong type
  rather than a blank; a blank until chapter 4 builds such values would be safer.
