## Codegen, memory & runtime (Track B)

- `std:buffer`: every precondition trap names its function and the failing value (`std:buffer.getU8: index 9 is outside [0, 4)`, a view's extent, a forged `bufferRelease` mark) instead of a bare `unreachable` (D18727); view loop shapes unchanged, about 1 KB at `-O`.
