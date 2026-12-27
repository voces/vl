# #14130 at eae593eb (base b12ba71a): OK

Programs: tools/late-reviews/14130/ (t1 to t8), each plain and `-O`.
- Texts outside ASCII, where a unit is not a byte: t1 (11 texts of 1 to 3 characters, tested in both
  orders) and t6 (`"éa" | "éb" | "ça" | "çb"` and four of three characters that share their first bytes, so
  that no single unit tells one from the rest): today's answers, by `is` chains and by `match`.
- Bytes that don't start at 0: t2 and t6 cut the texts out of a longer one with `slice` and `as?`, at
  seven and five offsets, right and wrong ones: today's answers.
- `l.others` against values that change: t7 tests a `let` in a loop that assigns it in each arm, after
  a lambda set it, a field after a call through a second name, an element after a write through a
  second name, a map entry, a nullable that changes: `A B C D yes yes yes yes bb n ab ba`, which is
  right (today's stops on this program with an internal error). t3 (ten texts, four pairs that differ
  in one middle letter, `""` and `"n"`), t4 (a field, `||`, `!is`, a map entry), t5 (texts beside
  `i32` and null; `as?` of texts that are not in the type).
- Repo on the new core: all 14,406 answers are the same text as the base's. `-O` of 436 programs that
  test fixed texts: the same as plain (310 run).
- Read: `tells` returns null only where a text of the same length has every unit equal, and each
  round takes the unit that leaves the fewest, so it ends with none left. `soTells` is kept in saved
  code and through `irRhsWith`.
