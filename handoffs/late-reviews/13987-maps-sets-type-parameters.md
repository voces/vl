# PR 13987 (new core: type parameters, maps, sets), second review

Heads read: 041ba4cd, then 19292042 (20:09Z). This file is updated as the checks on the second head finish.

## Finding 1 (blocks): internal error for an open map that a function returns

Still there at 19292042. Today's compiler prints `true`; master's core refuses it by name (`undeclared identifier 'Map'`).

```
function mk() { return Map() }
print(mk()["k"] == null)
```

```
[ERROR]: entry#: rule 6 at node 0: the result rep is not the callee's
```

The same with `const m = mk()` first, with `.get("j")`, and inside another function (`entry#rd(`). It runs once the map has a type: `function mk(): Map<string, i32>` and `const m: Map<string, i32> = Map(); return m` both print `true`. `Set()` and `[]` returned the same way run. Repo case that shows it: tests/cases/distilled/fresh_map_call_read_in_place.vl.

## Not from this PR

- tests/cases/inference/error-result-holds-its-own-calls-result.vl makes the compiler trap with `VL_CORE=new`; master's core traps the same way. Smallest form:
  ```
  function f(a: i32) {
    if a < 1 { return [] }
    return [f(a - 1)]
  }
  ```
- A record built part by part (`let p: K; p.a = []`) is refused with "`p` is used before it is assigned" (11 of 700 programs of tools/core-tests, seed 777).

## Checks on 041ba4cd

- All 14,406 single-file programs of tests/cases on master's core and on this one: no program that ran on master's core answers differently or stops running. The only internal error that is new is finding 1.
- 900 random programs on maps, sets, record layouts and type parameters (tools/late-reviews/core-maps.vl), expected output from today's compiler: 714 agree, 61 more run where today's compiler refuses and agree with it once the refused line is taken out, the rest are refused by name. None wrong; 139 of them also agree with `-O`.
- 56 programs written by hand against the brief: no wrong output.
- Compile time on five large shapes: at or under today's.

## Finding 2 (blocks, new at 19292042): internal error when a function's empty list goes into a slot of `f64[]` or `string[]`

041ba4cd ran all three; today's compiler prints 1.

```
function fq() { return [] }
const m: Map<string, f64[]> = Map()
m["a"] = fq()
print(m.length)
```

```
[ERROR]: entry#: node 3 has a value of another rep than its map's
```

The same with `m.set("a", fq())` and with `Map<string, string[]>`. With a list of lists the message is another one:

```
function fq() { return [] }
const m: f64[][] = []
m.push(fq())
print(m.length)
```

```
[ERROR]: entry#: rule 2 at node 3: a push of a non-element
```

`Map<string, i32[]>` runs, and so does `m["a"] = []` written in place. Repo cases: tests/cases/maps/empty-hole-pinned-by-map-value.vl, tests/cases/arrays/maker-empty-return-each-call-its-slot.vl.

## Finding 3 (new at 19292042): a large number into a map held by a list is refused

041ba4cd and today's compiler print 9000000000.

```
const bigs = [Map()]
bigs[0]["a"] = 9000000000
print(bigs[0]["a"] ?? 0)
```

```
[ERROR]: constant 9000000000 overflows i32
```

The same with `.set("a", 9000000000)`. A map alone (`const b = Map()`) and a list in a list (`[[]]` then `xs[0].push(9000000000)`) still run. Repo case: tests/cases/maps/infer-in-list-element.vl.

What sets finding 3 off is a later plain number beside the value, here the `0` of `?? 0`: with `print(bigs[0].length)` or `?? z` (`z: i64`) the program runs. The smallest forms, all run by 041ba4cd and by today's compiler:

```
const g = [Map()]
g[0]["a"] = 9000000000
g[0]["b"] = 1
print(g[0].length)        // constant 9000000000 overflows i32
```

```
const g = [Map()]
g[0]["a"] = 2.5
print(g[0]["a"] ?? 0)     // constant 2.5 is a float, so i32 cannot hold it
```

So inside a map that a list holds, a small number written later now sets the type and the wider one written first is refused. A map alone, a map in a record field and a list in a list (`[[]]`, push 9000000000, push 1) keep the wider type. The other direction changed too: `const xs = [[]]`, `xs[0].push(1)`, `xs[0].push(2.5)` ran at 041ba4cd and is refused now ("constant 2.5 is a float, so i32 cannot hold it"), while the flat `const b = []`, `b.push(1)`, `b.push(2.5)` still runs and gives `f64[]`.

## Asked by the author: can a later use raise a type an earlier use fixed, can the rounds fail to end

- 45 programs written for this (reads into `i32` places, calls, maps keys, loops, lists that feed each other, between the two writes): every one that runs gives the right numbers for the final type, a use that needs `i32` before the float arrives is refused ("expected i32, got f64"), and none ran long. `typeof` of a list typed by later writes gives the final type (8 programs, all consistent).
- For the integrator, not from this PR (master's core does the same): `const b = []`, `b.push(1)`, `b.push(2.5)` runs on the core as `f64[]`, and `b.push(7)`, `print(b[0] / 2)`, `b.push(2.5)` prints 3.5. Today's compiler refuses both pushes ("expected i32, got 2.5"). If that isn't on the list of planned differences, it should be.

## Checks on 19292042

- tests/cases (14,406 programs) on both heads: 3 programs that ran now fail (findings 2 and 3), 6 that were refused now run and print what today's compiler prints (five on `typeof`, one on a nested list parameter). Finding 1 is unchanged.
- The 900 random programs: output the same as at 041ba4cd, program by program.
- CI at this head: `checks (ratchets)` fails on lint, `compiler/ir_inline.vl:179 [kind-ladder-incomplete] setAmong tests 2 of 19 IrNode kinds`. The other jobs had passed or were running when I looked.

## Verdict

Not yet. Findings 1 and 2 are internal errors on programs today's compiler runs; finding 3 refuses valid programs that the earlier head ran. No wrong output anywhere.

## Third head, c7948e34 (21:05Z): OK to merge

Findings 1, 2 and 3 are fixed: each program above runs and prints what today's compiler prints, with its variants (`.get`, inside another function, `string[]`, `f64[][]` with push, `.set`, `[[]]` with 1 then 2.5).

- tests/cases (14,406 programs) against the second head: 6 that were refused now run and are right, 4 are refused in other words (two false "expected X, got Y" became "not built yet"), nothing else changed. Against the first head: 3 more run, none lost, none wrong.
- The 900 random programs: output the same as at the first head, program by program.
- Five new programs on what the fixes touch (one maker function whose maps and lists take different types at each caller, in lists, records and through a filling function): all right.
- The older compiler trap (a function whose result holds its own result in a list, with an early `return []`) is unchanged and not this PR's.
