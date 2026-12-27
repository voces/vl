# Second review of #13982 (CORE-3 part A), 2026-12-24, head ca80aef7
Verdict: UNSOUND from one cause with a small fix. No wrong output in about 190 programs by hand and 2,960 random ones; with finding 1 patched, 2,100 random programs over all small types gave no invalid module.

1. **Invalid module (blocks)**: an `i8[]`, `i16[]` or `u16[]` as a parameter, a result, or a field read through a slot with several layouts.
   `function f(l: i8[]): i32 { return l[0] }  const a: i8[] = [1]  print(f(a))`; `function mk(): i16[] { return [5] }  print(mk()[0])`; `tests/cases/loops/for-in-sub-word-list-positions.vl`.
   `unit.vl:mintedList` picks the heap type by `rpPacked`; `unit.vl:putType` decides again and always writes `u8[]`. Let `mintedList` record the runtime type's name for its rep and `putType` read it. `putType`'s last `else` writes STRUCT for anything it doesn't know: it should fail by name. `wrong()` in containers.test.vl checks only `bytes.length > 8`: it should validate the module, and the small-integer test should use all four types.
2. **Internal error on ordinary programs with a list that stays empty** (blocks): `const xs = []  const ys = [1]  print(xs.length + ys.length)`; `const r = { l: [], n: 1 }` beside `[5]`; `const g = [[]]` beside `[1]`; `loops/for-in-list-literal-of-empty-lists.vl`. `storage.vl:nodeOf` gives an unfilled list `i32` elements, so `nothing[]` and `i32[]` are two storages with one content; `repSet` answers false for the second and its four callers in unit.vl ignore that. Use the rep that exists.
3. **Right programs refused with a false type error**
   a. `===` between two views of one type: `type K = { x: i32 }  const a = { x: 1, y: 2 }  const b = { x: 1, z: 2 }  const k: K = a  const l: K[] = [a, b]  print(k === l[0])` is true; the core says "cannot compare K with K" (`mayMeet`, exprs.vl).
   b. `const xs = []  const b: u8[] = [1, 2]  const c = xs + b`: `bothLists` compares small types before the open element has a say (T6.1).
   c. `xs.push({ a: 1, l: [] })  xs[0].l.push(0.5)  xs.push({ a: 2, l: [1] })`: "0.5 is a float, so i32 cannot hold it".
   d. push `{ x, y }`, pass `xs` to a `K[]` parameter, push `{ x: 4, y: 5 }`: "y isn't declared". The page gives the order of ranks but not this loss.
4. Internal errors, perhaps older: `types/typeof-use-chosen-let-width.vl`, `types/typeof-hole-function-locals.vl` ("rule 2 ... an assignment needs a coercion").
5. Per case, with no compiler error for a kind that is forgotten: `made.vl` `eitherType`, `settled`, `ofKind`, `keepsAll` (a map would leave numerals open, or answer true); `opens.vl:tell`. Make them exhaustive matches like `withOpens`.

For changes-at-the-switch.md: the core shares a record where today's compiler copies it (T4.5 sides with the core): `const xs = []  const p = { a: 1 }  const q = { a: 2, b: 3 }  xs.push(p)  xs.push(q)  xs[1].a = 4  print(q.a)`: today 2, core 4.
Today's compiler accepts this and traps; the core refuses it: `function f(): i32 { let l = [1]  const e: i32[] = []  l.push(((l = e).length))  return l.pop() }  print(f())`.
Next faults expected: `K | null` parameters and `u16[] | null` results in `putType`; `[[]]` beside `[[1]]`; `===` with a view on both sides in fields and lists.
