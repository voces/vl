# #14005, the new core answers the editor's questions (C155): second review of an early head

Head 7eb6ca93 against 94b3431e (its merge base with CORE-2's branch). Reviewer on Fable 5.2.
Tools: `tools/late-reviews/14005/`. `asktool.vl` goes in `tests/vl/core/`; build it once,
then `vl run asktool.wasm -- show file.vl` prints every name with its type and declaration, and
`-- check files…` asks about every name and compares the state of the run, the bytes built afterwards, and
the bytes of the next build that reuses the run, with a build that was never asked.

**Verdict at 8fe14867 (2001db1b plus a two-line test change): OK to merge once CI is green (section at the end).** At the first head: not yet, one wrong answer (1).

## 1. A field name in a type written in a function's head is shown as a variable of the same name

```
const x = "top"
const n = 2.5
function m(o: { x: i32 }): { n: i32 } { return { n: o.x } }
print(m({ x: 3 }).n)
```

`x` in `o: { x: i32 }` says `string`, declared at 1:7; `n` in the result type says `f64`, declared at 2:7.
`topNamed` takes every token of the head that no walk met for a name of the top level, so the name of a field
in an annotation finds `answerOf(home, "x")`. The same at any depth (`s: { x: { n: string } }`). Only a
default value reads a top-level name in a head; a name before a `:` inside braces does not. File `s4.vl`.

## 2. Note: a build's words change when nobody listens

`tops.vl:answerOf` names a type parameter `m#f#T` where it was `m#f.T`, so 26 repo programs are refused in
other words: "expected id.T, got i32" is now "expected T, got i32". Nothing else differs. If CORE-6 pins
these words, it has to know.

## What held

- No trace: `asktool check` over the 1,519 single-file repo programs that the core builds without imports.
  After a question about every name, the instances (keys, results, parameters, asks with their answers, open
  parts, raised types, uses, writes, events, calls), the run's open parts, cells and walked modules are as
  before, the program builds to the same bytes, and the next build that takes this run builds to the same
  bytes. One program can't be asked (`known_D20997`, the core itself runs out of stack on it, before this PR).
- Nobody listens: the repo's 14,406 programs give the same output on the core before and after but for the
  26 of note 2; 1,800 builds of today's compiler (plain and `-O`, for the `emit_rep.vl` change) and 189 of
  the core are the same bytes.
- Types and declarations, read by hand: 290 names in five files (`s1.vl` to `s5.vl`) and three modules
  (`modules.test.vl`): a local over a top-level name, a parameter over both, loop names over locals, a name
  of an inner block, the same name in two modules and in a function of each, a function called at two types
  from two modules, generic functions calling generic functions, a variable whose type a later line widens,
  a name used above its declaration, members at two depths, functions that nothing calls. All right but for
  1. In a function that nothing calls, names say nothing rather than one guess.
- Gaps seen, as listed: field names in a record literal, members' declarations, functions inside functions.

## Second head, 2001db1b (on CORE-2's branch at 47d8f689; `ask.vl` is `editor.vl`)

- Finding 1 is fixed: the six wrong answers in `s3.vl` and `s4.vl` are gone, and every other of the 290
  printed names reads exactly as at the first head. A default value that reads a top-level `const` whose name a
  parameter also has says the `const` (`s6.vl`), which is what runs.
- `asktool check` (now with `editorOf`) over the same 1,519 programs: no trace, same bytes, same next build.
- The repo's 14,406 programs on the core at 47d8f689 and at the head: the same but for the 26 refusals of
  note 2, which the pull request's body now names. The `emit_rep.vl` edit is gone, so nothing outside
  `compiler/core/` changes.
- Final commit 8fe14867: two lines of `tests/vl-scripts/arch_ratchets.test.vl` (the test also clears `RATCHET_BASE_REF` before it sets its own). Nothing under `compiler/` or the core's tests differs from 2001db1b, so the runs above stand and the OK moves to it.
