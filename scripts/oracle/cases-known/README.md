# Divergences between the oracle and tests/cases' pins

One `<case>\t<verdict>\t<family>` line each, in one file per family (`scripts/oracle/lists.ts`),
so two changes filing different families never edit one file. `oracle.ts cases` fails on a
divergence not listed here and on a line that no longer diverges, so the list only shrinks;
`oracle.ts cases --write-baseline` rewrites the files. A family names the mechanism (`oracle:` the
oracle lacks a rule the compiler implements by a ruling, `spec:` the spec is silent, `D<id>` a
filed row, `pin:` a wrong pin). A `msg:` family is grouped by the oracle's fault message, not by
an ablation.

Two families are filed; every other `@run` case the oracle runs agrees with its pin. A new divergence is
delta-debugged to a minimal witness (a line stays removed only while VL still runs and the
oracle's fault message holds) and confirmed by a one-line probe before its family is named.

| family | what VL does that the oracle does not | VL follows | probe |
|---|---|---|---|
| `generic-function-value-typed-by-destination` | a generic function stored at a function-typed destination is instantiated at the destination's types, so `T` is `i64` under `(x: i64) => i64` | D16410 | `function id<T>(x: T): T { return x + 2147483647 }`, `const f: (x: i64) => i64 = id`, `print(f(1))` |
| `is-on-type-parameter-read-off-values` | `is T` (N2.7) and a value pattern a local const spells over a type's name read the instance the checker bound; the oracle reads the instance off the argument's value | N2.7, D3271 | the filed cases, e.g. `match/const-arm-precedence.vl` |

## Scope: what the oracle skips on purpose

Coordinator ruling, 2026-11-30: the low-level intrinsics (`__load_*`, `__store_*`, `__splat_*`,
`__array_new_default__` and their kin), `flat`, and atomics are out of the oracle's scope. They
spell wasm-level memory and lane semantics, and the oracle exists to state the language's meaning
above that level; a case that needs them stays SKIP. Every other SKIP reason is coverage still to
add, in the coordinator's order: builtin methods and parser gaps, then the language features
(intersection types, labelled blocks, `is` on a type parameter, `break` with a value), then the
std modules (`interp.ts` `STD_SOURCE` names those read off their own source), then multi-file
cases, which run from their `entry.vl`.

Coordinator ruling, 2026-12-01: `std:buffer`'s meaning is linear memory, so the oracle reads it
off its source over a memory substrate (`interp.ts` `installMemIntrinsics`) that only a std module
read off its source can reach. A program's own intrinsic call still SKIPs, and user intrinsics,
`flat` and atomics stay out of scope. An atomic inside std takes its single-threaded meaning (a
plain load, a plain compare-and-swap); there is no concurrency model. An address matches the
compiler's only as far as std's own code computes it, over the default heap window
`[1024, 2^31 - 8)`; a case printing an address std's code does not fix would compare it by shape,
not value. No running case needs that today: the nine that print an address print std's bump
allocator's, and agree by value.

Coordinator ruling, 2026-12-01: `std:simd` is out of scope for the same reason as user
intrinsics: its meaning is its lane intrinsics, so the oracle does not read it, and a case that
imports it stays SKIP.

A newly run case that disagrees is triaged; where the compiler is wrong it is a clause-1 row, and
its pin is never moved to fit.

## Status, 2026-12-01: the coverage lane is paused

The coordinator's tiers are done (builtin methods and parser gaps; the language features;
`std:array`, `std:str`, `std:math`, `std:buffer`, `std:fmt`, `std:json`, `std:utf8`, `std:utf16`
and `std:bytes` read off their source; multi-file cases with per-module checker facts; the last
parser and type-form gaps). `oracle.ts cases` over the 8,525 `@run` cases in tests/cases:

| population | cases | what moving it would need |
|---|---|---|
| AGREE | 8,257 | — |
| DISAGREE, filed | 6 | the two oracle-side families above: instance-typed `is T`, a generic function value typed by its destination |
| UNSOUND | 0 | — |
| SKIP, out of scope by ruling | 186 | nothing: user intrinsics 118, `std:simd` 36, `flat` 26, atomics 6 |
| SKIP, oracle step budget | 14 | a cheaper walk or a larger budget for the long-running cases (fuel, recursion depth, host stack) |
| SKIP, T2.5 literal typing | 10 | the use-join pass's remaining forms (a float constant at an integer use, an overflowing constant) |
| SKIP, spec gap | 9 | a spec ruling: slices out of range or inside a code point, a radix constant tree at `f32` |
| SKIP, a method on a value | 8 | per case: a field or method the oracle's value model lacks |
| SKIP, `extern` | 8 | a host model; an extern's meaning is the host's |
| SKIP, other std modules | 14 | `std:idtable` 5: added to `STD_SOURCE` (it uses no intrinsic); `std:test` 4: `__callsite__`; `std:fs` 2 and `std:process` 1: a host I/O model; `std:atomic` 2: out of scope (atomics) |
| SKIP, `is` on a type parameter | 5 | the instance-typed `is T` the first family names |
| SKIP, other | 8 | a relative import from a single-file case 5, two type forms, one nested match pattern |

