# VL guides

Each guide teaches one part of VL with small programs you can run. Read them in this order;
later guides assume the earlier ones. The precise rules are in the [spec](../spec/README.md), and the
front page, [README.md](../../README.md), shows how to install `vl` and run a program.

## The language

1. [Objects and braces](objects.md): when `{` starts an object and when it starts a block.
2. [Operators](operators.md): what each operator does, its precedence, and the `as` casts.
3. [Loops](loops.md): labels, `break` and `continue` to an outer loop, and the value a loop
   gives back.
4. [Lists, maps and sets](collections.md): building, reading and walking collections.
5. [Unions](unions.md): a value that is one of several types, and telling them apart.
6. [Narrowing](narrowing.md): how `is`, `?.` and null checks refine a type.
7. [Methods](methods.md): which functions `v.f(…)` finds, and when one needs an import.
8. [Getters](getters.md): read-only properties of your own types.
9. [Doc comments](doc-comments.md): `///` comments and what the editor shows for them.
10. [What the type checker guarantees](soundness.md): what a program that checks clean can and
    cannot do.
11. [Writing tests](testing.md): `*.test.vl` files, `vl test` and the matchers of `std:test`.
12. [Finding text by a pattern](regex.md): regex syntax, patterns from parts, and reading a
    match into a record.
13. [Waiting for answers](waiting.md): `await`, several tasks at once, and ending them early.

## Performance and data

14. [What collections cost](costs.md): the cost of each operation, and when to pick another
    representation.
15. [Reading binary data](bytes.md): integers out of a `u8[]` with `std:bytes`.
16. [Writing binary files](writing-bytes.md): building bytes and writing them to a file or a
    JavaScript host.
17. [Numeric and GPU code](numeric-gpu.md): vector types, rounding, number buffers and vertex
    layouts.

## Running with a host

18. [Calling host functions](extern.md): `extern function`, and the types that cross.
19. [Workers and shared memory](workers.md): one module in several workers over one memory.
