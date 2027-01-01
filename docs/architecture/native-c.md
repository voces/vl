# C libraries in a native program (`native-c`)

[Architecture](README.md) › `native-c`

**Status:** partial. Built in `compiler/native/tls.vl`, `compiler/native/system.vl:writeOutside`, `std/secure.vl` and
`std/client.vl`; the gaps are below.

**Spec:** `docs/spec/std.md`, for `fetch` of `std:http`.

**Invariant.** No C code that the program calls runs on the program's stack or holds the address of an object after its call,
and every register that the program counts on is as it was when C comes back.

## Prevents by construction

An object that moves while C reads it, and a program's stack that C overruns: only `system.vl:writeOutside` leaves for C, on a
stack of its own, and no object is made before it comes back. `machine.vl:mistakeIn` refuses a function that makes one between
`__bytes_address__` and the call. A register that is kept in every function and lost in C: both follow the one list `homes.vl:SAVES`.

## Interface

- **OpenSSL.** `compiler/native/tls.vl` is the module `std:native/tls`, which serves the `__tls_*` rows of the
  [host floor](host-floor.md) with the system's OpenSSL. So the file stays static and starts without a C library, and a
  program that never opens an `https:` address needs none.
- **The system's loader.** The first `https:` address maps it into the program and has it load a program of 1 KiB from
  memory, which needs the C library and has `dlopen` and `dlsym` put where vl code finds them (`tls.vl:load`). The
  loader goes on at that program's first code, which is the program's own way back. A missing loader or OpenSSL is an
  `IoError`.
- **Calls.** `__call_c__` calls an address with five whole numbers and `__start_loader__` starts the loader; only system
  modules have them. C checks no stack limit and keeps other registers, so it runs on a stack of 1 MiB with a guard, and
  the registers of `homes.vl:SAVES` are put aside (`asm.vl:Machine.leaveTo`, `comeBack`).
- **Addresses.** C gets no address of an object but of bytes for one call, and never calls the program, so the collector
  neither runs during a call nor leaves C an address that is out of date.
- **Waiting.** OpenSSL reads and writes only in memory (`BIO_s_mem`), and `std/secure.vl` moves those bytes over
  `std:net`, so C never waits and many connections go at once.
- **Requests.** `std/client.vl` is HTTP/1.1 over `std/secure.vl`, and shares what it reads with `serve` through
  `std/message.vl`, so both refuse a body that could be read in two ways.
- A program that doesn't use this has none of its code.

## How it is checked

`tests/vl-seed/native_target.test.vl` runs `tests/vl-seed/net/fetch.vl` against a server of its own: certificates that are good, expired,
foreign and for another name, answers that break the rules, limits and cancelling; the cases that Node can do too must give the same
there. Its first request holds numbers in the kept registers. It runs a program with `fetch` in a system without a loader as well.

## Gaps

- CI only builds the ARM code of this and doesn't run it. No test there has objects that move; `scripts/native.vl -- --moves build` makes such a program.
- An address that is handed to a function which isn't copied into its caller is not followed by `mistakeIn`.
- Only the thread that the loader ran on may call C.
- A library that the loader brings along, as by `LD_PRELOAD`, may set a handler for a signal, which then runs on the
  program's stack, or start a thread.
- Where the loader gives up, as without a usable C library, it ends the program. Where it only reports, as under
  `LD_TRACE_LOADED_OBJECTS` or `LD_DEBUG=help`, it does so with code 0.
- An OpenSSL built for a C library other than that of the system's shell isn't found.
- While OpenSSL runs, a debugger and a profile see its functions without names and no callers, and an error in its code
  ends the program by a signal without a report.
