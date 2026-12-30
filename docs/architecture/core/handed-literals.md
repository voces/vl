# Literals that are handed on (`core-handed-literals`)

[Architecture](../README.md) › [`core`](README.md) › `core-handed-literals`

**Status:** partial. What is refused though a rule allows it is listed under Gaps.

**Invariant.** The type of a literal that a function hands on follows from the text of the program alone: that of the
first place it is put in ([T9.5b](../../spec/functions.md#t9-5b)), or for a whole number an `i64` that one of the
functions needs, where nothing outside the call gets another type ([T9.5a](../../spec/functions.md#t9-5a)).

**Class prevented.** A literal handed on at a type that depends on which call, module or build reached the function first,
but for what Gaps says of variables that functions share and of calls through a function type.

## Interface

| Asks | Of | Read by |
|---|---|---|
| which parameter an argument is, as it came in | `Called.hands` (`compiler/core/calls.vl:handedOn`) | `calls.vl:useOf`, `reuse.vl:usesText`, `solve.vl:saysOf` |
| what a function, or one further down, does with a parameter: its first place, or an `i64` | `compiler/core/calls.vl:useOf` | `calls.vl:chosen` |
| whether a call may give another type | `compiler/core/calls.vl:givesOn` | `calls.vl:chosen` |
| whether a call would give something outside it another type | `compiler/core/calls.vl:isLeaking`, from `Instance.leaks` | `calls.vl:chosen`, `reuse.vl:answerAmong` |
| the instances that calls ask for from here on | `compiler/core/values.vl:askAmong` | `calls.vl:searched`, `stmts.vl:walkInstance`, `module.vl:newRun`, `reuse.vl:answerNow` |

## How it works

Where a function only hands a parameter on as it came in (`Called.hands`), the first place of the functions that it
hands it to counts, in the order of its calls (`calls.vl:useOf`). That is looked up only for a call that is wrong
otherwise, and never in the walks that the answer goes into, or it would rest on itself and on where a ring of calls was
entered.

A whole number written in a call is an `i32` that the call may take, so the call also asks whether one of those
functions puts it in an `i64`. It then tries the number as an `i64` (`calls.vl:nearest`), and keeps that where nothing
is wrong in what runs, no other argument, but for a number written in the call, gets another type by a type parameter
that they share, the result has the same type, or no reader, or a place that takes it (`calls.vl:givesOn`), and no walk
below it would have told another walk of a type (`calls.vl:isLeaking`). So no use of the result has to be looked for,
and none is refused for it.

The search goes through **near** instances (`Instance.near`): the same functions walked with calls that look no further
than the function called, and that ask for near ones only (`Instances.near`). They stand in a list of their own, which
only that search reads: what goes through the program's instances never meets one, and no record keeps one.
`values.vl:askAmong` is the one switch between the two, and drops the answers about types that rest on either.
`calls.vl:searched` runs a search and lets go of the calls that it wrote. A near walk leaves no type in what other walks
read: a variable that functions share, or an open part of another instance (`values.vl:mayTell`, `opens.vl:mayTell`).
Nor does it count there how often functions are made ([Functions made from what a place held](self-made.md),
`self_made.vl:rise`). Where it would have, `Instance.leaks` says so. The names of shared variables, of functions inside
others and of open parts tell of the walk that made them, so `chosen` takes only types without such names out of the
search, but for those that the call's own arguments have (`opens.vl:isPlainBeside`). `Instance.bent` marks a function in
which a call took such a type. Where nothing that a call reaches is bent, near walks would say what these say, so none
are made.

A record of a build has the questions about near instances and not the instances, so `reuse.vl:nearStands` asks them again
once the program's instances are filled.

## How it is checked

`tests/vl/core/linked/literal_types.vl` runs such programs with their calls and functions in several orders, and
`tests/vl/core/linked/reuse.vl` compares a kept build with one from nothing.

## Gaps

- A call tries its literals at other types (`calls.vl:nearest`), and what a try that it drops stores in a variable
  that functions share gives that variable a type. A store of another type is then refused. What it calls through a
  function type counts in the order of the start.
- A parameter that a function inside another captures before it is handed on to its place has the captured value's type
  as its first place, so `ap(() => { print(v[0]) })` before `deep(v)` refuses a literal that `deep` takes.
- A literal that is handed on is not built at a type that needs the name of a function made inside another, or of one
  that shares a variable, where the literal's own type does not have it. A direct call builds some of these. It too
  refuses a literal whose only place is a variable, list or field that began with functions made there, while another
  field needs a conversion: `r = v` for `let r = { fs: [() => 1], n: 0.5 as f32 }`.
- A place whose type still has an open part counts as none, so `h({ p: [], n: 1 })` for `function h(v) { gb(v) }` with
  `gb<T>(v: { p: T[], n: f32 })` is refused where nothing says `T`.
- A place whose own type comes from another literal that is handed on (`[mid(5)]`) counts at the type that this one has
  by itself.
- `Instance.leaks` also counts what would have told another walk nothing new, so a whole number may stay an `i32` where the
  rule makes it an `i64`.
- `l.push(k)` before `l.push(outer(1))`, for an `i64` `k` and an `l` that began empty, leaves that `1` an `i32`. In the other
  order it is an `i64`.
- A whole number that shares a type parameter with another argument stays an `i32` where that one could take an `i64`
  unseen, as in `two(a, 1)` for `const a = 0`.
- Where a type parameter also types a lambda in the call, as in `ap(1, (v) => v)` for `ap<T>(x: T, f: (t: T) => T)`, a
  whole number stays an `i32`, also for a function that itself puts it in an `i64`.
- A long chain or ring of functions that hand a literal on takes more than linear time.
