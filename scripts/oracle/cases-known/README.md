# Divergences between the oracle and tests/cases' pins

One `<case>\t<verdict>\t<family>` line each, in one file per family (`scripts/oracle/lists.ts`),
so two changes filing different families never edit one file. `oracle.ts cases` fails on a
divergence not listed here and on a line that no longer diverges, so the list only shrinks;
`oracle.ts cases --write-baseline` rewrites the files. A family names the mechanism (`oracle:` the
oracle lacks a rule the compiler implements by a ruling, `spec:` the spec is silent, `D<id>` a
filed row, `pin:` a wrong pin). A `msg:` family is grouped by the oracle's fault message, not by
an ablation.

Nineteen families are filed; every other `@run` case the oracle runs agrees with its pin. A new divergence is
delta-debugged to a minimal witness (a line stays removed only while VL still runs and the
oracle's fault message holds) and confirmed by a one-line probe before its family is named.

| family | what VL does that the oracle does not | VL follows | probe |
|---|---|---|---|
| `instance-return-join` | a function's returns join at the instance T9.1 checks (T3.6): `[1, 2, 3]` returned beside `[t, t]` at T = f64 is built as `f64[]`; the oracle erases `T`, so it builds `i32[]` | T3.6, T9.1, D2876 | `generics/generic-body-narrowed-list-read-value.vl` |
| `instance-newtype-render` | a hole over a type parameter at a newtype instance calls the newtype's home renderer (D18343); the oracle erases `T`, and a newtype value is its base number with no brand, so it renders the base | L7.3a, D18343 | `templates/home-renderer-newtype-in-generic-body.vl`, `templates/home-renderer-in-nested-open-function.vl` |
| `instance-union-members-render` | a hole over a type parameter at an undeclared union instance renders member by member through each member's home renderer (D18363); the oracle erases `T` and finds no renderer for the union, so it faults printing the record | L7.3a, D18363 | `templates/home-renderer-union-members-in-generic-body.vl` |
| `instance-brand-is` | `x is T` at an instance whose `T` is a `new` type tests the brand, not its erased base, so `x is T` at `T = Meters` over an `f64` is false (D18840); the oracle erases `T`, so it tests the base and answers true | T10.2, T9.1 | `generics/is-type-param-at-brand-keeps-brand.vl` |
| `list-test-before-write` | a list returned through a call and written only after a test is empty at the test, so `is string[]` is true; the oracle types it by the later write and answers `other`. Oracle gap, VL correct (coordinator ruling, 2026-12-17) | N2.2 | `lists/is-list-empty-returned-through-a-join-then-written.vl` |
| `holder-push-element` | a list pushed into an un-annotated list of lists takes the holder's element type (`keep = [[1]]; keep.push(x)` makes `x` an `i32[]`), so `x is string[]` is false while `x` is empty; the oracle has no rule unifying an un-annotated list's element with a holder it is pushed into, and answers an empty list's `is` by its emptiness. Oracle gap, VL correct (coordinator ruling, 2026-12-04) | D18413, coordinator ruling 2026-12-04 | `lists/unannotated-holder-push-fixes-the-pushed-list.vl` |
| `value-if-empty-join` | an unwritten `[]` arm of a value `if` beside a fixed list keeps its own element until a write reaches the join, so `is string[]` of the bound value is true (`const xs = if c { [] } else { [1] }`); the oracle pins the literal at the join and answers `other`, while it agrees on the function spelling (`either(c, [], [1])`). Oracle gap, VL correct | T6.1 | `lists/is-list-value-if-join-beside-literal.vl` |
| `map-arm-storage-twin` | a map member delivered into a union that holds it only as another map takes the destination map stored as it (`A = {[string]: string}` into `C \| B \| i32` with `B = {[string]: string \| null}` is `B`), so `is B` holds; the oracle's `is` falls back to a conforming arm only for records, so the map matches no arm. Oracle gap, VL correct (coordinator ruling, 2026-12-05) | `union-arms` step 7, D18550, coordinator ruling 2026-12-05 | `maps/union-map-member-retag-picks-storage-twin.vl` |
| `map-union-by-values` | over a union of map types, `is` reads the values where one member is covered by the pattern and another partly fits it stored alike or apart only by a null (narrowing.md N2.2), so `{[string]: string} \| {[string]: string \| null}` holding only strings is `is {[string]: string}`; the oracle answers by the arm the map was delivered at |
| `fn-union-arm-conversion` | a function delivered into a union lands in the one function arm it converts to (`t: (k: K) => K` into `((k: K) => string) \| i32`), so `is` that arm holds; the oracle tags only an arm the signature matches exactly, so the value stays untagged and `is` answers false. Oracle gap, VL correct | T8.3 | `closures/litunion-result-as-string-fn.vl` |
| `shape-type-match` | a type match or type test over a type parameter (`match T { string => …, _ => … }`, `if T is string`) takes, at each instance, the first arm its type argument fits; the oracle erases `T` and has no type match, so it refuses `T` as undeclared. Oracle gap, VL correct | T9.11 | `generics/shape-type-match-runs.vl` |
| `narrowed-demand` | a write or value use through a read an `is` test narrowed an unwritten collection to fixes the collection at the tested type, so a later `is` of another type is false; the oracle answers an unwritten collection's `is` by its emptiness and fixes nothing. Oracle gap, VL correct | T6.1 | `narrowing/narrowed-unwritten-collection-demands.vl` |
| `hole-pin-width` | a body hole and a later number at one type parameter bind at each pin's width (`pick(y, 0.1)` at `y: f32` computes at f32); the oracle erases the hole's pin, so it computes at f64. Oracle gap, VL correct | T9.6 | `generics/hole-beside-number-at-one-type-param.vl` |
| `lit-union-value-member` | a value typed a literal union (`a: 1 \| 2`) delivered to a union holding those literals and a number (`1 \| 2 \| f64`), directly or as a join arm, stays on its literal member, so `is 1` is true; the oracle carries no static type on a plain integer, so it converts it to `f64` | T3.1 | `unions/join-arm-and-list-element-land-on-their-own-member.vl` |
| `list-element-join-typed` | a float literal list element beside an element a numeric join typed (`[0.1, if c { h() } else { 1 }]` with `h(): f32`, or `[0.1, v]` with `v` bound from that `if`) adopts the join's `f32` into `1 \| f64 \| f32`, so `is f32` is true; the oracle adopts beside a call or its binding (`[0.1, h()]`), and beside the same `v` in an `if` arm, but not as a list element beside a join's value, nor beside an inner `match` or a `??` arm. Oracle gap, VL correct | T3.6 | `unions/literal-element-beside-destination-typed-join-takes-join-number.vl` |
| `write-narrows-to-value` | a write narrows the place to the value's type (N4.1), so an `i32` written under an `is f64` guard the narrowing already decides reads `x is i32` true; the oracle keeps the number at the narrowed arm | N4.1, D18790 | `narrowing/decided-guard-write-retires-outer-narrowing.vl` |
| `list-literal-member-choice` | a list literal delivered into a union of list members lands on the member its elements select, whatever the member order (`[1]` into `i64[] \| K[]` is `K[]`, into `f64[] \| (i32 \| string)[]` is `(i32 \| string)[]`); the oracle builds it at the first list member it fits. Oracle gap, VL correct | T3.1, D18792 | `narrowing/list-literal-lands-on-the-member-its-elements-select.vl` |
| `generic-value-delivery` | a generic function read with no call and delivered to a function type, as a declared binding's initializer, a list literal's element read, or an argument at a parameter an earlier argument binds, is that type's instance (`const g: (t: i32) => string \| null = [nothing][0]`, `k(i, nothing)`); the oracle binds a generic's type parameters only from a call of it, so it refuses the parameter as unbound. Oracle gap, VL correct | T9.6 | `generics/generic-value-judged-after-call-bindings.vl` |
| `instance-list-record-field` | a list a type parameter holds, built into a record field typed `readonly f64[]` in a generic body, holds the field's elements at each instance (`boxed<T>([2147483647]).items[0] + 1` is 2147483648); the oracle erases `T`, so the field keeps the argument's `i32` elements and the sum wraps, while it converts the hole spelling (`boxed(x)`). Oracle gap, VL correct | T9.1 | `lists/open-list-into-wider-list-dest.vl` |
| `init-moves` | a top-level initializer a run point reads above its declaration moves above that run point where S3.6 allows it, so `function rn() { return n }; print(rn()); const n = 3 + four()` prints 7; the oracle runs declarations in source order and traps on the read. Oracle gap, VL correct | S3.6 | `globals/read-before-init-scalar-traps.vl` |
| `join-tree-radix-float` | a radix `>>>` over a join that a float reads computes at 64 bits and is delivered as its value (`const f: f64 = (if c() { -0x1 } else { 0 }) >>> 40` is 16777215); the oracle computes the path as an `i64` value and refuses it at `f64`, while it delivers the straight-line `-0x1 >>> 40`; the same holds under `as f64` and at `i64 | i32`, where it shifts the path at 32 bits. Oracle gap, VL correct | E9.1, T2.3 | `numerics/join-tree-radix-float-shru.vl` |
| `join-tree-binding-peer` | a `>>>` over a join beside an `i64` binding operand is settled at 64 bits by its peer, as its straight-line spelling is (`((if c() { -1 } else { -2 }) >>> 1) + big` with `const big = 4294967296` is -9223372032559808513); the oracle shifts the path at 32 bits, while it agrees beside a literal `4294967296` and on `(-1 >>> 1) + big`. Oracle gap, VL correct | E9.1 | `numerics/join-tree-shru-union-peer.vl` |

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

Coordinator ruling, 2026-12-01, extending T2.3: `f32` is a VL type and T2.3's `f64` rule extends
to it. A radix constant tree read at `f32` computes at 64 bits and rounds through `Math.fround`,
as every `f32` result and store does. A string slice that cuts a code point stays SKIP: modelling
strings as UTF-8 bytes is a representation change not worth its three cases.

A newly run case that disagrees is triaged; where the compiler is wrong it is a clause-1 row, and
its pin is never moved to fit.

## Status, 2026-12-01: the coverage lane is paused

The coordinator's tiers are done (builtin methods and parser gaps; the language features;
`std:array`, `std:str`, `std:math`, `std:buffer`, `std:fmt`, `std:json`, `std:utf8`, `std:utf16`
and `std:bytes` read off their source; multi-file cases with per-module checker facts; the last
parser and type-form gaps; then the filed DISAGREEs and the in-scope SKIP buckets).
`oracle.ts cases` over the 8,536 `@run` cases in tests/cases, 2026-12-01:

| population | cases | what moving it would need |
|---|---|---|
| AGREE | 8,304 | — |
| DISAGREE, filed | 1 | the oracle-side family above: a function's returns joined at the instance |
| UNSOUND | 0 | — |
| SKIP, out of scope by ruling | 184 | nothing: user intrinsics 114, `std:simd` 36, `flat` 26, atomics 6, `std:atomic` 2 |
| SKIP, oracle step budget | 15 | a cheaper walk or a larger budget (fuel, recursion depth, host stack); left as ruled |
| SKIP, `extern` | 8 | a host model; an extern's meaning is the host's; left as ruled |
| SKIP, T2.5 literal typing | 6 | the use-join's remaining forms: an empty list widened by its own writes after a pushing hole callee (D2218), a constant overflowing `i32`, an annotated join at a pin |
| SKIP, spec gap | 3 | a string slice that cuts a code point (legal VL; the oracle's strings are text), left as ruled |
| SKIP, `is` on a type parameter | 5 | the instance-typed `is T` the oracle does not model (I3) |
| SKIP, other | 10 | a relative import from a single-file case 5, `std:fs` 2 and `std:process` 1 (a host I/O model), a nested match pattern 1, `v128` 1 |

