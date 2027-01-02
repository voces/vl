# Threads of a native program (`native-threads`)

[Architecture](README.md) › `native-threads`

**Status:** partial

**Invariant.** No thread reads or writes another one's stack, block, heap or raw memory, and what they share is one mapping whose words are atomic and whose bytes belong
to one of them at a time.

## Prevents by construction

A collection that another thread's objects have a part in, and a wait for other threads before one: a reference is a distance from the start of the thread's own heap. A
module's variable that a job finds changed by another thread: all that code writes is reached through the block of the thread that runs it. A result read before all of
it is there, or an input overwritten while somebody reads it: both hang on one word each, and the rules of the shared bytes ([`jobs`](core/jobs.md)) say who writes it last.

## Interface

On Linux the jobs of `parallel` and `parallelInto` run on threads beside the program's own. [`jobs`](core/jobs.md), "Helpers", has what is the same on every host.

- **A thread is a second program in the same addresses.** All that the generated code writes hangs on `THREAD` and `HEAP_START` ([`native-code`](native-code.md)). So it has a stack, a
  block with its own copy of the module's variables, and a heap with its own raw memory and its own constants. The code and its tables are there once, and nothing writes them.
- **Start and end.** `thread_start.vl:writeThreads` writes both. A thread runs no top level: `core/closed.vl:Closed.jobs` names what it runs in place of that, the function that it
  then is in (`threads.vl:thread_serve`), and the jobs. It serves only once all its constants are made. At its end it gives back all its memory.
- **The shared mapping** is known to `compiler/native/threads.vl` alone, the module `std:native/threads`, which answers `__thread_jobs__` as the loader does elsewhere. It alone decides
  what fits there, and says so; the caller keeps the objects of results that don't.
- **A job that stops** comes to `start.vl:writeStopped` like the program, which goes to `Runtime.over` on a helper. The thread ends, its output goes nowhere, and the program goes on.
  One that stops while it makes its constants never serves (`collect.vl:SERVES_AT`).
- **The system.** No signal reaches these threads, so `onStop` and the end of a child program are the program's own. Waiting threads sleep in the system and cost no time. The
  program's end ends them all. Where the system gives no thread or no memory, there are fewer.
- **How many:** one less than the processors that the program may use, and at most 7. They start with the first call that wants them: the fourth of a loop that takes 0.1 ms, or
  the first that has gone on for 2 ms, which gives them the rest of its items ([`jobs`](core/jobs.md), "Whether it pays").

In a program that asks for no jobs there are a few words in the block that stay 0, and a question to one of them before each write of its output.

## Proof

`tests/vl/core/linked/native_threads.vl` changes the text of `threads.vl`: seven threads help with every call, are late at random and stop in the middle of some. One program
runs so at the pace of the collector that programs have and at the one that finds lost objects, another one while addresses run out, and a third one
calls `parallel` once, by the rule for long loops as it is.

## Gaps

- `background` runs its jobs on the program's own thread, and so do all jobs on macOS, whose threads only its library can make.
- What a call wrote into the shared mapping, and the heap of each thread, stay until the program ends. So a large call costs its memory once more, and once for each
  thread that reads its input.
- Each thread makes every constant that a job of the program reads.
- `vl run --profile` watches the first thread alone.
