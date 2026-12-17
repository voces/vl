## Infrastructure (Track F)

- D19867 re-diagnosed: the closure compile cost is the builtin filter/map lowering (about 2.27M fuel against 0.55M for a user higher-order call) and a per-lambda term linear in function count, not capture analysis; adds the capmodloop pin for a captured module-loop variable.
