# Making the new core the default

The repository holds two cores: today's (`compiler/check_*.vl`, `compiler/emit_*.vl`) and the new one (`compiler/core/`,
[core/README.md](../architecture/core/README.md)). `VL_CORE=old` or `new` names one for a command. Without it,
`compiler/core_build.vl:isNew` decides, and it says the new one. This page lists what that change needs and what is
left for after it.
Its numbers are measured on 2026-12-28.

## The bar

The change is made when all of these hold:

1. No wrong answer and no crash is known in ordinary code. What the table below names is repaired in any case. A rarer
   wrong answer that turns up later is repaired after the change and doesn't hold it up.
2. Every valid program that is still refused is listed here and judged rare. What ordinary code meets is repaired first,
   whether a case covers it or not.
3. Real projects run correctly on a release with the last repairs: a game of 25,000 lines and a planet simulator.

The share of cases that are right is no measure: about 285 of the 360 that should run and aren't right differ on purpose,
because the spec sides with the new core.

**To repair before the change.** Nothing is left. The list is closed: only a wrong answer in ordinary code adds to it.

**For after the change.** All are rare. The two with a `u8[]` need one rule for lists of small integers beside lists that
began empty.

| What | Example | What to write |
|---|---|---|
| the first to repair: a wrong number in a result of several record types, each with a type parameter, where only an empty `[]` stands for one. It takes a whole number written into an `f64` of the record, and then a division | `function succeed<T, E>(value: T, errs: E[]): Ok<T> \| Err<E>` with `return { ok: true, value, ms: 1 }`, for `type Ok<T> = { ok: true, value: T, ms: f64 }` and an `Err<E>` like it: `succeed("a", []).ms / 2` is 0, not 0.5; today's core refuses it | `ms: 1.0`, or a list with a type |
| a list written beside a `u8[]` isn't one (T3.6): `f() ?? [1]` is an `i32[] \| u8[]`, which a `u8[]` refuses | `const x = f() ?? [1]`, `const y: u8[] = x` for `f(): u8[] \| null` | `const one: u8[] = [1]`, `const x = f() ?? one` |
| a wrong number in a list that began empty and met a `u8[]`, where what is written to it is worked out from its own elements | `const e = []`, `const x = if c { e } else { u() }` for `u(): u8[]`, `e.push(200)`, `e.push(e[0] + e[0])`: `e[1]` is 144, not 400 | `const e: i32[] = []` |
| a literal in a call inside a call, or by its name, is refused where the place needs another number type | `const n: f32[][] = filled(2, filled(3, 0.1))`, and `const n: f32[] = filled(2, HALF)` for a `const HALF = 0.5` | `const row: f32[] = filled(3, 0.1)`, `const HALF: f32 = 0.5` |
| a test of an empty list in a record that is null in another branch: its arm takes the type of what it joins, and the test is then false, with a warning | `const b = if c { { v: [] } } else { null }`, `if b is { v: i32[] } { b.v } else { y }` for `y: string[]` gives `y` | `const e: i32[] = []`, `{ v: e }` |
| a call that leaves a type parameter open is accepted where nothing expects its result at another type, though the body returns what another member of the union took (T9.6) | `G(5)` for `function G<A>(v: A \| i32): A { return v }` gives the 5 | `function G(v: i32): i32` |

Every other refusal below is judged rare, for the reason that its list gives.

Rarer faults, to repair after the change:

- Two lists of one storage are equal where their places read them as lists of two number types in a union, such as
  `{ readonly l: readonly i32[] | string }` and `{ readonly l: readonly i64[] | string }` over two `{ l: i32[] }`.
  [E3.1a](../spec/expressions.md#e3-1a) makes them unequal, as they are if each has its own storage. So with two maps of one
  storage, seen as `readonly Map<string, { readonly x: i32 | string }>` and the same with `i64`.
- The compiler stops with a fault of its own at a set or map whose key holds a `v128` that the key's type doesn't name.

What an assignment showed of a module's `let` stays refused in a function below it
([N5.3](../spec/narrowing.md#n5-3)): `let s: string | null = null`, `s = "ab"`, `function n() { return s.length }`. A
variable that is assigned anywhere may be null again when the function runs, and the message names the test to write.
Taking it as not null there would refuse a common walk of a linked list, `let cur = head`, then `cur = cur.next`.
`soundness/capture-assignment-narrowing-kept.vl` gets a new expected result with the change.

## What holds

- The new core builds the compiler with both cores, and that compiler builds itself to the same bytes
  (`vl run scripts/new-core-fixpoint.vl`). A build of both needs
  `VL_COMPILE_GC_BUDGET=3584M`. `compiler/entry_tooling.vl` holds both, `compiler/entry.vl` today's alone.
- With both cores in `entry.vl` and `isNew = true` the compiler builds itself to the same bytes in CI, also after `wasm-opt`.
- `VL_CORE=old vl run scripts/both-cores.vl -- --check` compares both on every case, benchmark and documented example.
  It fails when a program that is in `scripts/both-cores/right.txt` stops being right, on a wrong answer, and on a
  mistake that only the new core accepts. `scripts/both-cores/known.txt` lists the differences known so far.

## What is left in programs

| Answer of the new core | Programs | What to do |
|---|---|---|
| right | 13,373 | |
| another error than expected, or other words | 609 and 500 | new expected results with the switch; read them for a worse message |
| refused or not built | 248 and 29 | known.txt has the rule for 205 right refusals; most of the others are valid programs, listed below by cause |
| accepted, where today's refuses | 191 | known.txt has the reason of each; the one "to repair" is open |
| wrong | 83 | all in known.txt; the spec sides with the new core in each |
| a crash | 1 | no fault to repair first: an example that calls `exit` in the process that runs them all |

`--out FILE` writes a row for each program with its answer and the message.

**Not built**, by what each needs (`tests/cases/`, or the file named). Rare: most take a union of lists that are stored
differently, a `typeof` of itself or a test between types of functions:

- `typeof` of the value being defined, whose type is the question itself: `known/D18684`, `known/D20805`
- storage that two views of one list, set or map would have to share: whole numbers read as decimals beside a list stored
  as it is (`known/D20692`, `known/D20693`, `unions/if-of-two-number-lists-into-a-union-of-literals-and-floats.vl`), a test
  that has to tell a list from a `readonly` one (`known/D20830`,
  `lists/record-list-into-a-union-holding-its-own-type-beside-a-view.vl`,
  `unions/number-list-boxed-as-the-wider-list-beside-a-literal-list.vl`), a write into several types of list
  (`unions/nested-one-list-member-union-positions.vl`), a set or map read at another element type
  (`sets/union-elements-take-the-list-s-members.vl`, `sets/readonly-view-member-beside-one-that-cannot-view.vl`,
  `narrowing/set-map-test-unwritten-then-arm-reads-it-empty.vl`), and `==` of parts stored apart
  (`lists/error-list-eq-elements-stored-apart.vl`)
- a function's type as a value of the program: a choice by a type that nothing has given yet
  (`generics/shape-fn-value-callback.vl`, `generics/shape-passers-bound.vl`), a test between two function types
  (`unions/lists-of-records-that-hold-lists-of-function-records.vl`), and a function written through its type (`known/D17013`)
- one of several functions in a variable (`closures/hole-fn-generic-pushed-list-spread.vl`,
  `generics/generic-fn-value-fits-other-typaram-binding.vl`, `generics/type-parameter-slot-reached-*`)
- single ones: a test that only a `new` type inside the value decides (`known/D18926`), a type member with its own
  `toString` in a string (`known/D19786`), a record that keeps its literal's type in a map
  (`maps/map-binding-keeps-own-type-when-read-so.vl`), an assignment used as a value that gives a function
  (`closures/nested-generic-written-into-capture-cell-at-two-instances.vl`), a list in a record that nothing was put
  in, handed to a type parameter (`known/D18432`), and an untyped map in an exported generic function that returns
  `m.get(k) ?? []` (no case)
- a result written wider than its value, from a call that leaves a type parameter open, has its written type, as with the
  type given: `function mk<T>(): T[] | null { return [] }`, then `mk().push("a")`, needs a test for null (no case)
- a result written as two records with a tag, `Ok<T> | Err<E>`, whose function returns each of them, from a call that leaves
  `E` open, at a place with a type: `const r: Ok<string> | Err<i32> = succeed("a", [])` is refused, as by today's core (no
  case). Without a type it runs. In such a result, a function (`f: () => 1` for a `() => f64`) and a record put later into a
  result that is itself an empty list keep whole numbers, so `/ 2` gives 0, and so does an `n` that one record writes as `f64` and the other as `i32`, or
  that a function gives which builds a tree by calls of itself (no case). Two such functions that call each other and give `4.0` in one place and `3` in
  another may be refused, and so is `==` between such a function's result and another's, or a variable that takes both (no case). So are `const l = [null, 3]`,
  returned as `{ a: l }` beside the result of a function that gives `{ a: [1, 2].map((x) => x) }`, and `a == [3.0]` where `a` stays an
  `f64[] | (f64 | null)[]` (no case). The check
  doesn't end where such a function holds its own result in a variable of the written type, `const rest: M<E> | null = if k > 0 { t(k - 1, e) } else { null }` (no case). Write `1.0`, or the type arguments
- numbers of two types through a function without types and a function in a record: `use(r, 1)`, then `use(r, 2.5)`, for
  `function use(r, x) { return r.f(x) }` and `r = { f: id() }`; `e(1)`, then `e(2.5)`, where `T` is only told through a
  `T | null` that the function keeps; lists of two number types through one open function,
  `f([1])`, then `f([2.5])`, as for `l.push([1])`, then `l.push([2.5])`; today's core runs only the second (no case). Write
  `id<f64>()`
- a `const` of the module that holds a function which captured one with an open type parameter, called in another function:
  `const w = wrap(id())` for `function wrap(f) { return (x) => f(x) }`, and `function use() { return w(2) }`, which
  today's core runs (no case). Write `wrap(id<i32>())`
- a `const` of the module that holds what a maker gives where nothing ever says the type parameter:
  `const c = cell(null)` and then only `c.get()`, for `cell<T>(v: T | null)` with a getter and a setter of one variable,
  which today's core runs (no case). A `c.set("a")` anywhere says it. Write `cell<string>(null)`
- a function that calls itself with a function wrapped once more, `nest(wrap(f), n - 1)`, which today's core runs (T9.8 in
  known.txt)
- a generic function that calls itself with a new record of two functions that both use the record it took,
  `lift(n - 1, { f: (x) => c.f(x), g: (x) => c.g(x) })`, which today's core runs (no case). Write
  `const { f, g } = c`, and then the new record of `f` and `g` with its type
- two functions for one type parameter, one after the other through a function that gives a function: `mk()(() => 4)(() => 5)`
  for `function mk<T>(): (x: T) => (y: T) => f64`, which today's core runs (no case)
- one part of a new result, `mk().r` for `function mk<T>(): { r: T[] | i32[], l: T[] }`, at a `string[] | i32[]`: nothing
  says `T` (no case)
- a second function put in a list of a record that a function made, after a call that gives one of two such records:
  `const v = mk()`, `v.p.push(() => 7)`, then `both(v, null).p.push(() => 8)` for `u ?? v` (no case)
- no program to win: `arrays/error-u8-storage-only.vl` expects an error, and
  `run/memory-intrinsic-declared-not-lowered.vl` calls a name of the compiler's own.

**The one "to repair"** is a mistake in a function inside another that nothing calls (N5.3).
Any other case that expects a mistake and that the new core runs is right by the rule that known.txt names.

**Valid programs refused with "expected …, got …"**, by what has to change (`tests/cases/`). Those that aren't in the
table above are rare: they take a list that a test narrowed, a new record that reaches its place through a type parameter
or a list, or a `let` that is read while it can only be null:

- a literal in a call inside the call that takes it, or by its name: `generics/destination-binds-literal-type-param.vl`
- a literal whose place is that of the result of a function it is passed on to, which gives it back:
  `function two(x): f64[] { return id(x) }` with `two([3])`, or that is passed on in a branch or in a new record (no case)
- a new record with an empty list, handed on by a function without types to a generic one, where nothing says the list's type
  and a number in the record takes another type: `h({ p: [], n: 1 })` for `function h(v) { gb(v) }` with
  `gb<T>(v: { p: T[], n: f32 })`, which today's core refuses too (no case)
- a new record of a parameter without a type, put in a list literal for one call and passed as it is to another, where its
  number takes another type there, with lists that start empty as with filled ones: `many([v])`, then `id(v)` for
  `function id<T>(v: { p: T[], n: f32 })`, with `{ p: [], n: 1 }` (no case)
- a write of the first value to a field `T | null` of a new record, where no other use says `T`: `const c = mk()`, `c.v = "a"`
  for `function mk<T>(): { v: T | null } { return { v: null } }` (no case)
- a `let` that begins as null reads as null until something is written (N4.1):
  `inference/null-let-read-takes-its-most-recent-write.vl`, `null/if-join-of-let-null-read-before-its-fill.vl`,
  `types/null-hole-fill-after-join-runs.vl`
- a list that a test narrowed, after a write that fits and in a copy of one of its rows
  (`soundness/list-element-narrowing-row-copy-runs.vl`, `soundness/list-element-narrowing-survives-harmless-writes.vl`)
- a copy of a list of functions counts what the other is given:
  `closures/generic-list-slice-copy-own-instances.vl`, `closures/generic-list-sliced-called-at-two-types.vl`
- a type parameter: one that is `never` in a function's result (`generics/optional-call-never-result-per-instance.vl`),
  one that only the result names, inside a record (`generics/return-only-type-param-bound-by-destination-runs.vl`), a test
  that no value passes (`generics/type-parameter-list-copy-into-concrete-param.vl`), and a union of maps as the argument (T9.9,
  `maps/map-twin-union-is-its-one-map.vl`)
- a new record that a place would make wider: one in a list whose length another function reads
  (`globals/start-instance-list-init-positions.vl`), one that a `let` gets later and the function returns
  (`unions/rowless-literal-at-variant-arm-in-each-position.vl`), one that a call gave and a lambda returns
  (`globals/heap-nullable-cell-q58-return.vl`), and a parameter that reaches the place inside a list or a record
  (`known/D18324`, `known/D20404`, `known/D20405`, `known/D20406`)
- a lambda without a written result that gives `string | null` beside a `string`
  (`generics/callback-return-only-type-var-keeps-order.vl`)
- a list of literals asked whether it includes one: `ks.includes(1)` for a `const ks: (1 | 2)[]` (no case)
- a number out of an `i64[]`, `f64[]`, `f32[]` or such a field that is a `(1 | 2)[]` by a test: it reads as a `1 | 2`, whose
  base is `i32` (N2.2b). `==` with a variable of the list's own number type is refused, and so are `q[0] += 1` of an
  `f32[]` and a later store of another number in a `let` that begins with one. Where it runs, `q[0] / 2` divides whole
  numbers and `q[0] + 2147483647` wraps, as for any `1 | 2` (no case)
- single ones: a spread of `x ?? []` (`known/D20401`) and an argument
  that a lambda inside needs as an `i32`
  (`inference/integer-literal-argument-takes-an-i64-destinations-width.vl`)

**Valid programs refused with another message**, by what has to change (`tests/cases/`). Those that aren't in the table
above are rare, single programs with an unusual number, type or bound:

- a list that a test narrowed, after a write that fits: `lists/record-list-into-a-union-of-a-nullable-list-and-a-readonly-view.vl`
- a write counts for elements it can't be: a `pop` of a list of another type (`soundness/callback-and-unrelated-container-keep-narrowing.vl`)
- a `const` with no written type that copies a module's variable which an assignment or a test showed not to be null, in a
  function: `const kept = s` after `s = "ab"`. In a function the same `const` works, and so does `const kept: string = s`
  (the last part of `globals/narrowed-read-initialiser.vl`)
- a write in a loop that no turn brings back to its top: `types/null-hole-loop-write-not-carried.vl`
- a constant calculation that passes 64 bits on the way: `((3000000000 * (-1)) >>> 47) << 61`
- a number: an `f32` that meets `1e40` (`known/D18742`), a decimal `const` in a hexadecimal calculation (`known/D19986`,
  T2.3b), and a choice with a number past
  `i64` after `??` (`numerics/past-i64-literal-tail-and-default-land-on-float-member.vl`), as an operand,
  or cast where it is written
  (`numerics/radix-wide-join-narrowing-cast.vl`); `as i32` of a choice with a fraction in a branch, which `as?` takes; and a
  calculation with more than 256 combinations of whole numbers that may leave the type of its place, by an estimate, or
  has a `>>>` of a negative number beside one that needs an `i64`
- a `flat` type tested for in a union with a plain record that it fits (`types/flat-brand-is-test-plain-nullable.vl`, T4.8)
- single ones: `==` of two lists whose elements share only `null` (`equality/eq-union-holders-agree.vl`), a type parameter
  that is `never` (`generics/null-only-type-param-binds-never.vl`), a built-in method for a bound (`known/D18692`, T9.2), a
  parameter named twice in a function of a dependency that nothing reaches
  (`modules/unreached-dependency-function-named-elsewhere.vl`, D4.7), two literal types of long texts compared in a getter
  (`getters/getter-step-budget-allows.vl`), and defaults left out in a call through a variable (`known/D18761`, E11.3a)

**Documented examples.** 851 are right. 54 have an error in other words: their comments change with the switch, because
the two cores share no words there. These differ in the answer:

- accepts what a rule allows, so the comment changes: `functions.md` t11-5.4 (`readonly R` of a record, T4.9) and
  `records.md` t4-9.5 (its `q` alone holds a new record, which takes its place's type by T4.5; with a type written on
  `q` the call is refused)
- accepted by both cores: `functions.md` t9-11e.1, t9-12.3; `types.md` t2-7.2
- not looked into: `modules.md` m6-2.1, refused by the import check that both cores share
- another output: the guide's `unions.md` prints `float` by T3.6, so the guide changes.

## What a trial run breaks

The switch as it would land today is on the branch `claude/project-thread-brp315-switch`: both cores in `entry.vl`,
`isNew = true`, the new expected results, the examples of the spec and the counts and baselines below. A full CI run on master
72728d71 (run 52500834421, 2026-12-29) passes 8 of 17 jobs whole, and one on 992118ea (run 52531813918) 13. What was red in
the two, all repaired in the branch unless it says otherwise:

| Red | Cause | What the branch does |
|---|---|---|
| 2 cases of `tests/cases/` | refusals that only a build gives, named below | `@emit-error`, which the new core's builds may answer too |
| the four parts of `both-cores --check` | 388 rows of known.txt are right by the new expected results, and 9 cases without an expected error are told apart by today's core | drops those rows and names the 9; the tool goes with today's core |
| `tests/vl-opt` | counts of today's code, below | new numbers, with what is worse named in the test |
| self-compile: 748 G fuel, bar 288 G | the new core costs more, and the source holds both cores | a new baseline of 700 G, with #14343 in, and its ledger line. The live set is 58% of what the heap can hold, and 78% where the build also fills the cache, whose records it takes up only to 64 MB (`core_build.vl:recordGive`) |
| seed size: 12.5 MB, was 7.7 | both cores | a new baseline; it falls to 7.3 MB with the deletion |
| 16 rows of the scaling test | growth named below | a bar of 1.25 times the reading, marked as a debt |
| 4 tests of `tests/vl` | fewer allocations in two of `shared_constants`; a hint, a map of functions, below | the new numbers and words |
| 2 tests of `tests/vl` with an injected fault | the new core's start function calls the program's own code | `scripts/fault-inject.vl` follows the call |
| `tests/node/oracle_smoke.ts` | the oracle's interpreter knows neither `for field` nor a `let` without a type and a value, which two examples of the spec use | lists them |
| the typed generator | the 14 refused programs of its baseline pass | an empty baseline |

`probe_rollback` and `capability_matrix`, which ask today's core, name it in the branch and go with it. So does the nightly job
`census`: `scripts/registration-census.vl` counts rows of today's tables, and passes on the branch with nothing to count.

**Expected results that change with the switch.** `vl run scripts/rewrite-cases.vl -- --write` writes those of `tests/cases/`
anew, in about two minutes, and prints what moved, grouped by message, to be read once for a worse one. It leaves out a wrong
answer that known.txt doesn't name. On both cores of 2026-12-28 it changes 3,964 cases, which the corpus oracle then passes:

| What | How many |
|---|---|
| `@error`: other words, another place, no longer said, or one more | 1,672, 125, 678 and 38 |
| `@hint`: one that only the new core gives, only today's, or in other words | 2,094, 422 and 135 |
| `@warning` and `@info`: the same | 370, 79 and 80 |
| a known defect with another outcome: `runs`, refused, or a wrong answer that known.txt names | 682, 75 and 9 |
| a mistake that the new core accepts, by the rule in known.txt | 143 |
| a program that the spec refuses, by known.txt | 139 |
| a valid program that is refused: its error, under a comment with what it should print | 48 |
| another output, by known.txt | 67 |
| `@emit-error` cases that now compile | 18 |

Two are written by hand, as both pass `vl check` and are refused by a build. `memory/export-memory-name-collision.vl` gets an
internal compiler error where today's core names the export, and `sets/union-elements-take-the-list-s-members.vl` is valid.

`tests/vl-oracle/oracle.test.vl` asks two things that only today's core answers, and loses them with the switch: whether the
oracle's facts of the checker (`adoptions.txt`, `fntys.txt`) are fresh, and which types the editor shows, by the host's
`$VL_INLAY_PROBE`. Without those facts, and with numbers that join by T3.6, the oracle's interpreter differs from the new core
in 72 more cases: `node scripts/oracle/oracle.ts cases --write-adoptions`, then `--write-baseline`, and a family for each.

**Baselines.** `bench-fuel`: 50 rows of 73 benchmarks move past 5%, 28 of them down
(`scripts/bench-fuel.vl -- --write-baseline`). Two get clearly worse: `strings/json-render` makes 2.13 times the allocations,
and `unions/arm-read-wide` takes 1.46 times the fuel. The others are in the table above.

**`tests/vl-opt`** holds counts and text of the built code. 72 of them differ, and the switch branch gives them the new core's
numbers. Where that is worse, the test says so, and fails once the compiler does better. These are the optimizations to win
back, none of which changes what a program prints. With them as they are, the 73 benchmarks built with `-O` run in 0.98 of
the time; those that work on linear memory by hand, as plumb's do, lose the most:

- *Linear memory.* The constant part of an address stays an add and doesn't become the access's offset
  (`memarg_const_fold`, `memarg_offset`). `--low-memory-unused` does that only below 1 KiB, whatever size it names, and
  only for an address that is an `i32`, not for `(p + 8) as% i32` of an `i64`. A load that is widened and masked isn't one
  `i64.load32_u` (`opt_folds`), and two shifts around a mask don't become one (`shift_mask_fold`).
- *Jump tables.* A `match` that ends a function with a written result type, or that ends one as a statement, gets none:
  1,000 dense arms are 1,000 compares (`deep_else_chain`). In a loop, a `const` or a function without a written result it
  gets one.
- *Allocations.* A `let` that a function inside assigns lives in a cell, also where that function is only called
  (`closure_lift_shape`). A union that an `if` fills has a box in each arm (`release_melt:union-*`), and a list whose
  pushes are counted keeps its backing array (`list-wrapper-push-reserved`). One to four records more are built that a call
  only reads (`release_escape:record-result`, `release_multivalue:heap-held`, `subtyped`, `fresh-argument`).
- *Loops.* A loop over a range with a written end, `0 to n`, keeps the check of the index
  (`list_walk_hoist`, `release_bce:range-proven`). One over a constant range stays a loop in a plain build if it calls something
  (`getter_body_shape`).
- *Long chains* need the large stack that the `vl` command gives the compiler, as named below.

Better are calls of a function out of a known few, which compare and go through no table (`closure_copies`,
`release_shape:dispatch-table`), walks over a constant list that a call only reads (`const_walk_shape`), lists of records that
stay flat beside a call (`release_inline`), and eight of the 14 benchmarks of `release_shape` are smaller, four larger.

**Tests of how today's core works**, which name it (`tests/vl/support/harness.vl:TODAY`) or go with it:
`tests/vl-instruments/probe_rollback`, two of `tests/vl-scripts/capability_matrix`, `unsupported-lowering` in
`diag_code`, whose hook the new core lacks, and a fault of `tests/vl-opt/rec_sroa` that only today's builder reads.

**Hints and warnings.** `scripts/both-cores.vl -- --findings` writes a row for each that differs in a program both cores
accept, and `scripts/both-cores/findings.txt` has how many may, by code, with the reason. In short:

- The new core tells more annotations redundant, since it asks what the body would be without them and not whether the
  value alone has the type (D3.3).
- It leaves out the hint where the type gets another name or other members without the annotation, which is right. It also
  leaves it out for a function's variable that one inside it shares and for a lambda without a written result, which is a gap
  ([core-findings](../architecture/core/findings.md)).
- It tells a test or a `??` dead only where that holds for every type that a caller may choose (D3.1b), and follows more
  writes, so either core has some that the other lacks.
- An error has no code: `--json` gives none for an error (D4.4), and no quick fix reads `ufcs-not-method`,
  `range-never-runs`, `narrowing-ended-by-call`, `self-fn-shadowed` or the `recv` of `ufcs-not-imported`, which today's
  core has. The message says what they hold. Those that `--fix` or an editor repairs have theirs, `ufcs-not-imported` and
  `empty-container-contradicted` among them; for an empty map the latter has no edit.
- `vl type` shows a function without written types by what its calls agree on, `(n: i32) => i32` and not `(n: A) => B`,
  and no type for a parameter of what nothing calls.

**Faults left in the new core**

- `__load_f64__(p, D + 8)` with a constant `D` is refused. A constant that is the sum works: `const E = D + 8` (`memarg_offset`).
- Maps of functions put into a map without a written type, `const ms = Map(); ms["a"] = m1; ms["b"] = m0`: "not built yet: a
  function written through its type where others know the functions by name". With the type of `ms` written it works, and so do
  the same with a list (`fnrep_flip_verify`).
- Chains of 10,000 `else if`s or arms of a `match` overflow V8's stack, so the editor and the playground refuse them
  with an error that names the chain (`syntax.vl:longestChain`, `tests/node/deep_else_chain.ts`). Chains of 750 links
  work there in a compiler built with `-O`, 500 for an `if` that gives a value. The `vl` command takes 100,000, but not on its small stack
  (`VL_SEED_STACK=default`, `tests/vl-opt/deep_else_chain.test.vl`). Each link is a call inside the last one in `record.vl:holdNames`,
  `same_members.vl:under`, `stmts.vl:statementArms`, `matches.vl:armsFrom` and `exprs.vl:ifValue`, and the code of
  the links is nested too.
- A function nested 10,000 levels deep runs out of the compiler's memory, and 4,000 levels take over a minute. 2,000 work
  (`tests/vl-opt/deep_nesting.test.vl`).
- The random programs of the oracle (`scripts/oracle/typed-check.sh`): of 600, 9 are refused, two of them rightly: a `new` record
  put into a list of the plain one (T10.2), and a call at the top level of one of several functions of a list where a later one
  reads a variable that has no value yet (S3.2). The others are "a call of a value" for a function out of a list that met a list of
  texts in a choice, a write into a list that is either written out or given by a generic function (`v[0] = f` for
  `const v = if c { [g] } else { one(h) }`), and the next row.
- A function beside a written type that it doesn't go to: `pick(false, (n: i32) => n + 1, g)` for a `g: (n: i32 | null) => i32`
  and `pick<T>(c: boolean, a: T, b: T)`. Write the parameter as `n: i32 | null`, or `pick<(n: i32) => i32>(…)`.
- A `.push` right on a choice of a written list and one of functions known by name out of a field or a map, as in
  `(m.get("a") ?? s).push(f)`: "no method `.push`". Name it first, with its type: `const l: F[] = m.get("a") ?? s`.
- A list out of a generic function, handed to a generic function with one more function (3 of the 600):
  `const gs = add(fs, h)` for `add<T>(xs: T[], x: T): T[]` and a `fs` that another `add` gave. It works where `fs` has its type written.
- Functions composed by a `reduce` whose first one has no written type: `fs.reduce((f, g) => (n: i32) => g(f(n)), (n: i32) => n)`.
  Write that one's type, `const id: (n: i32) => i32 = (n) => n`.
- A function put into a list or map that begins empty, that it uses, and that a function declares: `const q = []`, then
  `q.push(() => { print(q.length) })`. Write its type, `const q: (() => void)[] = []`, or a first element.
- An exported function that keeps its own results in a list and gives a function which uses that list, with no result type
  written: `if n > 0 { kids.push(node(n - 1)) }`, then `return { n, size: () => kids.length }` in `node`.
- A function that uses a function's `const b = []`, filled by a `push`, and goes into a record of the module (`a.f = () => b.length`)
  or to a function that keeps it in a list and gives another: the types "do not settle". Write the type of `b`. In a holder that the
  same function declares it works.
- `program text: hints`: a refusal doesn't say that a literal made the type `f64[]`.
- Programs whose cost grows too fast in the scaling test (`tests/vl-scaling/scaling_shape.test.vl`). 16 rows are over the bar
  of today's core, and the switch branch sets one of 1.25 times the reading: appends to a field, an element or a map's
  value in a loop, which copy the text so far each time the program runs (10, bar 2.5; 80,000 of ten characters take 2 s,
  not 0.02: the first to win back; `s = s + x` of a variable is fast); a chain of `let`s that each take the last one's `i64`, which takes a round for
  each (15.2, bar 5); a call through a table of 800 functions (7.8, bar 5); 6,000 statements inside each other (5.1, bar 2.5:
  `core/paths.vl:countsAt` reads each write once for every branch around it); record types that hold one twice (5.4, bar
  4.45); and eleven that are just over it (field calls of a record parameter, functions under a callback parameter in four
  forms, nested `if`s that give records in two, closures that each write a captured variable, calls of closures that hold a
  narrowed one, `for` loops over a list in one function, tests that each use a generic).
- A chain of 16 or more `const` floats that each name the last one twice, `const b = a * 3 - a * 2`, where the build fills the
  cache: the record of such a value is written once for each path to it, so 16 take 1 s, 20 take 20 s. With
  `VL_NO_CACHE=compile` 200 of them take no time.
- `v as? C` is null and `v as! C` stops the program, not refused, for a record type `C` that no value of `v` can be, also where
  a type is written for `v`. `v is C` is false in a function that has a type parameter or a parameter without a type, or in
  one inside it (N2.2a).
- 181 cases that print on today's core and are refused by the spec's rules: the 1,450 lines of output that they checked are
  no longer checked. Write the types that the new core asks for, and they run again.
- Records that hold the one before twice (`const p1 = { a: p0, b: p0 }`) over an open list, passed to a function without
  types, double per level: 5.8 s at 14.
- A build of the compiler with one mistake in its source takes over 9 minutes, where one without takes 3: each walk of the
  whole program finds something else that it rested on, and up to 16 follow each other (`program.vl:compileCore`).
- A variable or list that gets functions made from what it held (`h = logged(h)`) is refused where they have no written type
  and the program calls them at several types or never ([self-made.md](../architecture/core/self-made.md)).
- Accepted, not refused: functions that give each other, where one gives only a part of the value (`return z.l`).
- `vl build compiler/core/program.vl`, a module as the program: "internal compiler error" in the code of `core/tree.vl:readFrom`
  ("rule 2 at node 2: a retag is not of an atom…"). `entry.vl`, which holds the same function, builds.

## What a JavaScript host sees

`vl-abi` says which reference type takes the values of which other, and the loader refuses the rest by name
([js-embed.md](../architecture/js-embed.md)). Two hand-overs that today's core runs are refused: an `i32 | null` or
`f64 | null` given to a union of the number and another type, and a value of `"a" | 1` given to `i32 | string`. So is a
function inside a returned record whose type nobody wrote.

## What a user notices

Measured on one machine, both cores in one unoptimized compiler (`scripts/perf/wall-ab.vl`):

| | today's core | the new core |
|---|---|---|
| `vl check`, one line | 38 ms | 38 ms |
| `vl build`, one line | 39 ms | 38 ms |
| `vl build`, 343 lines (`games/roguelike`) | 96 ms | 90 ms |
| `vl check`, `compiler/parser.vl` with its imports | 0.84 s | 1.11 s |
| `vl build`, the same | 1.07 s | 1.34 s |
| the 73 benchmarks built with `-O`, run | 1 | 0.98 (0.58 to 1.15) |
| their modules | 320 KB | 305 KB |

The slowest against today's are `recursion/fib` (1.15) and `strings/char-scan` (1.12). Their code is today's but for the
order of functions and of locals, which decides where the machine code lands and what it holds in registers.
Holding both cores costs every command 12 ms (27 to 40 ms for one line), and makes the compiler 10.1 MB, not 8.1 MB.

## The build of the compiler

The heap has two halves of 2 GB, so what is live can't pass that.

| `vl build compiler/entry.vl`, holding | time | live at its peak | fuel |
|---|---|---|---|
| today's core alone | 52 s | 0.91 GB | 192 G |
| both, built by today's core | 215 s | 1.44 GB | 1,033 G |
| both, built by the new core | | 1.17 GB | 698 G |

The fuel grows with the source: 24% more text in `compiler/core/` costs 22% more. Three walks take the most that isn't
needed to check or write a function, in G of a build that takes 537: the kinds of the types that hold themselves
(`self_held.vl:tied`, 33), the types that places get from calls through function types (`mend.vl:mend`, 29), and what a
call ends of what is known (`through_writes.vl:throughWrites`, 19, with `nulls.vl:endsAt`, 8).

CI fails a build of `entry.vl` that holds more than 1.57 GB. Built by today's core, both cores leave 9% of room for
more source in `compiler/core/`. So `entry.vl` takes both cores in the days of the switch, not before.

Of a build by the new core, what is live, in MB:

| | When the walk ends | At the end | Read until |
|---|---|---|---|
| instances: their code, and what walks noted of them | 273 | 94 | the notes until the layouts are known, the code until its bytes are made |
| types and the kept answers about them | 213 | 225 | the last function is made |
| syntax trees and tokens | 205 | 205 | the end, for the places that a trap names |
| finished code | | 117 | the file is put together |
| modules, names and open parts | 143 | 90 | the end, for the records that the next build takes |

The rest is texts and lists that several of these share.

## The change itself

1. `compiler/entry.vl` exports what `entry_tooling.vl` takes from `core_build`, `core_ask` and `ir_unit_map`, and
   leaves the choice of the core to `core_build.vl` instead of calling `setTodaysCore()`. The change is written and
   checked, with the scripts and tests that then need no tooling compiler: commit 835aef85, less
   `scripts/self-compile-baseline.json` and `scripts/self-compile-ledger.txt`, which are measured at that time.
2. `compiler/core_build.vl`: `let isNew = true`. The hosts, the scripts and the tests ask the compiler which core it
   takes (`coreIsNew`), or name one.
3. New expected results for the cases in known.txt that the spec settles and those above, the examples' 48 comments,
   and the 13 `// diverges:` marks that go. S2.7 loses its Status line and gets two examples that today's core refuses
   or runs: a block with two `const _`, and a refused `print(_)`. `docs/spec/` is owner-locked.
4. The baselines above.

Undoing it is step 2 alone.

## Deleting today's core

After a few days today's core goes, with `VL_CORE`. It takes out about 324,000 of the 612,700 lines of `compiler/`. A
compiler built from what stays gave the same answer as the one with both cores on every case of `tests/cases/`, and
builds itself in 3:11 minutes to the same bytes, 7.3 MB (2026-12-28).

1. `scripts/unreached.vl` deletes what nothing reaches once these are cut: today's build, the hooks that today's IR
   builder sets, and a plan of today's emitter that no function of the new core asks for. It takes a second:

   ```sh
   vl run scripts/unreached.vl -- --write \
     --cut today_build --cut ir_build:cellDecided --cut emit_plan_union:strInPlaceModeAsked \
     --cut ir_build_ref:refRepOk --cut ir_build_ref:buildIndex --cut ir_build_ref:buildMember \
     --cut ir_build_ref:armSiteRead --cut ir_build_ref:openMemberRep --cut ir_build_ref:buildStrBin \
     --cut ir_build_ref:listCatOf --cut ir_rec_writes:sharedWrite \
     --with tests/vl/core --with tests/vl/core/linked --with tests/vl/ir_unit --with tests/vl/support
   ```

   136 files go as a whole and 208,500 lines of 247 others. `--files` and `--parts` list them without a change.
2. By hand, what the script then prints:
   - `entry.vl` and `entry_tooling.vl` lose `setCoreNew`. `core_build.vl` ends in `setNewCore()`, with `coreIsNew`
     answering 1, and loses `isNew` and the import of `today_build`.
   - `ir_build_ref.vl:irRefInstall` keeps the four `irLower…` hooks and `irBoundsRuleHook`.
   - `ir_rec_writes.vl:noteFn` counts an `RSharedFieldSet` as any write: `anyTouched = true` and `w.wrAny = true`.
3. The tests of today's core go: `probe_rollback` in `tests/vl-instruments`, two of `capability_matrix`,
   `tests/vl/inst_value_keys.test.vl`, `unsupported-lowering` in `diag_code`, and the part that names it in each file of
   `grep -rlE "TODAY|vlToday|VL_CORE" tests`. `tests/vl/support/ir_unit_reset.vl` loses its call of `setTodaysCore`.
4. So do the tools that compare the cores or read today's: `scripts/both-cores.vl` with `scripts/both-cores/`,
   `scripts/new-core-fixpoint.vl`, `scripts/build-new-core.vl`, `scripts/rewrite-cases.vl`, `scripts/lib/core-*.vl` and
   `scripts/perf/phase-release.vl`, `scripts/lib/todays_core.vl` with its row in `scripts/arch-ratchets.vl`, the row
   `late demands` of `scripts/gate-rows.txt`, the job `today` of `scripts/ci-needs.sh`, and the calls of `setCoreNew`
   in `scripts/vl-host/src/main.rs` and `lsp/src/wasmChecker.ts`.
5. The other rows of `scripts/gate-rows.txt` with `needs:today` stay and lose that mark: `rep-fuzz`, `oracle cases`,
   `typed generator`, and `vl ir tests`, which then runs for every change of the IR that the new core uses.

What stays still holds some of today's code: `scripts/unreached.vl -- --holds 40` names the declarations that lead to
the most of it. `ir_lower.vl:rhs` leads to branches for right-hand sides that only today's IR builder makes, and
`ir_verify_facts.vl` to facts that only its plans give. An `Rhs` or `IrNode` member that nothing constructs any more
goes with its branch in `ir_lower.vl`, `ir_verify.vl` and the passes, and then the script finds the next part.
