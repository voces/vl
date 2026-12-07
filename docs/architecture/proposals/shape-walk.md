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
    type ([narrowing.md §N2](../../spec/narrowing.md#n2)). It does not use assignability, which
    differs from it on widening and on `new` types. A chain of type tests is replaced by the
    block of the first branch whose test holds, or by nothing, before the check.
  - `for field f: F in T` is unrolled once per field. The order is the field names in code-unit
    order (ascending bytes), read off the checked record type, or declaration order for a
    `flat type`. It reads no layout producer.
  - `f.name` and `f.index` become literals, and `x.[f]` becomes `x.<name>`, as a read or a
    place.
  - A record built by a walk becomes a record literal.
  - A call to a shape function becomes a direct reference to its expansion, written as a
    binding, not as a generated name.
- **Vectors.** An expansion is a demand in `compiler/emit_elab.vl:elabRun`'s one worklist, the
  producer of `inst`'s keys. That worklist runs inside the check, in `vl check` as in a build.
  - A call recorded at an open vector (inside an ordinary generic or an un-annotated function)
    is expanded at each of its caller's instance keys, as the worklist reaches them.
  - An expansion mints new instances of ordinary generics, and those enter the same worklist, so
    there is one enumeration of keys, not two.
  - Until the worklist runs inside the check (an open question below), a call at an open vector
    is refused at check, never deferred to build.
- **Hole parameters.** A shape function's hole parameter is solved from its call sites alone:
  [`hole-infer`](../hole-infer/README.md) reads no demands from a shape body. Its solved type is
  part of the canonical vector.
- **Checker, at the declaration.** It checks once, at the declaration:
  - the signature, whose result T9.11 requires;
  - each shape construct's form: the left side of a type test or a walk names a type parameter,
    a walk name or an `infer` name; a type test is the test of a chain of type tests; and `f` is
    used only as `f.name`, `f.index` or `x.[f]`;
  - every name;
  - T9.8's growth rule, which covers walk names and `infer` names, decided on the written type
    arguments and parameter types. This covers chains through ordinary generics.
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
- **Termination.** Every component of an expansion's vector must be a part of a component of a
  root vector. A root vector comes from a caller outside every shape function, or is T9.5's
  default. An expansion at any other vector is T9.8's refusal, naming the chain. A type is a
  regular tree with finitely many parts, so the rounds end. This covers growth that is inferred
  (`return enc([x])`) and chains through ordinary generics. The declaration-time T9.8 check is an
  earlier report of the same refusal.
- **Unlike `pinDeepIs`, once the worklist runs inside the check:**
  - shape bodies are checked even when an unrelated error exists elsewhere;
  - shape bodies are checked in a partial-graph check;
  - a shape function no call reaches is expanded and checked at T9.5's default, as an uncalled
    generic is built today.
- **What it deletes.**
  - The generator half of `json_walk.vl` (`jwGenerateSource` and its walk) becomes a std walk.
    The site rewrite that narrows a deep-`is` arm to the converted copy stays until deep `is` is
    respecified as a call to that walk.
  - Stage 3's typed decoder is never written as a compiler generator. `std:json` writes
    `fromJson<T>` and `toJson<T>` as walks.
- **What it does not delete.**
  - **Derived `toString`.** There is no compiler producer to delete. A template hole calls a type's
    own `toString(self: T)`, and a composite with none has no rendering. That rendering becomes a
    std walk in `std:fmt`, in the step after the slice. It needs the vectors bullet above, because
    a hole inside a generic is a call at an open vector. The hole renderer today counts a
    `toString` with no type parameters only (`compiler/driver.vl:modTplWellFormed`), so a `toString<T>`
    walk is reached by the hole's render resolution explicitly. Changing the export's signature
    goes to `std-api-reviewer`.
  - **Structural `==`.** It stays with [`eq-plan`](eq-plan.md). It compares across
    representations (`i32` against `i64`, packed lists against wider ones), which no walk over one
    `T` sees. A walk would duplicate the plan, not replace it.
- **How it is checked.** `elabRun` refuses internally a declaration that still holds a shape
  construct.
- **First slice.**
  - The type test with `infer` for `(infer U) | null`, the field walk with `x.[f]` as a place and
    `f.index`, calls between shape functions with the memo, and closed vectors only.
  - The acceptance program is `fromJson<T>(s): T | JsonError` for a record with no record-typed
    fields, holding `i32`, `f64`, `string` and nullable fields. It reads keys in input order into
    a record started from `zero<T>()`, with a `seen` list of booleans indexed by `f.index`, so
    a record of any width decodes, and builds no `Json`.
  - It is measured against `parseJson` followed by deep `is`, and against Node's `JSON.parse`.

## Open questions

- How one expansion is checked alone, and which pin phases it runs: the check and its pin
  phases are whole-program today.
- A record with a `readonly` field, which a decoder cannot write through `x.[f]` after
  `zero<T>()`: one local per field, or a refusal the design owes.

- Whether `elabRun`'s key enumeration can run inside the pin loop. If it cannot, a function that
  calls a shape function at an open vector becomes a shape function itself, and an un-annotated
  caller is then refused.
- The member walk over a union's members. It waits on the order it visits them in, which a codec
  that writes member indexes depends on, and serde's structural fingerprint is the candidate.
- A shape function used as a value (`const p = fromJson<User>`, `xs.map(toString)`), and a call
  T9.9 dispatches at run time.
- How a walk sees a `new` type, which the serde design serializes as its base.
