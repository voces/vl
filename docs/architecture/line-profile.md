# Time and objects by source line (`line-profile`)

[Architecture](README.md) › `line-profile`

**Status:** partial. Built in `compiler/line_counts.vl`, `compiler/line_report.vl` and `compiler/flat_notes.vl`; the
gaps are below.

**Spec:** none. The program under `vl run --profile=lines` computes the same values with the same traps.

**Invariant.** Every object that a program makes is counted once, for the innermost line of the program's own files on
the stack that made it, or, where `wasm-opt` copied the code of std that makes it, for the function of the program that has the copy.

## Prevents by construction

An object that no row has: the finished module, after `wasm-opt`, is what gets the counts, one before each instruction
that makes an object. The reasons for a list that is not flat are those of [`flat-lists`](flat-lists.md)' one decision.

## Interface

- **The counts** (`compiler/line_counts.vl:countLines`): two numbers per row, objects and bytes, in one array that the module
  exports as `vl:counts`. The section `vl-lines` names the rows, the constants made at the start and the notes;
  `vl-line` says which line or function each piece of code counts for.
- **Std and the runtime.** A call from the program sets the global that their counts go by. A function of std sets
  it again behind each of its calls, since a callback may have changed it.
- **Code that `wasm-opt` copied.** Whose a function is, its name says (`name@file:line`), and the start section
  says which one is the top-level code. Code of std in a function of the program counts for
  that function.
- **Its places.** The code's lines are those that [`module-places`](module-places.md) gives for the finished module, and the counting
  module carries a marked map of its own.
- **The host** (`scripts/vl-host/src/main.rs:line_report`) samples stacks and reads `vl:counts` when the program ends, by itself, by
  `exit` or by a trap. It gives both to `compiler/line_report.vl:lineInCommit` in a new instance of the seed, which writes the text.
- **The notes** (`compiler/flat_notes.vl:boxedNotes`) say the reasons at each line that fills such a list.

## How it is checked

`tests/vl-opt/profile_lines.test.vl` holds the counts by line, plain and with `-O`, for std's callbacks, and at an exit and a trap, and which
reasons a list has.

## Gaps

- The sizes are those of wasmtime's default collector, written by hand in `compiler/line_counts.vl`.
- Time is sampled only where a loop or a function begins, so a loop's line has the time of the lines in it.
- Copied code of std has no line, since a source map has no place for the call that was copied. A mark at each such call
  before `wasm-opt` runs would be copied with it.
- A list of records that hold anything but numbers and booleans, or whose type is also an arm of a union, stays boxed and
  gets no reason.
- `tools/vl/native.vl`, which is the Linux download, has no `--profile=lines`.
