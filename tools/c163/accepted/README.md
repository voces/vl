# Rows of tools/c167/hidden-accepted/accepted.tsv in C163's area, sorted
Small programs, run on the new core of 2026-12-26 21:15Z (master at batch 36's base with C163's next PR). None shows a missing refusal.

| row | program | verdict |
| --- | --- | --- |
| narrowing/error-covering-test-dead-arm…:8 | a.vl | right: code that the call's types rule out is not checked |
| soundness/capture-assignment…:34 | j3 to j6 | right: `v` is an `i32` where `h()` is called, and a function is read as it is called; with `null` there it is refused |
| soundness/error-covariant-record-field-written:26 | not a fault: `const b = { x: 2 }` takes the type of its place (runs on both cores) | right |
| soundness/hole-renders-as-blank:26 | c.vl | refused, at the call instead of the operator |
| soundness/list-element-narrowing…:32 | d.vl, h4 to h9 | right by T9.14: `let g = (): K => 0` has no written type, so a call gives what each function gives. With `let g: () => K` it is refused (i1, i4 to i8) |
| soundness/error-record-union-field-merges-numbers:10 | e.vl | refused, at the test instead of the literal |
| sets/error-readonly-set-element-stored-apart:15 | g.vl | right: a `readonly` set widens, and reads convert |
| sets/error-union-elements-spread-or-viewed:22 | j1.vl | right: a `readonly` list reads each element at its own type |
| objects/error-width-readonly-list-slot…:17 | h3.vl | right: a `readonly` list may hold records of two layouts |
| lists/readonly-on-non-list-rejected:6 | h1.vl | right by lexical.md:75 and T4.9: `readonly` may stand before a record type |
| maps/error-mutable-map-widens-nowhere:47, maps/error-unwritten-map-that-would-convert:17 | j2.vl | right: a `readonly` map widens, and each value is read at its own type |
