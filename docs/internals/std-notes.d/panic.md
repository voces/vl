## `std:panic`

- **Why it exists (D18528, coordinator ruling 2026-12-05).** A program stops on a bug through a
  std name rather than the `__trap__` intrinsic, which the owner's 2026-07 ruling left room for
  ("a plain std wrapper decided separately"). It is the reason-carrying partner of `x!`
  (`x ?? panic("why")`).
- **Why its own module, not `std:process`.** The std-api review measured it: importing `panic`
  from `std:process` linked every fs and process host import (24 imports, 1.8 KB for a two-line
  program), so a program using it stopped linking in the playground, which has no fs floor. A
  module of its own needs only the output imports, the print family and the error flush.
- **Why it takes its call site.** `x!` traps with `! at <line>:<col>: null`, so `panic` traps with
  `panic at <file>:<line>:<col>: <msg>`, one shape for both. The site is a defaulted
  `__callsite__` parameter, which cannot be added later without breaking a
  `(string) => never` use of `panic`; the cost, chosen now, is that `panic` is not such a value
  (wrap it in a lambda). The file is `__callsite__`'s spelling, which is the path the compiler
  was given, where `x!` spells it relative to the entry module.
- **Why the message goes to the error output.** It is a trap's reason (diagnostics.md D6.1, owner
  ruling 2026-12-06), so a program's piped output never holds it.
- **Why `std:test`'s `fail` does not call it.** `fail` records its message for the runner and
  traps bare; `panic` would print it a second time.
- **Why `PanicSite` repeats `std:test`'s `CallerLoc`.** Both are `{ file, line, col }` filled by
  `__callsite__`, and either passes for the other. Sharing one would make a program link the
  test runner to panic, so `std:panic` owns the shape; `std:test` may later alias it.
