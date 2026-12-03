## Infrastructure (Track F)

- **Master gates:** every push to master grades all eight capability-matrix shards and the
  registration census on the merged tree (`master-gates.yml`); a red run is bisected by
  `ci-bisect.yml` to a `master-gates/bisect` status, as a red CI push is.
