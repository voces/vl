# The core's walk (`core-walk`)

[Architecture](../README.md) › [`core`](README.md) › `core-walk`

**Status:** partial. It compiles a program of one module that has numbers, booleans, strings,
[lists and records](containers.md) and declared functions, when `VL_CORE=new` asks for it. Anything else is refused by name.

**Invariant.** Each function is checked and its code written in one walk, at the types of one call.
What it learns of another declaration comes through `answerOf` and the instance it calls, and
nothing in what the walk leaves depends on storage, on the order of functions or on their number.

## How it works

1. `compiler/core/module.vl:walkModule` declares the module's names, walks its top level, and then
   every function a call asked for. A function that nothing calls is walked at its written types, and
   with nothing known (`UNKNOWN`) of those it leaves out.
2. A call names an **instance**: a function at the types of its parameters
   (`compiler/core/record.vl:instanceOf`). Two calls at the same types share it.
3. `compiler/core/exprs.vl` and `compiler/core/stmts.vl` type each expression and write its code in
   the same step, as the IR's own statements ([`ir-unit`](../ir-unit.md)). Where the IR has a rep the
   code holds a core type, and where it has a function's number it holds the instance's key.
4. `compiler/core/unit.vl:buildProgram` gives each type its rep and each function its number, and
   hands every function to today's passes and lowering.

**Results.** The result of a function with no written one is found by walking its body at the call
that asks (`compiler/core/solve.vl:settle`). Functions that call each other go in rounds: a result
begins as `never` and only rises, and the outermost of them is walked again until nothing a caller
reads of any of them changes. A ring that never settles is a fault of the compiler and is reported.

**Numbers.** A number written in the source has no type until it is used. `compiler/core/consts.vl`
keeps an expression over such numbers as a tree and computes it at the type its use asks for. A
`let` that begins as one takes an `i64` where a later use needs it, and its function is walked again
with that type (`Instance.raised`).

**Arguments.** A parameter with no written type takes its argument's. The body has a say only in a
number written in the call ([T9.5](../../spec/functions.md#t9-5)): `Instance.uses` says what it does
with each parameter, and the call tries an `i64` where some use takes one, keeping it if nothing is
wrong in the instance and in what that calls.

**Type parameters.** `compiler/core/generics.vl` holds what they add. In a signature, `T` is a type of its
own that stands for nothing (`Signature.holes`). `boundBy` finds each one's type from the arguments at a
call, or `writtenArgs` reads it from `f<A>(…)`, and the instance is made at the types that result, so its
body never meets a `T`. One that no argument fixes, as in `make<T>(): T[]`, is open like the element of an
empty list ([containers](containers.md)), and the uses of the result give it a type. `isBounded` asks
of each type found what the bound names ([T9.2](../../spec/functions.md#t9-2)). `grows` refuses a function
that calls itself at ever larger types ([T9.8](../../spec/functions.md#t9-8)).

**Refusals.** A fault is a question the program answers badly, at a place
(`compiler/core/asked.vl:Asked`). Questions with the same facts share a record, and each fact has a
name: a type, a count, a written name, another node. A step reports one with
`compiler/core/values.vl:fault`, and `compiler/core/words.vl:words` alone makes the message. A new
question is a name in its record's `q`, and `words.vl` doesn't compile until it has a sentence for it.

**Two types without values.** `NEVER` is the type of what gives no value, a faulty expression too, and
nothing after it is reported. `UNKNOWN` is the type of a value that nothing is known of: it fits every
place, every operation on it gives another, and no fault rests on it. An instance walked with it is
there for its faults, and no program holds its code.

**Where a mistake is reported.** Each instance keeps its own faults and calls, and
`compiler/core/place.vl:placeFaults` places them once every instance is settled:

1. A fault is the function's own where its parameters are all written, where every instance has it and
   so does a walk at `UNKNOWN`, or where the question is about the text alone (`isAlways`).
2. Any other comes from the types of a call. `climb` goes up from the instance to its callers, as long
   as the caller's own open parameters decide the type, and reports the fault at the first call that
   chose it.
3. `blamed` finds the argument by walking the function again with half of its open parameters at
   `UNKNOWN`. These walks have a budget, the number of instances and 64 more. Past it the call is
   reported and not the argument.
4. One argument gets one error, which counts the other lines it breaks (`merged`).

A fault that finds no call is reported in the function, so a program with one is always refused.

## What a function's code holds of other declarations

A caller that keeps a function's code has to walk it again when one of these changes, a signature or
not:

| Fact | Where it shows |
|---|---|
| a parameter's name, place, written type and default | which value goes where, and how it is converted |
| its type parameters and their bounds | which instance is called, and whether it may be |
| a constant's value and type | written into the code |
| what the callee gives, `never` too | the type of the call, and whether what follows it is code at all |
| how the callee uses a parameter (`Instance.uses`) | the type of a number written in the call |
| whether anything is wrong in the instance and in all that it calls | whether that number may be an `i64` |
| whether a number inside gave the callee's result its type (`Instance.wide`) | whether a use may keep it an `i32` |

## Prevents by construction

- A body checked at one type and compiled at another.
- A second pass that adds conversions, or solves types again, after checking.
- Code that changes because an unrelated function was added.

## How it is checked

`tests/vl/core/walk.test.vl` compiles small programs and compares their output or their refusal, and
the shape of a function's code where that is the point. `tests/vl/core/place.test.vl` holds the line and
column of each mistake.

## Gaps

- One module, with no variables that functions share, no unions or function values. A number in a string is refused.
- `Instance.asks` has the names a body asked for and not the answers, so no build reuses another's.
- A constant with a written type can be read above its declaration.
- A type parameter that a record's type takes and does not use, as `T` in `type Rows<T> = { n: i32 }`, is
  not fixed by an argument of that type.
- The body of a function with bounds is walked at the types of its calls, and at its bound only where
  nothing calls it. So a member that the bound does not name is found in a called function only where
  the argument lacks it too.
- There are no warnings, and the output has no function names and no source lines.
