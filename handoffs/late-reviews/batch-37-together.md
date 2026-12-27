# Batch 37 as a whole (claude/batch-1226zf at 9d6be273: #14198, #14201, #14203, #14204)

Second reviewer, Fable 5.2, 2026-12-26 21:58Z. Asked for by the integrator: #14201 asks the saved records that #14203 changes.

**Nothing found on the batch's build.**

Tools: tools/late-reviews/batch-37/ and those of 14201/ and 14196/kept/.

- **A library of functions in a record, a list and a map at its top level, with a generic function (lib/, z3/):** four
  programs import it in turn, one of them refused by a type error, then the library changes twice: 14 steps of
  `check`, `run`, bytes plain and `-O`, each with the cache carried over against a build from nothing: all equal.
  On batch-1226zd, without #14203, the same run stops at step 1 with "the compiler itself trapped while compiling lib.vl".
- **The editor on the same library (turn.ts):** one checker is asked for diagnostics, names with declarations, colors,
  fields and hints of the four programs and the library, ten times in turn; every answer is a new checker's.
- **Renames (14201/rr.ts):** 1,871 renames in 285 programs, each run again: 1,866 answer as before, the other 5 are in
  programs that are refused before and after. The edits are those of #14201's own head.
- **After an edit (14201/keys2.ts, 284 edits):** names, colors, fields, shorthands all as a full check; hints differ in
  59, the same 59 as on #14201's head (its follow-up #14210 is about them).
- **Older kept builds:** 16 runs (115 steps), all cached as fresh.
