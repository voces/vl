# PR #14103 (C152: after an edit only the edited file's function bodies are parsed; what a text alone settles is kept) at 08be1893: OK to merge

Built: its own host (`records.rs` changed) and compiler. Every check compares a command that
carries the cache folder over with the same command from nothing (`VL_NO_CACHE=1`), on the same
compiler. Scenarios and scripts: `tools/late-reviews/14103/`.

## Verdict

No difference between a kept build and a build from nothing anywhere:

- **9 edit scenarios of mine, 50 steps** (`scn/n1` to `n11`; `check`, `run`, bytes of `build`, and
  bytes of `build -O` on five of them):
  - a fact of a text that rests on another module: a function "gives nothing" only because its
    callee in the module below does, and that callee is edited to return a value, null or nothing
    again (`n1`); a module's exports lose a name, change a parameter count, turn a `const` into
    `let`, add a field to a type, or gain a name that an import from std also has, while the
    module that uses them keeps its text (`n11`);
  - bodies the lexer must step over: `}` and `{` in strings, in escapes, in a hole that holds a
    record literal that holds a string with a hole, in line comments; lambdas, a labelled loop; a
    generic function of the unchanged module first needed at a new type after the other module
    is edited, so its body is read late (`n2`);
  - an error that lands inside a body of a module whose text did not change, after text with
    two-, three- and four-byte characters and a tab (`n3`): same message, line and column;
  - names the parser makes up: record patterns in `const`, `for`, lambdas and at module level
    before and after bodies, in three functions, with one function edited at a time (`n4`);
  - std functions that an earlier build cut and a later one needs, and a user function named as
    a std one (`n5`); lint findings of an unchanged module while the module below changes its
    types (`n6`); a syntax error inside a body that comes and goes while the other file is edited
    (`n8`); module-level code after bodies in three modules, edited in turn (`n10`).
- **The author's 27 scenarios** (`tools/parses/scn/`): all equal, on this head.
- **The repo's 288 case folders of several files** (`dirs03b.sh`, run inside a copy of
  `tests/cases` so `../_aux` imports resolve): cold, warm, after a comment line in front of each
  of up to three other modules, and after it is taken out again: all equal (177 run, 111 are
  error cases or not built yet, with equal errors).
- **All 14,406 single-file repo programs with one cache folder per worker** (`coreK.sh`), so each
  meets std modules whose text is known and whose bodies were left out or cut by the programs
  before it: output and exit code equal to a build from nothing for every one (4 time out both ways).

## Notes

- A new cache folder makes the first command compile the compiler's own module, which took 22
  seconds here with the machine busy; not from this PR, but a 20-second timeout around a first
  command never finishes.
- Not tried: an editor's builds (they parse everything), the speed numbers.

## At 1ccef1fe (`git diff 08be1893 1ccef1fe`, five files, about 70 lines): the OK holds

The compiler was built again at this head and the same checks were run: my 9 scenarios (50
steps), the author's 27, and the repo's 288 case folders with a comment put in front of one
module at a time. All equal a build from nothing (177 folders run, 111 refuse alike). The
single-file run on a shared cache folder was not repeated on this head.
