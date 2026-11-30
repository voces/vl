# The oracle over tests/cases' pins (2026-11-30, lane ORACLE-AUDIT)

**The question.** Does `tests/cases` pin wrong values? CI proves that each compiled program prints
its `@log` lines. Nothing compared those pins with the independent oracle
(`scripts/oracle/`, [design](refactor-notes/2026-11-14-oracle-design.md)), so a wrong value a
fixture ratified was invisible. That is how `d16377_is_declared` was found.

**The instrument.** `deno run -A scripts/oracle/oracle.ts cases` interprets every single-file
`@run` case and compares it with its own `@log` or `@trap`. It needs no compile, and takes about
10 s. `tests/oracle_cases_test.ts` makes it a gate in `deno task test`. It fails on a divergence
not listed in `scripts/oracle/cases-known.txt`, and on a listed line that no longer diverges, so
the list only shrinks. Each line names its family.

## Readings (single-file `@run` cases)

| oracle | AGREE | DISAGREE | UNSOUND | SKIP |
| --- | --- | --- | --- | --- |
| master before the audit (495de0a2) | 7,075 | 121 | 210 | 1,068 |
| after #11079 | 7,269 | 87 | 63 | 1,051 |
| after #11089 | 7,282 | 85 | 52 | 1,051 |

No AGREE cell moved into a divergence at any step. `oracle.ts distilled` went from 1 DISAGREE to
0, with no other verdict moving.

## Method

A family is what one oracle mechanism change moves. Each step patched one rule, re-ran all
cases, and read the cells that moved. A change that lost an AGREE was reverted, and its family
stays open. Each family's sample was then read against DECISIONS.md, the spec and the case's own
header, and ruled:

- (a), the oracle is wrong: fix the oracle as a class;
- (b), the pin is wrong: clause 1, filed;
- (c), the spec is silent: brought to the coordinator.

## Findings

**(b), a wrong pin: two, plus one clause-1 row found on the side.**
- [D18064](inventory/D18064.md): a join whose literal tail cannot take the runtime arm's type
  widens that arm before a union destination delivers it, at every position except an annotated
  binding. Its two fixtures pin the widened reading. This is the (c) below, ruled.
- `lists/push-receiver-holding-its-own-branch-positions.vl` pins the local receiver read after
  the pushed value, against E10.1 (found by lane GATES, filed by START-2).
- [D18065](inventory/D18065.md): a bare union `as` whose remainder propagates into a non-union
  return builds invalid wasm. No pin hid it; it surfaced while writing the E8.6 example.

**(c), the spec was silent: three questions, each ruled by the coordinator.**
- A union destination delivers a join per arm at every position.
- `as` gives its operand no context.
- E8.2 and E8.6 didn't say that a union `as` propagates its remainder; this PR states it.

**(a), the oracle was wrong: every other family.** Fixed:
- runtime numeric joins kept apart, and literal adaptation at joins and lists;
- `u8` store truncation;
- reads before assignment or declaration;
- `.map`/`.filter` length;
- built-in methods over self-fns, and shadowing;
- the record `is` field set;
- fall-off returns;
- the ambient intrinsics;
- unbound type parameters;
- `f<Set<i32>>(x)`;
- record index fields;
- `?.` chains, zero steps and float intrinsics on an integer;
- the union `as` remainder.

**No (b) in any sampled family still on file.** One sample per open family was read, and each
pins the rule its header and DECISIONS name:
- a record literal built at a later delivery's type;
- `is` over an empty or annotated list (held for lane CENSUS's single vacuity rule);
- function `is` by delivered signature;
- a literal typed by later uses;
- `is` by a shared struct's box tag;
- `is` over a list arm;
- deep `is` over a Json value;
- radix and constant trees.

The `msg:` families (the oracle's UNSOUND faults) are grouped by message, not ablated. Each
sub-group sampled is an oracle subset limit.

## The one checker-sourced fact

Under D2996 and D3339 (A), a fresh literal binding adopts the record type of a delivery that stores
a field differently, before that delivery and after it. That is unless "the program is checked
again" and the re-check refuses something, in which case the adoption is undone. So whether a
binding adopts depends on whether the checker accepts a rewritten program. An independent oracle
can't decide that without being a checker.

The coordinator first ruled R1, adoption without the undo. Measuring it on the compiler withdrew
it. The undo fires on 36 programs, all in tests/cases. Without it:
- 21 programs that run today become check errors;
- 3 programs print different values;
- 2 error fixtures start to run.

So the clause carries weight, and D2996 stands as written.

The oracle therefore takes that one verdict from the compiler:
- `scripts/oracle/adoptions.txt` holds one `<case>\t<line>\t<name>\tkept|undone[\t<type>]` line per
  literal binding an adoption reached. It comes from the `adopt` rows of `$VL_CHECK_COST`
  (`compiler/check_stats.vl`).
- A kept binding reads at the adopted delivery's type from its declaration on, which is the
  annotation D2996 says the checker writes.
- An undone binding, and any record not bound from a literal, is held. It keeps its own numbers,
  and each read converts them at the reading handle's static type, which the oracle derives itself.
- `oracle.ts cases --write-adoptions` writes the table, and `--check-adoptions` (the gate's
  `oracle adoptions` row, in CI, about 15 CPU-s) reds when it is stale.

Effect over the `@run` cases: 8 more AGREE, with 0 AGREE lost. 22 of the 36 undo programs AGREE. 11
are check-error fixtures outside the `@run` population, and 3 SKIP: two multi-file and one outside
the oracle's subset.

