## Infrastructure (Track F)

- **arch-perf §8, D19856:** records why a `P.toks` span table cannot release the tokens (`elabPrepare` re-enters the checker; ~400 of 511 sites; net 60-100 MiB) and the linear D19856 remainder (~0.03% of L2 fuel).
