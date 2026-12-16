## Self-hosting & modules (Track H)

- **Numbers get a home module:** `x.sqrt()`, `x.abs()`, `a.min(b)`, `n.clz()` resolve from `std:math` with no import (E11.4 step 3), the receiver the intrinsic's first operand; free calls stay import-only (M5.3). **D19680 closed.**
