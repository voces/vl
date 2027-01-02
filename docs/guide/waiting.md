# Waiting for answers

Some work gives its answer later: a request to a server, for example. In vl such work is a `Task<T>`. It runs already when you get it,
and gives a `T` once. `await` waits for it, and the rest of the program goes on meanwhile.

`fetch` of `std:http` gives such a task:

```vl
import { IoError, fetch } from "std:http"

function main() {
  const r = await fetch("https://example.com/")
  print(if r is IoError { r.msg } else { "\{r.status}" })
}
main().detach()
```

`await` needs a host that calls the program later: a web page, `vl run --engine=node` or a native program, and not plain `vl run`. In
the modules below, `load` is a function that gives a task, and is handed in from outside.

## One answer after another

```vl
import { IoError } from "std:fs"
import { Task } from "std:task"

type Load = (string) => Task<string | IoError>

function title(load: Load, name: string) {
  const page = await load("/pages/\{name}")
  if page is IoError { return "no page: \{page.msg}" }
  return page.slice(0, page.indexOf("\n"))
}

function main(load: Load) {
  print(await title(load, "home"))
  print(await title(load, "about"))
}

export function start(load: Load) { main(load).detach() }
```

There is no `async`. A function with an `await` in its body gives a `Task`, here a `Task<string>`, and you wait for that in turn. Where
nobody waits, as in `start`, write `.detach()`. A task on a line by itself is an error, since it nearly always means a
forgotten `await`.

If you write the result type, write `Task<string>`. An exported function that waits has to.

Write a loop for work that goes deep: a function that waits for a call of itself, as in `1 + await deep(n - 1)`, runs out of stack in
Node after about 1,500 calls if none of them has to pause.

## Several at once

A task runs from the moment you make it. So make them first, then wait:

```vl
import { Task } from "std:task"

export function both(load: (string) => Task<i32>): Task<i32> {
  const a = load("/a")
  const b = load("/b") // runs beside the first
  const x = await a
  return x + await b
}
```

The same goes for a list of them:

```vl
import { Task } from "std:task"

export function total(ids: i32[], price: (i32) => Task<i32>): Task<i32> {
  const all = ids.map(price) // all of them run
  let sum = 0
  for t in all { sum += await t }
  return sum
}
```

## What changes while you wait

Between two `await`s no other code runs, so nothing changes there unnoticed. During an `await` anything can. Two rules help:

- What you tested before is no longer known after it, if others can change it. Test again.
- A statement can't use something old. `total += await price()` is refused if `total` belongs to the module. Wait first:

```vl
import { Task } from "std:task"

let total = 0

export function add(price: () => Task<i32>): Task<null> {
  const p = await price()
  total += p
}
```

`vl check --fix` writes that line for you, unless something before the `await` in the statement has to run first.

## Ending early

`t.cancel()` ends the work. A function stops at its `await`, and nothing else of it runs. Functions that wait for `t` end as well,
since no answer will come. To clean up in any case, hang a function on the task:

```vl
import { Task } from "std:task"

let busy = false

export function save(upload: () => Task<boolean>): Task<null> {
  busy = true
  const t = upload()
  t.onEnd(() => { busy = false }) // at once, by an answer or by a cancel
  const isSaved = await t
  print(if isSaved { "saved" } else { "not saved" })
}
```

**A function that waits cleans up after itself.** When it ends, by a `return` or by a cancel, the tasks that it made and kept in its own
variables are cancelled too. A task that others may have runs on: one that you stored, returned, passed on, put in a list,
detached or gave an `onDone`. Any other function that ends cancels nothing.

**Only the last one counts.** Cancel the earlier task before you begin the next:

```vl
import { IoError } from "std:fs"
import { Task } from "std:task"

let shown: Task<string | IoError> | null = null

export function show(load: (string) => Task<string | IoError>, name: string) {
  shown?.cancel()
  const t = load("/pages/\{name}")
  t.onDone((page) => { print(if page is IoError { page.msg } else { page }) })
  shown = t
}
```

**A time limit** is a timer that cancels. What waits for `t` ends with it, so say in `onEnd` what happens then:

```vl
import { Task } from "std:task"
import { after } from "std:timer"

export function limit(t: Task<string>, ms: i32) {
  const timer = after(ms, () => { t.cancel() })
  t.onEnd(() => {
    timer.cancel()
    if t.answer() == "cancelled" { print("too slow") }
  })
}
```

## Other programs

`startProgram` of `std:process` runs a program beside yours, and its task gives what the program printed and its exit code. A server can go on
answering meanwhile:

```vl
import { IoError, ProcessOutput, startProgram } from "std:process"
import { Request, Response, text } from "std:http"
import { Task } from "std:task"

let work: Task<ProcessOutput | IoError> | null = null

export function app(q: Request): Response {
  const isBusy = work != null
  if q.path != "/work" { return text(if isBusy { "busy" } else { "idle" }) }
  if isBusy { return text("busy already", status: 409) }
  const t = startProgram("bin/work", ["--all"])
  work = t
  t.onEnd(() => { work = null })
  t.onDone((r) => {
    if r is IoError { print(r.msg) }
  })
  return text("started", status: 202)
}
```

A program that can't be started is a task that has ended already, and `onEnd` then calls its function at once. So set `work` first.

- **`cancel()` ends the program** and all that it started. They are asked to end, and a program that is still there after 5 seconds is ended by force.
  This doesn't reach what has lost its starter, as where a shell has ended and left something running.
- **The program ends with yours**, also when yours crashes. What the program started in turn can survive a crash.
- **To have it outlive yours,** use `startDetached`. It gives a process id, for `isRunning` and `sendSignal`:

```vl
import { IoError, isRunning, sendSignal, startDetached } from "std:process"

const id = startDetached("bin/work", ["--all"], output: "work.log")
if id is IoError { print(id.msg) } else if isRunning(id) { sendSignal(id) }
```

`runProgram` waits for the program, and nothing else of yours runs until then. A VL program that crashed ends with the exit code 134,
and one that stopped by itself, as where its port is taken, with 1. Of any other that a signal ended, the code is 128 and the signal's number.

## One task for many

Several functions can wait for one task, and each gets the answer. So a cache keeps tasks, not answers, and nothing is loaded twice:

```vl
import { Task } from "std:task"

const pages: Map<string, Task<string>> = Map()

export function page(
  load: (string) => Task<string>,
  name: string,
): Task<string> {
  const had = pages[name]
  if had != null { return await had }
  const t = load("/pages/\{name}")
  pages[name] = t
  return await t
}
```

If the first who asked is cancelled, the page still comes for the others, since the map has the task.

The exact rules are in [expressions.md §E18](../spec/expressions.md#e18).

## When your program is asked to stop

Ctrl-C, or the signal that a service manager sends, ends a program at once. To save something first, give `onStop` of `std:process` a
function:

```vl
import { close, serve, text } from "std:http"
import { onStop } from "std:process"
import { cancel, every } from "std:timer"

let visits = 0
function save() { print("saved \{visits}") }

const server = serve(
  (_) => {
    visits += 1
    return text("hello")
  },
  port: 8080,
)
const saver = every(60000, (_) => { save() })

onStop((signal) => { print("stopping: \{signal}") }) // "SIGINT" for Ctrl-C, or "SIGTERM"
onStop(() => {
  server.close() // the requests that have begun still get their answer
  saver.cancel()
  save()
})
```

- **The program then goes on**, and ends as ever, with the exit code 0, when nothing is left to wait for. So end your servers, timers and open
  WebSockets there. What is forgotten keeps the program until a second signal.
- **A second signal ends it at once**, but the same one within a few milliseconds is still the first. In Node, Bun and Deno signals wait while the
  program is busy: the same one again then counts as one, and the other one ends the program once your functions have run.
- **Several functions** run in the order in which you added them. If one crashes, the program ends there, with 134, so add the one that
  saves first.
- **Your functions run between two others.** A slow request or `runProgram` holds them up.
- **To wait for something,** call a function with an `await`, as in `onStop(() => { upload().detach() })`. The others don't wait for it, and the program stays
  until it is done.

A crash or `SIGKILL` calls none of them, so save now and then as well.
