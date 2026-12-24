# The core's walk (`core-walk`)

[Architecture](../README.md) › [`core`](README.md) › `core-walk`

**Status:** partial. It compiles a program of one module that has numbers, booleans, strings,
[lists and records](containers.md) and declared functions, when `VL_CORE=new` asks for it. Anything else is refused by name.

**Invariant.** Each function is checked and its code written in one walk, at the types of one call.
What it learns of another declaration comes through `answerOf` and the instance it calls, and
nothing in what the walk leaves depends on storage, on the order of functions or on their number.

## How it works

1. `compiler/core/module.vl:walkModule` declares the module's names, walks its top level, and then
   every function a call asked for. A function that nothing calls is walked at its written types. One
   whose types are not all written is walked at each of a few types, and what is wrong at every one
   of them is reported.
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

**Null.** `compiler/core/nulls.vl` holds what a value that may be null adds. Such a value is stored
another way than what it is when it isn't, so the walk writes a step wherever one becomes the other
(`values.vl:heldAs`): at a delivery, and at a read that a test allows. `unit.vl:restored` writes the
step for the storage at hand. A reference is null itself. A number or a boolean is in an object of
its own, and the reference to that is null.

A test against `null` shows what a variable is (`shownBy`), through `!`, `&&` and `||`. The fact holds
in the arm that the test guards, and after an `if` whose other arm never ends. It names the variable
and how often it had been written, so the next write ends it, and the write starts another: the
variable holds what was written. A loop that writes the variable ends the fact before its first turn,
since a later turn comes after the write (`forgetWritten`), and nothing that a turn shows holds after
the loop. Where a fact leaves no type at all, the arm it guards is not walked (`rulesOut`): an
instance is walked at the types of its call, and `if r != null` has no arm for a call that hands
over `null`.

`??`, `?.`, `x!`, `== null` and `print` read such a value by one test, `isNull`. A read that may find
nothing, as `xs.pop()` or `m[k]`, gives its test to whichever of them asks; where none does, it gives
the value or null (`orNull`).

**Refusals.** A fault is a question the program answers badly, at a place
(`compiler/core/asked.vl:Asked`). Questions with the same facts share a record, and each fact has a
name: a type, a count, a written name, another node. A step reports one with
`compiler/core/values.vl:fault`, and `compiler/core/words.vl:words` alone makes the message. A new
question is a name in its record's `q`, and `words.vl` doesn't compile until it has a sentence for it.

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
- A read at a type that a write since the test has made wrong: the fact is void by the count of
  writes, with no list of places that end it.
- A second pass that adds conversions, or solves types again, after checking.
- Code that changes because an unrelated function was added.

## How it is checked

`tests/vl/core/walk.test.vl` compiles small programs and compares their output or their refusal, and
the shape of a function's code where that is the point. `tests/vl/core/nulls.test.vl` does the same for values that
may be null.

## Gaps

- One module, with no variables that functions share, no function values, and no union but a type
  with `null`. A number in a string is refused.
- A fact is about a variable. A test of a field or an element shows nothing, and no test after a
  loop's end or a `break` does.
- A boolean that may be null is in an object, as a number is, where the storage tables give it a
  third value.
- `x!` on null stops the program with the engine's message, not E8.8's.
- `Instance.asks` has the names a body asked for and not the answers, so no build reuses another's.
- A constant with a written type can be read above its declaration.
- A type parameter that a record's type takes and does not use, as `T` in `type Rows<T> = { n: i32 }`, is
  not fixed by an argument of that type.
- The body of a function with bounds is walked only where it is called, so a member that its bound does
  not name is found only where the argument lacks it too.
- There are no warnings, and the output has no function names and no source lines.
