## Infrastructure (Track F)

- The bookkeeping preflight runs every suite tagged `// Preflight: yes` (30 tree-reading `tests/vl-scripts` suites and `tests/node/oracle_smoke.ts`, each under about 3 CPU-s) in one `vl test` run, replacing its per-suite rows; `scripts/vl-test.sh` takes several roots.
