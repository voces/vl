# The differential oracle (`oracle`)

[Architecture](README.md) › `oracle`

**Status:** built

**Invariant.** A generator of well-typed programs grades "check accepts ⇒ builds and prints what
the reference oracle prints", over function values, generic instances, arithmetic and reps.

## How it works

**The reference.** `scripts/oracle/` holds a definitional interpreter for VL written in
TypeScript, with its own lexer and parser (`syntax.ts`) and its own evaluator (`interp.ts`). It
shares no code or runtime with the checker, the emitter or the seed, so a miscompile cannot hit
both sides the same way. Values are plain dynamic values with no representation decisions; each
rule cites the spec clause it implements. A run ends in output, a trap the spec requires, a type
fault (a value reached a place its type forbids, so the checker accepted an unsound program), or
"outside the subset", which yields no verdict. It reads nothing from the checker.
Being an external tool, independent of the compiler it checks, it adds nothing to the `vl` binary.

**The generators.** Each writes well-typed programs that carry no expectation; the oracle
supplies it.

- `gen_typed.ts` is the recursive, type-directed generator: an expression of a type is an
  introduction of that type or an elimination path from any value in scope whose type contains
  it, so function values and generic instances reach every holder and delivery position by
  recursion, not by a hand-written list. Cell `k` of seed `S` is deterministic. It also
  [erases annotations](#erase).
- `gen.ts` covers arithmetic, mixed widths, casts, constant folding and evaluation order;
  `gen_data.ts` records, lists, maps, closures, loops and strings.
- `scripts/fuzzgen.vl` is the rep-composition fuzzer: it buries a literal payload in a randomly
  nested rep and reads it back, so its oracle is the payload text itself.

**<a id="erase"></a>Erased annotations.** The typed generator writes each program at the types it
intends, then leaves out an annotation only where inference gives that place the same type, so a
program that the checker refuses after an erasure is a refusal the design doesn't ask for. The rules
of inference are [`core`](core/README.md)'s.

| Place | Left out where |
|---|---|
| a lambda's parameter | the destination states its type, or the body and calls fix it |
| a function's parameters | every call and every delivery of the function passes the same type |
| a function-typed parameter (`erase:p1`) | its calls' arguments type it; a call may hand over a generic function |

The last class draws from a stream of its own (`Gen.erOf`), so its decisions move no other cell, and each
cell that it touches has a tag. `scripts/oracle/minimise_typed.ts:reduceCell` puts annotations back one
by one, so a reduced program shows which erasure it needs. Empty containers typed by a later write,
fields that hold functions and results are never erased.

**The grade.** Each program is compiled and run (`vl run --batch`) and interpreted, and
`judge` assigns one verdict: agree, disagree, unsound (the oracle faulted on an accepted program),
compiled-bad (invalid module or wrong value), refused (check refused a program the oracle runs),
or skip. A refusal never counts as agreement. A gate compares the set of failing cells, by class
and axis tuple, with a committed baseline: a new line is a regression and fails; a stale line is
a fix to graduate. Only a refusal may be baselined. A wrong value, trap or invalid module is never
baselined: it is fixed, or filed and listed in `scripts/oracle/known.txt`, which the gate reads so a
filed wrong value stays visible without hiding a new one. A failing typed cell is reduced by
`minimise_typed.ts`.

## Interface

- `scripts/oracle/gen_typed.ts:generate`: the type-directed program of one (seed, cell).
- `scripts/oracle/oracle.ts:interpret`: runs a program in the reference interpreter.
- `scripts/oracle/oracle.ts:judge`: one verdict from the oracle's outcome and the compiled run.
- `scripts/oracle/typed-check.sh`: the typed generator over its pinned set.
- `scripts/oracle/minimise_typed.ts`: reduces a failing cell, and gates the nightly run by family.
- `scripts/rep-fuzz-check.vl`: the rep-composition gate over pinned seeds.
- `scripts/oracle/fuzz.sh`: generate, compile, interpret and report for any generator.

## Where it runs

- The full tier runs the rows `typed generator`, `rep-fuzz` and `oracle cases` of
  `scripts/gate-rows.txt`. The last holds the interpreter to each `@run` case's own pin, and fails on a
  divergence that `scripts/oracle/cases-known.txt` doesn't list, or a listed one that is gone.
- The nightly run adds `scripts/fuzz-sweep.vl` over every leg, the arithmetic and data generators
  included, and 2,000 typed cells, on frozen seeds.

## Prevents by construction

A soundness hole that only a user would find: an accepted program whose sibling spellings were
never written down as a test.

## Gaps

- The rep fuzzer's leaf alphabet lacks some container leaves (a `u8[]` leaf), so reps built over
  them are never generated.
- The arithmetic and data generators run only at night.
- The oracle takes literal adoption and inferred function types from the checker, so a defect in
  those two inferences is invisible to it.
- A program outside the interpreter's subset is skipped, not graded.
