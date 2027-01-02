# C libraries in a native program (`native-c`)

[Architecture](README.md) › `native-c`

**Status:** partial. Built in `compiler/native/c.vl`, `mac_c.vl`, `tls.vl`, `sqlite.vl`, `signature.vl`, `library.vl` and `system.vl:writeOutside`, and in `std/secure.vl`,
`std/client.vl`, `std/sqlite.vl`, `std/signature.vl` and `std/c.vl`; the gaps are below.

**Spec:** `docs/spec/std.md`, for `fetch` of `std:http`, for `std:sqlite`, for `std:signature` and for `std:c`.

**Invariant.** No C code that the program calls runs on the program's stack or holds the address of an object after its call,
and every register that the program counts on is as it was when C comes back.

## Prevents by construction

An object that moves while C reads it, and a program's stack that C overruns: only `system.vl:writeOutside` and, for the calls of `std:c`, `writeCallWith` leave for C, on a
stack of its own and with the same way back, and no object is made before it comes back. `machine.vl:mistakeIn` refuses a function that makes one between
`__bytes_address__` and the call, one that stores the address, and one that returns it, alone or in a record, or hands it to a function that makes an
object itself or by one that it calls (`Chain.makes`), but see Gaps. One public key checked as another: no number stands for a key, and no list that may change. A register that is kept in every function and lost in C: both follow the
one list `homes.vl:SAVES`.

## Interface

- **Libraries.** `compiler/native/c.vl`, or `mac_c.vl` on macOS ([`native-macos`](native-macos.md)), is the module `std:native/c`, which alone loads C, and calls it for all but `std:c`. Each module of
  `check_intrinsics.vl:LIBRARY_MODULES` serves the rows of one prefix of the [host floor](host-floor.md) with one library: `tls.vl`
  the `__tls_*` rows with OpenSSL, or LibreSSL on macOS, `sqlite.vl` the `__sqlite_*` rows with SQLite, and `signature.vl` the `__signature_*` rows with OpenSSL. Above the rows there are numbers and bytes, never
  an address, so what a program passes to a row can't reach memory that isn't the library's. `std:c` is the exception (below). The file stays static and starts
  without a C library, and a program that never uses one needs none.
- **The system's loader,** on Linux. The first use maps it into the program and has it load a program of 1 KiB from
  memory, which needs the C library and has `dlopen`, `dlsym` and `dlerror` put where vl code finds them (`c.vl:load`).
  The loader goes on at that program's first code, which is the program's own way back.
- **Errors of loading,** on Linux. A loader that finds something missing or wrong ends the program that it runs in, and a library can do
  that too. So a copy of the program first loads and starts each library (`c.vl:tried`), for 5 seconds at most, and what the
  loader says there, or that the copy crashes, hangs or can't be made, is an error that the program gets. No failure is kept: each later use tries again,
  in which time the program does nothing else. Once C runs and the program has more than one thread, no copy is made, since a lock that another thread holds would stay shut in it.
- **Calls.** `__call_c__` calls an address with five whole numbers and `__start_loader__` starts the loader; only system
  modules have them. C checks no stack limit and keeps other registers, so it runs on a stack of 8 MiB with a guard, and
  the registers of `homes.vl:SAVES` are put aside (`asm.vl:Machine.leaveTo`, `comeBack`). Where the program's own stack
  stands is kept behind that guard, so neither the loader nor a library that it brings along gets to see it. `system.vl:WAY_BACK` says
  where, and `c.vl:load` and `mac_c.vl:newStack` ask for it to lay out the stack.
- **Libraries of the program's own.** `openLibrary<T>` of `std:c` makes a function of vl for each field of `T`, by matching on the
  field's type, so what C has no form for is refused where the program opens the library. `library.vl` opens the file and finds
  the addresses. A call is `__c_call__`, which `core/floor.vl:callOfC` turns into a host function with a letter for each argument in its name:
  `b`, `h`, `w` and `l` for whole numbers of 1, 2, 4 and 8 bytes, `s` and `d` for floats, `p` for a list. From the letters alone
  `system.vl:callWith` puts each argument where C looks for it: in a register of its kind, or on C's stack, where macOS packs them.
  A type made by `new` counts as what it was made from, on the way in (`cKind`) and out (`std/c.vl:result`, which refuses one that it has no arm for): std alone may ask for that by the
  pattern `Named<infer U>`, and for a function's parameters and result by `(a: infer A) => infer R`. There is an arm for each number of parameters, as no type
  stands for a list of them.
  Only the last step takes the address of a list, and no object is made between that and C's first instruction.
- **What the types can't show.** The program declares C's functions, and C can write anywhere. `readAt` refuses a `flat type`
  whose fields stand elsewhere than in C (`core/flat.vl:unlikeC`); what goes through a `Buf` isn't checked. `std/c.vl` stops the program where C gives null that isn't
  declared, or an address in a list, or behind the last `Buf` in raw memory, where only texts for calls have been. Those begin 8 bytes further on, as C may give the end of a `Buf`.
  It isn't refused once a new `Buf` lies or ends there, or where C leaves it in a struct. C writes only to a `Buf`, which is raw memory and never moves.
- **Floats.** C takes an `f64` in a register of its own, so `writeOutside` puts the bits of the third argument there too, and keeps
  what is in that register when C comes back behind the way back, for `c.vl:floatGiven`.
- **Addresses.** C gets no address of an object but of bytes for one call, and never calls the program, so the collector
  neither runs during a call nor leaves C an address that is out of date.
- **Time limits.** SQLite asks a function between its steps whether to stop. That is `asm.vl:Machine.isLate`, a few instructions that
  have the system read the clock and are no code of the program's, so the line above holds. Where the system refuses to tell the time, it is late.
  Between the statements of a script `sqlite.vl:onTime` asks the same, and the wait for a lock is no longer than the time left.
- **One statement.** SQLite runs many a `pragma` as soon as it reads it. So `sqlite.vl` itself finds that more follows a statement,
  before SQLite reads that, and for a pragma before SQLite reads anything. A lone pragma that gives an error, or stands behind
  `explain`, may have done its work all the same.
- **Versions.** SQLite swaps nothing in silence from version 3.20 on, where it tells that it has made a statement anew, and
  `sqlite.vl:load` refuses an older one.
- **Signatures.** `signature.vl` holds at most 100 keys of OpenSSL's, and frees the one that was used longest ago. Each is found by the
  bytes that it was read from, of which the map has its own copy. `std/signature.vl` gives
  it a key only from the two numbers, which `derPublicKey` takes out of the bytes: it refuses weak ones and writes the bytes anew, so
  OpenSSL reads none that a program passes. A key that isn't held, as it was
  used too long ago or made by hand, goes that way too when it's used. Before the first key, the program checks a known signature of each
  kind, and so does the copy where there is one. A library that takes a wrong one isn't used. What is wrong with a signature is forgotten after each
  check, as `tls.vl` reads the same list of errors.
- **Waiting.** SQLite waits for its files, and the program with it. OpenSSL reads and writes only in memory (`BIO_s_mem`), and `std/secure.vl` moves those bytes over
  `std:net`, so many connections go at once. `connect` of `std:websocket` is over it too.
- **Requests.** `std/client.vl` is HTTP/1.1 over `std/secure.vl`, and shares what it reads with `serve` through
  `std/message.vl`, so both refuse a body that could be read in two ways.
- A program that doesn't use this has none of its code.

## How it is checked

`tests/vl-seed/native_target.test.vl` runs `tests/vl-seed/net/fetch.vl` against a server of its own: certificates that are good, expired,
foreign and for another name, answers that break the rules, limits and cancelling; the cases that Node can do too must give the same
there. Its first `https:` request holds numbers in the kept float registers. The program runs in a system without a loader as well, in
one where the loader has no C library, and where the loader is asked only to report. The same file runs `tests/vl-seed/sqlite/sqlite.vl`:
values of each kind there and back, floats kept in registers over calls, every kind of error, transactions, locks and time limits. `tests/vl-seed/net/wss.vl` opens WebSockets through the first server, natively alone.
`tests/vl-seed/signature/signature.vl` checks keys and signatures of Node's, good and changed, more keys than are held, and some of Project
Wycheproof's. It makes a key by hand and changes its bytes afterwards. Stand-ins for OpenSSL that take any signature, or any of RSA, or crash give errors, and one program
has `https:` between two checks.
`tests/vl-seed/c/calls.vl` calls a library of its own, `calls.c`, with each kind of argument and result, sixteen of mixed sizes at once, and the mistakes
that only a call shows; `tests/cases/std/c-refused.vl` has those that the compiler refuses.
Two stand-ins for SQLite, an older one and, on Linux, one that crashes, give errors. `tests/vl/native/machine.test.vl` has the check on addresses.

## Gaps

- No test that calls C has objects that move; `scripts/native.vl -- --moves build` makes such a program.
- C can't call the program, and `std:c` has no whole structs as arguments or results, no functions with any number of arguments and no `errno`.
- C prints without waiting (`library.vl` sees to it), so its lines stand in order with the program's. But the program doesn't end as C does: what a library asks for
  with `atexit` never runs, and what it holds back for a file of its own is lost.
- Only the thread that the loader ran on may call C.
- A library that the loader brings along, as by `LD_PRELOAD`, may set a handler for a signal, which then runs on the
  program's stack, or start a thread.
- The check on addresses doesn't follow one through a function that makes no object and gives it back, as C's `memcpy` does. No
  system module keeps what such a call gives.
- Where the system lets the program make no copy of itself, as with a limit on processes, no library can be used. Where it has no
  `pidfd_open`, as before Linux 5.3, the copy has no limit of time. What goes well in the copy and wrong afterwards isn't
  caught, nor is a library that crashes as it opens or is first tried while the program has other threads. A library of `LD_PRELOAD` starts in the copy too, so twice.
- A library of `std:c` that is opened first and brings its own `libcrypto.so.3`, or the like for `libssl` and SQLite, leaves that one for
  `std:signature`, `https:` and `std:sqlite` too, as the system's loader has one library of a name.
- One step of SQLite's can take longer than a limit of time, which then is only missed.
- An OpenSSL built for a C library other than that of the system's shell isn't found.
- While OpenSSL runs, a debugger and a profile see its functions without names and no callers, and an error in its code
  ends the program by a signal without a report.
