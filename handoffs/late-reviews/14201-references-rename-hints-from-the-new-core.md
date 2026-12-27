# PR 14201: references, highlights, rename, lenses, colors and inlay hints from the new core (C169, part 2)

Read at 28294eab (one commit on master 1f83858f) by the second reviewer, Fable 5.2, 2026-12-26 21:07Z.

**Verdict: OK to merge. No rename that changes a program, no name on a wrong declaration. Two findings for a
follow-up; the second is larger than the PR's body says.**

Tools: tools/late-reviews/14201/ (TypeScript on the PR's own lsp/src, as the author's tools are;
paths in them point at my tree).

## What held

- **Rename, then run (rr.ts, runren.sh).** For each declared name the new core renames it, the edits are applied, and
  the program is run again: its answer must be the one before. 121 renames of every name in five hand programs
  (hand/h1 to h5: shadowing in blocks, loops, lambdas, `match` arms and patterns; methods of one name on three
  receivers, called with a dot, plainly, as a value, through `map`; fields and function-valued fields of the same
  name as a method; `{ x, y }` both ways; getters on two nominal types; generics; nested and mutually recursive
  functions; a name used before its declaration; labels), and 5,610 renames in 855 programs (784 repo programs
  that run and import nothing, 20 random ones, my probes of today). Every one of the 5,506 whose original runs
  gives the same answer; the other 104 are renames in programs that are refused before and after.
  25 renames of `self` are refused by name, 5 operator names give nothing, as with today's.
- **Capture (cap.vl):** a rename to a name that is already in reach, in or around, is refused in the same words
  as today's, and so is one to `print` or to a function's name.
- **Two modules (modules/):** 17 places in an entry and its library: the same edits or the same refusal as today's
  at every one, the field shorthand `{ a }` becomes `a: zq9` in both.
- **After an edit (keys2.ts, 190 files, 1,181 edits inside a function: lines added that use a parameter, a module
  name or a local in a lambda, a line deleted, a line doubled, a parameter added, `export` before the function):**
  names with their declarations, colors, fields and methods, shorthands are what a full check of the edited text says
  in 1,177 of 1,181; the 4 are one known case where the full check drops a call's declaration and the edit keeps it.

## Findings

1. **A use that today's finds is missed** (repo: ufcs/decl_aa-toplevel-other-type-local-lambda.vl):

   ```
   function foo(self: string) { return self + "!" }
   function main() {
     const foo = (self: P) => self.x + 24
     const p: P = { x: 1 }
     print(p.foo())
   }
   ```
   References of the local `foo` give its declaration alone, and `p.foo()` has no declaration. Today's gives both and
   renames both; the new core refuses the rename ("would not compile"), so nothing is broken, but the use is lost.
2. **Inlay hints after an edit differ from a full check far more often than "one of 1,011".** With my edits it is
   330 of 1,181 (28%), until the next check. Most are hints that are gone: of a variable that holds a lambda in the
   edited function (`const g = (a: i32) => a + b` loses `(a: i32) => i32`; 229 edits), and of other types there (49).
   Some show another type than the full check: in numerics/literal-binding-generic-argument.vl a line
   `const zs = () => b` after `let b = 0` gives `b` the hint `i32`, the check says `i64` (`b = big()` follows);
   soundness/nulvariant-generic-pin.vl shows `Shape` for `Circle`; 34 edits add a hint the check does not give
   (`<U>(u: U) => void`). The author's edits were three fixed lines, mine use names of the function. Nothing is
   written to the text and the next check sets them right, which is why I don't hold the PR for it; the count in
   the body should not be read as the size of it. keys2-result.json has the numbers by kind of edit.
