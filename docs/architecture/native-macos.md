# Machine code for macOS (`native-macos`)

[Architecture](README.md) › `native-macos`

**Status:** partial

**Invariant.** A program for macOS reaches the system through functions of `libSystem` alone, never by the number of a system
call, and what surrounds such a call sees nothing but what a system call does.

## Prevents by construction

A program that a later macOS breaks: Apple keeps the functions of its library and not the numbers of its system calls. A
value lost in a call of C: one routine makes them all and keeps every register that C may change but the one with the result
and two that `Machine.system` gives up on every system, so the collector has to know of no such call. An error missed: that routine turns C's
-1 and `errno` into the number below 0 that the shared code reads on Linux. So a function in `FUNCTIONS` says that it failed by -1 and
`errno`, and has at most six arguments, all in registers, which Apple gives no argument behind a `...`.

## Interface

- **The machine.** `compiler/native/arm64_mac.vl:ARM64_MAC` is ARM's operations with macOS as their
  `System` (`arm64_machine.vl:armUnder`).
- **Calls.** A number in `Machine.calls` is one of `arm64_mac.vl:FUNCTIONS`, with `SHORT` where the function gives an `int`,
  whose upper 32 bits C leaves open. `Machine.system` calls the routine that `finish` writes, which takes the address from a table behind the code. The
  arguments are in C's registers already. Every register that vl code keeps over a call is one that C keeps.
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

- A program that imports a module of std for files, arguments, processes, `exit`, clocks, random numbers, streams, timers or
  sockets is refused by the name of a function that the module needs, also where it calls nothing of it, since nothing
  stands in place of `compiler/native/linux.vl` (`system.vl:servedFor`).
- The file has no names and lines for debuggers. A trap names its source lines all the same.
- CI runs no program on a Mac.
