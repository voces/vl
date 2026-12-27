# #14135 at e74ac2b6 (a test kept past a call through an export's slot) — NOT YET

Second review, Fable 5.2, 2026-12-26. Scenarios: tools/late-reviews/14135/ (folders of `name.vl.N`; run with seq35.sh, which is seq.sh with this head's std).

## Blocking: a function from another slot of the exporter is not counted as a guest

c4, all four steps. The program is accepted, prints `a`, `3`, `a#` and stops with "wasm trap: null reference" in `serve`. a782f0ca refuses it ("`cur` may be `null` again here"), today's compiler refuses it, batch 26 refuses it by name.

```vl
// file: lib.vl
export let cur: string | null = "abc"
export const pages = [(q: string) => q]
export const others = [(q: string) => { cur = null; return q + "#" }]
export function serve(q: string): i32 {
  if cur != null {
    print(pages[pages.length - 1](q))
    return cur.length
  }
  return -1
}
// file: main.vl
import { others, pages, serve } from "./lib"
print(serve("a"))
pages.push(others[0])
print(serve("a"))
```

The same with `pages[0] = o[o.length - 1]` through an alias of `others` (step 2), `for f in others { pages.push(f) }` (step 3) and `pages.push(...others)` (step 4).

Where: `values.vl:logGuests` returns at once when the value's own type is a lent slot (`isLent(w, own)`). That is right for a function a module above put into that slot, which was logged when it went in. It is wrong for the functions the exporter itself put into the other slot: those were never logged as guests, and they are not in the set of `pages`, so the call through `pages` writes neither their names nor finds them in `brokenLends`. A value that leaves one lent slot for another has to log the known functions of the slot it leaves that the slot it enters does not hold.

## What held

- c1 (13 steps, kept builds, three modules): the importer goes between a function that writes nothing and one that calls the exporter's `reset`, directly, through a variable of functions written later, through a helper with a written function type, a generic helper, a spread of its own list, an alias and an `if` value, a loop over its own list, and a middle module edited alone. Each harmless step runs with the right answer and each harmful one is refused; every step equals a fresh build.
- c2 (10 steps): the fact used in a `while` loop, as a function's result, as a type test of a field through an alias, on a list element, in an `&&` chain and after a join; the guest writes the field directly, through an alias, through a helper taking the record, pops the list, or comes out of a map. All harmful steps refused, the first and last run `10 abc 1 2 true 3`.
- c5: the guest arrives through an exported function with an untyped parameter, a whole list written to the field, a field of a record in a list, an `if` value from a function, `insert` and index. All refused where it writes.

## Not blocking

- c3: after an edit of the middle module alone, a kept build words a type error "got (((string) => string) | function)[]" where a fresh build says "got (((string) => string) | (string) => string)[]". Same error, same place.
- When #14139 (in batch 27) meets this PR in `nulls.vl:bumpCall`: that PR skips the body when the same function was called before with as many names. The `names.includes(LENT)` step that notes the facts standing at the call has to run at every call all the same.

## 25c9a67e, read until the integrator stopped it (architecture review found other faults)

On a build of 25c9a67e alone: c4's four steps are refused by name. c6 (new, 9 steps: a third module's lists, a function two lists and a record deep, a writer the third module pushes into its own list, a move through a local list and a record): the harmful steps 3, 5, 7, 8 are refused and 1, 2, 4, 6 run right. c1, c2, c5 as before; all 50 steps equal a fresh build. Still there: c3's wording ("function" in a kept build), and c5 step 7, whose message reads "expected (((string) => i32) | (string) => i32)[], got (((string) => i32) | (string) => i32)[]", the same text twice.

## e8c1e43f (third look, Fable 5.2, 2026-12-26 12:45Z): OK to merge

Build of the head (master with #14147, #14148, #14150 merged in). No wrong answer and no accepted mistake found. Programs: tools/late-reviews/14135/third/ and c7.

- The first fault: c4's four steps are refused by name. c1, c2, c5, c6 (39 steps) and the new c7 (8 steps) give the same as a fresh build at every step, check, run, bytes and `-O` bytes.
- Start order through a written function type (`effects.vl:runBy`, `stands.vl:callThrough`): 30 programs where a function that changes a list and reads a later constant is called through a record field, a nested record, a list, a map, a parameter, a variable written by a setter, a generic `id`, a union of two records, a result of a function, a function that returns a function, `F | i32` after `is`, a recursive helper, a list filled by `add`, an index worked out at run time, `reduce`, `filter`, `sort` and `map` of std with a stored callback, a rest parameter, a method on the record, and three shapes over two and three modules (third/s*, u*, m1 to m3). Master's core runs nine of them and prints the constant before its initializer ran; the head refuses every one, with today's words. The 17 programs where the declaration can move or the call comes after it (o*, q20, q21) still run with today's answers.
- Lone records beside `LENT` (c7): a lone record and a module record tested together, then a call of the last page. With a harmless page it runs (`a! 5`); with a page that resets the module record it is refused; a lone record that also sits in a module list which `reset` walks is refused; a module-level record written by `reset` is refused.
- Repo, 14,406 flat programs against master's core (the build of #14152's first head): one refusal reworded, nothing else. `_aux` programs and folders: modules/import-writing-a-function-of-the-type-a-list-holds, import-writing-a-function-into-one-of-several-lists, one-identity-helper-over-two-lists-of-an-export and known/D20701 now run with their `@log` or `@want`; the three err-import-writes cases are refused with their `@error` words.

Notes, none blocks:
- c3 step 2 is still worded differently from the cache than fresh: `(((string) => string) | function)[]` against `(((string) => string) | (string) => string)[]` in the same refusal. A check that compares messages of kept builds will see it.
- c5 step 7 and c5 step 4 name the same type twice ("expected X, got X", `(((string) => i32) | (string) => i32)[]`).
- c7 step 4: where only the lone record is read after a call of a page that another module wrote, the refusal is "not built yet: what a test showed of a part, past a call of a function that another module put here". No function can reach that record, so it could run; a named refusal is within the rule.
- `function ap<T>(f: () => T): T` called with a `() => void` is a type error on the head and on master ("expected () => nothing, got () => void"); today's compiler goes on to the start-order refusal. The program is wrong either way.
