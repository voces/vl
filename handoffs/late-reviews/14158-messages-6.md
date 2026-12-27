# #14158 (messages, part 6) at 2c92c70b — OK, one small repair asked for

Final review, Opus 5.6, 2026-12-26. Tools: tools/late-reviews/14158/ (mk.py, mk2.py write the programs, fix.sh runs `check --fix` twice on a copy and then the program).

## To repair (here or in part 7): `--fix` adds an import that clashes
d8: the file declares `function toString(self: i32): i32` and calls `show(true)`, whose bound asks for `toString(): string`. The fix adds `import { toString } from "std:fmt"`, and the file then has "Duplicate binding". d1 is the same with `const toString = 5`. The old error stays unsolved and a new one comes. Give no `lacks`, and leave the sentence about the import out, where the module's own top level declares the name (`m.tops`), unless the two are overloads that can stand together (b9: `toString(self: string)` beside the import runs). d5 (`type hypot = i32` beside `hypot(…)`) is the same in today's compiler.

## Notes
- p8: `for f in l { f(1, 2) }` over functions of one parameter says "a function with 2 parameters goes here, and this one has 1 — write one that takes as many". There the call is what is wrong; today's says "wrong number of arguments: expected 1, got 2". The new sentence fits only where the function was handed to another one.
- u18: `print(r)` where `r` comes from a name declared twice says "got unknown[]". Something more is said, with a type that the reader can't have.

## What held
- 19 programs with a name declared twice, in blocks, parameters, destructuring, `_`, loops and generics: each is still refused, valid shadowing runs, and errors beside it (another variable's type, an undeclared name) are still told.
- 38 `--fix` programs: imports merge into an existing one, an alias stays, two names for one module go into one import, a name used twice is added once, local variables of the same name in another function don't clash, errors inside a library add nothing to the importer. A second `--fix` changes nothing in any.
