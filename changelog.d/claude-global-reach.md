## Codegen, memory & runtime (Track B)

- **D19655 closed:** a top-level `let`/`const` with a pure initialiser at a scalar or list type is built only when reached code reads it, so `import { sqrt } from "std:math"` no longer builds the module's tables (2,232 → 379 bytes).
