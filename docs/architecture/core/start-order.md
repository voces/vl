# What a start reads too early (`core-start-order`)

[Architecture](../README.md) › [`core`](README.md) › `core-start-order`

**Status:** partial. It covers everything the [walk](walk.md) compiles.

**Invariant.** The top level of a module runs in the order written, and a function that it runs finds a value in
every variable it uses ([S3.2](../../spec/statements.md#s3-2)); where it might not, the program is refused.

## How it works

`compiler/core/early.vl:earlyIn` runs once a module's start and the functions it asked for stand.

1. **Which variables are late.** `Instance.events` lists what a body declares, reads, writes and calls,
   in order. A variable is late when something runs above its declaration, or when it is declared with
   no value. What a module leaves with no value is late for every module above it (`Module.left`).
2. **Which calls matter.** Each function is marked once with the last late variable that it reaches,
   through its callers. A call below that variable's value is passed without a look at the function.
   Most programs end here.
3. **What a late use needs.** `look` follows the calls from a run point to the use, which gives the
   chain that a message names.

**What a message names.** Each run point that reaches a variable too early gets one message. It names every
variable that the run reaches, with the line of its declaration, and says to declare them above the run point
or, for a call that is a statement of the top level, to call it below them (`use_advice.vl:laterNote`). A later run
point of the same module names only the others.

**A function value counts twice.** Handing one over at a written type is a run point, since it may be called from
there on (`stands.vl:stood` notes the event), so what it uses must have a value there. One that stands in the literal that a
variable begins with can be called once the variable has its value, so `stmts.vl:storedIn` puts its event after that.

**The end of a start is a run point** for the functions that the program's first file exports, since the
host may call them from there on. **So is each call of a host function that may call back**, itself or
through functions (`throughHost`): it counts as a call of every export. A program with such a function is asked
about once every module is walked, and in a module below the variables of the modules above are all late.

**In a block or function** the walk itself refuses the call (`functions.vl:calledLocal`), since a local function is told
the variables around it. `late.vl` makes the record of a variable below when a name for a function that uses it
(`const g = f`) stands above, so that the name can be used once the variable has its value.

**Building again.** `Module.calm` says that no call reached a late variable. Such a module is not asked again while its
start and its functions are taken from the build before.

## Prevents by construction

- A use of a variable before its value that a chain of calls, a parameter or a container hides.
- A program that runs in another order than its text.

## How it is checked

`tests/vl/core/linked/early.vl` has the rules one by one, and `tests/cases/start-order/` has whole programs.

## Gaps

- In a block or function, storing or passing a function counts as running it also where no function type is written.
