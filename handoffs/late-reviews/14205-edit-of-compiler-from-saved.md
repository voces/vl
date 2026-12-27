# #14205 an edit of the compiler rebuilds from saved results, at f0c13ab1
Opus 5.6, 2026-12-26. **OK to merge.** Merged on batch 39 and built.
- 86 recursive programs whose types grow (grow.py): the same as on batch 39.
- 4,367 steps of edits (ser.py and every older series), kept build against fresh one: bytes and messages equal.
- Edits of growth.vl, bytes_io.vl and code.vl under a build of closures.vl (self.sh): equal bytes. These edits did not change the output, so this shows only that they did no harm. An edit rebuilds in 58 to 118 s, against about 160 s.
