# Divergences between the oracle and tests/cases' pins

One `<case>\t<verdict>\t<family>` line each, in one file per family (`scripts/oracle/lists.ts`),
so two changes filing different families never edit one file. `oracle.ts cases` fails on a
divergence not listed here and on a line that no longer diverges, so the list only shrinks;
`oracle.ts cases --write-baseline` rewrites the files. A family names the mechanism (`oracle:` the
oracle lacks a rule the compiler implements by a ruling, `spec:` the spec is silent, `D<id>` a
filed row, `pin:` a wrong pin). A `msg:` family is grouped by the oracle's fault message, not by
an ablation.

One family is filed; every other `@run` case the oracle runs agrees with its pin. A new divergence is
delta-debugged to a minimal witness (a line stays removed only while VL still runs and the
oracle's fault message holds) and confirmed by a one-line probe before its family is named.

| family | what VL does that the oracle does not | VL follows | probe |
|---|---|---|---|
| `generic-function-value-typed-by-destination` | a generic function stored at a function-typed destination is instantiated at the destination's types, so `T` is `i64` under `(x: i64) => i64` | D16410 | `function id<T>(x: T): T { return x + 2147483647 }`, `const f: (x: i64) => i64 = id`, `print(f(1))` |
