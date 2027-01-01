# Lessons: hints, warnings and messages

Read before changing what `vl check` says, where it says it, or what `--fix` writes. Page: [`findings.md`](../../architecture/core/findings.md).

- **A finding must survive a new caller.** The best test for a false one: add a caller and compare; no finding may go away. In a stored function that nothing calls, a finding may rest only on what no caller or other stored function can change. List what is safe to rely on, never what is unsafe.
- **Apply the hint and run the program again.** For hints with a fix, generate programs, apply `--fix`, and check that the error is gone and the output the same. "Redundant type annotation" goes wrong for named records or lists inside the value, generic calls, `if`, `match` and a wider write in a function.
- Record a hint where the check knows it. Designs that read the callee's spelling, or any instance of the function, fail. The missing `return` comes from `Instance.owes` and `Instance.typed`; `lost.vl:lostAt` follows the calls.
- A message claims only what the check knows: "no value is wanted", not what "the type says". A type parameter that a lambda itself settles looks like a written `void` once solved, so test generic callbacks first.
- Whether a caller chooses a type is `findings.vl:unknownOf`. An `Instance` from `newInstance` without parameters must not go to `unknownAt`: the compiler traps.
- `findings.vl:operatorOf` gives the token that a finding is marked from. A helper called for each finding returns for `site …` entries before it reads a node's token, or an edit reads the bodies of all files.
- Findings that begin at one token are told once (`check_findings.vl:warnAt`), so moving a mark can make two appear.
- An unused default is not walked and has no type.
- In a walk at unknown types, an expression that gives nothing counts as `null` in an `if`, so a false "always `null`" follows. Only an unknown operand makes it unknown (`Walk.gone`). Doing it for every such expression makes a ring of calls go round without end.
- A name fault that is not told stays in the list (`isAgain`), or the walk reports the same place in other words.
- The `//` warning (`cuts.vl`, `quotients.vl:byOrigin`) goes by the code as written. A new way to a field or constant there goes through `holdsSteady`, or records that read themselves hang the check. Judge constants by `answerOf`, `bindingOf` and `tree.vl:namesOf`, never by tokens. Leaving the warning out because a name is in capitals, or a test nearby names it, hides real mistakes.
- `redundant-type` stays for an empty `[]`, `Map()` and `Set()`: they take their type from their uses.
- Nothing ships a finding whose code no reader uses.
- `filled(n, v)` and `fill(v)` warn by the type of the value and the type of the slots, at any depth. The slots' type is the wanted type of the place.
- Braces are recorded for `--fix` only where the body has no other syntax error, since a fix over a file that doesn't parse is written unchecked.
- Messages show record fields as the program writes them (`field_orders.vl`).
- `cli.vl` reads findings after the lint has replaced the parser's state, so a finding stores its module when it is made. Accessors for the command line go in `driver.vl`.
