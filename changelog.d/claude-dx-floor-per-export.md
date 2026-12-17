## Codegen, memory & runtime (Track B)

- **D19705 closed:** a program declares only the host imports its reachable code calls: the import scan skips unreached std functions, so a `std:io` writer no longer declares `__io_read__` and one `std:fs` export declares 2 rows, not 14; std.md STD2.7 now says so.
