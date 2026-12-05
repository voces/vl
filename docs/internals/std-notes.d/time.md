## `std:time` (2026-12-03, #11298)

* **The clocks are `export extern`s in the registry, not floor slots** (coordinator ruling (A)):
  a scalar crosses every host, the playground included, with no compiler change.
  `nowMillis` keeps the registry's own name, which reconciles it with `docs/guide/extern.md`:
  `import { nowMillis } from "std:time"` and a hand-written `extern function nowMillis(): i64`
  are one import (`tests/vl_std_time_test.ts` pins it).
* **The calendar is a separate, pure `std:date`** (coordinator ruling): importing it needs no
  host clock, so a custom embedder doing date arithmetic supplies nothing.
* **`monotonicNanos`'s start** is the host's: the first call in the native host (`OnceLock`
  `Instant`), the time origin of `performance.now()` in the JS hosts. Only differences are
  specified, so the two need not agree.
* **Before 1970** the native host clamps `nowMillis` to 0 while the JS hosts' `Date.now()`
  answers a negative number; reachable only by setting the system clock back, so the API text
  does not mention it.
* `scripts/gen-std.vl` now collects `export extern function` too, so a missing `nowMillis`
  import gets the same "exported by `std:time`" hint as every other std value.
