# PR 14022 (CORE-6b part 2) at 46c4e37b: OK to merge, one small fix can follow
Reader: Opus 5.6. Compared with its base 9472360b and today's core.
- Fault, on master too: "label rest" never fires (`calls.vl:placesOf` gets only the arguments before the rest parameter). `f(a: 1, 2, 3)`, `f(1, q: 3)` and `f(a: 1)` run with `function f(a: i32, ...r: i32[])`; today's refuses all three.
- 94 bodies of an uncalled export: none refused that today's accepts; 30 accepted that today's refuses as "more than one type", as on master.
- 97 programs of assignment values, constants, zero divisors, shifts, ranges, defaults, labels: of those that build, only the labels are wrong.
- 1,920 rebuilds that change which exports have a caller: errors and output size as in a fresh build.

# Second read, at c5cb51e3 (against claude/batch-1225e 247b8937): OK to merge
- both-cores against the batch: no program lost or newly wrong; 7 more right, 101 more refused with the same words as today.
- 50 programs that export what nothing calls: refused wherever today's core refuses, but for two that the batch accepts as well (a parameter given to an `i32` place and to an `f64` or `i64` one).
- 840 random programs of nested assignments used as values: 205 build on both cores, all print the same. 60 that the batch accepted are refused now, and today's core refuses all 60 (`id(r.f2 = 4.5)` into an f32).
- Rebuilds: 2,304 pairs with errors there and back, once more with the library as a dependency: sentences, places and bytes as fresh, but for the point below.
- Can follow, before anything reuses a build: a library with `1e999`, rebuilt with the number corrected, is still refused with "float literal overflows f64". `wrongNumbers` reads every node from the module before to the root, so also those of the text that was replaced. No command passes a build to reuse today (core_build.vl gives null).
- Can follow: a wrong default in a dependency's function that nothing calls is still reported (D4.7); it was before too. `const base: i32 = 4` as the default of an i64 parameter is refused, today's core takes it; the batch does the same.
