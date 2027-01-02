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

Jobs run on threads beside the program's own. [`jobs`](core/jobs.md), "Helpers", has what is the same on every host.

- **A thread is a second program in the same addresses.** All that the generated code writes hangs on `THREAD` and `HEAP_START` ([`native-code`](native-code.md)). So it has a stack, a
  block with its own copy of the module's variables, and a heap with its own raw memory and its own constants. The code and its tables are there once, and nothing writes them.
- **Start and end.** `thread_start.vl:writeThreads` writes both. A thread runs no top level: `core/closed.vl:Closed.jobs` names what it runs in place of that, the function that it
  then is in (`threads.vl:thread_serve`), and the jobs. It serves only once all its constants are made. At its end it gives back all its memory.
- **The shared mappings** are known to `compiler/native/threads.vl` alone, the module `std:native/threads`, which answers `__thread_jobs__` as the loader does elsewhere. It alone decides
  what fits in that of the loops, and says so; the caller keeps the objects of results that don't.
- **A job that stops** comes to `start.vl:writeStopped` like the program, which goes to `Runtime.over` on a helper. That tells `thread_serve` of the end, and gives back the memory. Its
  output goes nowhere, and the program goes on. A thread that has no memory for its constants ends the same way, and never serves.
- **What is asked of the system** is in one module for each, with the same functions: `thread_calls.vl` for Linux, and `mac_thread_calls.vl`, which takes its place in a program for a Mac
  (`system.vl:moduleText`). The words of each thread's line are in `thread_lines.vl`, since the code that starts and ends a thread uses some of them too.
- **`background` has workers**, which are other threads than those of the loops, with one job each. The program's thread keeps the jobs that wait, writes each input to a mapping of its own, and
  sleeps in its loop (`std/loop.vl`) as ever: a worker that is done writes to a file that the loop watches (`eventfd`, and a pipe on macOS). The state in a worker's line says who may
  read and write the two mappings and the other words. Workers have a lower priority (`setpriority`, and a class of work on macOS), so a long search takes no time from a frame where there are fewer processors than threads.
- **`cancel`** ends the thread of a job that runs, on Linux by a signal to it alone (64). Its code (`Runtime.ended`) drops the stack and ends the thread as above, so nothing of the job is ever finished. A worker
  lets that signal through while it makes its constants, runs a job or sleeps, not while it takes or gives back a mapping, so each is either in its line or gone. It gives back what it has as
  it ends. The next job in line gets another thread at once, up to 32 with those that end, and the program never waits for more than the last step of one.
- **The system.** No other signal reaches these threads, so `onStop` and the end of a child program are the program's own. Waiting threads sleep in the system and cost no time. The
  program's end ends them all. Where the system gives no thread or no memory, there are fewer, and with none the program runs the jobs itself, one a turn.
- **How many** of each kind: one less than the processors that the program may use, and at most 7; but always one worker. Workers start with the jobs. Those of the loops start with the first call that wants them: the fourth of a loop that takes 0.1 ms, or
  the first that has gone on for 2 ms, which gives them the rest of its items ([`jobs`](core/jobs.md), "Whether it pays").

**On macOS** only the system's library may make a thread, and it must end as the library has it, and be waited for, or what the library holds for it is never given back.

- **Start and end.** `pthread_create` calls `thread_start.vl`'s code as a function of C, on a small stack of the library's, where all its functions run. The thread still has its own stack and block for vl, which
  the program makes before. It ends as that function returns, with the registers and the stack pointer that C left there.
- **The ender** ends the jobs that are cancelled. A signal isn't used: one that comes inside a function of the library would leave its locks held. The ender is one more thread, which starts with the first worker, sleeps until it is needed,
  and has no heap. It stops the worker, and if the worker is in the program's own code and may be ended, it has it go on at `Runtime.over`. Then it waits until the thread is gone, and frees its place.
  The program's thread only wakes it, as a busy Mac can take milliseconds to stop a thread.
- **Two words say when.** `MAY` is 1 where the worker may be ended: as it makes its constants, runs a job or sleeps. `LOST` is 1 once its job is cancelled. A worker sets `MAY` and then looks at `LOST`, and the ender
  looks at `MAY` only while the worker stands still. So either the ender moves it, or it finds `LOST` by itself. While `MAY` is 1 the only call of the library is the wait. A place is free once its thread is joined and its words are 0, the first word last.
- **Waiting** is by a semaphore of the system for each thread. It counts, so a wake that comes before the wait isn't lost.
- **A fault** in a thread ends the program: the signals for that are the only ones that a thread lets through.

In a program that asks for no jobs there are a few words in the block that stay 0, and a question to one of them before each write of its output.

## Proof

`tests/vl/core/linked/native_threads.vl` changes the text of `threads.vl`: seven threads help with every call, are late at random and stop in the middle of some. One program
runs so at the pace of the collector that programs have and at the one that finds lost objects, another one while addresses run out, and a third one
calls `parallel` once, by the rule for long loops as it is. A program with jobs in the background runs with seven workers that are late, stop before, in and after a job, or bring nothing,
while it cancels some. Others cancel jobs just as they are done, and run where no thread begins.

## Gaps

- On macOS the library keeps a little for each helper of a loop whose job stopped, at most seven, until the program ends.
- CI runs no program on a Mac. Nothing in the repository delays the ender between its steps, and the test where addresses run out is for Linux alone.
- What a call wrote into the shared mapping, and the heap of each thread, stay until the program ends. So a large call costs its memory once more, and once for each
  thread that reads its input.
- Each thread makes every constant that a job of the program reads, also the one that follows a cancelled job.
- The last input and result of a worker whose job stopped may stay until the next result or job.
- Once a worker had no memory for its constants, the program runs all later jobs itself.
- `vl run --profile` watches the first thread alone.
