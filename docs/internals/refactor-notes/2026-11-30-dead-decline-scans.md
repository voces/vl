# Dead IR decline sites: what was scanned (2026-11-30)

The first architecture-ratchet deletion (#11158) removed 39 decline calls in `ir_build.vl`.
Each sat under `if ibMiss != "" { … }`. `irBMiss` keeps only the first reason, so a reason
written under that guard is never recorded. Removing them took `ir-refusal-templates` from
1002 to 985. The scans below found nothing further, so they need not be repeated as they
stand. The coordinator ruled that hand-proving the rest is not worth the lane.

- **Already-missed guards.** A guard of exactly `(ibMiss|lwMiss) != ""` (optionally `&& …`,
  never `||`) whose block is only a decline with a literal reason. 39 sites, all removed by
  #11158.
- **Repeated guards in one function.** 21 pairs of the same decline guard text. All are in
  sibling branches, such as the `is` rungs, the `arm == …` arms and the field-staging
  `else if`s, so neither guard dominates the other.
- **Dominated guards.** An identical earlier guard that returns, in the same block or one
  enclosing it, with no block exit and no assignment to the condition's identifiers in
  between. 0 sites.
- **Unrecordable second declines.** An unconditional, non-returning decline followed in the
  same block by another decline. 0 sites.
- **Reachability probe.** A scratch compiler counted every `irBMiss`/`irLMiss` reason over
  26,892 corpus files, 305 capability probes, the scripts and the self-compile. 15 of 1002
  templates fired, all in failing programs or probes. Unexercised is not dead: removing a
  refusal whose guard a legal program can reach turns it silent.

What is left is semantic subsumption: a guard implied by a different earlier test, or by a
caller's contract. Only a per-site proof can show it, and no scan ranks where such sites are.
