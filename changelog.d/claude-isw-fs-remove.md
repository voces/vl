## CLI (Track C)

- **`std:fs` `removeFile`:** removes one file or link (never following it) and answers `EISDIR` for a directory, through a new `__fs_unlink__` floor row on the native host and the JS engines; `ci_verdict.test.vl` drops its `rm -f` spawn (D19613).
