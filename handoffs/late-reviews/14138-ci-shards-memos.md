# #14138 (C166) at 779eef0c, read by Opus 5.6: OK

- `fnTagStoredTyOf`: read every writer of what it rests on (`elabFnSetTy`, `fnTagged`, `fnTagNoOneSig`, type rows). Every write to an existing entry moves a count or `tyMutEpoch`; the resets clear the memo. Nothing deletes from the two tables, so their lengths can't stay equal by chance.
- `psArgKey`: `psInstIx` starts empty at each build of the place sets; the key holds member, depth, parent (nested members only, as `psInstOf`) and the arguments' rows. The two kinds of key can't meet (`=` in front).
- Bytes of today's compiler, master 7dfa7add against this head: 800 random programs full of function values (`fs.py`, `fs2.py`; 567 build), 700 earlier programs (311 build): no byte and no message differs. `compiler/entry.vl` built by both: compared below.
- Shards: a changed `@log` fails exactly the shard that has the program; the shards add up to all programs; `4/3` and `2` are refused.
- Not seen: the three rows in CI. They are `tier:full`, and this head's own checks don't show the parts `oracle` and `opt`.
  The two outputs for entry.vl are the same bytes.
