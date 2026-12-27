# CORE-4b part 4: functions written later into a list, a map or a field (2b37e26954, in batch 10)

**Verdict (14:05Z, 12-25): no wrong answer, no trap, and a kept build equals a fresh one. One question for the integrator before it counts as OK: it makes the core run programs that today's compiler refuses with a type error.** Read by the second reviewer on Fable 5.2, on batch 10 at f43b66dc.

Programs: tools/late-reviews/14055/part4/ (f1 to f99, mods/m1 to m5, mods/k1 to k4).

## What was run
- **99 hand programs** on the new core, today's compiler and master's core: functions pushed, set by index, set in a field, in a map, in records inside lists and lists inside lists; through a second name, an untyped parameter, a field, a loop, a lambda, `map`, `filter`, `slice`, `concat`, spread; two lists that meet in an `if` or a `let`; functions beside `null` and numbers.
  Result: every program that runs prints what the function sets say it must. Where a set could have missed a function (a write through another name, a parameter, a field, a callee) the call's type always held it: none of f64 to f83 read a `null` result as a number.
- **Modules:** m1 to m5. An importer's write into an exporter's list is refused by name; an exporter's own function that pushes is seen by the importer's call (m4).
- **Kept builds:** k1 to k4, 17 steps through the cache folder: the exporter, or a third module, begins and stops writing a function with another result into the list or the field. Cached equals fresh at every step; the importer's `v + 1` is refused in the steps where a `null` result can come.

## For the integrator's ruling: programs that today's compiler refuses now run
A list or field that began with `num: (i32) => i32` takes a function of another result or parameter type; today's compiler says `push: expected (i32) => i32, got …` (or the same for the field). The core refuses only a call that a member can't take.

```vl
function num(a: i32): i32 { return a + 1 }
function nul(a: i32): i32 | null { return if a > 100 { a } else { null } }
const xs = [num]
const ys = xs
ys.push(nul)          // today's: push: expected (i32) => i32, got (i32) => i32 | null
const v = xs[1](5)    // the core: v is i32 | null, prints null
```

24 of my programs are of this kind: f43 to f47, f49, f50, f57, f60, f61 (nothing calls: a `(string) => i32`, an `() => i32`, an `(i32) => string` is simply taken), f65 to f72, f74 to f78, f80, f81, f83, f86 (called; the answers are right for the sets). The commit moves three repo cases that must be refused to "accepted" in known.txt with the reason "a call reads each function at its own arguments (T9.14)".

T9.14's own examples do this with functions that have no written types (`ys[0] = half`), so the author's reading may well be the spec's. Against it: every one of these has a written signature, today's compiler refuses them as a plain type error, and a list or record literal has one type (the single-values rule). If the reading stands, the three repo cases and their `@error-at` lines need to change with the switch; if not, the write has to be refused where the function's written type isn't the list's.

## Notes (on master too, not from this commit)
- Valid programs refused with a type error where a name is due: a list literal of functions beside `null` or numbers, then a write of a function (f22, f88, f89, f91, f94: `push: expected function | null, got function`).
- A call through a list that holds an `i32` and an `f64` function is refused by name ("a call that gives numbers of several types"), T9.14's first example among them (f62, f63).
