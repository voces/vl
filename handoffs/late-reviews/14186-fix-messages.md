# #14186, messages of a kept module, `--fix` (Opus 5.6)
**Two faults at 8327c0ad**, with the author:
1. `function f(): i32 | null { match c { 1 => v(), _ => v() } }` (`v` gives nothing) is refused; master's core and today's run it.
2. `const f = () => w(3)`, `print(f())` with `function w(n: i32) { p(n) }`: `--fix` writes `() => return w(3)`, which doesn't parse. The message names an empty name.
Holds: 705 programs on how a body ends, 300 projects through `--fix` twice against master's, 560 rebuilds with messages and hints.
Tools: tools/late-reviews/14186/ (tails.py, ser.py).

## The head d401993c
**OK.** Both repaired. The same 705 programs: none lost against master, 8 more run; 300 projects through `--fix` as before, q17 is now mended right; 280 rebuilds with messages and hints.
