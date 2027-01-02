# The host floor (`host-floor`)

[Architecture](README.md) › `host-floor`

**Status:** partial

**Invariant.** Every host-floor import (the `__fs_*`, `__args_*`, `__env_*`, `__proc_*`, `__io_*`,
`__wasm_*`, `__net_*`, `__timer_*`, `__thread_*`, `__websocket_*`, `__http_*`, `__tls_*` and `__sqlite_*` rows beneath `std:fs`, `std:args`, `std:env`, `std:process`, `std:io`, `std:wasm`, `std:net`, `std:timer`, `std:thread`, `std:websocket`, `std:http` and `std:sqlite`) is one row of `FS_FLOOR` in
`compiler/check_intrinsics.vl`: a name and a signature. Each host serves a subset of those names,
each with its row's signature and nothing else, and refuses at load a module that imports a row it
does not serve, naming the module the row's prefix names. A row's prefix names its module (`__fs_` is `std:fs`,
`__args_` `std:args`, `__env_` `std:env`, `__proc_` `std:process`, `__io_` `std:io`, `__wasm_`
`std:wasm`, `__net_` `std:net`, `__timer_` `std:timer`, `__thread_` `std:thread`, `__websocket_` `std:websocket`, `__http_` and `__tls_` `std:http`, `__sqlite_` `std:sqlite`), so a host that refuses a row names the module from the row alone.

## How it works

**One producer.** `FS_FLOOR` is the table. The checker and emitter read it through the
`fsIntrinsic*` predicates; import indices are assigned over the slots a compile uses, so a row's
position in the table is not part of any emitted module. A compile uses a slot when a call in
code that is reached names it: a program declares exactly the rows its reachable code calls, never a row of an imported module's
unreached export ([STD2.7](../spec/std.md#std2-7)). `build.rs` reads the same table into
`FLOOR_SIGS` for the native host.

**The readers.** `HOST_FLOOR` in `scripts/vl-host/src/main.rs` (name, handler), the shim's
`floor` object and `NEEDS` in `scripts/vl-host/src/engine_shim.mjs`, and `deno_permissions` in
`js_engine.rs` with its copy `denoAllows` in `tools/vl/engine.vl`. The host agreement test and the engine test refuse a name only one side holds; the shim's
`withheld` set (the `__wasm_*` rows) counts as held, and the shim serves the loader every row but
those and the ones marked `native` or `loader`, so the loader refuses a `std:wasm` module at load. The plain JS loader (`runtime/loader.js`)
serves the rows marked `loader` or `everywhere`, to which the engine test holds it: `__timer_next__`, the `__websocket_*` rows and the `__http_*` rows (below), and
those of `std:io`, `__io_write__` on its line sinks and `__io_read__` from its `stdin`
option. It refuses a module that imports any other row before it runs, naming the module the row's
prefix names through `FLOOR_MODULE` ([STD2.7](../spec/std.md#std2-7)), which reads the
prefix convention; the engine test refuses an `FS_FLOOR` prefix `FLOOR_MODULE` lacks. A native program has no host:
`compiler/native/linux.vl` exports a function for each row but those of `std:wasm` and those marked `loader`, and the modules of `check_intrinsics.vl:LIBRARY_MODULES` the `__tls_*` and `__sqlite_*` rows, which
`tests/vl/core/linked/native_host.vl` checks, and one at other types than its row's is never called
([native-code](native-code.md)).

**Rows of native programs.** A row marked `native` is served by `compiler/native/linux.vl`, `tls.vl` or `sqlite.vl` alone. The `vl`
binary refuses a program that imports one and names `vl build --target=linux-x64`, with the module's name cut
from the row's (`main.rs:register_fs_imports`); the loader, and so the shim, does too, by `FLOOR_NATIVE`, which
the engine test holds to the mark. The checks of the other hosts' tables leave these rows out by that mark. `std/loop.vl` is the
code above them: it keeps the sockets and timers, and in a native program `run` calls the program until none is left. A socket is
known by a number that is never given twice, so what the system tells of one that is closed reaches no other.
The compiler calls `run` after the last top-level statement of a program that reaches a function of that module
(`compiler/core/module.vl:walkProgram`), so no other program changes. Only std may import it:
a module `std:…`, or a file of the checkout's `std/` (`driver.vl:modVisit`). This keeps out an event of a closed
socket that reaches the one that got its number, a program with timers that ends without running them, and a
call of the program's while its top-level code runs.

**Later calls on the host's event loop.** A JavaScript host can't be made to wait. So in a program that reaches
`std/loop.vl` and doesn't hold `compiler/native/linux.vl`, the compiler calls `begin` in place of `run`, and the wasm module exports `turn` of that module as `__vl_turn__` (`compiler/core/host_entries.vl:turnHelper`). `turn` calls
what is due, by the same function as `run`, and returns. By the row `__timer_next__`, marked `loader`, std says in how many milliseconds
`turn` is to be called next: behind the top-level code, at the end of each `turn`, and when code that an export runs makes
or cancels the first timer. `runtime/loader.js` keeps one `setTimeout` for it, and calls `turn` from there and when something comes of its sockets and requests, never while code of the program runs. After an error in `turn` it doesn't
call it again. This keeps out a call into the program while its code runs, and an order of timers that differs by host,
since `std/loop.vl` alone orders what is due.

**Sockets of the host's.** A page has no TCP connections, only whole WebSockets, so `connect` of `std:websocket` has two bodies:
one over `std:secure`, and one over the `__websocket_*` rows, marked `loader`. `__is_native__()`, a boolean that is known at compile time and that only std may ask,
picks one, and `compiler/core/stmts.vl:armWhere` leaves the other out of the program, with the rows that it needs. The loader
(`runtime/loader.js:hostThings`) keeps what happens to its sockets in a queue and calls `turn`, which has std take the events
one by one (`std/loop.vl:eachTurn`). A turn takes those that were there when it began. So no event of a socket calls into the program by itself, and none comes inside a call. An open
socket keeps `vl.ended` waiting, as a timer does.

**Requests of the host's.** `fetch` of `std:http` has two ways to ask in the same manner: `askHost`, over the `__http_*` rows, marked `loader`, and in a native program `std/client.vl:ask`, over `std:net` ([native-c](native-c.md)). `__http_begin__` gives the host all of a request
at once, and the whole answer, or why there is none, comes back as one event, by a queue of the same kind (`runtime/loader.js:hostRequests`). The
loader counts the body while it comes and ends a request that passes the limit; std has the time limit, as a timer of `std:loop`. `__http_abort__` ends a request
by its `AbortController`. Headers cross as their bytes, which a host's own text has one to a character, and a line feed separates
them: `std/http.vl:headOf` refuses a control character in any part.

**Programs beside this one.** `startProgram` of `std:process` is over the rows marked `later`, which a native program and the shim have. `__proc_begin__`
gives a program a number, and `__proc_step__` moves its input and output and says whether it has ended. In a native program the number is a
file that a poll can read when there is something to do (an epoll file over its pipes and its process), so `std/loop.vl:hold`
waits for it as for a connection, and `__proc_spawn__` is the same steps with a wait of its own (`compiler/native/linux.vl:begin`, `step`). The shim has Node's events for
that: it keeps what came, and when a program ends it calls `turn`, by the loader's `waitFor`, and std asks for each that it waits for (`std/process.vl:whenOver`).
A native program has the system end its child with it (`PR_SET_PDEATHSIG`); the shim starts a shell for each that waits on a pipe from the engine and ends the child when that closes, so it works however
the engine ends and while the program is busy (`engine_shim.mjs:tie`). To cancel, both find what the
child started by the parents in `/proc`, or in the shim by `ps` under Deno, which withholds that, and outside Linux, and not by a process group, since a group of its own would take it out of the
reach of Ctrl-C.

A host signals the process of such a program only until it has asked the system for that process's end, since the id can be another's
after that. What the program started may hold its output open longer, so the end of the process and the end of its output are two facts in each host.

**Signals that the program hears.** `onStop` of `std:process` is over `__proc_heard__`, which std asks in each turn and once more before the
program ends (`std/loop.vl:takeIn`). In a native program for Linux ([macOS](native-macos.md) has its own way) the system calls a few instructions of our own for a signal (`compiler/native/system.vl:writeSignalled`), which
have it do the usual for the next one, also while the program is busy, and mark the action of the one that came. They write only where
the system tells of the signal, since C may have the stack's register just then ([native-c](native-c.md)). So the system
itself keeps which came, and `compiler/native/linux.vl:heard` asks for it. While the loop looks and begins to wait, `net_wait` holds both signals back, so
that none comes unseen between the two. The shim has Node's events. A `vl run` that started an engine passes on what another process sends
it, and waits for the engine (`js_engine.rs:run_through`, `compiler/native/linux.vl:passStops`); Ctrl-C reaches both by itself. If the signal ends the engine, `vl`
ends by it too, so that a shell stops a loop around it.

What stops a whole group of programs sends a program the signal twice within microseconds, as `timeout` does, so the same one counts
once: for 10 ms in a native program, and for 50 ms in `vl` and the shim. An engine gets what goes to a group from the sender and from `vl`,
however far apart. So `vl`, which gets each signal once, counts them, and ends the engine at a second one, and it leaves the
file `passed` before it passes one on, by which the shim knows that one copy is to come. A copy that ends the engine on its way out
changes nothing, since the shim has left the exit code in `ended`.

**How a program ends.** A trap and a full memory give 134 (`compiler/native/start.vl:TRAP_CODE`, `main.rs:EXIT_TRAPPED`, `engine_shim.mjs:reportTrap`, and `tools/vl/native.vl:runModule` for an engine that it
starts); output that can't be written gives 1 on each.

**A build for a host.** `vl build --target=browser` and `--target=node` refuse a program that needs a row which
`runtime/loader.js` lacks: one marked neither `loader` nor `everywhere` (`compiler/core/host_calls.vl:lackingCalls`). The build
finds the rows as the import section does, by `compiler/core/hosts.vl:floorSlot` of what the instances that run call, so an
`extern` of a row's name is none. `compiler/core/host_calls.vl:lackingCalls` goes from the functions of std that call such a row
to the calls in the program's own code. Of several rows that a call needs, it names one marked `native` if there is one, since no
host can provide that. It goes by what the program can reach before `-O`, so that a flag doesn't change which programs are
refused; so it also refuses some whose `-O` module has lost the call and would load. A native program needs no such search:
std takes another way there for what a row marked `loader` is for.

**One errno, one capture.** `__fs_errno__` reads the last failure. A wasm import answers one
value, so a call with several results answers one and leaves the rest in a per-instance cell read
by a second row (`__proc_out__`, `__proc_err__`, `__proc_cpu__`), cleared at the start of each
spawn.

**Encoded blocks.** A spawn's argv is NUL-separated; its environment edits are NUL-separated
entries, `NAME=VALUE` to set and a bare `NAME` to remove; an empty block is "none". std refuses a
value the block cannot carry before the host sees it, so every host reads the same grammar.

**Bytes the engine takes only as text.** The JS engines hand a program its arguments and variables,
and take a child's arguments, working directory and variables, as text. The native host passes the
program's arguments, and each variable whose value is not UTF-8, to the shim as bytes, so `std:args`
and `std:env` answer as they do on wasmtime. Bun starts without the `.env` and `bunfig.toml` it
would read from the working directory. Going the other way the shim answers `EILSEQ` for bytes
that are not UTF-8, never another name; Node and Bun open such a path as its bytes, except in
`__fs_mkdirs__` and `__fs_rmtree__`. Every decoder keeps a leading byte order mark.

The rows of one prefix are all marked `native` or none is, since the loader tells them by prefix.

## Prevents by construction

- **A host function that only some hosts know of**, or know at another signature: each reads the one table.
- **A program that fails in the middle of its work for want of a host function:** it is refused at load, by the module's name.
- **A build for a host that passes a program which the host refuses at load:** both go by the rows that the running code calls.
- **A signal from `cancel()`, or at this program's end, to a process that got the id of a child that has ended:** each host keeps
  the id by not asking for the end, or tests that it hasn't. Only the shell that ends a program after its engine can't test it, so the id is unprotected for the moment between the two ends.
- **A signal that comes while the loop looks for one or begins to wait, or during the last call:** both signals are held back until the system waits, and the loop asks
  once more before it ends.
- **A call into the program while its code runs, and an order of timers that differs by host:** the host only calls
  `turn`, and `std/loop.vl` alone orders what is due.

## Interface

- **Producers:** `compiler/check_intrinsics.vl:FS_FLOOR`, the rows with their marks; `compiler/core/module.vl:walkProgram`,
  the call behind the top-level code and `Walked.turn`; `std/loop.vl:tellHost`, when the host is to call next;
  `std/websocket.vl:takeEvents`, `std/http.vl:takeAnswers` and `std/process.vl:whenOver`, the calls for a host's sockets, requests and programs; `__proc_heard__`, by `linux.vl:proc_heard` and the shim's `onStop`, for
  `std/process.vl:onStop`;
  `runtime/loader.js:waitFor`, by which a host's own rows keep the program open and have `turn` called;
  `compiler/core/walk_state.vl:isForNative`, whether a program is a native one, for `__is_native__` and the choice between `run` and `begin`.
- **Readers:** the checker and the emitter through `fsIntrinsic*`; `scripts/vl-host/build.rs` and
  `main.rs:register_fs_imports`; `runtime/loader.js`; `engine_shim.mjs`; `compiler/core/program.vl`, which writes the export;
  `compiler/core/unit.vl:importsOf` and `compiler/core/host_calls.vl:lackingCalls`, by `floorSlot`.

## How it is checked

- `tests/vl/host_agreement.test.vl` and `tests/vl/engine.test.vl` hold each host's names to the table, by the marks.
- `tests/vl/build_target.test.vl` builds programs for a page and for Node.
- `tests/vl/core/linked/native_host.vl` holds `compiler/native/linux.vl` to it.
- `tests/node/loader.ts` and `tests/vl/engine.test.vl` run timers, WebSockets and requests under JavaScript, `tests/vl-seed/native_target.test.vl`
  in native programs; `tests/vl/support/processes.vl` has the programs that start others, for all hosts.

## Gaps

- The `vl` binary's wasmtime host serves no row marked `loader`, so it refuses a program with timers, `connect` or `fetch`, and names `--engine=node`
  and the native build. A loop in the host that calls `__vl_turn__` would close it. Until then no host runs a program with both `std:timer` and `std:wasm`, and each names
  another one. `vl test` names `--engine=node` too, which it doesn't take.
- The two bodies of `connect` can drift. Only the one over `std:net` sends pings, keeps to `maxMessageBytes`, gives a server 20 seconds to
  agree, and ends a connection whose server takes too little of what waits, or leaves it open behind its own goodbye. Where a server never answers a goodbye, std tells the
  end after 2 to 3 seconds, but Node has no call that cuts the connection, so a Node process stays alive until the server does.
- No test holds that std has a native way for each row marked `loader`. A program that reached one without would be refused by the row's name.
- The two ways of `fetch` can drift. `tests/vl-seed/net/fetch.sh` asks the same under Node and natively, and compares; no page is asked.
- `std/http.vl:admit` has the loop pause a listener by the private `source` of `std:net`, as `net.vl:rest` does. Exports
  of `std:net` that pause and resume a listener would give this one place.
- The host agreement test checks names only; a row's permission entry in `NEEDS`, `deno_permissions` and `denoAllows` is
  hand-listed, so a new row can miss one. A host test that runs every row's std export on each
  engine would close it.
- What a program of `startProgram` started survives a crash of the starter. So does a program that takes another user's rights, such as `sudo`: the system
  then forgets that it was to end with a native starter. On Windows the program itself survives an engine that ends without calling its `exit` handlers.
- A system older than Linux 5.3 has no file for the end of a process (`pidfd_open`). A native program there waits for a child's end once its output is closed, and does nothing else meanwhile.
- Where the loop has no room to watch one more file, a native program ends the child it has just started and tells the error, but keeps its files until it ends itself.
- Node, Bun and Deno don't say at once why a program didn't start, so the shim starts it again for the reason, and ends it after a millisecond if it does start then.
- No test presses Ctrl-C in a terminal.
- A first signal to the engine's process and a later one to `vl`, or the other way round, count as one. Where the engine is a script that starts the real one as its child, a signal reaches only the script.
- `vl run --engine` ends by SIGINT or SIGTERM where the engine's code is 130 or 143, so also where the program itself calls `exit` with one of them.
- A native `vl run --engine` that gets a signal between the start of the engine and `passStops` ends alone. A program that was started with a signal ignored, as a
  shell script does with SIGINT for what it starts with `&`, hears it all the same after `onStop`.
- A cancel ends by force only the program itself and what is below it then: something that ignores the first signal and has lost its starter stays. On Windows it reaches only
  the program itself, and `isRunning` and `sendSignal` stop the program with an error under `vl run`.
- Where the shim needs `ps` and finds none that it can use, a cancel reaches only the program itself, and a program that has ended counts as running until its starter has waited for it.
- `vl run` has no `startProgram` and no `onStop`, for the reason that it has no timers.
- Child CPU time is unmeasured on the JS engines (`__proc_cpu__` answers -1, std's `null`).
- On Node and Bun a child inherits a variable that is not UTF-8 with U+FFFD in its place, and one
  ended by a signal the engine does not name (a real-time one) answers 128. Node and Deno run an
  executable file with no `#!` line through `/bin/sh`; wasmtime does so only for a command with no
  `/` when the spawn edits `PATH`, and Bun never does. Bun drops a child's variable named
  `__proto__`.
- Deno gives no reason for a spawn that fails other than `ENOENT`, a withheld `--allow-run` among
  them, and loses the status and output of a child that leaves its input unread or ends by a signal
  it does not name; each answers `EIO`. Its directory listing alters a name that is not UTF-8.
- `ensureDir` through a link that leads nowhere is `EEXIST` on wasmtime and `ENOENT` on Node and
  Bun, `removeFile` on such a link with a last `/` is `ENOTDIR` and `ENOENT`, and Deno resolves `..`
  in `ensureDir`'s path by spelling.
- A JS engine keeps at most 1 GiB of a child's output: more is an `IoError`.
- The native host reads a standard input open only for writing as empty, and it and Deno drop output
  to a standard output open only for reading, where STD3.6b ends the program with the
  reason.
- A JS engine's call stack holds fewer frames than wasmtime's, so a deep recursion can trap there
  alone.
