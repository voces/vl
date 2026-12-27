# #14136 at c37fe91f (unchanged files reused where types grow less than a call is refused for) — OK

Second review, Fable 5.2, 2026-12-26, after it merged. Base: batch 26. Scenarios: tools/late-reviews/14136/ (run with seq36.sh; without V, since today's compiler takes 90 s a step on these).

Read: `growth.vl` (`noteCalls`, `isDeep`, `noteGrowing`, `letGo`), `reuse.vl:savedWalks`, `same_members.vl`.

- d1 (10 steps): a chain of calls through 20, 49, 50, 51, 99, 100, 101, 48 and 60 record types, on both sides of `DEEP / 2` and `DEEP`, beside a module that reaches the same function 3 deep and is edited once. Every step equals a fresh build in check, run and bytes.
- d2 (6 steps): a generic function that reaches itself at 2, 3, 4, 1 and 5 wider types (the stop type is an imported alias that the edits change), with a second importer at another type. 2 and 3 run, 4 and 5 are refused as on batch 26; cached equals fresh at every step.
- d3 (6 steps): only the module of a helper changes, from giving its argument back to wrapping it in a list or a record, so that a function of the unchanged module begins and stops growing. Refused exactly while it grows; cached equals fresh.
- The author's 12 scenarios (90 steps): cached as fresh.
- Repo: 14,406 answers identical to batch 26. The 288 folders run cold, warm, after a comment in each of up to three modules and after taking it out: all equal a fresh build.
