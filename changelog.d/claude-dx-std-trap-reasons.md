## Codegen, memory & runtime (Track B)

- `std:buffer`: a view's extent check and a forged `bufferRelease` mark trap naming the function and value (`std:buffer.u8view: 4 elements at byte 2 are not inside a buffer of 4 bytes`), not a bare `unreachable` (D18727); per-access index checks stay bare, for loop speed.
