# Threads of a native program (`native-threads`)

[Architecture](README.md) › `native-threads`

**Status:** partial

**Invariant.** No thread reads or writes another one's stack, block, heap or raw memory. What they share are mappings that `threads.vl` alone makes, whose words are
atomic and whose bytes belong to one thread at a time, as a word says.

## Prevents by construction

A collection that another thread's objects have a part in, and a wait for other threads before one: a reference is a distance from the start of the thread's own heap. A
module's variable that a job finds changed by another thread: all that code writes is reached through the block of the thread that runs it. A result read before all of
it is there, or an input overwritten while somebody reads it: both hang on one word each, and the rules of the shared bytes ([`jobs`](core/jobs.md)) say who writes it last. A result of a
cancelled job that reaches the program, and a mapping used after it was given back: a worker's line names each one until it is gone, and its place is used again only once the
system says that its thread is gone.

## Interface

On Linux jobs run on threads beside the program's own. [`jobs`](core/jobs.md), "Helpers", has what is the same on every host.

- **A thread is a second program in the same addresses.** All that the generated code writes hangs on `THREAD` and `HEAP_START` ([`native-code`](native-code.md)). So it has a stack, a
  block with its own copy of the module's variables, and a heap with its own raw memory and its own constants. The code and its tables are there once, and nothing writes them.
- **Start and end.** `thread_start.vl:writeThreads` writes both. A thread runs no top level: `core/closed.vl:Closed.jobs` names what it runs in place of that, the function that it
  then is in (`threads.vl:thread_serve`), and the jobs. It serves only once all its constants are made. At its end it gives back all its memory.
- **The shared mappings** are known to `compiler/native/threads.vl` alone, the module `std:native/threads`, which answers `__thread_jobs__` as the loader does elsewhere. It alone decides
  what fits in that of the loops, and says so; the caller keeps the objects of results that don't.
- **A job that stops** comes to `start.vl:writeStopped` like the program, which goes to `Runtime.over` on a helper. That tells `thread_serve` of the end, and gives back the memory. Its
  output goes nowhere, and the program goes on. A thread that has no memory for its constants ends the same way, and never serves.
- **`background` has workers**, which are other threads than those of the loops, with one job each. The program's thread keeps the jobs that wait, writes each input to a mapping of its own, and
  sleeps in its loop (`std/loop.vl`) as ever: a worker that is done writes to a file that the loop watches (`eventfd`). The state in a worker's line says who may
  read and write the two mappings and the other words. Workers have a lower priority (`setpriority`), so a long search takes no time from a frame where there are fewer processors than threads.
- **`cancel`** ends the thread of a job that runs, by a signal to it alone (64). Its code (`Runtime.ended`) drops the stack and ends the thread as above, so nothing of the job is ever finished. A worker
  lets that signal through while it makes its constants, runs a job or sleeps, not while it takes or gives back a mapping, so each is either in its line or gone. It gives back what it has as
  it ends. The next job in line gets another thread at once, up to 32 with those that end, and the program never waits for more than the last step of one.
- **The system.** No other signal reaches these threads, so `onStop` and the end of a child program are the program's own. Waiting threads sleep in the system and cost no time. The
  program's end ends them all. Where the system gives no thread or no memory, there are fewer, and with none the program runs the jobs itself, one a turn.
- **How many** of each kind: one less than the processors that the program may use, and at most 7; but always one worker. Workers start with the jobs. Those of the loops start with the first call that wants them: the fourth of a loop that takes 0.1 ms, or
  the first that has gone on for 2 ms, which gives them the rest of its items ([`jobs`](core/jobs.md), "Whether it pays").

In a program that asks for no jobs there are a few words in the block that stay 0, and a question to one of them before each write of its output.

## Proof

`tests/vl/core/linked/native_threads.vl` changes the text of `threads.vl`: seven threads help with every call, are late at random and stop in the middle of some. One program
runs so at the pace of the collector that programs have and at the one that finds lost objects, another one while addresses run out, and a third one
calls `parallel` once, by the rule for long loops as it is. A program with jobs in the background runs with seven workers that are late, stop before, in and after a job, or bring nothing,
while it cancels some. Others cancel jobs just as they are done, and run where no thread begins.

## Gaps

- On macOS, whose threads only its library can make, all jobs run on the program's own thread.
- What a call wrote into the shared mapping, and the heap of each thread, stay until the program ends. So a large call costs its memory once more, and once for each
  thread that reads its input.
- Each thread makes every constant that a job of the program reads, also the one that follows a cancelled job.
- The last input and result of a worker whose job stopped may stay until the next result or job.
- Once a worker had no memory for its constants, the program runs all later jobs itself.
- `vl run --profile` watches the first thread alone.
