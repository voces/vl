# Literals that are handed on (`core-handed-literals`)

[Architecture](../README.md) › [`core`](README.md) › `core-handed-literals`

**Status:** partial. What is refused though a rule allows it is listed under Gaps.

**Invariant.** The type of a literal that a function hands on follows from the text of the program alone: that of the
first place it is put in ([T9.5b](../../spec/functions.md#t9-5b)), or for a whole number an `i64` that one of the
functions needs, where nothing in them or at the place of the result needs an `i32`
([T9.5a](../../spec/functions.md#t9-5a)), or the whole-number type that one of them needs and that an `i32` does not go
to by itself, of several the one that converts to the others ([T9.5c](../../spec/functions.md#t9-5c)).

**Class prevented.** A literal, or a constant of one, handed on at a type that depends on which call, module or build
reached the function first, but for what Gaps says of variables that functions share and of calls through a function type.

## Interface

| Asks | Of | Read by |
|---|---|---|
| which parameter an argument is, as it came in | `Called.hands` (`compiler/core/calls.vl:handedOn`) | `calls.vl:useOf`, `reuse.vl:usesText`, `solve.vl:saysOf` |
| what a function, or one further down, does with a parameter: its first place, or an `i64` | `compiler/core/calls.vl:useOf` | `calls.vl:chosen`, `calls.vl:needOf`, `calls.vl:run` |
| what all of them need a number as: whether an `i64`, and of the whole-number types that an `i32` doesn't go to by itself, the one that converts to the others | `compiler/core/calls.vl:needOf` | `calls.vl:nearest` |
| the first place alone of an exported function's parameter, which is its type for the host | `Use.first` (`compiler/core/values.vl:asked`) | `exports.vl:toldByBody` |
| whether a use needs an `i32` of what a call or a variable gives | `Instance.narrow` (`compiler/core/values.vl:narrowed`) | `calls.vl:nearest`, `exprs.vl:store` |
| which numbers of a call stay `i32`s, since what runs refuses an `i64` | `Instance.shorts` | `calls.vl:nearest` |
| which numbers of the calls in a ring are `i64`s, and which stay `i32`s | `Solve.firm` (`compiler/core/solve.vl:asksFirm`) | `calls.vl:nearest` |
| which numbers of calls stay `i32`s, since the settled module refuses an `i64` somewhere else | `Run.shortArgs` (`compiler/core/number_search.vl:asksOwn`), out of `Run.wideArgs` | `calls.vl:nearest` |
| the instances that calls ask for from here on | `compiler/core/values.vl:askAmong` | `calls.vl:searched`, `stmts.vl:walkInstance`, `module.vl:newRun`, `reuse.vl:answerNow` |

## How it works

Where a function only hands a parameter on as it came in (`Called.hands`), the first place of the functions that it
hands it to counts, in the order of its calls (`calls.vl:useOf`). A constant that stands for a literal takes that place
too (`values.vl:takesType`). That is looked up only for a call that is wrong otherwise, and never in the walks that the
answer goes into, or it would rest on itself and on where a ring of calls was entered.

A whole number, written in the call or a constant that stands for one (`calls.vl:isNumberSaid`), is an `i32` that the
call may take. So `calls.vl:nearest` asks of every such call what the function called, and each one that it hands the
number on to, needs it as (`calls.vl:needOf`, by the same `calls.vl:useOf`). Of the whole-number types that an `i32`
doesn't go to by itself it takes the one that converts to the others (`values.vl:lesserOf`). It looks at every use, so
neither the order of the uses nor the function that they are in has a say. Where there is none of these and one puts it
in an `i64`, it tries the number as an `i64`, and keeps that where nothing is wrong in what runs. A try that is dropped
may have given a variable that functions share a type, so the first one of each call has the module begin its rounds
again without those types (`Run.dropped`, `module.vl:settleModule`). Where a use of the result needs an `i32`, the walk
of the caller notes it for the call (`Instance.narrow`), and the number is an `i64` only if the result stays as it is. A
function written in the call has no type of its own beside the number: that of its parameter says nothing
(`calls.vl:boundAt`). Of the uses of a function that is being walked in the same ring of calls nothing may be known yet:
the walks go on until no answer changes, and each of them asks again.

What is wrong at an `i64` may come from another number, of the same call or of another call in the ring: in a function
that calls itself, both `f(1)`, whose result is refused as an `i64`, and `f(2147483647)` run the same body. If each
stayed an `i32` for what is wrong there, the second would wrap for the mistake of the first. So each number is asked for
by itself (`calls.vl:isBlamed`): one is to blame if something is wrong in the function with the `i64` that isn't wrong at
the same place with the `i32`, and the others as they are. If none is, two may be to blame together, as for
`xs[a + b]`, and each is asked for alone (`solve.vl:blamedOf`). Those to blame are `i32`s, and those that are left are
asked for again.

In a ring that is still walked nothing is certain. `calls.vl:nearest` takes its numbers as `i64`s there and notes them
(`Solve.tries`). Once the ring has settled, `solve.vl:asksFirm` has it walked anew without those to blame, until none is
(`Solve.firm`). What is wrong and no number's fault is refused as it is outside a ring.

What such a walk finds rests on the sizes that other numbers had then. So where a number grew since (`Run.widened`), the
calls forget what they noted once the module has settled, and say it anew beside those sizes
(`number_search.vl:asksOwn`, at most `MOST_DOUBTS` times).

A number may still be to blame for what is wrong where the call itself doesn't lead: in a function that the call hands
over, by itself or in a record, a list or a choice, or in one that the function called returns. Once the module has
settled, its search for the numbers to blame ([on its own page](number-search.md)) tries those of calls too, and the
call keeps one to blame an `i32` (`Run.shortArgs`), whatever `nearest` finds.

Nor does a call know that a variable in the function that it runs may be to blame and not its number: `f(2147483647)`,
with `let a = 1`, `l.push(a)`, `l.push(p)`, `to64(p)` and `to32(a)` in `f`. So where a use made a number of a variable an
`i64` in what the call runs (`calls.vl:hasGrown`), the call notes the one that it took to be to blame
(`Run.blamedArgs`). The search then has those of the module be `i64`s (`Run.longArgs`), and decides between them and the
variables. Where more is wrong in the end than with what the calls found, the module goes back to that
(`number_search.vl:givesUp`). So `nearest` only decides alone where the numbers of its call are all that may be to blame.

A use of what the call gives keeps none of its numbers an `i32` once the program stored it or passed it on (T9.5a), and
nor does a use of a variable outside that the function stored the number in. So the search asks only about a number for
which something is wrong in the functions that the call runs or hands over (`number_search.vl:suspects`), and while it tries
one as an `i32`, the call gives what it does with the `i64` (`calls.vl:notesGiven`). A function in the result is no such
value: what it does with the number is a use of the number itself.

Each number asked for by itself is one more function to walk, whose calls ask the same, so their count multiplies with the
numbers of each call. Where the rings being walked have more than `solve.vl:MOST_TRIES` at once, the program is refused
with a message that asks for the types of the parameters (`Solve.crowded`), and nothing more is asked in that program. So
no number stays an `i32` because the search ended early.

The ring may let go of a function that it asked for on the way. If that function is asked for later, it begins without
the numbers that it kept `i32`s, since it noted those before the ring had settled (`Instance.shorts`, cleared by
`solve.vl:rounds`).

The search goes through **near** instances (`Instance.near`): the same functions walked with calls that look no further
than the function called, and that ask for near ones only (`Instances.near`). They stand in a list of their own, which
only that search reads: what goes through the program's instances never meets one, and no record keeps one.
`values.vl:askAmong` is the one switch between the two, and drops the answers about types that rest on either.
`calls.vl:searched` runs a search and lets go of the calls that it wrote. A near walk leaves no type in what other walks
read: a variable that functions share, or an open part of another instance (`values.vl:mayTell`, `opens.vl:mayTell`).
Nor does it count there how often functions are made ([Functions made from what a place held](self-made.md),
`self_made.vl:rise`). The names of shared variables, of functions inside others and of open parts tell of the walk that
made them, so `chosen` takes only types without such names out of the search, but for those that the call's own
arguments have (`opens.vl:isPlainBeside`). `Instance.bent` marks a function in which a call took such a type. Where
nothing that a call reaches is bent, near walks would say what these say, so none are made.

The annotation of a `const` keeps its number from being an `i64`, so it is never told redundant where a call would take
the number as one (`redundant.vl:readsByPlace`).

A record of a build has the questions about near instances and not the instances, so `reuse.vl:nearStands` asks them again
once the program's instances are filled.

## How it is checked

`tests/vl/core/linked/literal_types.vl` runs such programs with their calls and functions in several orders, and
`tests/vl/core/linked/reuse.vl` compares a kept build with one from nothing.

## Gaps

- Three places say that a number of a call stays an `i32`: the call for its own numbers (`calls.vl:isBlamed`), a ring for
  those of its calls (`solve.vl:asksFirm`), and the module for the rest (`number_search.vl:asksOwn`). Each only looks at
  what the one before left. To leave it all to the search of the module would need that search in near walks too, and no
  step does that yet.
- A whole number stays an `i32` where the function stores it, or its caller the result, in an unannotated list, map or
  field that began with an `i32`: that refuses an `i64`, as a declared one does.
- Where a use needs the result of a call as an `i32`, an unannotated variable that the function stored the
  number in stays an `i64`.
- What a try of a literal at another type calls through a function type counts as run in the check of what a start reads
  too early.
- A parameter that a function inside another captures before it is handed on to its place has the captured value's type
  as its first place, so `ap(() => { print(v[0]) })` before `deep(v)` refuses a literal that `deep` takes.
- A literal that is handed on is not built at a type that needs the name of a function made inside another, or of one
  that shares a variable, where the literal's own type does not have it. A direct call builds some of these. It too
  refuses a literal whose only place is a variable, list or field that began with functions made there, while another
  field needs a conversion: `r = v` for `let r = { fs: [() => 1], n: 0.5 as f32 }`.
- A long chain or ring of functions that hand a literal on takes more than linear time. A ring whose calls each give many
  whole numbers, some of them refused as `i64`s, takes seconds: 6 functions with 8 numbers in each of 3 calls take 6.
  Past `MOST_TRIES` it is refused, though the types can be found. Near that, the order of the functions can decide
  whether it is. A ring that only functions that nothing calls reach may pass it without a message.
