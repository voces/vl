## Type system (Track A)

- **`std:panic`:** `panic(msg)` stops a program on a bug, printing `panic at <file>:<line>:<col>: <msg>` before the trap; a union `as!` miss now prints `as! T at <line>:<col>: not exact` as E8.2 says.
