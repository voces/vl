# Study's review of chapter 4's five rules (C135)

Read on 2026-12-24 against `chapter-4-build.md` part 10 and `f5r.wasm`. Programs and the diff are in `tools/c135/review/`.

**Verdict: the five rules stand.** The build to take is r1.py to r6.py with r8.py, **without r7.py** (built as
`tools/c135/review/no-r7.wasm`). r7.py followed advice of mine that was wrong; see "Second look". CORE-4's brief can leave draft once it
states the rules in the last section.

## What held
- **Rule 4, a second name for the object.** 59 programs hand the object, or one inside it, on in 34 ways: casts, `match`,
  destructuring, defaults, list spread, loops, methods, callbacks, optional access. None let a stale fact through.
- **Rule 5.** Nothing found by its own programs (320 of 320 right). I did not write new ones.
- **r5.py's remembered answers in the last round.** Safe by reading: the last round walks everything and ends only if
  nothing changed, so an early answer is still true at its end. What it asks about *other* modules is not safe: see 2.

## Faults
| | Rule | What happens | Fix |
|---|---|---|---|
| 1 | 4 | Two spellings of one key are taken as two keys: `m[10]` and `m[1_0]`, `m[1e2]` and `m[10e1]`, `"a"` and `"\u{61}"`. The fact stays and the program traps. Today's compiler refuses the number forms and has the same fault with the text ones. | Compare only plain digits and text without escapes. The core should compare the key's value. |
| 2 | 1 | Another importer changes the answer. `low.vl` exports `id(x)`. If `b.vl` calls `id` with an `F` and is imported before `a.vl`, then `a.vl` is refused; imported after it, or alone, it runs (`importers/m1` to `m4`). Older than these rules: C120 does it too. | What a module shows counts only the instances it had when it was finished. |
| 3a | 3 | A container of known functions put into a container that came as a parameter: `function fill(xs: F[][]) { xs.push(fs) }`, then reading or writing through the caller's list, traps. One module is enough (`param/`). For a written parameter type this is older; for a parameter without a type, these rules brought it in. | Written type: refuse at the `push`, because the caller's list may take any function. No type: tell the caller's container what was put in. |
| 3b | 3 | The three importers differ when the container leaves through a function type: a result `() => F[]`, a callback `(xs: F[]) => void`, or a lower module's list of such functions. A record typed `{ f: F }` does it too. The module is accepted, and an importer that writes what the type allows is refused (`importers/clo`, `cbt`, `gen`, `lowclo`, `lowcb`, `rec`). No wrong answer, but the error is in the wrong module. | Open. `seenOut` looks into containers only. It should look through function types too, and at arguments given to a function known only by its type. |
| 4 | 3 | The shared lambda. `usesNothing` asks only whether the nearest function has type parameters. Inside `f<T>`, in a plain function, `(a) => a is T` is shared by `f(1)` and `f("a")`: it prints 2, 2 and should print 2, 1. With `T[]` a valid program is refused (`lambda/`). | Ask every function around it. |
| 5 | 2 | Withdrawn. I said a container that starts empty should not take `F` from a name. T6.1 says it does. What is left: `o = [[]]` given `hlf` and then an `F` is refused (`empty/e_nest-F.vl`). | None yet; a small loss. |

## With the four fixes
1, 2, 3a and 4 all answer correctly or are refused. Results are identical with and without the fixes on `fresh`, `handed`, `whole`,
`mixed`, `above` and `held` (4,071 programs), and on 1,287 programs of the repository, every sixth from nine folders.
In that repository sample, 3 programs trap and 1 crashes, with or without the fixes and on C120's trial, and 3 more didn't run because I
hadn't copied their helper files. In `held`, 752 programs are refused both ways, 640 of them because the trial's parser lacks a form they use.

## Rule 4's cost
335 to 580 lines against 150 planned. I'd keep it: today's compiler accepts these programs, and a running program must not start
needing a new test. In the core the scan can be cheaper than in the trial, which searches the whole body again for each name. One
pass when names are resolved can note, for each `const`, whether it is only read and written through its fields. I'd plan 350 lines.

## For CORE-4's brief
1. Keys are compared by value, never by spelling.
2. What a module shows is fixed when it is finished, and saved in its record. An importer's calls never add to it.
3. A container of known functions never goes into one whose maker isn't known there, unless the maker is told.
4. "Others could write" looks through function types, results and arguments alike.
5. A lambda is shared only if no function around it has type parameters.
6. A list or map that starts empty takes its type from its uses, wherever they are, and a typed place it goes to is one (T6.1). So
   `const c = []; c.push(hlf); const d: F[] = c` makes `c` an `F[]`, in any order. `[hlf]` stays a list of known functions.

Required tests: `keys/`, `importers/`, `param/`, `lambda/`, `names/`, and `empty/`. In `empty/`, a container that a name of type `F[]` was given prints 3.5; its `.want` files
say 3 in places and are wrong there.

## Second look: f8a (r7.py and r8.py)
- **r8.py holds.** A container that leaves through a function type is refused in its own module, for all three importers. 20 ordinary
  programs with handlers, factories, visitors and state records all run. `gen` stays open, as the page says.
- **r7.py should go.** T6.1 gives an empty list the type of "a typed place it goes to", "wherever in the program" that is, and Robert's
  ruling on empty lists says the same. Numbers already work so in the trial: `const c = []; c.push(7); const d: f64[] = c` prints 3.5
  for `c[0] / 2`. r7.py gives functions the opposite rule.

| 126 programs in `names/` that give such a list a name, of which today's compiler runs 83 | With r7.py | Without |
|---|---|---|
| Same output as today | 26 | 80 |
| Another number | 44 | 3 |
| Refused | 13 | 0 |

The 3 are lists filled first and then handed to a `readonly F[]`, a union or a generic function. Without r7.py they print 3.5, and today 3.

The price is in `held.vl`: 4 programs print another number than its `.want`, and 112 more are refused. All 116 fill a `Map()` and then
hand it to a place typed with `F`, and today's compiler refuses all of them. `order.vl` answers alike in every order both ways, and the
other grids score the same. In 1,287 repository programs one changes its answer:
`closures/error-bound-map-of-open-fns-into-wider-parameter`. The test expects a refusal, r7.py refuses it, and without r7.py it runs and
prints 5, as T6.1 allows. I ran a sample, so run the full repository set on this build.
