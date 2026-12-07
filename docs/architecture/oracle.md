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
"outside the subset", which yields no verdict. It reads exactly two facts from the checker,
because they are inference rather than semantics: whether a literal binding's adoption stood, and
the type an un-annotated function was checked at (`adoptions.txt`, `fntys.txt`). Being an external
tool, independent of the compiler it checks, it adds nothing to the `vl` binary.

**The generators.** Each writes well-typed programs that carry no expectation; the oracle
supplies it.

- `gen_typed.ts` is the recursive, type-directed generator: an expression of a type is an
  introduction of that type or an elimination path from any value in scope whose type contains
  it, so function values and generic instances reach every holder and delivery position by
  recursion, not by a hand-written list. Cell `k` of seed `S` is deterministic.
- `gen.ts` covers arithmetic, mixed widths, casts, constant folding and evaluation order;
  `gen_data.ts` records, lists, maps, closures, loops and strings.
- `scripts/fuzzgen.vl` is the rep-composition fuzzer: it buries a literal payload in a randomly
  nested rep and reads it back, so its oracle is the payload text itself.

**The grade.** Each program is compiled and run (`vl run --batch`) and interpreted, and
`judge` assigns one verdict: agree, disagree, unsound (the oracle faulted on an accepted program),
compiled-bad (invalid module or wrong value), refused (check refused a program the oracle runs),
or skip. A refusal never counts as agreement. A gate compares the set of failing cells, by class
and axis tuple, with a committed baseline: a new line is a regression and fails; a stale line is
a fix to graduate. Only a refusal may be baselined. A wrong value, trap or invalid module is never
baselined: it is fixed, or filed and listed in `scripts/oracle/known/`, which the gate reads so a
filed wrong value stays visible without hiding a new one. A failing typed cell is reduced by
`minimise_typed.ts`.

## Interface

- **Producers** (write the fact): the generators (`scripts/oracle/gen_typed.ts:generate` and its
  siblings, `scripts/fuzzgen.vl`) and the reference
  (`scripts/oracle/oracle.ts:interpret`).
- **Readers** (consume it): `scripts/oracle/oracle.ts:judge`; the gate rows in
  `scripts/gate.sh` (`typed generator`, `fnval generator`, `inst generator`, `rep-fuzz`,
  `oracle cases`) and their CI twins; the nightly sweep `scripts/fuzz-sweep.sh`.

## Entry points

- `scripts/oracle/gen_typed.ts:generate`: the type-directed program of one (seed, cell).
- `scripts/oracle/oracle.ts:interpret`: runs a program in the reference interpreter.
- `scripts/oracle/oracle.ts:judge`: one verdict from the oracle's outcome and the compiled run.
- `scripts/oracle/typed-check.sh`: the typed generator's gate over its pinned set.
- `scripts/oracle/minimise_typed.ts`: reduces a failing cell, ablates it, and gates the nightly by family.
- `scripts/rep-fuzz-check.sh`: the rep-composition gate over pinned seeds.
- `scripts/oracle/gen.ts`: the arithmetic and width generator.
- `scripts/oracle/fuzz.sh`: generate, compile, interpret and report for any generator.

## How it is checked

- `scripts/gate.sh` runs `typed-check.sh --gate` (the typed generator), `rep-fuzz-check.sh`, and
  `oracle.ts cases`, which holds the interpreter to each `@run` case's pin. The two
  checker-sourced facts (`adoptions.txt`, `fntys.txt`) are held fresh against the compiler by the
  corpus oracle (`tests/support/casesWasmOracle.ts`), case by case, in the compile it already does.
  `rep-fuzz-check.sh` refuses any
  baseline line that is not a refusal before it runs.
- `.github/workflows/fuzz-nightly.yml` runs `scripts/fuzz-sweep.sh` on fresh seeds over every
  leg, the arithmetic and data generators included, and fails on an unsound finding no open row
  files.
- `node scripts/oracle/oracle.ts cases` grades the corpus's own pinned output against the
  oracle and fails on a divergence `scripts/oracle/cases-known/` does not list, or on a listed one
  that no longer diverges.

## Prevents by construction

A soundness hole that only a user would find: an accepted program whose sibling spellings were
never written down as a test.

## Status and gaps

Built: the generators, the reference and the baseline gates run on every PR.

- The rep fuzzer's leaf alphabet lacks some container leaves (a `u8[]` leaf), so reps built over
  them are never generated.
- The arithmetic and data generators gate only in the nightly sweep, not per PR.
- The oracle takes literal adoption and inferred function types from the checker, so a defect in
  those two inferences is invisible to it.
- A program outside the interpreter's subset is skipped, not graded.
- The comparison of the corpus's pinned output with the oracle is a command, not a gate row, so
  a fixture that ratifies a wrong value is caught only when someone runs it.

## Detail

Planned level-2 topics (pages arrive when the matching docs/internals pages move here):
- oracle design: from `docs/internals/refactor-notes/2026-11-14-oracle-design.md`
- corpus pins against the oracle: from `docs/internals/oracle-audit-2026-11-30.md`
- the gate that replaces rows: from `docs/internals/soundness-architecture-review-2026-11-30.md` §4.5
