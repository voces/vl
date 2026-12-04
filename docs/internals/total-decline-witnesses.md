# IR decline witnesses (TOTAL / C5 census, 2026-12-04)

The open inventory rows whose witness reaches an IR decline (`cannot yet lower`) today, with the
template it reaches and the row's `Family:` line (soundness-architecture-review-2026-11-30.md §6).
Graded on master 8f0a0bef at its fixpoint seed: all 123 open `emit_reject` rows still reject as
filed; these 54 reach 30 of the 900 IR decline templates, the other 69 a legacy refusal.

To re-grade them, copy the rows into one directory and run the filed-witness grader over it:

    mkdir -p /tmp/w && for id in $(awk -F'|' '/^\| D[0-9]/ {gsub(/ /,"",$2); print $2}' docs/internals/total-decline-witnesses.md); do
      cp docs/internals/inventory*/$id.md /tmp/w/ 2>/dev/null; done
    vl run scripts/check-filed-witnesses.vl -- --json /tmp/w.json /tmp/w

**Ablated sample** (the CLAUDE.md rule: delta-debugged to a 1-minimal witness, then one ingredient
removed). Six witnesses with distinct templates, D17868, D16854, D17008, D14401, D17869 and D17924,
reduce to 2 to 12 lines. In each, annotating the hole function's parameters makes it build and run;
D14401 also needs its generic `id<T>` used at two instances. So these declines close with FNREP R2/R3
(C1, a hole function's value stored, converted or called through a binding) and INST I2/I3 (C2),
not with the TOTAL reader. D16854's minimal witness keeps four hole functions; the five others were
re-run with the ingredient removed.

| row | IR decline template | Family |
|---|---|---|
| D17868 | `call of a non-declaration` | - |
| D17886 | `call of a non-declaration` | - |
| D17890 | `call of a non-declaration` | - |
| D18034 | `call of a non-declaration` | - |
| D18326 | `call of a non-declaration` | F2 |
| D18331 | `call of a non-declaration` | F1b |
| D18430 | `call of a non-declaration` | F2 |
| D16854 | `indirect call` | - |
| D16933 | `indirect call` | - |
| D17019 | `indirect call` | - |
| D17669 | `indirect call` | - |
| D18039 | `indirect call` | - |
| D18373 | `indirect call` | F1c |
| D17008 | `convert record -> record` | - |
| D18324 | `convert record -> record` | F2 |
| D18335 | `convert record -> record` | F1b |
| D18346 | `convert record -> record` | F1b |
| D18347 | `convert record -> record` | F2 |
| D17924 | `convert list -> list` | - |
| D18398 | `convert list -> list` | F8 |
| D18431 | `convert list -> list` | F2 |
| D18148 | `argument count` | F2 |
| D18429 | `argument count` | F2 |
| D18111 | `bundle result pick refused` | F1c |
| D18263 | `bundle result pick refused` | F1b |
| D17903 | `convert closure -> closure` | - |
| D18286 | `convert closure -> closure` | F1b |
| D17869 | `global initializer coercion` | - |
| D18354 | `global initializer coercion` | F1b |
| D18207 | `is variant noArm` | F5 |
| D18273 | `is variant noArm` | F5 |
| D14401 | `map store value type` | - |
| D17007 | `map store value type` | - |
| D18201 | `method f` | F2 |
| D18371 | `method f` | F1a |
| D3931 | `callee signature` | - |
| D18023 | `closure argument coercion` | - |
| D18396 | `closure env capture` | F8 |
| D16938 | `closure value refused` | - |
| D18362 | `convert bool -> str` | F1a |
| D17773 | `convert map -> map` | - |
| D17887 | `global read coercion` | - |
| D18010 | `is empty fit shadow read rep` | - |
| D18155 | `is rung` | F8 |
| D18154 | `map get union box rep` | F5 |
| D18102 | `map read default rep` | F1b |
| D18109 | `operand coercion` | F1b |
| D18009 | `parameter rep unsup` | - |
| D18348 | `record compare fields` | F2 |
| D18374 | `result rep ?` | F1c |
| D18060 | `scalar map compare operand` | F4 |
| D18322 | `string literal rep` | F2 |
| D18370 | `tag dispatch lambda arm` | F1a |
| D17872 | `tag dispatch result rep` | - |

54 rows. By Family: - 23, F2 10, F1b 8, F1c 3, F8 3, F5 3, F1a 3, F4 1.
