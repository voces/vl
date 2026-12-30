# Machine code (`native-code`)

[Architecture](README.md) › `native-code`

**Status:** partial

**Invariant.** A program becomes a native file only if every part of its closed Logical IR has code, and
`compiler/native/x64.vl` alone writes the bytes, each operand exactly.

## Prevents by construction

An operand written as a different one: a register numbered past its kind, `ah` for `spl`, an address without its base, a
constant or a distance cut to fewer bits than it has. A program that runs with a part left out: whatever has no code adds
its name to `Gen.refused`, and a file is made only where that is empty.

## Interface

- **Instructions.** An instruction is a constant that holds its opcode, its fixed prefix and which operand is one byte
  wide. `compiler/native/x64.vl:ins` alone turns it, a register and a place into bytes, so that REX, ModRM, SIB and
  displacement have one writer. The shapes with a constant, a digit or a label are functions beside it.
- **Labels.** A branch, a call and a jump table name labels. `compiler/native/x64.vl:link` fills all of them in at the end
  and refuses a label with no place.
- **The file.** `compiler/native/elf.vl:elfFile` takes the parts of memory, with their bytes and rights, and writes a
  static file for Linux. It knows no instruction.
- **Input.** `compiler/core/closed.vl:Closed`: the functions after every pass that both backends share, the first bits of
  the module's variables, and the host's functions by name. A build for `-O` makes it, and only where
  `compiler/core_build.vl:keepClosed` was called.
- **Homes.** `compiler/native/homes.vl:giveHomes` gives every variable one place for its whole life, a register or a slot
  of the frame, by a linear scan over the statement tree. A variable that lives over a call gets a register that calls
  keep. `calls` there lists the statements that change the other registers, so an operation that starts to call a helper
  has to be added to it.
- **Operations.** Those of `compiler/native/numbers.vl` read their operands wherever they are, work in registers that hold
  no variable (rax, rcx, rdx, r11, xmm0, xmm1, xmm15), and write their target last.
- **Calls.** Arguments come in rdi, rsi, r8, r9, r10 and xmm2 to xmm7, the rest on the stack, and results in rax or xmm0.
  The callee takes the stack arguments off, so a call at a function's end is a jump whatever the two take
  (`compiler/native/code.vl`). rbx, rbp, r12 to r15 and xmm8 to xmm14 are kept over a call.
- **Stack.** The program runs on 512 MiB of its own. Every function compares its stack pointer with the limit before it
  makes its frame, and counts the frame in where that is over 16 KiB; the 64 KiB below the limit are for the others.
- **Prints and traps.** `compiler/native/start.vl` has the first code, the prints, which wait in a buffer of 64 KiB, and
  the traps, which send what waits, give wasm's reason on stderr and exit with 1.
- **Where it is.** `compiler/entry_tooling.vl` and `scripts/native.vl` reach `compiler/native/`, and `compiler/entry.vl`
  doesn't, so the compiler that users get has none of it (`tests/vl-scripts/ci_needs.test.vl`).
- **Proof.** `tests/vl/native/x64.test.vl` reads every instruction back with GNU objdump, over all registers and forms of
  address. `tests/vl/native/program.test.vl` and `numbers.test.vl` run programs of IR built by hand.
  `tests/vl/core/linked/native.vl` runs a fixed set of cases, with every operation that `tests/cases` reaches without an
  import, against their own `@log` and `@trap` lines; one that is refused fails. A change to `compiler/native/` also runs
  `vl run scripts/native.vl -- grade` by hand, which compares every program of `tests/cases` that has native code with
  wasmtime: output, exit code and trap reason.

## Status and gaps

It compiles numbers, booleans, control flow, calls between known functions, module variables that hold numbers, and
prints of whole numbers, booleans and literals. It refuses values on the heap, function values, prints of floats and
everything of the host's beside prints. A failed cast of a float says that it doesn't fit, without its value, and a
recursion goes deeper than under wasmtime before it traps. `vl build` has no flag for it. The stages are in
[`native-backend-design.md`](../internals/native-backend-design.md).
