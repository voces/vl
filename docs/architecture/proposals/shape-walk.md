# Shape functions as `inst` instances (`shape-walk`)

[Architecture](../README.md) › [Proposals](README.md) › `shape-walk`

**Status:** planned

**Invariant.** A shape function's nodes are typed once, at its template, and every per-call fact
its instances depend on is decided once, by the check's discharge at the call's type arguments:
the arm or branch a type test takes, its `infer` bindings, a walk's field list, and each delivery
into a type parameter. Every later reader reads that record.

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
  - Inside an arm or a branch, the tested name gains the pattern as an upper bound
    ([T9.11](../../spec/functions.md#t9-11)), with `infer` names bound. Reads type through the
    bound, so every node's type is the template's, in terms of the type parameters, and
    substitution gives its exact type at an instance. A value `x: T` keeps the type `T`; only its
    members, operators and calls resolve through the bound. Outside every arm, and for a walk name
    outside a match on it, the type is opaque: a value of it is only delivered, compared with
    `null`, or passed to a function. No node is typed per call.
  - What cannot be decided at the template is recorded as an **obligation** in its own store, keyed
    per (arm, branch, walk or function body, relation). That covers a lower-bound delivery into a
    type parameter, a walk name or an `infer` name (`""` into `T`), and a call to a shape function
    at a type built from those names. An obligation is conjunctive under its arm. It is not one of
    the upper-bound shapes a hole's demands accumulate (`compiler/check_demands.vl:holeDemandOk`).
  - A bounded match or chain ([T9.13](../../spec/functions.md#t9-13)) is decided here completely,
    once per member, so it records no obligation.
- **Check, at each call: the discharge.** A generic that passes its own type parameter to a shape
  function is a shape function too (T9.11), so every chain of such calls starts at an outermost
  call outside every shape function, whose type arguments are closed. The discharge runs there and
  follows the chain, and a refusal is reported along it. It is the one producer of four facts:
  - the arm or branch each type test takes, and the `infer` bindings it makes, including a match
    on a walk name, decided per `$walk` entry;
  - the test-at-key fact for a value test `x is X` whose `x` has a type parameter's type, so that a
    type test and a value test over the same name have one decider;
  - each walk's field list, in T9.12's order, with each field's name, index and type;
  - the discharge of the obligations of what it took, through [`assign`](assign.md) and a call's
    own discharge at its vector.

  The record is keyed by the solved type-argument vector with function storage erased, since
  storage is decided after the check, and it is memoized on that key. The key keeps brands: a
  `new` type takes a different arm from its base (T9.11), and its module may declare its own codec.
  Aliases are erased, because an alias is the type it names ([T10.1](../../spec/functions.md#t10-1)).
  This is not [`ty-canon`](../ty-canon.md)'s `canon` mode, which erases brands too.
  - The discharge runs from an end-of-pass worklist, so a call checked before its callee's body
    waits for the callee's obligations.
  - It refuses only on the settled pass: a type argument solved from the result settles in the
    `tyArg` pin rounds, which already re-check.
  - Refusals belong to the check, so `vl check` reports them. Each names the call chain and the step
    (the arm taken, the field walked).
  - The discharge is a closure over the parts of the call's types (T9.11). Parts are finite, so it
    ends.
- **Instances.** A call to a shape function is an `inst` instance keyed by its solved vector, as
  any generic call is (`compiler/emit_elab.vl:elabRun`). `elabRun` reads the discharge's record at
  the instance's storage-erased vector and decides none of it.
  - A walk copy is a key entry, `$walk.<n>=<i>`, scoped to the walk body. It binds `F` in `inst`'s
    substitution reader, which INST I3 builds. It keys the slots and the call rows inside the walk
    body at (instance, entry), and it does not split the declaration's instance.
  - T9.12 refuses a lambda and a nested function in a walk body, so no emitted function needs a
    key per entry.
- **Readers.**
  - The IR builder reads the arm or branch choice for (test node, instance) and builds only that
    one. The per-key dead-arm fact (`compiler/emit_elab.vl:elabDeadAt`) for a type test, and for a
    value test the discharge decides, is derived from the same record, so the type test is not a
    second writer.
  - The existing producers of per-instance deadness for other value tests are legacy that INST
    I3 removes: the IR builder's constant `is`, the wasm emitter's folded test, mono's static guard
    and the re-check's dead arm. This design neither reads nor extends them.
  - The IR builder builds a walk body once per `$walk` entry, with `f.name` and `f.index` as
    constants and `x.[f]` as the static read of that entry's field, from the discharge's field
    list.
  - It builds a record walk as one record of `T` from the per-entry values.

## How it would be built

- **Check side.** It adds the upper-bound narrowing of a tested name, the obligation store, and
  the discharge worklist at the end of the pass. The discharge runs in the check's own pass, and
  adds none of its own, unlike `compiler/check_pins.vl:pinDeepIs`, which costs a whole re-check.
  A type argument solved from the result needs the `tyArg` pin round that solving it already
  costs.
- **Emit side.** It reads the discharge's record in `elabRun` and in the IR builder, and adds the
  `$walk` entry with the slot and call-row keying inside a walk body.
- **Size.** About 800 to 1,400 lines specific to this design: the discharge and its record 300
  to 500, the narrowing and the obligation store 150 to 250, the `$walk` entry and its readers 350
  to 650. Parsing, form
  checks, `infer` patterns, diagnostics and the std walks are on top, and are shared with any
  design.
- **The function-storage freeze (CLAUDE.md).** Nothing here adds a holder, delivery or
  per-reader arm to the frozen files. A walk that reads `x.[f]`, or builds field `f`, where `F`
  holds a function type is refused (T9.12), so no function value is delivered per walk entry. A
  walk over names alone is allowed, and the record is keyed with function storage erased. The refusal lifts after FNREP R4 takes storage out of the function
  type. The `$walk` entry is built after INST I3's substitution reader, which it reads.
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
- **How it is checked.** The IR builder refuses internally a type test with no recorded choice
  at the instance, and a node inside a walk read without its `$walk` entry.
- **Overrides in std's codecs.** A type's own `toJson`, `fromJson` or `show`, declared in its home
  module, wins over the structural walk, as a template hole prefers a type's own
  `toString(self)`. It is found the way [M5.4](../../spec/modules.md#m5-4) finds a method: from
  the module that declares the named or `new` type, never from a third module, so there is no
  orphan override.
  - The first slices build no overrides. A walk that reaches a named or `new` type whose home
    module declares one is refused loudly ("override not yet honoured"), so honouring overrides
    later changes no program's output.
  - Receiver overloading ([M5.1](../../spec/modules.md#m5-1)): a std shape function exported as a
    self-function overlaps every type, so a module that declares a type's override imports the
    std function under another name, or calls it as a function.
- **First slice.** It builds what `fromJson` and `toJson` need, and no more:
  - the parser;
  - `match T` with `_` and `refuse`;
  - the `record` pattern;
  - the list, nullable and map `infer` patterns;
  - the field walk and record walk, `x.[f]` and `f.name`;
  - the check side for closed calls;
  - the discharge's record and its readers in `elabRun` and the IR builder;
  - `std:json`'s `fromJson<T>` and `toJson<T>`.

  The decoder keys its per-field state by `f.name`.
- **Second slice.** `if T is` chains, `Set<infer E>` and `f.index`. Union bounds (T9.13) are their
  own PR: they are a separate kind of bound, and not the codec's boundary.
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
| stable field ids (protobuf, bincode) | the same field attributes (`f.attr("id")`); until then a binary layout follows field names, so a rename changes the wire format |
| per-field `rename`, `skip`, `default` | candidate: attributes on the `type` or `new` declaration, read in a walk as literals beside `f.name` (`f.attr("rename")`), so they stay format-agnostic as serde's are. An attribute on a field of an anonymous structural type would be part of its identity, which T4.1 does not allow. |
| `tag` for enums, `flatten` | waits on the member walk; `flatten` is a record walk over a field's type |
| one `Serialize` impl, many formats | each format walks the type itself; a shared event walk (one walk, many sinks) is a std design, not a language one |
| a hand-written impl for one type | the type's own `toJson(self)` in its home module wins over the walk (How it would be built, "Overrides") |
| a bound that states the type is serializable | a union bound for closed sets of types; for open sets, the closed-call rule and the call's discharge |

The overrides follow M5.4, so coherence needs no new mechanism: an override is declared only in
the module that declares the named or `new` type, which is Roc's rule for its abilities. Options
are literals a walk reads, never calls evaluated at compile time, so VL does not grow a second
meta-language beside `match T`.

Equality and hashing stay with [`eq-plan`](eq-plan.md), and std exports no `eq<T>` or `hash<T>`.
Such a function would compare through the static view `T`, where `==` compares the concrete
record underneath (T4.3), so it would be a second equality, and a hash built on it would break
the contract a keyed container relies on.

## Open questions

- A declared bound for a shape function's callers, as the alternative to transitive shape-ness. The
  candidate is a [T9.2](../../spec/functions.md#t9-2) method bound, `<U: { toJson(): string }>`,
  discharged at the caller's call, which would check the generic once, as Rust's trait bounds do.
  A shape function does not satisfy a method bound until this is designed (T9.11).
- The member walk over a union's members. It waits on the order it visits them in, which a codec
  that writes member indexes depends on; serde's structural fingerprint is the candidate. A binary codec's tag byte for a tagged union is that index (examples §9).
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
- A lambda or nested function in a walk body, which needs a key per `$walk` entry for an emitted
  function.
- A walk over a record with a function-typed field, after FNREP R4.
- A key dispatch that lowers to a switch on the key's bytes, `match k { for field f: F in T: f.name
  => … }`, instead of one compare per field: the walk generating a string match's arms.
- Per-field state in a decoder: a list indexed by `f.index`, which scalar replacement of a
  fixed-length list would turn into locals. That is a general optimizer mechanism.

## Design record

One entry per question the design met, in the order it was raised. Each entry gives who raised it,
the options weighed, the decision and who made it, and the reason. The spec keeps only the reasons
for what it rules (its `Why:` lines); this record keeps the alternatives.

1. **Can a type-directed function be written in VL at all?** Raised by: the owner.
   - Options:
     - compiler-only derives (Rust `#[derive]`, Swift `Codable`);
     - a fixed generic representation (GHC.Generics);
     - a walk unrolled per instance (Zig `inline for` over `@typeInfo`, C++26 `template for`);
     - general compile-time evaluation (Zig `comptime`);
     - syntactic macros (Rust proc macros, OCaml ppx).
   - Decision: the walk. Coordinator ruling; the owner may overrule.
   - Reason: it gives std's codecs real bodies, which the serde design's "no builtin, ideally"
     ruling left without one. A compile-time evaluator is a second interpreter.
   - Prior art the later rounds added: Roc's abilities are derived implicitly for structural
     records and tag unions, and written by hand only for nominal types. That answers "a derive
     has no declaration to mark" for structural types, and it is the model the overrides follow
     (entry 18).
2. **Is a shape function's body a fresh copy per instance, or an `inst` instance?** Raised by: the
   architecture review, then adversarial review B.
   - Options:
     - a clone per type-argument vector, checked as a non-generic declaration;
     - an `inst` instance, with arms dead at the key and walk copies as reader paths.
   - Decision: the instance. Coordinator, on review B's evidence.
   - Reason: the clone needed a name or binding override that every pass rebinds, and about 35
     node-keyed tables carried per copy. Per-key dead arms and non-type key entries already exist.
     The clone would also have been a second instantiation mechanism beside the one INST is
     consolidating.
3. **`T is X`: allowed, refused, then allowed.** Raised by: the owner, the coordinator, then the
   adversarial re-check.
   - Options:
     - only `match T`, so that `is` means one thing;
     - both `if T is X` and `match T`, as the value side has.
   - Decision: both. This is the coordinator's ruling, made in answer to the owner's question
     about specialization. It reverses the owner's earlier direction of one form, and the owner
     may overrule it.
   - Reason: `match x` is already a run-time value test, as `x is X` is, so "one meaning of `is`"
     argued equally against `match T`. Specialization (one type, the rest after) and exhaustive
     dispatch are different needs.
   - The re-check then fixed the chain's shape:
     - `T is X` is only a whole condition;
     - code after an exiting branch is dead where it fits;
     - an unbounded chain ends with `else`;
     - `else` narrows only under a bound.
4. **`{}` or `record` for "any record"?** Raised by: the owner.
   - Options: `{}`; a `{..}` pattern; the word `record`.
   - Decision: `record`. Owner direction.
   - Reason: `{}` is already the empty record type (probed: an extra field is refused there), and
     TypeScript's `{}`, which admits nearly anything, is a known trap.
5. **The T9.7 exception: callers of a shape function.** Raised by: adversarial review A, then
   round 3's real programs.
   - Options:
     - a caller passing its own type parameter becomes per-instance too (C++ and D templates);
     - such a call is refused;
     - a declared boundary (C++ concepts, D constraints).
   - First decision: refuse the call when the shape function is unbounded, and add union bounds
     (T9.13) as the declared boundary under which T9.7 and modular checking hold. Coordinator and
     owner. Reason: an ordinary generic must not depend on a shape body.
   - Reversed: a generic that passes its own type parameter, or a type built from one, to a shape
     function is itself a shape function, checked per call, with its refusals reported along the
     call chain from the outermost closed call. This is the coordinator's ruling, prompted by
     round 3, and the owner may overrule it.
   - Reason for the reversal: the refusal broke the programs `std:json` and `std:fmt` exist for
     (`assertEq<T>`, a generic hash map, a typed HTTP client, `toCsv<R>`). A one-line meaningless
     test turned any generic into a shape function anyway, so user code would have settled the
     question one function at a time.
   - Cost, stated honestly: template-style errors at instances, as C++ templates and Zig's
     `anytype` give. The alternative the owner can choose instead is a declared trait-style bound
     (a T9.2 method bound, as Rust declares), which checks the generic once (Open questions).
6. **How does an unsupported type fail?** Raised by: adversarial review A, then the owner.
   - Options:
     - a missing `return` at the instance;
     - a generic "no arm accepts" message;
     - `refuse "message"` (D `static assert`, C++ `static_assert`, Zig `@compileError`, Nim
       `{.error.}`).
   - Decision: an unbounded `match` must end with `_`, and `refuse` is its compile-time refusal.
     Owner and coordinator.
   - Reason: the set of primitive types and kinds can grow (`u32` and `u64` are ruled and not
     built), as Rust's `#[non_exhaustive]` assumes. With `_` mandatory, a library without `refuse`
     would return a run-time fallback.
   - A bound inferred from the non-refusing arms is an open question.
7. **What does an `infer` pattern bind at a union, and does instantiation terminate?** Raised by:
   adversarial review A.
   - Options: TypeScript's distribution; a general split of a union; a few fixed patterns.
   - Decision: fixed patterns (list, map, set, nullable), plus a parts rule bounding the calls a
     shape function makes. Spec review and coordinator.
   - Reason: a general split is exponential in a union's members. Parts are linear in a type's
     size.
8. **Map keys.** Raised by: the owner.
   - Options: `{[string]: infer V}` only; `{[infer K]: infer V}`.
   - Decision: generic keys. Owner direction.
   - Reason: any `==`-able type is a key (T7.3). A codec handles `K` with its own match, as
     `serde_json` reads integer keys.
9. **Function types.** Raised by: the owner.
   - Options:
     - no pattern;
     - a kind pattern;
     - destructuring (TypeScript `Parameters<T>`).
   - Decision: the kind pattern `function` only. Owner direction.
   - Reason: destructuring computes a type from a type. It also waits on the function-storage
     rework, which takes storage out of the function type.
10. **`new` types and serde's "a newtype is written as its base".** Raised by: adversarial review A
    and the coordinator.
    - Options:
      - see through the brand;
      - refuse;
      - let the brand's own module declare its codec.
    - Decision: a match does not see through a brand as `T` itself. An `infer` name may be bound
      to one, so a list of a brand reaches its element's codec. The brand's module may declare the
      codec, as the proposed resolution. Coordinator ruling; the re-check narrowed an earlier "at
      any depth" to `T` itself, since loosening it later would change which arm existing programs
      take.
    - Reason: T10.2 lets only the brand's own `as` make a value of it, so a library arm that
      converts would mint a brand.
11. **Writing through `x.[f]` and `readonly` fields.** Raised by: adversarial review A and the
    coordinator.
    - Options:
      - `x.[f]` as a place;
      - per-field locals;
      - a record built whole by a walk.
    - Decision: `x.[f]` only reads, and a value of `T` is built whole. Coordinator.
    - Reason: no `readonly` field is written, and no type other than `T` is computed, which keeps
      Q25 at (a).
12. **Does the `Json` tree go?** Raised by: the owner.
    - Options: delete `Json`; keep two decoders; keep `Json` with one decoder.
    - Decision: keep `Json` as the dynamic value, delete the typed paths through it, and make
      `parseJson` the walk at `Json` once the member walk lands. Coordinator.
    - Reason: JSON of unknown shape still needs a value, as `serde_json::Value` and Go's `any` are.
13. **An uncalled shape function.** Raised by: adversarial review A.
    - Options: build at T9.5's default; check the declaration only.
    - Decision: the declaration only, against its bound if any. Coordinator ruling.
    - Reason: there is no instance to build, and the default would take an arm no program asked
      for.
14. **The bar for `fromJson<T>`'s speed.** Raised by: the owner and adversarial review B.
    - Options: Node's `JSON.parse`; a best-in-class wasm parser; a breakdown per cost.
    - Decision: Rust `serde_json` built for wasm is the peer. The page reports the gap per cost
      and where the input's bytes can be loaded with SIMD.
    - Reason: wasm offers 128-bit SIMD and GC arrays a SIMD load cannot read, which V8's native
      parser is not limited by.
    - Fuel versus wall-clock time is a measurement question for the ratchets, not for this page.
15. **What does an arm know about `T`?** Raised by: the adversarial re-check.
    - Options:
      - nothing, with each operator in an arm resolved per call;
      - `T` becomes the pattern;
      - `T` gains the pattern as an upper bound.
    - Decision: an upper bound. A walk name and `T` under `_` are opaque. Coordinator ruling.
    - Reason: resolving per call made the discharge a second node-type producer, against `inst`'s
      substitution. Making `T` the pattern was unsound: `""` returned at `T = "b"` fits `string`
      but is not a `"b"`. An upper bound types every node at the template, and keeps each delivery
      into `T` a per-call check. TypeScript refuses the same delivery for the same reason.
16. **A walk copy: a reader path or a key entry?** Raised by: the architecture review, then the
    adversarial re-check.
    - Options:
      - a path argument of every reader;
      - a `$walk` key entry;
      - either, with lambdas and nested functions refused in a walk body.
    - Decision: a `$walk` key entry scoped to the walk body. Lambdas and nested functions in a walk
      body are refused in the first slice. Coordinator ruling.
    - Reason: a lambda in a walk body needs one emitted function per field, and the emitter keys
      slots, not paths. The key entry keys slots and call rows per field.
17. **May a bounded match refuse?** Raised by: the adversarial re-check.
    - Decision: no. Coordinator ruling.
    - Reason: a bounded match is checked once and keeps T9.7. A refusing member would bring back a
      per-instance error in a body its callers trust, so the member is dropped from the bound
      instead.
18. **Does a type's own codec win over the walk?** Raised by: round 3's alternatives review.
    - Options:
      - decide later;
      - decide now and build it;
      - decide now and refuse what it would change.
    - Decision: a type's own `toJson`, `fromJson` or `show` in its home module (M5.4) wins. The first
      slices refuse a walk that reaches such a type, loudly, until overrides are built.
      Coordinator ruling.
    - Reason: deciding later would silently change what programs print once the preference lands,
      the same door entry 10 closed for brands. Home-module scoping is M5.4's existing no-orphan
      rule and Roc's.
19. **What does the discharge's key keep?** Raised by: round 3's alternatives review.
    - Decision: brands, which T9.11 and the brand's own codec need; not aliases, which are
      transparent. Coordinator ruling.
    - Reason: `ty-canon`'s `canon` mode erases brands, so the key is its own and not that mode.
20. **May a walk name be matched inline?** Raised by: round 3's real programs.
    - Options: only through a separate shape function; inline, with the arm decided per walk
      entry.
    - Decision: inline, keyed per `$walk` entry, as an `infer` name is. Coordinator ruling.
    - Reason: the refusal "match `F` first" asked for exactly this, and a helper per kind of field
      work is friction with no reason behind it.
21. **Which walks a function value refuses.** Raised by: round 3's real programs.
    - Decision: only a walk that reads `x.[f]`, or builds field `f`, where `F` holds a function type
      at any depth. A walk over names alone is allowed. Coordinator ruling.
    - Reason: the refusal exists because a function value would be delivered per walk entry before
      the function-storage rework, and only those two forms deliver one.
