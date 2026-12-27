# #14020, C156: shorter CI for core pull requests: second review

Head cc44dc51 against master 9472360b. Reviewer on Fable 5.2.

**Verdict: OK to merge. Nothing wrong found; one note on `late-demands`.**

## `emit_mono.vl:monoFrameNameUnread`

The stack starts as exactly the roots, and only `monoScopedKids` pushes, always on top. So the stack is as long as
the roots left exactly when every node of the root walked last is gone, and the next pop is a root. `left` falls
before the validity test and before the "dead function" test, so a root that is skipped still counts. A root
pushed twice sits at two root places and is a root both times, as with the list search. The two tests can differ
only where a root's node is also reached from inside another root, and the roots are either one function body or
the program's own statements, which hold each other nowhere. `root` matters for a `Block` alone.

Run: 5,038 repo programs built by today's compiler before and after: 4,272 build, all to the same bytes; 764 fail
with the same words (two name the compiler's size in a trap report).

## `scripts/late-demands.vl:imported`

On this tree it takes 30 files out (`tests/vl/support/*`, `tests/vl/core/linked/*`, `tests/vl/ir_unit/*`), and each
is imported by an `import … from` statement of a file that is still built (checked with a model of the function
and a parse of the import statements). The counts of `it(` are the same before and after the moves, plus the two
"holds every module" tests.

Note: it can hide a file that nothing builds in two ways, neither present today. (1) It reads ` from "` anywhere
in the text, so a program written inside a string or a comment of a test (`"import { a } from \"./x\""` is safe by
its escaped quote, a backtick or a comment line isn't) takes `x.vl` out though the test doesn't import it.
(2) Two `tests/vl` files that import each other are both taken out. Reading only lines that start with `import`
and keeping a file that every importer of is itself taken out would close both.
