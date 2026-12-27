# #14036 (follow-up of #14022), at c18eb0ca: not yet, one fault in two forms
Reviewer: Opus 5.6.
The new filter in module.vl `walkProgram` drops a dependency's fault where its function isn't in `called`. `called` holds functions with an instance, and a wrong signature can keep a use from making one. Master (4110a952) refuses both:
1. A call that leaves out a refused default. dep/a.vl: `export function f(x: i32 = "a"): i32 { return x }`; entry: `import { f } from "./dep/a"`, `print(f())`. `vl check` says "no errors", `vl run` exits 0 and prints nothing. The same for `x: f64 = 1e999` and `x: i32 = g()`. As `const a = f()`, `print(a)`: "rule 4 at node 1: reads v-1".
2. A refused function that the entry passes on: `export { f } from "./dep/a"` with `f<T>(x: T)`, or `f(x = 1)`. It builds and the export is missing.
Not new: `const k: i32 | null = 5`, `x: i64 | null = k` gives an invalid module, on master too; today's core prints 5.
Checked: 20 wrong signatures, each called, passed on and unused, against today's (signatures.py); 462 pairs of a default and a parameter type (defaults.py), 142 run alike, and what differs is `1 + 2` and `(5)` accepted, as on master, and the invalid module; 2,304 rebuilds as fresh; both-cores as the author says.

# Second read, at 43eadf97: OK to merge
Both forms are refused again. signatures.py agrees but for "param twice" unused (a parse error, on master too). 28 programs that reach a wrong function other ways, 4,096 rebuilds: no fault. Noted: a wrong dependency function called only from an uncalled un-annotated or generic function of one's own isn't reported; today's does.
