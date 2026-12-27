# #14042 (CORE-4b part 2, a place that holds one of several functions) at 482f1d98: OK

Reviewer on Fable 5.2. Base claude/batch-1225h (674d48af). Programs: `tools/late-reviews/14042/`
(q1 to q51; run as `CWB=<wasm> tools/late-reviews/batch-6/rb.sh N|T file`).

**OK to merge. No wrong answer, no mistake let through.**

- **All 14,406 single-file repo programs, batch 6's core against this head**: none lost. 393 newly run
  and print their `@log`/`@want` lines (one of them, known/D20100, where today's compiler prints a wrong
  line); 276 are refused with other words. Three run where the case expects an error
  (functions/error-hole-call-reassigned-fn-value, its -alias twin, error-linked-lambda-results-pinned-two-ways);
  all three are in `scripts/both-cores/known.txt` as accepted under T9.14. They change what a user sees, so
  the integrator may want them on the list of differences at the switch.
- **Writes after a call, in a loop, by another function** (q1 to q5, q22, q23, q28, q50, q51): as today's.
- **Sets from results, sets inside sets** (q9, q10), **captured by a lambda or shared** (q11, q29, q50), **a
  list of named functions and a lambda** (q12), **handed to a written type** (q21): as today's.
- **Assignment order** (q27: `f() + (f = b)() + f()` prints 33 21 as today's).
- **`===`** (q13, q15): true, false, true, false, true, true, where today's compiler stops with an internal
  error; lambdas made in a loop are refused by name (q14).
- **Null facts across a call of a set** (q16, q17): refused.
- **Generic `let`** (q18 to q20): calls at three types run; a plain function written later is refused as
  today's.
- **Functions of other types in one place** (q6 to q8, q24, q25, q40 to q47): where today's refuses the
  write, the core refuses the call or says not built; the three that today's runs (q41, q44, q46) print the
  same.
- Refused by name where today's runs: a function pushed or written later into a list or a field
  (q48, q49), a nullable place of functions (q30).

Not run: the author's random programs (tools/core4b/sv.vl), and `-O`.
