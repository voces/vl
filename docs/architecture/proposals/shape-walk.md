# Shape functions expanded per instance (`shape-walk`)

[Architecture](../README.md) › [Proposals](README.md) › `shape-walk`

**Status:** planned

**Invariant.** A shape function ([types.md §T9.11](../../spec/types.md#t9-11)) is never checked or
emitted as a template: every call to it, at any instance, reaches the one checked, non-generic
expansion at that call's canonical type-argument vector.

Complete programs, their output, the refusals and what each call expands to:
[examples](shape-walk-examples.md).

## Prevents by construction

- **A type rendered to source and resolved back.** Today's derivation renders a type as text,
  re-lexes it and resolves its names again (`compiler/json_walk.vl:jwExpand`). That path fails in
  three ways: a mangled name escapes, a name resolves in the wrong module's scope, or a cyclic
  type cannot be rendered. An expansion binds each name to its type directly, so none of these
  can happen.
- **A compiler generator for each type-directed feature.** Each derived function written in the
  compiler (deep `is`, a typed decoder, a printer) brings its own generator and its own matrix of
  call-site positions. A shape function is VL, and its calls are ordinary calls.
- **A walk reaching `inst`.** One template node would map to many instance nodes, or to none in a
  branch that is not taken. [`inst`](../inst/README.md) depends on a node's type at an instance
  being the template's type under the substitution, and a walk would break that. An expansion is
  not generic, so `inst` never reads a shape function.

## Why an expansion is not an instance

An instance of an ordinary generic cannot carry a shape body, for two reasons.

- **A template typing cannot give a branch its value type.** A decoder's branch makes a value of
  `T`: under `T is string`, `return str(c)` delivers a `string` to `T`. Narrowing a type
  parameter in the template gives only that `T` fits `string`, not that `string` fits `T`. So the
  branch types only at the concrete `T` (at `T = "a"` it is rightly refused). So the branch's
  nodes have no template type, and no instance of them can be the template's type under the
  substitution, which is `inst`'s invariant. The re-check that types such nodes today is the
  check of that invariant (`compiler/check_list_union.vl:tpIfCmpOn`) and legacy that I3 removes;
  a shape body would need it to fail by design.
- **A walk gives one template node many types at one instance.** In `for field f: F in T`, the
  node `x.[f]` has a different type at each field. `inst` keys one type per (node, instance), so
  the walk body would need sub-instances keyed by (instance, field), inlined by mono: a second
  keying scheme inside mono. The number of copies, and which branches exist, differ per
  instance, so no fixed template node set serves them; and the instance re-check runs over the
  body every instance shares, where a rewrite that depends on the instance must not run
  (`compiler/check_list_union.vl:monoRecheckDepth`). An expansion writes those copies as fresh
  nodes, so every later reader stays as it is.

What is shared: an expansion is keyed and enumerated exactly as an instance is, from `inst`'s
keys in `elabRun`'s one worklist. It differs only in that its body is a fresh copy, branch-decided
and unrolled, checked as a non-generic declaration, rather than the template under the
substitution.

## Interface

- **Producer: the expansion.** It is memoized by the canonical instance key
  ([`ty-canon`](../ty-canon.md)), never by the arena index, because the checker arena is not
  hash-consed.
  - It is a full copy of the declaration's body. Every node is fresh and none is shared with the
    template or another expansion, because a node's type column holds one type.
  - Each type parameter, walk name and `infer` name is bound to its type in the expansion's type
    scope. No type is rendered or resolved by name.
  - A type test is decided by the value `is` relation, asked of every value of the instance's
    type ([narrowing.md §N2](../../spec/narrowing.md#n2)), with T9.11's three exceptions:
    - a `new` type holds only its own name;
    - `{}` and a list or map pattern hold only at one such type, not a union;
    - nothing holds at `never`.

    It does not use assignability, which differs from it on widening and on `new` types. A chain
    of type tests is replaced by the block of the first branch whose test holds, or by nothing,
    before the check. A taken `refuse` becomes the call's refusal.
  - `for field f: F in T` is unrolled once per field. The order is the field names in code-unit
    order (ascending bytes), read off the checked record type, or declaration order for a
    `flat type`. It reads no layout producer.
  - `f.name` and `f.index` become literals, and `x.[f]` becomes the read `x.<name>`. It is
    never a place.
  - A record built by a walk becomes a record literal of type `T`.
  - A call to a shape function becomes a direct reference to its expansion, written as a
    binding, not as a generated name.
- **Vectors.** Every call to a shape function is closed at the call (T9.11), so its vector is the
  canonical key ([`ty-canon`](../ty-canon.md)) of the solved type arguments the checker records
  for that call. It is in the same key form as an `inst` instance.
  - The roots are calls outside every shape function.
  - Every other vector is a call inside an expansion, at parts of that expansion's vector.
  - No call inside an ordinary generic passes an open vector, so no enumeration of `inst`'s
    instances is needed to find a vector.
- **Hole parameters.** A shape function's hole parameter is solved from its call sites alone:
  [`hole-infer`](../hole-infer/README.md) reads no demands from a shape body. Its solved type is
  part of the canonical vector.
- **Checker, at the declaration.** It checks once, at the declaration:
  - the signature, whose result T9.11 requires;
  - each shape construct's form:
    - the left side of a type test names a type parameter or an `infer` name;
    - a walk's subject is a type parameter or an `infer` name, not a walk name;
    - a type test is the test of a chain of type tests;
    - `refuse` is the whole block of a branch;
    - `f` is used only as `f.name`, `f.index` or `x.[f]`, and `x.[f]` is never written;
  - every name;
  - every call to a shape function is closed: a call in an ordinary generic function that passes
    its own type parameter or hole is refused here, at the caller.
  A call is checked against the signature alone: a shape function's type parameters carry no
  T9.7 requirements.
- **Checker, at each instance.** It checks each expansion as an ordinary declaration. A refusal in
  an expansion names the instantiation chain (each call and its type arguments) and the shape
  step that produced the code: the branch taken and the field being walked.
- **Readers.** The rewrite that points each call at its expansion, the checker's pass over the
  expansions, and everything after the check. The later passes see ordinary declarations only.

## How it would be built

- **The phase.** It runs in the pin loop, beside `compiler/check_pins.vl:pinDeepIs`, as a
  fixpoint over new vectors.
  - Each round checks only the round's new expansions.
  - The whole program is re-checked once, with `compiler/check_pins.vl:checkProgramResumed`,
    after the last round. It is not re-checked per round, so a decoder nested d levels deep costs
    d rounds over its expansions and one re-check of the program.
- **Termination.** A call inside an expansion at a type that mentions the expansion's names is
  at a part of its vector, or it is T9.8's refusal, naming the chain. The parts of a type are:
  - the type itself;
  - its field, element and value types;
  - its non-null rest;
  - the parts of each of these.

  They are at most linear in the type's size. The canonical memo closes every cycle among them,
  so the instances reachable from a root are finite and the rounds end. A call inside an
  expansion at a closed type is a root of its own.
- **Unlike `pinDeepIs`:**
  - shape bodies are checked even when an unrelated error exists elsewhere;
  - shape bodies are checked in a partial-graph check;
  - a shape function no call reaches has its declaration checks only. That is an exception to
    T9.5's build at the default, and the spec states it.
- **What it deletes.**
  - The generator half of `json_walk.vl` (`jwGenerateSource` and its walk) becomes a std walk.
    The site rewrite that narrows a deep-`is` arm to the converted copy stays until deep `is` is
    respecified as a call to that walk.
  - Stage 3's typed decoder is never written as a compiler generator. `std:json` writes
    `fromJson<T>` and `toJson<T>` as walks.
- **What it does not delete.**
  - **Derived `toString`.** There is no compiler producer to delete. A template hole calls a type's
    own `toString(self: T)`, and a composite with none has no rendering. That rendering becomes a
    std walk in `std:fmt`, in the step after the slice. A hole inside a generic is a call at an
    open vector, which T9.11 refuses until open vectors are designed (Open questions). The hole renderer today counts a
    `toString` with no type parameters only (`compiler/driver.vl:modTplWellFormed`), so a `toString<T>`
    walk is reached by the hole's render resolution explicitly. Changing the export's signature
    goes to `std-api-reviewer`.
  - **Structural `==`.** It stays with [`eq-plan`](eq-plan.md). It compares across
    representations (`i32` against `i64`, packed lists against wider ones), which no walk over one
    `T` sees. A walk would duplicate the plan, not replace it.
- **How it is checked.** `elabRun` refuses internally a declaration that still holds a shape
  construct.
- **First slice.**
  - The type test with `infer` for `(infer U) | null`, `refuse`, the field walk with `x.[f]`,
    `f.index` and the record walk, and calls between shape functions with the memo.
  - The acceptance program is `fromJson<T>(s): T | JsonError` for a record whose fields are
    `i32`, `f64`, `string`, a string literal type, a nullable and a nested record. It builds no
    `Json`. It reads the object once, noting where each field's value starts, by `f.index`, then
    builds the record whole with one record walk that decodes each value from where it starts.
    So no `readonly` field is written and no partial record exists. Keys that arrive in walk
    order, as `toJson` writes them, are decoded in the same pass.
  - It is measured against `parseJson` followed by deep `is`, and against Node's `JSON.parse`.

## Open questions

- How one expansion is checked alone, and which pin phases it runs: the check and its pin
  phases are whole-program today.
- Open vectors: a call from an ordinary generic or an un-annotated function that passes on its own
  type parameter. T9.11 refuses it, and lifting the refusal is a one-way choice between two
  answers:
  - such a caller becomes a shape function itself, checked per instance;
  - its call sites declare a bound that the shape function's declaration checks once.

  Either way the vectors come from `compiler/emit_elab.vl:elabRun`'s one worklist, run inside
  the check.
- The member walk over a union's members. It waits on the order it visits them in, which a codec
  that writes member indexes depends on, and serde's structural fingerprint is the candidate.
- A shape function used as a value (`const p = fromJson<User>`, `xs.map(toString)`), and a call
  T9.9 dispatches at run time. Both are refused until designed.
- A `new` type: the serde design serializes one as its base, and T10.2 lets a brand be made only
  by its own `as`. A walk therefore does not see through a brand, and a codec for a branded field
  waits on a way for the brand's owner to supply one.
- A type's own codec: a branch that prefers a type's own `toJson(self)` over the walk, as a
  template hole prefers a type's own `toString(self)`.
