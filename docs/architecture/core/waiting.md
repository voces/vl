# Functions that wait (`core-waiting`)

[Architecture](../README.md) › [`core`](README.md) › `core-waiting`

How a function with an `await` ([expressions.md §E18](../../spec/expressions.md#e18)) becomes one that can stop and go on.

**Status:** partial: see Gaps.

**Invariant of what goes on.** What a function that waits does behind an `await` depends only on the values that its variables
had there and on what other code may change by the spec. So the frame has each variable that is read behind the `await` before
it is written, by the code itself and not by its text, and a call of a function that waits has a frame of its own.

**Invariant of old values.** A value that was read from what other code may change is never used behind a later `await` of the same
statement. The core says so of its own code before storage is decided, so `-O`, the target and the other modules don't change which
programs are refused.

**Invariant of ends.** The end of a function that waits cancels a task if, and only if, no other code can have it. A task carries one
mark, set at the first place where other code may get it, and the end reads the mark and never guesses.

## Prevents by construction

- A variable that is lost at an `await`, or that a later call of the function changes.
- An `await` that one target runs in another order than the next: none asks the host for a pause.
- A lost update, as in `total += await price(x)`.
- A request that runs on because the function that began it returned early, and one that ends under somebody who still waits for it.

## How it works

1. **The parser** (`compiler/lower_syntax.vl:lowerWaits`) writes `function f(ps) { body }` as
   `function f(ps) $begin(() => { body })`, and `await t` as the call `t.$await()`. So types, type parameters, recursion and written
   results follow from what calls and lambdas do. `compiler/ast.vl:isWaiting` knows the function inside, and `hasWaits` the one around.
2. **The walk** gives `$begin` the meaning of `begin` of `std:work`, and `$await` that of `pauses` and then `gives`
   (`compiler/core/calls.vl:awaited`). An `await` ends what was known, as a call of an unknown function does.
   A pass after the walk reads the values of this code and not its shape: behind an `await` any number of statements may stand
   between two that the walk wrote side by side.
3. **`compiler/core/owned.vl:keepTasks`** marks each task that others may have (`shares`), and notes each that the function got from a
   call and keeps (`owns`). It reads the code, where a field, a list, a capture and an argument are each a statement or an operand.
4. **`compiler/core/stale.vl:noteStale`** finds what was read before an `await` and is used behind it in the same statement.
   `refuseStale` asks at the end of the module who may write it, once every function is walked. It refuses on the module, not on the
   function, whose record the next build may take and ask again.
5. **`compiler/core/pieces.vl:cut`** cuts the code. It stays one function. Called with no frame it begins. At an `await` it puts the live
   variables in a new record, hands that to `leaves`, and returns null. Called again it takes the record from `resumes`, and each block,
   branch and loop on the way to the `await` is entered by a test of its number. At the end it gives its value in a record.

Everything after that, from storage to both targets, sees an ordinary function with loops, branches and calls.

## Interface

| Asks | Of | Read by |
|---|---|---|
| does a function wait, and what stands around its body | `compiler/ast.vl:isWaiting`, `compiler/ast.vl:hasWaits`, `compiler/ast.vl:aroundWaiting` | the walk, `bodies.vl`, `solve.vl`, `stands.vl`, `owned.vl`, `stale.vl`, `jobs.vl`, `place_words.vl`, `editor.vl` |
| the type of a step | `compiler/core/pieces.vl:stepType` of the result of the function that is called, and of nothing else | `stmts.vl`, `stands.vl:standingBody` |
| what a call of a step gave, and what the end gives | `compiler/core/pieces.vl:asStep`, `compiler/core/pieces.vl:endStep` | `calls.vl`, `stands.vl:standingBody` |
| the code that stops and goes on | `compiler/core/pieces.vl:cut` | `stmts.vl` |
| which tasks are its own | `compiler/core/owned.vl:keepTasks` | `stmts.vl` |
| what may be out of date | `compiler/core/stale.vl:refuseStale` | `module.vl` |
| how a mistake about a task is worded | `compiler/core/words.vl:forgetsWait` | `place_words.vl:sentence` |

`std/work.vl` holds the rest in vl: who waits for whom, the order of ends, and when a function goes on.

## Gaps

- A parameter that the body writes, and a variable that a function inside writes, are kept in an object of their own. A task put in
  one counts as handed on, so the end of the function doesn't cancel it.
- Tasks in a list are others' from the start, so the end of the function that made the list cancels none of them.
- A function that uses its own task in a function given to its `onEnd` no longer has it to itself.
- A stale read through two statements is not seen: `const before = total` on an earlier line (E18.4).
- A read of what a call has just made, as in `text.split(",").length + await t`, or of a module's constant through some calls, is
  refused though nothing else can change it (E18.4).
- A method of a task isn't found on another name for its type: with `type Page = Task<string>`, `page.cancel()` is refused.
- A function that waits for a call of itself before its first pause, as in `1 + await deep(n - 1)`, runs out of stack in Node between
  1,500 and 2,000 levels, where a plain function passes 10,000.
- A helper that calls `bufferRelease` for a function that waits is not refused (E18.6).
