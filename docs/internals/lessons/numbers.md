# Lessons: numbers and literals

Read before changing how literals get a type, constants, calculations with choices, hex numbers, division, or small and unsigned integers. Pages: [`numbers.md`](../../architecture/core/numbers.md), [`handed-literals.md`](../../architecture/core/handed-literals.md).

## Widths

- A whole constant is worked out at the one number type of its place, whatever stands beside it (`unions.vl:onlyNumber`).
- `values.vl:widen` alone decides when a `let` begun by a number becomes an `i64`. `deliveredNow` calls it for each stored value and `asked` for each arm; both are needed. Any copy of a value keeps `read` and `writes`, or the `let` silently stays an `i32`.
- A value made from another keeps `Value.end`: use `values.vl:numbered`, never `plain(ty, numberAt(..))`.
- To see a wrong width: start at `2147483647`, write, `+= 1`, print. To tell an `i32` from an `f64` without division: `x + 2147483647` wraps for the integer only. `print((x ?? 9.0) / 2)` hides an `i32`.
- A number that a call passes on is tried as an `i64` among `near` instances. In rings of functions, settle the ring and then ask of each number alone whether it is to blame. Deciding while the ring is walked prints wrapped values.
- A try may turn a type parameter shared with another argument: compare all parameters of the instance, and `Instance.leaks` for what it stores.
- The search runs in the caller's walk, so use `calls.vl:searched`, or calls to instances that were never walked stay in the code.
- New cases of T2.5 and T9.5a need a line in `scripts/oracle/cases-known.txt`. Edit it by hand, since `--write-baseline` drops the family names.

## Literals handed through functions

- The search runs on near instances with an `Instances` of their own (`walk_state.vl:askAmong` is the only switch), and leaves nothing behind: no type in shared variables and open parts. New code that writes to `raised`, `narrow`, `remade` or `opens` of another instance needs a `mayTell` guard. Merges bring such code without a text conflict.
- Shapes that find faults: functions as values beside a searched call, makers that return a closure over a changed `let`, records that hold themselves, a generic function that returns a lambda, functions declared in other orders, and a build from the cache against a fresh one.
- Literal texts are one shared object each, compared by identity. What can't be put right makes the whole program compare by text ("loose"), never an internal error, so caution in `literal_flow.vl` is always right and only slower. A program is loose as a whole: one scenario per test file. Any function shared by storage and called by a container's own code is built at `shapes.vl:asStored`.
- Giving variables without a written type the same treatment gains nothing, and neither does swapping every run-time text for the shared copy.
- A text built from literals (`"\{player} wins"`) as a literal type is an idea that the owner keeps open.

## Calculations with choices

- A choice of literals keeps no type until its place asks. A type with a note on the side gets lost through `match`, `break` or a cast. Past 256 combinations the choice stays a node of the tree (`consts.vl:computedTree`).
- Decide size and kind for the whole choice before anything folds (`consts.vl:pickTree`, `partPast`). Most faults are a silent other number in a choice with one hex and one decimal arm.
- An estimate of the result may refuse a program, never choose the width.
- `Tree.own` says that a calculation comes to an `i64` though no number in it needs one. Every constructor sets it.
- Test long and short forms against each other: 9 flags (512 combinations) against a 10-way `match`. 8 flags are exactly 256, which is still short.
- Test the edges of `i32`, hex literals, `>>>` of a negative, and all of `as`, `as?`, `as!`, `as%`.
- `0xFFFFFFFF` is -1 as an `i32`, so a number that reads as two values shows nothing.

## Division, small and unsigned integers

- An operator or type that the compiler's or std's own sources use needs two PRs, with a seed release between them.
- `scripts/migrate-division.vl` can't see programs inside strings. Keep `tests/cases/arith/error-division-of-two-integers.vl` as it is.
- When a message suggests code, write that code into generated programs and run them, with the operands swapped too.
- What a place without a written type takes of a small integer is one question, `says.vl:wideAt`. What `u8 + u8` gives is in one place, `tests.vl:asPlain`.
- Maps hold small integers as `i32`s and lists pack them, so `keys()` and `values()` copy.
- A rule for lists has two places, `listLiteral` and `typeOfParts` (spreads, and over 10,000 elements).
- Try each new type in every container method, parameter position, generic call and `is` test, with the `i32` answer beside it.
- `as%` is free with `-O`; `as!` costs up to 1.85 times in tight loops.

## A red nightly sweep

Run the program by hand on both sides and read the rule first: the oracle or the template is often the one that is wrong. `scripts/oracle/interp.ts` still wraps hex calculations where the spec is exact. Reproduce with `scripts/oracle/typed-check.sh --seed S --count 2000 --keep DIR`, then reduce with `scripts/oracle/minimise_typed.ts --report DIR/verdicts.jsonl --gate`. Then run new seeds, which show what the next night finds.
