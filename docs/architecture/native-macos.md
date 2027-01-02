# Machine code for macOS (`native-macos`)

[Architecture](README.md) › `native-macos`

**Status:** partial

**Invariant.** A program for macOS reaches the system through functions of `libSystem` alone, never by the number of a system
call, and what surrounds such a call sees nothing but what a system call does.

## Prevents by construction

A program that a later macOS breaks: Apple keeps the functions of its library and not the numbers of its system calls. A
value lost in a call of C: one routine makes all those of `libSystem`, but for those of two functions that C itself calls, for a signal and for SQLite's time limit (`arm64_mac.vl:onSignal`, `isLate`), and keeps every register that C may change but the one with the result
and two that `Machine.system` gives up on every system, so the collector has to know of no such call. Other libraries are called by `system.vl:writeOutside`, as on Linux. An error missed: that routine turns C's
-1 and `errno` into the number below 0 that the shared code reads on Linux. A number of Linux in the code for macOS: what is
written for Linux alone is taken out whole, and the values that differ are named in one list. A test fails for a constant of the shared code that is neither there nor
listed as the same on both.

## Interface

- **The machine.** `compiler/native/arm64_mac.vl:ARM64_MAC` is ARM's operations with macOS as their
  `System` (`arm64_machine.vl:armUnder`).
- **Calls.** A number in `Machine.calls` is one of `arm64_mac.vl:FUNCTIONS`, with `SHORT` where the function gives an `int`,
  whose upper 32 bits C leaves open, `REASON` where it gives the error itself, and `THIRD` where its first argument behind a `...` is
  the third; that argument is on the stack too, where Apple's C looks for it. A function has at most six arguments. `Machine.system` calls the routine that `finish` writes, which takes the address from a table behind the code. The
  arguments are in C's registers already. Every register that vl code keeps over a call is one that C keeps.
- **std's system module.** `compiler/native/linux.vl` is written for both systems. What stands below its heading "Linux alone" is
  for Linux, and `compiler/native/mac.vl` has the same functions for macOS below its heading "macOS alone".
  `system.vl:moduleText` puts the one in place of the other, and the machine's `constants` in place of Linux's numbers.
- **Waiting** is by `kqueue`, which tells of reading and writing apart; `waitIn` makes one piece of news of both, in the form that
  `epoll` has. The end of a program is a queue of its own, which stays ready.
  A queue that is watched by another one seems ready until it is asked again, so `linux.vl:step` asks it each time before it waits on.
- **Other programs** start by `posix_spawn`. macOS can't end a program together with the one that started it, so for a "tied" one a
  shell waits at a pipe that closes with this program, and then ends the other.
- **Signals that the program hears** ([`host-floor`](host-floor.md)) come to a function of C, `arm64_mac.vl:onSignal`, which has the next one end the program.
  Which one came is told by a `kqueue` that `mac.vl:hear` makes and that ends the loop's wait too, so no signal is held back.
- **`vl` itself** is the same program as on Linux (`tools/vl/native.vl`), which asks the system module's `IS_MAC` what it makes. A
  program of `vl run` takes its place by `posix_spawn` with `POSIX_SPAWN_SETEXEC`, which keeps the process. macOS starts nothing from memory,
  so the program is a file in the temporary folder for a moment, and a shell removes it as soon as the program stands in the place of `vl` (`mac.vl:become`).
- **Other libraries** ([`native-c`](native-c.md)): `compiler/native/mac_c.vl` stands in for `c.vl`. Every program has `dlopen` there, which
  says what is wrong with a library in place of ending the program, so none is tried in a copy first. `std:c` looks beside the program and in the `Frameworks` of its `.app`, where `X.framework` stands for the file `X` in it, then in `/Library/Frameworks`, in the folders of Homebrew and in `/usr/lib` (`mac_c.vl:placesOf`). Only a program in `Contents/MacOS` counts as one of an `.app`. C runs on a stack of 8 MiB with a guard,
  as on Linux, and the processor's stack pointer is the system's again when it comes back. `tls.vl` and `sqlite.vl` are the same files for both, and call `/usr/lib/libssl.48.dylib` or its successor and `/usr/lib/libsqlite3.dylib`.
- **The library's stack** is the one that the system gave, by the processor's own stack pointer, which vl code
  never uses. The first code leaves itself 1 KB there, until the program has made its own (`checkProcessor`). x18, which belongs to
  macOS, is never used.
- **The file.** `compiler/native/macho.vl:machoFile` writes the headers, the code from byte 4,096 on with zeros up to a page of 16 KB, a page that
  the system's loader fills with the addresses of `FUNCTIONS` and then makes read-only, and what tells the loader so. It
  asks for macOS 11 or later, and runs at any address. The programs of `tests/cases` were compared on macOS 26.
- **The signature** is a SHA-256 of each 4 KB, as Apple's linker makes one without a key. It needs no tool and names nobody.
  Its identifier is `vl` in every program.

## Proof

`tests/vl/native/macho.test.vl` reads a file back by the format's rules and has `sha256sum` make the digests again.
`vl run scripts/native.vl -- --macos pack <folder>` writes the programs of `tests/cases`, each with the output, the errors
and the exit code of the x86-64 one, to compare on a Mac; with `--moves` every object moves at each allocation.

## Gaps

- `https:` and `wss:` addresses check certificates against the issuers of `/etc/ssl/cert.pem`, not against what the keychain trusts.
  LibreSSL also takes certificates with keys of 1,024 bits or signed with SHA-1, which newer versions of OpenSSL refuse. A server with TLS 1.2 may ask to
  agree anew in the middle of a connection, which LibreSSL can't refuse: what the program sends before both have ends the connection. macOS 11 has a
  LibreSSL that is too old, and opening an address there fails with an error.
- Apple promises nothing for its LibreSSL: a later macOS may bring only one with another number, which `tls.vl` then has to name.
- `vl run --profile` is refused on macOS: it needs the registers and the memory of another program.
- A "tied" program lives on if the shell that waits for the end is ended first, or this program in the moment before the shell starts. In
  the moment between the program's end and that of its shell, the shell could end another one with the same number.
- `vl` starts its copies from the file at its own path. Where that is another `vl` by then, as after a build in the middle of `vl test`,
  the copies are that one.
- A library that crashes ends the program, where on Linux a copy of the program tries it first (`mac_c.vl:functionsOf`).
- A program's own file at the path `compiler/native/linux.vl` may make system calls (`check_intrinsics.vl:isSystemModule`), and one that
  declares `PROCESSOR` is taken for ours (`system.vl:textFor`).
- A server drops a client that reads too slowly later than on Linux, since macOS goes on taking bytes for it.
- macOS lets 128 connections wait at a listener, and refuses more at a Unix socket, where Linux has them wait.
- Names of hosts are looked up as on Linux, by `/etc/hosts` and `/etc/resolv.conf`, so a name that macOS finds by other ways
  (`.local`, some VPNs) is not found.
- The file has no names and lines for debuggers. A trap names its source lines all the same.
- CI runs no program on a Mac.
