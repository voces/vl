# #14002, records shared between modules: second review

Head 657342ae, commit 4d1b002a alone, against its parent 39c4036e. Reviewer on Fable 5.2.
Programs: `tools/late-reviews/14002/`.

**Verdict at the second head 0e08d106: OK to merge once CI is green (section at the end).** At the first head: not yet. One mistake that the core accepted before is let through (1). Two faults in where the
error stands (2, 3). No wrong output found.

## 1. `isGuessed` hides a missing field in a function that nothing calls (blocks)

```
function f(p) { const r = { a: p }
  return r.b }
print(1)
```

Parent and today's compiler: `no field 'b' on {a: i32}`. Head: prints 1. No record of any type has `b` here;
the two guesses only differ in the type of `a`, so `!same(f.types[0], g.types[0])` holds and the fault is
dropped. The same for a write `r.b = 5`, for `{ a: p }.b`, for the result of a call (`function g(x) { return
{ v: x } }`, then `g(p).w`), and with a typed field beside the guessed one (`{ in: p0, o: q }.inn`).
Lists are still refused (`[p].nosuch`), since both guesses give the fault the same list type or the name is
looked up before the element.
A fault of these three kinds is a guess's only when the receiver itself is the guess (`p.nosuch`), not when
the guess is inside a type whose own members are known.
Files: `uncalled-field.vl`, `uncalled-result-field.vl`.

## 2. The error stands at an import that writes nothing

`innocent-import/`: the write is in a function of `t` with untyped parameters (`setq(p, v) { p.q = v }`),
called from `a`; `b` puts the wider record; `main` imports `c` (which only reads a length from `t`), then
`b`, then `a`. The error:

```
a value of type {n: i32} that this import writes to a {q: {n: i32}} would break its `q` ...
  import { howMany } from "./c"
```

`faultIn` takes the write's home, which is the module that declares the function (`t`), and `importOver`
gives the first import that has `t` below it. That can also be the import of the module that puts. The
module that asked for the instance (here `a`) is the one that writes.

## 3. Which of two puts is named depends on the files' names

`own-put-b/` and `own-put-zb/` are the same program but for the name of one file. `mid` puts a wider record
itself, imports another module that puts one, and imports the writer. With the import named `b` the error
is at `import { reset } from "./a"` ("another import puts"); with it named `zb` it is at `mid`'s own put.
`brokenBy` gives the first place by module key, and `faultIn` looks only at that one, so the module's own
put is passed over, against the order its comment gives (the write, else the put, else the import).

## Notes, not faults of this commit

- A module that shares no variable with the writer still gets the program refused through the last module:
  `private-list/` (`aa` has its own list of the same structural type and a wider record in it). The parent
  refuses it too, and so does the same text as one module; today's compiler runs it. This is the rule by
  type, not the judging by module.
- A function that nothing calls is judged for its writes only when it has no parameters:
  `uncalled-typed-write.vl` (one annotated parameter) runs, while the same write in a function without
  parameters is refused. Nothing calls it, so nothing breaks.

## What held

- `widerOf`: 24 programs that write through the met type in every way I could reach (field, nested field,
  list element, `push`, whole list, map value, `for`, parameter, function without annotations, a second
  meet of a meet, a swap of two met values, another module's function): every one that would break a record
  is refused, by name or as not built; the safe ones (a wider record written into the narrower one, a number
  field) run right. 14 programs that only read and write number, float, string and list fields of records
  whose fields stand at different offsets (`meets-read/`): all that run agree with today's compiler or, where
  today's refuses the `if`, with the values by hand.
- `brokenWrites`: 20 programs of three to six modules (writer and putter that don't see each other, behind
  middle modules, both in functions that nothing calls, two writers, a meet in one module written in
  another): none gets a breaking write through. An unrelated module imported only by the last one doesn't
  move the error out of a middle module. Import rings are refused before the core.
- The repo's 14,406 single-file programs on the core before and after: 16 differ. 13 are refused in other
  words (12 of them "no field 'f' on i32" in a function that nothing calls, now "not built yet: a function
  value", which is what the change to `isGuessed` is for). 3 newly run, all with the right values
  (`objects_error-record-join-two-layouts`, `objects_error-width-record-slot-two-layouts`,
  `objects_record-join-layout-prefix-runs`; today's compiler refuses the first two by its one-layout rule).
  None that ran is lost or changed.
- Not run: builds that reuse modules of the build before (`asked` of a module taken whole).

## Second head, 0e08d106 (master merged, the three findings fixed, more refused)

Programs: `tools/late-reviews/14002/second-head/`.

- 1, 2 and 3 are fixed: the eleven programs of finding 1 are refused as before the PR; `innocent-import/`
  stands at `import { reset } from "./a"`; `own-put-b/` and `own-put-zb/` both stand at the module's own put.
  The other 13 module programs stand where they stood. `p.nosuch`, `p.a + q.b.c` and `(p * 2).nosuch` in a
  function that nothing calls still run, as on today's compiler.
- The repo's 14,406 programs against the first head: 14 differ. Three that were wrong are right
  (`math_infinity-nan-at-f32`, `numerics_literal-binding-intrinsic-operand`,
  `traps_radix-min-over-minus-one-under-float-cast`: CORE-2's fixes, through the merge). Two that ran are
  refused as their names ask (`constraints_error-strict-body-member-not-in-bound`, `distilled_error-a000027`).
  Eight are refused in other words. One that ran right is lost to a refusal by name:
  `intrinsics_intrinsics-import-from-std-math` ("not built yet: a name kept for the compiler").
- New parts, 22 programs: a bound grants its fields and nothing else, in called and uncalled functions, through
  a list, a second type parameter and a write; an element of a list that nothing is put in is refused for a
  field, a method and in a loop, and a list that a later call fills runs; a default that reads a later
  `const` runs as on today's compiler. Nothing wrong.

Notes, none blocks:
- `own-put-same-type/`: the module puts a wider record itself and an import puts one of the same type; the
  error is at the write, and says "that an import puts", since a type is held once, at its first place.
- In a function with a bound that nothing calls, only what the bound doesn't grant is reported:
  `function deep<T: P>(x: T): i32 { return x.v.w + x.v.zz }` runs (`b11.vl`, `b12.vl`, `b5.vl`). Before this
  head such a function wasn't walked at all.
- Older than this PR: `function f(p) { return p.length.nosuch }` runs (`g36.vl`; today's compiler refuses
  it), since the guess that has no `length` never reaches the second member.
- Older than this PR: a named record type is taken as a bound (`type Named = { name: string }`,
  `<T: Named>`); today's compiler says "`Named` is not a bound" (`b20.vl`). The inline form runs on both.

## Third head, 3bca1607 (CORE-2 and master merged, error sites written as questions)

- All 128 hand programs of both rounds give the same output, error text and error position as at 0e08d106. The repo run was not repeated. The OK stands.
