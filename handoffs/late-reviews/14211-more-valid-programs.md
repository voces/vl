# PR 14211 at 535cf5bc4d: OK to merge (Opus 5.6, 2026-12-26)
Built and tested at abd4956c71; what came after is one test file, one row of known.txt and the oracle's loop variables, all read.
- 1,500 random programs with JavaScript twins (gen.py): none wrong. 946 of them were refused by batch 38 and 5 trapped there.
- 2,000 choices of constants and typed numbers at places of ten types (joins.py, dest.py), against batch 38 and today's compiler. Three answers changed: `match K { 0 => 300, 1 => i, _ => 2.5 }` at `i32 | f64` makes 300 a decimal now. That is T3.6 ("7 takes the join's f64"), and today's compiler is wrong there.
- 240 programs of three modules in which functions are written through second names (ser.py): 84 run now that batch 38 refused, none lost, none different. Some of them with `-O`: the same output.
- Rebuilds against fresh builds, bytes, output and messages: about 4,200 steps, all equal.
- Equality of fields that neither type shows, 13 pairs (e1.vl): right.
