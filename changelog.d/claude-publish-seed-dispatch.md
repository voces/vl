## Infrastructure (Track F)

- CI: a green `CI master grade` run dispatches publish-seed itself; the `workflow_run` trigger never fired for a grade that master-grade.yml dispatches with GITHUB_TOKEN, so `seed-latest` had not moved since 2026-12-06.
