# #14071 (CORE-4b parts 5 and 6) at 5176b07e, the last commit alone

Base: its parent 84c2017c (batch 12 with master). Tools: `tools/late-reviews/14071/`.

**Verdict: no wrong answer, no invalid module, nothing lost, no mistake newly accepted beyond the cases `known.txt`
lists with a rule. One finding for its author (1), which I would repair before the merge; the rest are notes on
faults that the parent has too.**

## What was run

- 44 hand programs (`f1.vl` to `f44.vl`) on today's compiler, the parent's core and this head's core; the 15 that
  run on the head also at `-O`, same output.
  - Inner functions with type parameters (f1 to f6, f33 to f35): called at several types, with the outer `T` and
    captured variables, calling themselves and each other (`even`/`odd`, `swap<A, B>` that turns its types around),
    two levels deep, an inner `T` hiding the outer one, an inner function that writes a captured list. All that run
    print what today's compiler prints, or what the program says where today's can't build it (f1). A `match U`
    inside one is refused by name (f3).
  - Inner functions that nothing calls (f7 to f13): a valid one no longer stops the build; a wrong result type,
    a null operand, an undeclared name, a fact that the outer test showed (f12) give the real error, as today's
    compiler does; a read of a variable declared below it runs.
  - Containers of functions at a written type (f14 to f19, f25 to f33, f36 to f41): `push`, element and field
    writes, aliases, maps, records in lists, a write inside a callee, a returned list, a capture. The attack was a
    list or record that one name knows by its functions (`const fs = [inc]`) and another writes through a written
    type, then a call through the first name. Every such program is refused by name ("a function written through
    its type where others know the functions by name") or prints today's answer (f26). A function that returns
    `i32` delivered where `(i32) => i32 | null` is written now runs (f31, T8.3); after that the call through either
    name gives `i32 | null`, so a later write of a function that gives null can't be read as a number (f36, f40
    refuse `r.f(1) + 1`).
  - Type tests on records that hold functions (f20 to f24, f42 to f44): where another field tells the members
    apart the test is right (f22: `tag: i32` against `tag: string`, a member with one more field, in a list); where
    only function types do, it is refused by name (f21, f23, f44). No guess found.
- 3 edit sequences in two modules for this PR's parts (`scn/k1`, `k3`: an inner generic function gains a use, a
  wrong type, a second type parameter; an uncalled inner function becomes called; record types with functions
  change under a test): 12 steps, check result and output from a kept cache equal a build from nothing.
- The repo's 14,406 single-file programs, head against parent: none lost, 284 newly right (152 by `@log`, 132 by
  today's output), 26 newly running with nothing to compare (20 in `known.txt` as accepted with a rule, 6 `known/`
  cases where today's compiler is the one at fault), 2 that differ from today's or `@want` and are listed (D19762
  in `known.txt`, D19826 prints what its `@want` says).

## 1. Finding: an inner type parameter beside `i32` in a union is refused as "the same at run time"

```vl
function annotated<T>(x: T): i32 {
  function wrap<U>(u: U): (T | U)[] { return [x, u] }
  return wrap("a").length
}
print(annotated(1))
```

Today's compiler prints 2. The head: "`i32` and `U` are the same at run time, so no test can tell them apart in
one union" (`findings/v1.vl`). With `annotated(1.5)` it runs (`v2.vl`). The same for `U | i32` written in an inner
function's own types, whatever `T` is (`v7.vl`: `{ a: T, b: U | i32 }`). `functions.vl:calledLocal` stands a
nominal type over `i32` in for `U` while it reads the signature, and the union's check sees that body. Repo case:
`generics/nested-generic-result-joins-encloser-and-own-param-spellings.vl`. A valid program with a false type
error; the parent refused it by name.

## 2. Notes: faults the parent has too

- **The compiler stops on a kept build** (`scn/k7`, on master since batch 10 at least): `t.vl` exports
  `F = (x: i32) => i32`, `inc`, `dbl`, `mk(): F[]` and `change(fs: F[]) { fs[0] = dbl }`; `main.vl` does
  `const fs = mk(); fs.push(dbl); print(fs[1](5))`. Build with a cache folder, change the body of `change` to
  `fs[0] = (x: i32) => x - 1`, build again: "the compiler itself trapped while compiling t.vl". A build from
  nothing prints 10. For whoever owns kept builds (C152).
- **Internal error** (`f43.vl`, on batch 10 too): `A` and `B` differ only in a function type, `C` is another
  record; `if x is C { return -1 }; return x.n` for `x: A | B | C` gives "rule 2 at node 5: a field read of a
  non-record". Without `C` it is refused by name (`f44.vl`).
- **A method declared inside a function, called from a lambda** (`findings/v4.vl`): `const g = () => p.foo()`
  with `function foo(self: P)` beside it says "no field 'foo' on P"; called directly it runs (`v3.vl`). The
  parent said both that and "not built yet"; now only the false error is left. Repo cases:
  `ufcs-decl/y-nested-fn-inner-call-from-closure.vl`, `known/D20257-…`.
- Valid repo programs whose refusal went from a name to a type error because an earlier named refusal is gone and
  an older fault is reached: `closures/generic-list-written-delivered-where-it-fits.vl` (`findings/v6.vl`: a list
  variable of `[id]` that had `inc` pushed, then is given `[id, id]` and handed to `((x: string) => string)[]`:
  "push: expected (string) => string, got function"), `lists/is-list-over-a-list-a-called-function-writes.vl`
  (`v5.vl`: `const n = []; if n is f64[] { n.push(7) }`), `closures/closure-result-map-union.vl`,
  `closures/twin-fieldset-deep-composite-narrowed-call.vl`, `closures/field-closure-chain-same-fieldset.vl`,
  `closures/twin-fieldset-closure-field-sig-split.vl` (all four: "expected (…) => K0, got function" for a lambda
  with untyped parameters in a record), `records/maker-function-fields-of-a-set-read-and-delivered-into-a-nullable-record.vl`.
- 19 error cases went the other way, from "not built yet" to the real error (the `generics/error-hole-…-nested-…`
  family), which is this PR's gain.
