# Machine code (`native-code`)

[Architecture](README.md) › `native-code`

**Status:** partial

**Invariant.** A program becomes a native file only if every part of its closed Logical IR has code, and
`compiler/native/x64.vl` alone writes the bytes, each operand exactly.

## Prevents by construction

An operand written as a different one: a register numbered past its kind, `ah` for `spl`, a constant or a distance cut
to fewer bits than it has. A register or a slot read after it
  lost its value, and a call whose arguments cover what its caller keeps: the checker finds both. Code tied to one address: a `Mem` always has a base register, and a label is a distance. A
program that runs with a part left out: whatever has no code adds its name to `Gen.refused`, and a file is made only
where that is empty.

## Interface

- **Instructions.** An instruction is a constant that holds its opcode, its fixed prefix and which operand is one byte
  wide. `compiler/native/x64.vl:ins` alone turns it, a register and a place into bytes, so that REX, ModRM, SIB and
  displacement have one writer. The shapes with a constant, a digit or a label are functions beside it.
- **Labels.** A branch, a call, a jump table and the address of a constant (`leaLabel`) name labels.
  `compiler/native/x64.vl:link` fills in each as a distance at the end and refuses a label with no place.
- **The file.** `compiler/native/elf.vl:elfFile` takes the parts of memory, with their bytes and rights, and writes a
  static file that Linux loads at any address. It knows no instruction. A program has one part, which nothing writes to:
  the code, then what the module's variables begin with, then the texts. Those could run as code, which nothing jumps
  to; one part keeps every distance known here.
- **The thread's block.** r15 points to it from the moment the first code has made it, right above the stack in one
  mapping; before that only `Runtime.send` may be called. It holds the state of the prints, the stack's limit, the
  heap's start, the module's variables and the bytes that wait to be printed, laid out beside `OUT_LEN` in
  `compiler/native/gen.vl`. They are reached through a register, and not by their distance from the code, so that each
  thread can have its own. The word for the heap's start is the source, and r14 a copy that the first code loads; it is
  0 while there is no heap.
- **Input.** `compiler/core/closed.vl:Closed`: the functions after every pass that both backends share, the first bits
  of the module's variables, and the host's functions by name. A build for `-O` makes it, and only where
  `compiler/core_build.vl:keepClosed` was called.
- **Homes.** `compiler/native/homes.vl:giveHomes` gives every variable one place for its whole life, a register or a
  slot of the frame, by a linear scan over the statement tree. A variable that lives over a call gets a register that
  calls keep. `calls` there lists the statements that change the other registers, so an operation that starts to call a
  helper has to be added to it, and its helper to `chains.vl:walk`; a call that `walk` missed is found where it is
  written (`callFn`).
- **Operations.** Those of `compiler/native/numbers.vl` read their operands wherever they are, work in registers that
  hold no variable (rax, rcx, rdx, r11, xmm0, xmm1, xmm15), and write their target last.
- **Calls.** Arguments come in rdi, rsi, r8, r9, r10 and xmm2 to xmm7, the rest on the stack, and results in rax or
  xmm0. rbx, r12, r13 and xmm8 to xmm14 are kept over a call. A caller keeps the space for stack arguments at the end of
  its frame, as much as the function and all that may take its place need (`compiler/native/chains.vl:findChains`), and
  every function ends in a plain return. So a call at a function's end is a jump whatever the two take (not one inside a block, or whose value is retagged first), and one of the
  function itself goes behind the opening of its frame.
- **Frames.** A function has none where its calls all take its place and it has no slots, saved registers or stack
  arguments. Every other pushes rbp and points it
  there, so the return address is at `rbp + 8`, and rbp leads to the frame of each caller up to a 0. Below it are the
  saved registers, the slots, and the space for arguments, all reached from rbp but the last. The code of
  `compiler/native/start.vl` makes no frame, and the stack's check runs before a function has its own.
- **Machine form.** Each instruction adds to `Asm.steps` what it reads and writes, where it goes and what a call loses, in
  words that name no processor (`compiler/native/machine.vl:Step`). A variable's place carries the variable
  (`gen.vl:placeOf`), or its next value where an operation writes one (`newPlaceOf`, up to `settle`).
  `machine.vl:mistakeIn` follows every way through a function and finds a read of a place that doesn't hold what the
  reader wants, a saved register or a stack pointer that isn't given back, and a write outside the frame. It doesn't know
  what an operation calculates, which constant a place holds, which register a result is in, or the flags. Every test and `grade` check each function.
- **Stack.** The program runs on 512 MiB of its own. Every function with a frame compares its stack pointer with the limit before it
  makes its frame, and counts the frame in where that is over 16 KiB; the 64 KiB below the limit are for the others.
- **Prints and traps.** `compiler/native/start.vl` has the first code, the prints, which wait in a buffer of 64 KiB, and
  the traps, which send what waits, give wasm's reason on stderr and exit with 1.
- **Where it is.** `compiler/entry_tooling.vl` and `scripts/native.vl` reach `compiler/native/`, and `compiler/entry.vl`
  doesn't, so the compiler that users get has none of it (`tests/vl-scripts/ci_needs.test.vl`).
- **Proof.** `tests/vl/native/x64.test.vl` reads every instruction back with GNU objdump, over all registers and forms
  of address. `tests/vl/native/program.test.vl` and `numbers.test.vl` run programs of IR built by hand,
  and `machine.test.vl` plants mistakes for the checker.
  `tests/vl/core/linked/native.vl` runs a fixed set of cases, with every operation that `tests/cases` reaches without an
  import, against their own `@log` and `@trap` lines; one that is refused fails. A change to `compiler/native/` also
  runs `vl run scripts/native.vl -- grade` by hand, which compares every program of `tests/cases` that has native code
  with wasmtime: output, exit code and trap reason.

## Status and gaps

It compiles numbers, booleans, control flow, calls between known functions, module variables that hold numbers, and
prints of whole numbers, booleans and literals. A program has one thread. It refuses values on the heap, function
values, prints of floats and everything of the host's beside prints. A failed cast of a float says that it doesn't fit,
without its value, and a recursion goes deeper than under wasmtime before it traps. `vl build` has no flag for it. The
stages are in [`native-backend-design.md`](../internals/native-backend-design.md).
