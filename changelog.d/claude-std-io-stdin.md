## Codegen, memory & runtime (Track B)

- **D19691 closed:** `std:io` reads standard input: `stdin.readAll()` and `stdin.readLine()` (no `\n` or `\r\n`, `null` at the end), bytes kept, a failed read ending the program with the reason and exit 1 (coordinator ruling: as a failed `stdout` write does), over one floor row `__io_read__` on the native host, the engine shim and the JS loader's new `stdin` option (std.md STD3.7).
