# The order of a start (`core-start-order`)

[Architecture](../README.md) › [`core`](README.md) › `core-start-order`

**Status:** partial. It covers everything the [walk](walk.md) compiles.

**Invariant.** A function that a module's top level runs finds a value in every variable it uses
([S3.2](../../spec/statements.md#s3-2)). Where a declaration below has to move up for that, the program
prints what it would print with the declaration written there
([S3.6](../../spec/statements.md#s3-6)); where it might not, the program is refused.

## How it works

`compiler/core/order.vl:orderStart` runs once a module's start and the functions it asked for stand.

1. **Which variables are late.** `Instance.events` lists what a body declares, reads, writes and calls,
   in order. A variable is late when something runs above its declaration, or when it is declared with
   no value. What a module leaves with no value is late for every module above it (`Module.left`).
2. **Which calls matter.** Each function is marked once with the last late variable that it reaches,
   through its callers. A call below that variable's value is passed without a look at the function.
   Most programs end here.
3. **What a late use needs.** `look` follows the calls from a run point to the use, which gives the
   chain that a message names. The declaration then has to move above the run point.
4. **Whether it may move.** `canMove` compares what the declaration does with what the steps between
   do: neither may change what the other reads, write a variable the other uses, or both reach the
   host. A step that the declaration needs has to move first.
5. **The start is walked again** in the new order, and asked again. A walk that finds something wrong
   there means that the text between told the walk something the declaration rests on, and the program
   is refused with the message for a declaration that stays.

**What a message names.** Each run point that reaches a variable too early gets one message. It names every
variable that the run reaches and that stays where it is, except one that can move once those named are in place.
A later run point of the same module names only the others.

**What code changes.** `compiler/core/effects.vl` reads this off the code the walk wrote, only for
functions that step 4 asks about, callees first. It follows objects by where they come from: a
parameter, one made here, a variable asked about, or elsewhere. What a function changes in a parameter
becomes a change to what its caller passed. A change to an object from elsewhere may be one to a variable
asked about if some function puts that variable's object into another object or variable, and one value can have both
types: a list and a map never are the same object, nor two lists, maps or records whose parts differ in type. Moving things about within the object, or taking them out of a map, puts it nowhere. The object of a variable
that gets a value once is told from the others if its initializer makes it and keeps it nowhere else
(`Effect.owned`), or if it has it before anything runs.
An operation without a rule may do anything, so a new one
can only keep a declaration where it is.

**A function value counts twice.** Handing one over at a written type is a run point, since it may be called from
there on (`stands.vl:stood` notes the event), so what it uses must have a value there. A call through the type
(`stands.vl:callThrough`) does what any function that stands at the type does (`effects.vl:runBy`). Each of those has an
instance by the time that a start is put in order, since a function of a module above can't be there yet.

**The end of a start is a run point** for the functions that the program's first file exports, since the
host may call them from there on. **So is each call of a host function that may call back**, itself or
through functions (`throughHost`): it counts as a call of every export, and as a write of each
exported `let` and each `extern let`, which the host may assign. A program with such a function is asked about once every
module is walked, and in a module below the variables of the modules above are all late.

**Building again.** A module that was walked keeps its order (`Instance.order`). `Module.calm` says that
no call reached a late variable. Such a module is not asked again while its start and its functions are
taken from the build before.

## Prevents by construction

- A use of a variable before its value that a chain of calls, a parameter or a container hides.
- An order that is decided from the text and differs from what the code does.
- Work on what functions change in a program where no call can come too early.

## How it is checked

`tests/vl/core/linked/order.vl` has the rules one by one, and `tests/vl/core/linked/reuse.vl` edits a
program whose declaration moves.

## Gaps

- A change of an object that a variable with several values holds, or of one in another object, counts as one of
  every late variable of that type whose object some function stores, so its declaration stays.
- Two records that share no field count as one object that may have both, so a change of one keeps the other's
  declaration where it is if some function stores it.
- A chain of some 2,000 declarations that each need the next is deeper than the stack.
