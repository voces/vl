# Shape functions as `inst` instances (`shape-walk`)

[Architecture](../README.md) › [Proposals](README.md) › `shape-walk`

**Status:** planned

**Invariant.** Every fact a shape function's instances depend on (the arm a type match takes, its
`infer` bindings, a walk's field list and each resolution inside an arm) is produced once, by the
check's discharge at the call's type arguments, and every later reader reads that record.

Complete programs, their output, the refusals and what each call compiles to:
[examples](shape-walk-examples.md).

## Prevents by construction

- **A type rendered to source and resolved back.** Today's derivation renders a type as text,
  re-lexes it and resolves its names again (`compiler/json_walk.vl:jwExpand`). That path fails in
  three ways: a mangled name escapes, a name resolves in the wrong module's scope, or a cyclic
  type cannot be rendered. A shape function has no generated text: its template is the program's
  own nodes, and its types are `inst`'s substitution.
- **A compiler generator for each type-directed feature.** Each derived function written in the
  compiler (deep `is`, a typed decoder, a printer) brings its own generator and its own matrix of
  call-site positions. A shape function is VL, and its calls are ordinary calls.
- **A second instantiation mechanism.** A shape function's instances use `inst`'s one key
  producer, its substitution reader and its dead-arm facts. Nothing is cloned or copied, and no
  declaration is added to the program, so no reader keyed by node or by name has to learn a
  copy.

## Interface

- **Check, at the declaration.** The template is checked once, as every generic is.
  - In a shape function, a relation whose types involve one of its type parameters, a walk name
    or an `infer` name is not decided there. This holds anywhere in the body, in an arm, in a walk
    or after a match. The relation is recorded as an **obligation**: a delivery of `string` into
    `T`, an operator on `F`, a call to a shape function at a type built from those names.
  - Obligations are their own store, keyed per (arm or walk body or function body, relation). They
    are conjunctive under their arm, and can be lower bounds (`string` fits `T`), so they are not
    the upper-bound shapes a hole's demands accumulate (`compiler/check_demands.vl:holeDemandOk`).
  - The form of each match and walk, and every name, are decided here too.
  - A bounded match ([T9.13](../../spec/functions.md#t9-13)) is decided here completely. Its arms
    cover the bound's members, and each arm is checked with the parameter read as its member, so
    it records no obligation and is dead at every other member's key.
- **Check, at each call: the one producer.** For an unbounded shape function the call's type
  arguments are closed (T9.11), and the discharge runs at that vector. It is the one producer of:
  - the arm each match takes, and the `infer` bindings it makes;
  - each walk's field list, in T9.12's order, with each field's name, index and type;
  - each resolution inside a taken arm or walk copy: an operator's or member call's callee and
    result, recorded as the (site, key, walk path) facts [`member-call`](../member-call.md) and
    [`call-bind`](call-bind.md) read;
  - the discharge of the obligations of what it took, through [`assign`](assign.md),
    [`op-admission`](op-admission.md) and a call's own discharge at its vector.

  It is memoized by the canonical key ([`ty-canon`](../ty-canon.md)) and recorded per (node,
  type-argument vector). Refusals belong to the check, so `vl check` reports them. Each names the
  call chain and the step (the arm taken, the field walked). The discharge is a closure over the
  parts of the call's types (T9.11), and parts are finite, so it ends.
- **Instances.** A call to a shape function is an `inst` instance keyed by its solved vector, as
  any generic call is (`compiler/emit_elab.vl:elabRun`). `elabRun` reads the discharge's record at
  the instance's type vector and decides none of it.
  - A walk copy is a **path**, not a key entry. A node inside a walk is read as (node, instance,
    walk path), so a walk splits no instance. `F` is bound from the path in `inst`'s substitution
    reader, which INST I3 builds.
  - Every per-node fact read inside a walk body takes the path: the type, a `let`'s local slot, a
    call's instance key and the narrowing records.
- **Readers.**
  - The IR builder reads the arm choice for (match node, instance) and builds only that arm. The
    per-key dead-arm fact for a match's arms (`compiler/emit_elab.vl:elabDeadAt`) is derived from
    the same record.
  - The existing producers of per-instance deadness for value tests are neither read nor
    extended: the IR builder's constant `is`, the wasm emitter's folded test, mono's static guard
    and the legacy re-check's dead arm.
  - The IR builder builds a walk body once per path, with `f.name` and `f.index` as constants and
    `x.[f]` as the static read of the path's field, from the discharge's field list.
  - It builds a record walk as one record of `T` from the per-path values.

## How it would be built

- **Check side.** It adds the obligation store and the per-call discharge closure. The closure
  runs inside the check pass, so there is no extra pass: unlike
  `compiler/check_pins.vl:pinDeepIs`, which costs a whole re-check.
- **Emit side.** It reads the discharge's record in `elabRun` and in the IR builder, and teaches
  every (node, instance) reader in the IR builder the walk path.
- **Size.** About 800 to 1,400 lines specific to this design: the discharge and its record 300
  to 500, the obligation store 150 to 250, the walk path in the readers 350 to 650. Parsing, form
  checks, `infer` patterns, diagnostics and the std walks are on top, and are shared with any
  design.
- **The function-storage freeze (CLAUDE.md).** Nothing here adds a holder, delivery or
  per-reader arm, and no key entry is added. It is built after INST I3's substitution reader,
  which the walk path reads.
- **What it deletes.**
  - The generator half of `json_walk.vl` (`jwGenerateSource` and its walk) becomes a std walk.
    The site rewrite that narrows a deep-`is` arm to the converted copy stays until deep `is` is
    respecified as a call to that walk.
  - Stage 3's typed decoder is never written as a compiler generator. `std:json` writes
    `fromJson<T>` and `toJson<T>` as shape functions.
  - **The `Json` tree.** The `Json` type stays: it is the dynamic value for JSON of unknown shape,
    as `serde_json::Value` and Go's `any` are.
    - Every typed path that goes through the tree is deleted: `parseJson` followed by deep `is`
      or `as` to a typed `T` becomes `fromJson<T>`.
    - Once the member walk exists, `parseJson(s)` becomes `fromJson<Json>(s)`: one decoder, not
      two, since `Json` is a union of the shapes the walk already reads.
    - The step that does it is the member walk's slice, which also retires `parseJson`'s own
      lexer.
- **What it does not delete.**
  - **Derived `toString`.** There is no compiler producer to delete. A template hole calls a type's
    own `toString(self: T)`, and a composite with none has no rendering. A std `show<T>` walk
    renders records, lists and nullables. Rendering a general union waits on the member walk, and
    a hole inside a generic is a call at an open vector, which T9.11 refuses (Open questions). The
    hole renderer counts a non-generic `toString` only (`compiler/driver.vl:modTplWellFormed`).
  - **Structural `==`.** It stays with [`eq-plan`](eq-plan.md).
    - It compares across representations (`i32` against `i64`, packed lists against wider ones),
      which no walk over one `T` sees.
    - It compares the concrete record underneath ([records.md §T4.3](../../spec/records.md#t4-3)),
      where `eq<T>` compares only `T`'s fields.
- **How it is checked.** The IR builder refuses internally a type match with no recorded arm at
  the instance, and a node inside a walk read without a path.
- **First slice.** The parser; the check side for closed calls; the discharge's record, its
  readers in `elabRun` and the IR builder, and the walk path; and `std:json`'s `fromJson<T>`.
  - The acceptance program reads a record whose fields are `i32`, `f64`, `string`, a string
    literal type, a nullable and a nested record, and builds no `Json`.
  - It is measured against `parseJson` followed by deep `is`, against Node's `JSON.parse`, and
    against Rust's `serde_json` and a SIMD C parser built for wasm. The gap is broken down by
    scanning, key matching, numbers, strings and allocation.
  - The decoder reads each value once when keys arrive in walk order. Otherwise it reads them
    twice: the scan skips each value and the record walk decodes it. The measurement reports
    both, against the one-pass stage-3 prototype.

## Compared with serde

serde reaches N types × M formats with N + M pieces of code. It puts a data model between them:
each type implements `Serialize` once, by derive or by hand, and each format implements
`Serializer` once. A shape function reaches N + M from the other side: one walk per format,
generic over every type, with the type's structure as the data model.

What serde has that this design lacks, and how a VL author would get it:

| serde | here |
|---|---|
| per-field `rename`, `skip`, `default` | planned follow-up: a per-type options function the walk calls first, `function jsonField(self: User, name: string): FieldOpts`, read at the key as a constant |
| `tag` for enums, `flatten` | waits on the member walk; `flatten` is a record walk over a field's type |
| one `Serialize` impl, many formats | each format walks the type itself; a shared event walk (one walk, many sinks) is a std design, not a language one |
| a hand-written impl for one type | planned follow-up: an arm that prefers a type's own `toJson(self)` when one is in scope, as a template hole prefers `toString(self)` |
| a bound that states the type is serializable | a union bound for closed sets of types; for open sets, the closed-call rule and the call's discharge |

## Open questions

- Open vectors: a call from an ordinary generic or an un-annotated function that passes on its own
  type parameter to an unbounded shape function. T9.11 refuses it. Lifting the refusal is a
  one-way choice between two answers:
  - such a caller becomes a shape function itself, discharged per call;
  - it declares a bound.
- The member walk over a union's members. It waits on the order it visits them in, which a codec
  that writes member indexes depends on; serde's structural fingerprint is the candidate.
- A shape function used as a value (`const p = fromJson<User>`, `xs.map(toString)`), and a call
  T9.9 dispatches at run time. Both are refused until designed.
- A `new` type: the serde design serializes one as its base, but T10.2 lets only the brand's own
  `as` make it. A match does not see through a brand, so today a branded field meets the
  library's `refuse`. **Proposed resolution, planned:** the `new` type's own module may declare
  its codec, or the per-type override function the walk calls first. Only that module may cross
  its brand, so serde's decision F (a newtype written as its base) holds with no brand made
  outside it. This is the same mechanism as the per-type override for `rename`, `skip` and
  `default`.
- A bound inferred from `refuse`: when every arm of an unbounded match that does not refuse is a
  closed type, their union is the bound, checked at the call site and shown in hover and
  signatures, so the function is checked once as a bounded one is. An arm that is `record` or an
  `infer` pattern states a recursive obligation a union cannot, so such a match stays per call.
  Open because it makes a function's bound depend on its body, which T9.7's requirements already
  do for ordinary generics but a written bound does not.
- A function type's structure: a pattern for its parameters and result, `(infer A) => infer R`,
  and a variadic parameter pattern. They wait on the function-storage rework (FNREP R4), which takes
  storage out of the function type, and they move toward the type-level language Q25 does not
  recommend. Until then a function type is matched only as `function`.
- A key dispatch that lowers to a switch on the key's bytes, `match k { for field f: F in T: f.name
  => … }`, instead of one compare per field: the walk generating a string match's arms.
- Per-field state in a decoder: a list indexed by `f.index`, which scalar replacement of a
  fixed-length list would turn into locals. That is a general optimizer mechanism.
