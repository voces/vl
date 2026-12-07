# Shape functions expanded per instance (`shape-walk`)

[Architecture](../README.md) › [Proposals](README.md) › `shape-walk`

**Status:** planned

**Invariant.** A generic function whose body tests or walks a type parameter
([types.md §T9.11](../../spec/types.md#t9-11)) is never a template. Each solved type-argument
vector it is called at gets one expansion. The expansion is an ordinary declaration with no type
parameters: every type test is decided and every walk is unrolled. The checker checks it, and
nothing downstream sees a shape construct.

## Prevents by construction

- **Code the checker never saw.** A type-directed function written straight into wasm or IR has
  no check of its own, and a defect in its generator is a wrong value at run time. Here every
  derived body is VL that the ordinary checker accepted at its concrete types.
- **Runtime reflection.** Nothing about a type survives into the emitted code except the code the
  expansion wrote: a field read is a static read of the record's row, and a type test is a
  constant.
- **A walk reaching `inst`.** One template node would map to many instance nodes, or to none in a
  branch that is not taken. [`inst`](../inst/README.md) depends on each node's type at an instance
  being the template's type under the substitution, and a walk would break that. An expansion is
  not generic, so it has no instances and `inst` never reads a shape function.

## Interface

- **Producer:** the expansion, memoized per (declaration, solved `TyId` vector). It copies the
  declaration's body onto the arena with the vector substituted.
  - A type test `T is X` becomes `true` or `false`, and a branch that is not taken is dropped
    before the check.
  - `for field f: F in T` is unrolled once per field of the record's name-sorted row
    ([`records`](../records/README.md)). Each copy binds `F` to the field's type and `f.name` to
    its name as a literal, and rewrites `x.[f]` to `x.<name>`.
  - `for member M in T` is unrolled once per member, in the union's layout order
    ([`union-arms`](../union-arms/README.md)).
  - A record built by a walk becomes a record literal.
  - A call in the body to a shape function at the types of this expansion is a call to that
    function's expansion at those types. The memo turns a walk over a recursive type into
    recursion.
- **Checker:** checks a call to a shape function against the function's signature alone. T9.11
  requires the signature to be annotated in full, so the call needs no body. The checker records
  each call's solved vector. It never checks the body as a template, and checks each expansion as
  an ordinary declaration. A refusal in an expansion names the call and the walk path that
  produced the code.
- **Readers:** the rewrite that points each call at its expansion, the checker's pass over the
  expansions, and everything after the check. Those later passes see ordinary declarations only.

## How it would be built

- **The pass.** It runs as a phase of the pin loop, beside `compiler/check_pins.vl:pinDeepIs`,
  and in the same shape: clear the diagnostics, expand, rewrite the call sites, and re-check with
  `compiler/check_pins.vl:checkProgramResumed`.
- **Rounds.** An expansion's calls at new vectors are expanded in the next round, until no new
  vector appears. [T9.8](../../spec/types.md#t9-8) already refuses a self-call at a larger type,
  and the memo terminates a recursive type, so the rounds end.
- **What it replaces.**
  - The deep-`is` generator, `compiler/json_walk.vl:jwExpand`, becomes a std function written as
    a walk. A deep `is` over `Json` is then an ordinary call to it.
  - Stage 3's typed decoder is never written as a compiler generator. `std:json` writes
    `fromJson<T>` and `toJson<T>` as walks.
  - A derived `toString` for template holes moves to `std:fmt` as a walk.
- **What stays.** Structural `==` stays with [`eq-plan`](eq-plan.md). It compares across
  representations, for example `i32` against `i64` and packed lists, and a walk over one `T`
  does not see representations.
- **First slice.**
  - The type test, the field walk and the record built by a walk, for a flat record of `i32`,
    `f64`, `string` and nullable fields.
  - The acceptance program is `fromJson<T>` over such a record, parsed straight from the text,
    and measured against `parseJson` followed by deep `is`, and against Node's `JSON.parse`.

## Open questions

- Whether a branch that no instance takes is checked at all. Leaving it unchecked is how Zig and
  C++ behave. The cost is that a mistake in it shows only when some program takes it.
- How a walk sees a `new` type. The serde design serializes a `new` type as its base.
- Whether a map `{[K]: V}` gets a walk of its own, or only a type test that binds `K` and `V`.
- How many unrolled nodes one expansion may hold before the compiler refuses it.
