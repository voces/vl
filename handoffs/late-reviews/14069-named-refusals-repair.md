# #14069 (CORE-4: a named refusal only where the test would have helped the read) at 06f374c3

Base: master d6226a47 (batch 10). It repairs the finding of `14049-named-refusals.md`.

**Verdict: OK to merge.** No program moves between run and refused, in either direction.

## What was run

- The 45 programs of the first review (`tools/late-reviews/14049/named/`), batch 10 against this head. 12 change,
  all from "not built yet: what a test showed of a part, past this code" to the real error ("operator '+' is not
  defined for i32 | null and i32"): r5, r6, r7, r12, r20, s1 to s5, s13, s16, the ones its author names. The five
  valid programs that must keep the name keep it (r4, r11, r17, r21, r24). Still named though the mistake is the
  program's own: r10, r18, r23, r27 (first of two errors), s6, s10, s11, as its author says.
- 16 new programs (`tools/late-reviews/14069/`) on the two parts that are not about names. `t1.vl`: an inner
  function reads the tested part and then writes null to it; a real mistake, now the real error. `t2.vl` to
  `t10.vl`: a method declared below its caller, called on a list, a map, a record with a list, a list of lists, a
  list with null beside records, with the tested part one field further in; and the same call as a plain
  function. `u1.vl` to `u6.vl`: methods on a list that call themselves or each other while a fact stands, with
  and without a write. All 16 give on this head what batch 10 gives, and where today's compiler runs the program
  (t7, t10, u2, u3) the core prints the same.
- The repo's 14,406 single-file programs, this head against batch 10: every output and every refusal is the same,
  word for word.
- The four edit sequences of the first review (`named/scn/c1` to `c4`, 15 steps): check result and output from a
  kept cache equal a build from nothing.

## Notes, none blocking

- `nulls.vl:writtenIn` sees only `=`. A part that the inner function changes with `+=` or a method still counts
  as shown, so such a mistake keeps the name; nothing is accepted by it.
- No repo program shows any of this: the 12 repaired messages are in hand programs only.
