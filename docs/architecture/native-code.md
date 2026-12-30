# Machine code (`native-code`)

[Architecture](README.md) › `native-code`

**Status:** partial

**Invariant.** Every byte of a native instruction is written by `compiler/native/x64.vl`, which writes each operand that
it takes exactly and traps on any other.

## Prevents by construction

An operand written as a different one: a register numbered past its kind, `ah` for `spl`, an address without its base, a
constant or a distance cut to fewer bits than it has.

## Interface

- **Instructions.** An instruction is a constant that holds its opcode, its fixed prefix and which operand is one byte
  wide. `compiler/native/x64.vl:ins` alone turns it, a register and a place into bytes, so that REX, ModRM, SIB and
  displacement have one writer. The shapes with a constant, a digit or a label are functions beside it.
- **Labels.** A branch, a call and a jump table name labels. `compiler/native/x64.vl:link` fills all of them in at the end
  and refuses a label with no place.
- **The file.** `compiler/native/elf.vl:elfFile` takes the parts of memory, with their bytes and rights, and writes a
  static file for Linux. It knows no instruction.
- **Where it is.** `compiler/entry_tooling.vl` reaches `compiler/native/`, and `compiler/entry.vl` doesn't, so the
  compiler that users get has none of it (`tests/vl-scripts/ci_needs.test.vl`).
- **Proof.** `tests/vl/native/x64.test.vl` reads every instruction back with GNU objdump, over all registers and forms of
  address. `tests/vl/native/elf.test.vl` runs a file.

## Status and gaps

No code generator uses it. The stages are in [`native-backend-design.md`](../internals/native-backend-design.md).
