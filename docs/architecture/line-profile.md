# Time and objects by source line (`line-profile`)

[Architecture](README.md) › `line-profile`

**Status:** partial. Built in `compiler/line_counts.vl`, `compiler/line_report.vl` and `compiler/flat_notes.vl`; the
gaps are below.

**Spec:** none. The program under `vl run --profile=lines` computes the same values with the same traps.

**Invariant.** Every object that a program makes is counted once, for the innermost line of the program's own files on
the stack that made it, or for the range of lines that this line is in. Each reason that the report gives for a list
that is not flat is one that decided it.

## Prevents by construction

An object that no row has: the finished module, after `wasm-opt`, is what gets the counts, one before each instruction
that makes an object. A reason that the decision doesn't know: `compiler/ir_flat.vl:whyBoxed` gives the reasons, and a
list is flat where it gives none ([`flat-lists`](flat-lists.md)). A write or a compare comes with its place from the scan that finds it
(`compiler/ir_rec_writes.vl:touch`).

## Interface

- **The counts** (`compiler/line_counts.vl:countLines`): two numbers per row, objects and bytes, in one array that the module
  exports as `vl:counts`. The section `vl-lines` names the rows, the constants made at the start and the notes;
  `vl-line` says which line each piece of code counts for.
- **Std and the runtime.** A call from the program sets the global that their counts go by. A function of std sets
  it again behind each of its calls, since a callback may have changed it.
- **Code that `wasm-opt` copied.** Whose a function is, its name says (`name@file:line`). Code of std in a function of the program counts for
  the line before and behind it, or for the range of the two (`compiler/line_counts.vl:standsFor`).
- **The host** (`scripts/vl-host/src/main.rs:line_report`) samples stacks and reads `vl:counts` when the program ends, by itself, by
  `exit` or by a trap. It gives both to `compiler/line_report.vl:lineInCommit` in a new instance of the seed, which writes the text.
- **The notes** (`compiler/flat_notes.vl:boxedNotes`) say the reasons at each line that fills such a list.

## How it is checked

`tests/vl/run_profile.test.vl` holds the counts by line, plain and with `-O`, for std's callbacks, and at an exit and a trap, and which
reasons a list has.

## Gaps

- The sizes are those of wasmtime's default collector, written by hand in `compiler/line_counts.vl`.
- Time is sampled only where a loop or a function begins, so a loop's line has the time of the lines in it.
- A range of lines is as near as copied code of std comes, since a source map has no place for the call that was copied.
- `tools/vl/native.vl` has no `--profile=lines`.
