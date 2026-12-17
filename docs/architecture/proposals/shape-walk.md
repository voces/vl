# Shape functions as `inst` instances (`shape-walk`)

[Architecture](../README.md) › [Proposals](README.md) › `shape-walk`

**Status:** partly built. The declaration half is built (slice 1a): every construct parses and
formats, and a shape function is found and its declaration checked. The record under
construction over a closed record type is checked (slice 1b) and lowered by the IR builder (slice
1b-2). A shape function whose own constructs are type matches and type tests over an unbounded
type parameter, a match's arms including `(infer U) | null`, is checked at its template,
discharged at each closed call, and built per instance, the re-check and the IR builder reading
the arm, and the `infer` binding, the discharge records (slice 1c-1). A list `infer` or `string`
arm reads its subject through the pattern, and a map or set `infer` arm dispatches (the arm
bound). A field walk runs at each instance, once per field, each copy a key of the check and,
from mono on, its own nodes (slice 1c-2a). A walk stores `r.[f] = v` into a record under
construction of its type, and a record walk builds a value of it (slice 1c-2b). A type match
or test on a walk name is decided per copy (slice 1c-2c).
Such a function named as a value is discharged at the vector its delivery binds, and the shape
calls in its body follow as a call's do. The rest is refused as not built yet. The staging paths, and the slice that
removes each, are under [Staging](#staging).

**Invariant.** Every per-call fact a shape function's instances depend on (the arm or branch a
type test takes, its `infer` bindings, a walk's field list, each delivery into a type parameter)
is decided once, by the check's discharge at the call's type arguments, over a template typed
once, and every later reader reads that record.

**Sub-invariant (S2.3).** A record under construction's per-field assigned and finished state is
decided once, by definite assignment, and every reader, the refusals and the IR lowering, reads
it.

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
- **A partial record a program can see.** A decoder's per-field state is a record under
  construction ([S2.3](../../spec/statements.md#s2-3)): until every field is assigned it is not a
  value, so it is never read, passed, captured or returned. That also makes it one local per field
  by construction, with no escape analysis to decide it.
- **A second instantiation mechanism.** A shape function's instances use `inst`'s one key
  producer, its substitution reader and its dead-arm facts, and no declaration is added to the
  program. A walk copy's nodes are made by mono's own clone steps at the copy's key (its kids and
  remake, the facts a clone carries, its pin and its annotation substitution), so no reader keyed
  by node learns a copy.
- **An untaken arm's value reaching a call's result.** A returned type match or type test is
  delivered leaf by leaf, each leaf an obligation of the arms above it
  (`compiler/check_shape_tpl.vl:shapeArmsAbove`), and a reader of the body at a call's bindings
  skips the function's own type arms (`compiler/check_relate_core.vl:ownTypeArms`), so no
  relation at an instance reads a returned value's join over arms that instance does not take.
- **An `infer` binding read as the outer name it hides.** Each binding is named by identity
  (`shapeInferName`), which its type variable, the key and each substitution read. The spelling
  the discharge's step also carries reaches the environment a written name resolves in, innermost
  first; a by-name reader of the step's bindings takes the first entry, which is the encloser's.
- **A read inside an arm typed differently from the instance's read of it.** The arm's receiver
  is read as `readonly E[]` or `string`, a supertype of every `T` that takes the arm, so a read is
  the instance's read with the `infer` names bound (a sub-word element is refused), and no write
  passes.

## Interface

- **Producers.**
  - The shape rows: the parser, through `compiler/ast.vl:shapeRowAdd`, one row per construct, of
    the construct's kind. A row holds the subject's name; the check resolves it once, innermost
    first, to the declaring function and type parameter index, or to the pattern or walk that
    binds an `infer` or walk name (`compiler/check_shape_decl.vl:shapeResolve`). Every reader of a
    subject reads that resolution.
  - An `infer` binding's name: `compiler/check_shape_record.vl:shapeInferName`, its row's spelling
    made unique. Its type variable, the discharge's bindings (`armStep`), the key's substitution and
    the re-check's environment read that name; only a reader of written text (an annotation, a
    pattern, a subject) reads the spelling, innermost first. A name the pattern writes again fits
    only the type its `infer` bound (`inferShapeBind`).
  - The node representation: the field walk, the record walk, `x.[f]`, `refuse` and `finish` are
    each a `compiler/ast.vl:ShapeForm`, a node variant every exhaustive match over `Node` names. A
    type match stays a `MatchExpr` and a type test an `IsExpr`, each marked by its row, because
    each is the construct the same syntax is elsewhere, with a type as its scrutinee.
  - Shape-ness: `compiler/check_shape_decl.vl:shapeDeclsDetach`, from the declaration alone. A
    function with a match, test or walk on a type parameter it declares is one; so, to a fixed
    point, is a generic that passes one of its own type parameters, or a hole parameter, to one
    (`compiler/check_shape_decl.vl:shapePassesOwn`). T9.11 defines passing as "a call of, or a
    reference to, a shape function whose type arguments, written or bound by T9.6 (from an
    argument, a receiver, the destination or the uses of the result), or by the expected type
    where the shape function is named as a value, may name the parameter. The declaration
    decides it, so a lambda parameter with no annotation counts as naming it."
    - It is read from the syntax before the check, through spelling trees, never text. A call,
      plain or a method call through the binder's callee fact, passes when a written type
      argument names the parameter, or an argument or the receiver reads a binding whose
      annotation names it, a hole parameter of the function, or any unannotated parameter of a
      lambda inside it.
    - The destination binds it when the call is delivered to a `let`, a `return` or a parameter
      whose annotation names the parameter. The uses of the result bind it when one of the
      callee's type parameters is named by none of its parameters and no type argument is
      written. A shape function named as a value, whose type parameters its expected type
      fixes (`xs.map(name)` with `xs: U[]`), and any other reference that is no call's callee,
      always passes.
    - Each of these is conservative: `[1, 2].map((v) => kind(v))` inside `g<T>` makes `g` a
      shape function although `v` is an `i32`.
    - A nested named function's own type parameters hide the outer ones, and its lambdas are its
      own, not the outer function's.
    - This rule is the one producer of shape-ness.
- **Check, at the declaration.** The template is checked once, as every generic is.
  - Inside an arm or a branch, the tested name gains the pattern as an upper bound
    ([T9.11](../../spec/functions.md#t9-11)), with `infer` names bound. Reads type through the
    bound, so every node's type is the template's, in terms of the type parameters, and
    substitution gives its exact type at an instance. A value `x: T` keeps the type `T`; only its
    members, operators and calls resolve through the bound. Outside every arm, and for a walk name
    outside a match on it, the type is opaque: a value of it is only delivered, compared with
    `null`, or passed to a function. No node is typed per call.
  - What cannot be decided at the template is recorded as an **obligation**, keyed per (arm,
    branch, walk or function body, relation). That covers a lower-bound delivery into a type
    parameter, a walk name or an `infer` name (`""` into `T`), and a call to a shape function at a
    type built from those names. An obligation is conjunctive under its arm. Its store is the
    check's deferred-constraint log (`compiler/check_iface.vl`), whose rows a call re-asks for its
    callee. A row's owner, a function declaration or an arm body, has one producer,
    `compiler/check_cstr_rows.vl:bndOwnerNow`: inside a type-match arm or type-test branch of the
    body being checked it is that arm (`bndArmOwner`), so no call re-asks it by its callee, and
    the discharge asks it for the arm an instance takes. A re-asker that takes every owner (a call
    through a closure parameter, `CSTR_NODECL`, or a generic function value, `CSTR_ANYFN`) still
    meets arm rows, as it met them under the function before. A refusal the discharge raises from
    an arm row maps the arm to its function before it names one. It is not one of the
    upper-bound shapes a hole's demands accumulate (`compiler/check_demands.vl:holeDemandOk`),
    nor a row a generic function value's relation asks at its destination
    (`compiler/check_relate_core.vl:argCstrsHold`): a value at a fixed type takes one arm. That
    reader asks every other row by type parameter name; asking only the value's own function's
    rows (`bndOwnRows`) is the general rule, owed.
  - A bounded match or chain ([T9.13](../../spec/functions.md#t9-13)) is decided here completely,
    once per member, so it records no obligation.
  - A record under construction is a `let` with an assigned set per field, kept by the definite
    assignment the check already does for a `let` with no initialiser (S2.3), one bit of state per
    field instead of one per binding. In a walk body, `r.[f] = v` assigns the entry's field. The
    binding is not a value until every field is definitely assigned, so a read, pass, capture,
    return or delivery of it is refused there. `finish r` is its own node, the one form that reads
    it otherwise, so no reader of `as?` or `is` ever meets a binding under construction and the
    check's per-field state has no second decider. A record type with a function-typed field is
    refused as one until FNREP R4, so a record under construction is never a function holder.
- **Check, at each call: the discharge.** A generic that passes its own type parameter to a shape
  function is a shape function too (T9.11), so every chain of such calls starts at an outermost
  call outside every shape function, whose type arguments are closed. The discharge runs there and
  follows the chain, and a refusal is reported along it. It is the one producer of these facts:
  - the arm or branch each type test takes, and the `infer` bindings it makes, including a match
    on a walk name, decided per `$walk` entry: keyed by the walk at its field's type
    (`compiler/check_shape_discharge.vl:testKey`), the key the re-check (`elabShapeKey`) and the
    IR builder (`elabKeyAt`) reach from the copy's;
  - the test-at-key fact for a value test `x is X` whose `x` has a type parameter's type, and for
    a value test whose pattern names an `infer` name or a walk name (`v is F`, `null is F`; the IR
    builder does not lower a walk name's yet), which only a shape function has, so that a type
    test and a value test over the same name have one decider. The IR builder reads this fact for such a node, and no legacy constant-`is` fold
    runs on a node that has one;
  - not the value test whose pattern is a type parameter, nor the brand-beside-base refusal
    (T10.2) of a template union at an instance: those arise in any generic, so `inst` and N2.7
    decide them at every instance key, and the discharge reads them and reports them along its
    call chain. A value never fits a `new` type it is not of;
  - each walk's field list, in T9.12's order, with each field's name, index and type;
  - the discharge of the obligations of what it took, through [`assign`](assign.md) and a call's
    own discharge at its vector.

  The record (`compiler/check_shape_record.vl`) is keyed by the solved type-argument vector with
  function storage erased, since storage is decided after the check. The key's one producer is
  `compiler/check_shape_record.vl:shapeKeyOf`, in the record's leaf module so the elaboration
  reaches it without an import cycle, over the declaration's own type and hole
  parameters only (no `inst` key entry such as `$rep.<i>`), each type keyed by
  `compiler/emit_ty_seal.vl:tyCanonBranded`: [`ty-canon`](../ty-canon.md)'s `tySameSet` id with a
  `new` type kept apart from its base as the type itself and inside a list, map, record or
  function; a branded union that is a member of a union is flattened. The key keeps brands: a `new` type takes a different arm
  from its base (T9.11), and its module may declare its own codec. Aliases are erased, because an
  alias is the type it names ([T10.1](../../spec/functions.md#t10-1)).
  - The fit is `is`'s own member rule (`compiler/check_relate_core.vl:tyTestMemberFit`, covered for
    every member), never `assignable`, which widens. T9.11's own clauses (a `new` type, `record`,
    `function`, a collection pattern, `never`) are the discharge's. A pattern names a `new` type
    when it is that type or a union with it as a member. Each pattern's type is resolved
    once at the template, in the declaration's scope, and banked in the record.
  - The discharge runs from an end-of-pass worklist, so a call checked before its callee's body
    waits for the callee's obligations. Its seeds and each child's vector are `inst`'s own closure
    of the per-call vectors (`compiler/check_inst_keys.vl:ikKeyIn`), over every spelling that
    writes one, not a closure of its own.
  - It asks a taken arm's rows for their refusals only: through the call solve's rules, at the call
    that reached the key, under a quiet level so no rule's per-call note records, and without the
    `is` step, whose notes are the test-at-key fact. Each refusal stands at the outermost call. An
    arm is a row owner two readers learn: `bndNextRow` gives it its own rows only, and
    `compiler/check_at_call.vl:declWho`/`atCallWhereAs` name its function.
  - The arm of every type test and match of the key's declaration the walk does not reach (an
    untaken arm's) is recorded too, a fact of the key alone with nothing asked, so a reader
    building any part of the instance finds it.
  - The arm decided at a key is memoized; the report is not, so every outermost call that reaches
    a refusing key is refused at its own position. A call directly in a shape function's body is
    reached only through that body's walk, under the arm it sits in, so a shape function nothing
    calls raises nothing from its body. A value and the calls the check re-points to it
    (`compiler/typecheck.vl:checkIdentNode`) are one root, so their refusal is reported once.
  - It refuses only on the settled pass: a type argument solved from the result settles in the
    `tyArg` pin rounds, which already re-check.
  - Refusals belong to the check, so `vl check` reports them. Each names the call chain and the step
    (the arm taken, the field walked).
  - The discharge is a closure over the parts of the call's types (T9.11). Parts are finite, so it
    ends.
- **A match's value (design, parked against R4-6's delivery enumeration).** Invariant: a match value's type at a
  key is the taken arm's leaf type there. A type match, or the type-test chain it lowers to, whose
  value is read other than as a returned value (an annotated `let`, an argument, an operand, a
  binding later read) takes a name: a gradual type variable of the frame made as an `infer`
  variable is (`tyIsGradualParam` holds), named for its binding site, the match node. It takes none when its arms' types after `valueJoinArmTys`, with
  `never`-typed arms dropped, are one type: that join stands, as for uniform `string` arms, and a literal arm
  taking a sibling's width.
  - At the template a named match's value is delivered once, as the name, a deferred row on the
    existing gradual path (`const r: T = y` with `y: V` passes and defers today); leaf-by-leaf
    delivery stays only for a returned match. A row holding a match-value name is owned by that
    match (`bndOwnerNow`, the match registered in `bndArmFn`), so the existing
    `bndArmFnOf(fn) >= 0` skips in `argCstrsHold` and `bndNextRow` leave it to the discharge,
    which asks it at a key with that key's match-value bindings beside its type parameters.
    `bndPush` faults on a row holding a match-value name whose owner is no match.
  - The discharge records the name at each key: the taken arm's leaves (`valueTailLeaves`) at
    the key's recorded bindings (the arm's `infer` names, and each inner match's name, recorded
    first, after the arm's walk), joined over that arm only. A match the walk does not reach
    (`recordRest`) records its arm's type the same way, taken arm first, then each inner match
    under an untaken arm, as `shapeEveryInferAt` orders `infer` names.
  - The key binds the name as an entry from that record (inst page, Arm names), so every reader
    of the instance substitutes it; a container or record over the name (`{ v: match … }`) is
    substituted through it and has no row of its own. A `??` over the name joins as one over a
    declared type parameter does (`coalParamDefault`).
  - An instance's re-check types a decided type test's chain at its taken branch
    (`check_node_rules.vl:checkIfTail`), so the match node itself agrees with the entry.
  - A returned match keeps its per-leaf delivery, each closed leaf checked under its arm.
- **A shape function as a value.** Where the expected type or explicit type arguments fix every
  type parameter (`xs.map(label)` with `xs: string[]`), the name is the instance at that vector.
  The vector is solved by the producer that already instances a generic named as a value at a
  closed type (`const f: (s: string) => string = id`), its row among the per-call vectors the
  discharge seeds from (`compiler/check_bind_rows.vl:instVecRowsOf`), and a hole parameter is bound
  by the same solve, as T9.6 binds from the destination. A value-entered instance keys its shape
  calls through `ikKeyIn` as a call-entered one does. A value handed to a hole parameter is
  instanced at each call through it: the arrow rule's row at the outer call, each member of the
  set at that call's argument types (`ikKeyAtArgs`), as `inst`'s closure keys it; inside a shape
  function's body, a call through a function value whose type at the key holds a set is followed
  under the arm that reaches it, at the set and the arguments' types at the key. The discharge
  then runs there as at a call, and the value is that instance's function. Only a use that leaves a type parameter open
  is refused (T9.11).
- **Instances.** A call to a shape function is an `inst` instance keyed by its solved vector, as
  any generic call is (`compiler/emit_elab.vl:elabRun`). The instance's key reaches the re-check and the IR
  builder through `compiler/check_shape_record.vl:shapeElabKeyFn`, which `elabRun` installs as
  `elabShapeKey`: `shapeKeyOf` of the key (the declaration's own type and hole parameters, less
  a hole whose type holds a function, which the discharge walks at its caller's binding), the
  instance's own or its nearest enclosing one, whose declaration is the one the test's subject
  resolves to (`shapeSubjDeclOf`). Each reads
  `shapeArmAt(test, key)` and decides none of it; a miss is a compiler fault, never a fallback.
  So a shape function has no default instance: it is built only at the vectors the
  discharge reached.
  - After the discharge, a type match is lowered in place to the if/else chain a value match
    lowers to (`compiler/check_shape_discharge.vl:shapeMatchesLower`), so the readers below meet
    type tests only, and the match's row then names the chain's head. The test for arm `a` is a
    type test whose branch is read from the record at (match, `a`). What the template check
    recorded at the match's node for its join over every arm (its type, the tally, the
    type-parameter join) is dropped there (`check_match.vl:shapeMatchJoinRelease`), so each
    instance's re-check records the chain's own.
  - The re-check (`compiler/check_shape_tpl.vl:shapeArmNow`) marks a type test always or never
    true, so `checkIfHead` leaves the other branch dead.
  - The IR builder lowers a type test to its constant, and cuts the rest of a block after a chain
    whose recorded path always exits (`shapeChainExits`), never through mono's static guard.
  - A walk copy is a key of the check: the instance's binding with `F` at the field's type and a
    `$walk.<n>=<i>` entry, minted from the discharge's field list
    (`compiler/inst_shape_keys.vl:elabWalkCopyKey`). It is never an instance: it holds `ek*` rows,
    its declaration the walk block and its parent the instance, done from the start, but the
    worklist, `ekIndex`, `ekKids` and `ekByDecl` do not hold it, so it does not split the
    declaration's instance, and a reader over every key that keys on a declaration meets no
    function in it. The
    instance's re-check checks the walk body once per copy at its key (`elabCapNest`) and banks
    the copy's node types and call rows there (`elabBankCap`).
  - From mono on, a copy is its own nodes. Mono's per-key clone unrolls the walk into one block
    per field (`compiler/mono_walk.vl:monoWalkUnroll`), cloned through mono's clone steps at
    the copy's binding (`elabWalkCopyBind`), with `x.[f]` read by name and `f.name` and
    `f.index` as literals. A read is shared unless it names a binding the copy declared, and a
    literal whose type names a type variable is each copy's own. Each copied node records its copy
    (`compiler/symbols.vl:nodeCopyKeyNote`), a later copy of it inherits that (`nodeSrcNote`),
    mono walks it at the copy's key, and the emitter reads the elaboration at that key
    (`compiler/emit_elab.vl:elabFrameKeyOf`). So after mono no node stands for two copies, and every
    fact a reader asks of the node at its key is a per-copy fact. A copied node's type is the one
    the copy's re-check recorded where that closes (`compiler/emit_elab.vl:elabTplTyAtIn`,
    `compiler/mono_walk.vl:walkCopy`), so a type match's value is its taken arm's at each copy;
    a type test is the one node the copies share, and the IR builder decides it at the copy it
    builds inside, which a copied statement or value enters (`compiler/ir_build.vl:exprAt`).
  - T9.12 refuses a lambda and a nested function in a walk body, so no emitted function needs a
    key per entry.
- **Readers.**
  - The IR builder reads the arm or branch choice for (test node, instance) and builds only that
    one. The per-key dead-arm fact (`compiler/inst_live.vl:elabDeadAt`) for a type test, and for a
    value test the discharge decides, is derived from the same record, so the type test is not a
    second writer.
  - The existing producers of per-instance deadness for other value tests are legacy that INST
    I3 removes: the IR builder's constant `is`, the wasm emitter's folded test, mono's static guard
    and the re-check's dead arm. This design neither reads nor extends them.
  - The IR builder builds the unrolled copies as ordinary nodes; it reads no walk of its own.
  - It builds a record walk as one record of `T` from the per-entry values.
  - It lowers a record under construction to one local per field and one assigned bit per field.
    `r.x = v` stores the local and sets the bit, and `finish r` tests every bit and builds the
    record once. The field store that completes the record (`RC_STORE_DONE`), or a whole
    assignment, builds it once unless it is built, and marks it built, so every later read, a
    capture's or a lifted call's included, meets the record; a field store or read where the
    record may already be built writes or refreshes from it, so a loop's later pass writes the
    one record. The facts it reads and decides none
    of are the settled check's. The builder dispatches stores, whole assignments and `finish` on
    `compiler/check_rec_cons.vl:recConsKindAt` (`RC_STORE`, `RC_STORE_BUILT`, `RC_STORE_DONE`,
    `RC_WHOLE`, `RC_FINISH`), and lowers every field read of a record `recConsIsRecord` names
    through its field local. `RC_READ` and `RC_USE` are the check's, for its refusals. The kind
    recorded at the check does not decide a later pass at run time. No pre-emit rewrite moves a
    store `recConsKindAt` records: `compiler/emit_rewrite.vl:spillWrite`, the one function that
    moves a value-position write, reads it, so the builder meets every such store where the check
    recorded it.

## Entry points

- `compiler/ast.vl:shapeRowAdd`: a shape construct's row, at parse.
- `compiler/check_shape_decl.vl:shapeDeclsDetach`: the subjects, shape-ness, the declaration
  rules and the refusals, once per check before any pass reads a body.
- `compiler/check_shape_decl.vl:shapeRefsRefuse`: the refusals it found, raised on each pass.
- `compiler/ast.vl:shapeTyTestAt`: whether a `MatchExpr` or `IsExpr` is a type match or type
  test, the one test every pass reads to treat its subject as a type.
- `compiler/check_shape_tpl.vl`: a type match and a type test checked at the template
  (`checkShapeTest`), and each arm entered as the owner of its obligations
  (`shapeArmEnter`); the arm loop itself is the match's own (`check_match.vl:checkShapeMatchArms`).
- `compiler/check_shape_record.vl:shapeInferName`: the name an `infer` binding is read by.
- `compiler/check_shape_record.vl:shapeArmViewOf`: the type a receiver of an arm's subject is
  read as, which `compiler/check_cstr_rows.vl:tpGradualRecv` answers for a bare type-variable
  receiver.
- `compiler/check_shape_tpl.vl:shapeArmsAbove`: the type arms above a value leaf, which a
  returned value's per-leaf delivery enters (`shapeArmsEnterAll`).
- `compiler/check_cstr_rows.vl:bndOwnerNow`: the owner of a deferred row, a function or an arm.
- `compiler/check_shape_discharge.vl:shapeDischargeRun`: the discharge, once at `checkProgram`'s
  one exit; `compiler/check_shape_record.vl:shapeKeyOf` is its key, the one either side computes.
- `compiler/check_shape_record.vl:shapeArmAt`: the arm a type match or test takes at a key, the
  fact the per-instance readers read; a link of a lowered match answers from its match's, and
  keeps its arm's pattern (`shapeLinkPatOf`), since lowering rewrites the match in place.
- `compiler/check_shape_record.vl:shapeInferAt`: the types an arm's `infer` names bind at a key,
  every arm of a match the key's walk reaches, taken or not, written by the discharge
  (`shapeInferSet`) and read by the re-check (`compiler/check_shape_tpl.vl:shapeInferPush`, the
  arm's type-name scope) and by the arm's null narrowing
  (`compiler/check_type_shape.vl:nonNullNarrowTy`); a miss at an instance is a compiler fault.
- `compiler/check_shape_discharge.vl:shapeMatchesLower`: each type match lowered to a chain of
  type tests, once, after the discharge.
- `compiler/check_rec_cons.vl:recConsDeclare`: a record under construction, at its `let`; its
  per-field state is ids in the check's definite assignment (`compiler/check_definite.vl`).
- `compiler/check_rec_cons.vl:recConsSettle`: its refusals, once, at `checkProgram`'s one exit.
- `compiler/check_rec_cons.vl:recConsKindAt`: the settled per-node fact the IR builder reads. Its kind is the first visit's, which is sound while a node's kind is the same on every visit; a kind that came to depend on the expected type would take the last standing visit's instead, since a trial whose diagnostics are popped directly does not roll it back.

## Staging

Slice 1a builds the declaration half only. Each path below exists so that no later pass meets a
construct it cannot build, and each goes with the slice named:
- **The detach**, for a shape function with a walk over an `infer` name or a bounded type
  parameter, an `infer` pattern in a type test, or a bounded subject of its own, removed by the
  T9.13 PR; one whose own constructs are type matches and tests over an unbounded type parameter
  or a walk name, with `infer` arms in its matches, and walks and record walks over one that read
  `x.[f]`, `f.name` and `f.index` and store `r.[f] = v`, is checked at its template (1c-1, 1c-2a,
  1c-2b, 1c-2c):
  - such a function keeps a stub body, so no pass reads its own;
  - a result it leaves out stands in as its first type parameter, so a call adds no refusal of
    its own;
  - `shapeDetached` marks the old body's nodes, so the facts the extra bind left there are not
    read;
  - the extra `bindProgram` before the detach resolves a shape body's names, which no pass binds
    after it;
  - every `ShapeForm`, detached or not, is lowered to a recovery leaf once checked, except
    `finish` and `refuse` outside a detached body, which the check types.
- **Walk copies through the elaboration's re-check and mono's clone**, removed when the instance
  carries the copy (INST, R4-6 consumer): the copy keys' re-check banks
  (`compiler/check_elab_cap.vl:elabCapNest`, `compiler/emit_elab.vl:elabBankCap`) and mono's unroll (`monoWalkUnroll`) are
  that consumer's to replace. Every binding a copy declares is the copy's own declaration, typed at
  the copy, and the copy's reads name it (`compiler/mono_walk.vl:walkCopyGo`'s `cx.decls`; a
  collection loop's variables through `walkLoopVarCopy`); a range loop's variable, an `i32` in
  every copy, is shared. Mono walks a copy's nodes and the IR
  builder lowers its statements inside that copy (`compiler/mono_walk.vl:monoCopyEnter`,
  `compiler/ir_build.vl:stmtNodeIn`), and the function's key answers the entered copy's key
  there (`compiler/emit_elab.vl:elabKeyAt`, `compiler/elab_walk_keys.vl:elabCopyOr`), so a
  reader keyed by the function alone reads the copy; both go with the copy. A record walk is a
  record literal whose one field, named by its row, is the value (`compiler/ast.vl:objWalkRowOf`),
  which mono unrolls into a record literal of its copies' values
  (`compiler/mono_walk.vl:monoWalkRecord`). Mono clones an arm no instance at the key takes too,
  so the discharge records no copies there for a walk its walk did not reach
  (`compiler/check_shape_discharge.vl:recordRest`).
- **A type test or cast whose written type names an `infer` name** is refused at the
  declaration (`compiler/check_shape_decl.vl:shapeInferTyArgs`): the discharge records no
  test-at-key fact for it yet. A written type argument naming one runs: the key binds
  the name (inst page, Arm names).
- **The "not built yet" refusals**, removed by 1c-2, the T9.13 PR and the value slice: each
  reference to a shape function whose body is detached, and a detached one nothing references; a
  shape function or passer that holds a lambda or nested function
  (`compiler/check_shape_decl.vl:shapeBuilt`); a shape function named as a value whose delivery
  binds no closed vector, as a list-method callback in a generic's body typed by its own type
  parameter or an annotated `let` at the encloser's type parameter; and a call the discharge reaches whose vector `inst`'s closure leaves open,
  as a hole parameter's passed on (`function log(v) { print(show(v)) }`) or a hole-typed lambda's
  (`(v) => kind(v)`), whose instance has no key to read. A nested function is instanced by its own
  signature and captures, so one whose body names the enclosing type parameter only through a
  type test or a call is built under no key of the enclosing instance, and would read one
  instance's arm for all. Removed by keying a nested function's instance under the enclosing
  one's (`ekParent`) where its body names an enclosing type parameter. The discharge's own
  refusals stand beside them at a call.
- **The value's second seed** (`compiler/check_shape_discharge.vl:shapeValueBind`), for a value
  reference no vector row keys: the vector its delivery type, else its own type, else its
  list-method callback row (`elabCbNote`) binds, at the encloser's key. Removed by writing the
  value's `instVec` row in the check where the delivery and the callback note close it, so the
  discharge seeds from rows alone. Parked against R4-6 2a (one-table composition), since the
  `check_place_sig.vl` and `arrow_compose.vl` readers instance every row (coordinator ruling,
  2026-12-16): the producers are `genValueDstTy`, `elabCbNote`, and an arm's value whose column
  type is closed.
- **The arrow seed's own walk**: the discharge walks the arrow rule's rows at closed arguments
  itself, with `ikKeyAtArgs`, beside `check_inst_keys.vl:instKeysBuild`'s same walk, and discharges
  a row whose hole call sits in an arm at top level, not under that arm. Removed by the discharge
  reading the closure's key list, each key at the arm that reached it.
- **An untaken arm's contents are still met by whole-body emit passes.** The IR builder builds
  only the recorded arm, but the record-shape interning reads every arm, so a record literal of
  the subject in an arm no instance takes (`string => …, _ => { b: x.a }` at `string`) is a loud
  emit reject. Removed by those passes reading liveness from the record.
- **A walked record under construction at the template.** A `let r: T` the function walks is a
  record under construction whose fields only an instance names
  (`compiler/check_rec_cons.vl:rcWalkedParam`): at the template its store `r.[f] = v` assigns no
  named field, so no use but `finish r` reads it there, and each copy's re-check stores, reads and
  refuses by the copy's field (`rcProp`). The IR builder reads a clone's facts at the node the
  check saw (`recConsKindAt` through `idCanon`). Removed with the copies, when the instance
  carries them.
- **What the record under construction does not build yet.** The check keeps per-field definite
  assignment, the refusals and `finish r : R | null`, and records each operation
  (`compiler/check_rec_cons.vl`); the IR builder lowers it as the Readers bullet says
  (`compiler/ir_build.vl:rcDeclare` and its neighbours). A module one's state is start-function
  locals and its global, which its build writes, so a function's read before completion meets
  the global's read-before-initializer trap (S3.2). What stays:
  - A function that assigns a field of a top-level record under construction is refused
    (`RC_FNSTORE`): its field locals are the start function's, which another function cannot
    reach. Lifting it needs one global per field and its bit.
  - A hoisted nested function that reads a field before completion (`const v = f(); p.y = 2;
    … function f() { return p.y }`) traps on the unbuilt record's null, with no sentence that
    names the binding.
- **Hidden errors.** A detached body's ordinary errors, an undeclared name or a wrong
  delivery, are not reported until 1c-2 checks the template.
- **No arm bound yet.** Inside an arm a tested `T` stays unbounded, so a member or operator
  on `x: T` there is a hole demand the arm owns, an obligation, rather than resolved through the
  pattern as T9.11's upper bound; the discharge asks it at the arm a call takes. Removed by the
  arm bound (How it would be built): a list `infer` arm and a `string` arm read their subject
  through the pattern. A map, set, union or closed pattern's reads, and an operator on the
  subject, are still the arm's obligations; a spread or `?.` on the subject, and a narrowing
  place, are refused until they ask `tpGradualRecv`. The
  `(infer U) | null` arm is the exception T9.11 states: a value of `T` a test against `null`
  narrows is a `U`. A match or test whose subject is an `infer` name still detaches. A copied node the copy's
  re-check recorded no closed type for takes mono's template pin (`compiler/mono_walk.vl:walkCopy`),
  a second producer of its type that goes when the re-check records every copied node. A type match's
  value delivered other than as a returned value reads the match's template type, the join of
  every arm, so a call that takes another arm can be refused; removed by the match-value name
  (A match's value, above), once R4-6's delivery enumeration gives its rows one owner. A pattern whose type does not resolve fits no instance, and its
  undeclared name (`if T is Nope`) is reported nowhere.
- **What the discharge does not seed yet.** The rows' rules run with no hole arguments of the
  reaching call.
- **The not-built refusal survives a pin restart**, which keeps the detach's findings (its
  refusals, the shape functions, each row's subject) across its reset
  (`compiler/check_core_state.vl:checkRestart`).
- **A second reader of type names**, removed by 1c: a bound is read as a union through the
  program's `type N = …` declarations by name (`shapeAliases`), where 1c reads the bound type
  the check resolved.
- **Arms that cannot be reached.** The `ShapeForm` arms in the closed-set matches downstream of
  the detach are reached by no node only because every `ShapeForm` is lowered first. The check's
  dispatch, `compiler/typecheck.vl:checkNode`, refuses one as a compiler fault, so a slice that
  stops lowering early fails loudly there; `finish r` and `refuse` are the forms it types
  (`refuse` as `never`), and the IR builder lowers `finish` (`rcFinish`) before its expression
  dispatch, which refuses any other `ShapeForm` as a compiler fault too; no instance reaches it
  while the not-built refusal stands.

## How it would be built

- **Check side.** It adds the upper-bound narrowing of a tested name, the obligation store, the
  discharge worklist at the end of the pass, and per-field definite assignment for a record under
  construction. The discharge runs in the check's own pass, and
  adds none of its own, unlike `compiler/check_pins.vl:pinDeepIs`, which costs a whole re-check.
  A type argument solved from the result needs the `tyArg` pin round that solving it already
  costs.
- **The arm bound.** T9.11 gives `T` the upper bound `X` inside an arm or branch. It is one
  fact in the arm frame and one step of the receiver function.
  - *The fact.* Entering an arm, the arm frame (`compiler/check_shape_record.vl:shapeArmFramePush`)
    records the subject's type and the type a receiver of it is read as: `readonly E[]` for a
    list `infer` pattern, `string` for `string`, from the pattern's banked type
    (`compiler/check_shape_tpl.vl:armViewOf`), and nothing at an instance's re-check, where `T` is
    concrete. The `(infer U) | null` arm's `U` sits in the same frame.
  - *The reader.* `compiler/check_cstr_rows.vl:tpGradualRecv` answers the frame's type for a
    bare type-variable receiver of the subject, with no `noteMemCstr` row. A member read, an index
    read, an index write, a member call and a `for … in` ask it of a type-variable receiver; the
    read then dispatches on a declared type, and T4.9's read-only rule refuses every store and
    every writing member. Deliveries and relations read `tpGradualView`, so `x` itself is a `T`.
  - *Which X.* A map or set pattern, a union and a closed pattern answer nothing: there is no
    read-only map or set, so their reads stay the arm's obligations, asked at the arm a call
    takes. Any relation over the `E` a read yields stays an obligation too.
  - *Sub-word elements.* `(infer E)[]` at `u8[]` binds `E` to the element type while the instance
    reads an `i32`, so the discharge refuses a call that binds an `infer` name to a sub-word
    integer, by that contract (`compiler/check_shape_discharge.vl:subWordRefuse`).
  - *Instances.* The re-check at each key substitutes `T`, and each `infer` binding under its
    identity name and its spelling (`shapeInferPush`). The module merge's rename leaves an `infer`
    name alone across its pattern and its arm (`compiler/driver.vl:modTyShadowInfer`), so a written
    name there is the arm's binding, never a declared type the rename would have suffixed.
  - *Patterns.* The discharge's fit and its bindings are one function over the pattern's banked
    type (`compiler/check_shape_discharge.vl:inferPatBind`), read by `fits`, `armStep` and
    `untakenInferSet`. A pattern holding an `infer` name that is not one of T9.11's four (a
    union other than `| null`, a record, a nested `infer` name) is refused where the pattern is
    banked (`compiler/check_shape_tpl.vl:shapeInferPatCheck`), so no pattern is read as one no
    type fits.
  - *The null arm.* `shapeNullArmOf` reads the innermost frame over the subject that binds a
    `U`, so an inner arm over the same subject does not hide it.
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
  walk over names alone is allowed, and the record is keyed with function storage erased. A
  record under construction with a function-typed field is refused (S2.3), so its per-field
  locals, an IR-builder representation only, never hold a function value. The refusal lifts after FNREP R4 takes storage out of the function
  type. The `$walk` entry is built before INST I3's substitution reader, through the
  elaboration's re-check and mono's unroll (Staging).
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
  at the instance and a walk mono did not unroll, and mono a walk with no field list at its
  instance.
- **Overrides in std's codecs.** A `new` type's own `toJson`, `fromJson` or `show`, declared in
  the module that declares the brand, wins over the structural walk, as a template hole prefers a
  type's own `toString(self)`. It is found the way [M5.4](../../spec/modules.md#m5-4) finds a
  method, from that module and never from a third, so there is no orphan override. An alias has
  none: it is the type it names, and the discharge's key erases it, so `{ name: string }` is one
  instance whichever alias spells it, and no alias can change how it is written.
  - The first slices build no overrides. A walk that reaches a `new` type meets the library's
    `refuse` today (T9.11 does not see through a brand), so honouring overrides later turns a
    refusal into a program that runs and changes no output.
  - Receiver overloading ([M5.1](../../spec/modules.md#m5-1)): a std shape function exported as a
    self-function overlaps every type, so a module that declares a type's override imports the
    std function under another name, or calls it as a function.
- **First slice.** It builds what `fromJson` and `toJson` need, and no more:
  - the parser;
  - `match T` with `_` and `refuse`;
  - the `record` pattern;
  - the list, nullable and map `infer` patterns;
  - the field walk and record walk, `x.[f]` and `f.name`;
  - the record under construction with `r.[f] = v` and `finish r` (S2.3);
  - value tests whose pattern is a type parameter or walk name, decided by the discharge;
  - the check side for closed calls;
  - the discharge's record and its readers in `elabRun` and the IR builder;
  - `std:json`'s `fromJson<T>` and `toJson<T>`.

  The decoder keeps its per-field state in a record under construction. `fromJson` returns
  `{ value: T } | JsonError` with `JsonError` a plain record (STD2.4), and `std:json`'s header
  justifies the wrapper: it is the only std export whose success type the caller chooses. That
  change goes through the `std-api-reviewer`.
- **Second slice.** `if T is` chains, `Set<infer E>` and `f.index`. Union bounds (T9.13) are their
  own PR: they are a separate kind of bound, and not the codec's boundary.
  - The acceptance program reads a record whose fields are `i32`, `f64`, `string`, a string
    literal type, a nullable and a nested record, and builds no `Json`.
  - It measures the decoder the walk produces, `std:json`'s `fromJson` from the examples' §1, not
    the hand-written prototype `scripts/perf/typed-decode/onepass.vl`. It is measured against
    `parseJson` followed by deep `is`, against Node's `JSON.parse`, and against Rust's
    `serde_json` and yyjson built for wasm. The gap is broken down by scanning, key matching,
    numbers, strings and allocation.
  - The decoder reads every value once, in any key order and at any depth: a nested record is
    decoded by its own call at its own position, and only an unknown key's value is skipped. It
    has no fallback that rescans. The one second scan is on the missing-key error, once, to name
    the key. The measurement runs the input in walk order and in reverse order, and the two must
    agree within noise.
  - A scalar is decoded where it is stored, and only `fromJson` returns `{ value: T } | JsonError`; a
    container helper returns `T | null`, one nullable reference. The measurement reports
    allocations per record against the prototype's.
  - The path of an error is pushed segment by segment while the error unwinds, and the success
    path builds no string for it.

## Compared with serde

serde reaches N types × M formats with N + M pieces of code. It puts a data model between them:
each type implements `Serialize` once, by derive or by hand, and each format implements
`Serializer` once. A shape function reaches N + M from the other side: one walk per format,
generic over every type, with the type's structure as the data model.

What serde has that this design lacks, and how a VL author would get it:

| serde | here |
|---|---|
| stable field ids (protobuf, bincode) | the same field attributes (`f.attr("id")`); until then a binary layout is a flat record's declaration order (Binary formats), so a reorder changes the wire format |
| per-field `rename`, `skip`, `default` | candidate: attributes on the `type` or `new` declaration, read in a walk as literals beside `f.name` (`f.attr("rename")`), so they stay format-agnostic as serde's are. An attribute on a field of an anonymous structural type would be part of its identity, which T4.1 does not allow. |
| `tag` for enums, `flatten` | waits on the member walk; `flatten` is a record walk over a field's type |
| one `Serialize` impl, many formats | each format walks the type itself; a shared event walk (one walk, many sinks) is a std design, not a language one |
| a hand-written impl for one type | a `new` type's own `toJson(self)`, in the module that declares it, wins over the walk (How it would be built, "Overrides") |
| one typed local per field while deserializing | a record under construction (S2.3), one local per field |
| a bound that states the type is serializable | a union bound for closed sets of types; for open sets, the closed-call rule and the call's discharge |

The overrides follow M5.4, so coherence needs no new mechanism: an override is declared only in
the module that declares the `new` type, which is Roc's rule for its abilities: derived
structurally for structural types, written by hand only for nominal ones. Options
are literals a walk reads, never calls evaluated at compile time, so VL does not grow a second
meta-language beside `match T`.

Equality and hashing stay with [`eq-plan`](eq-plan.md), and std exports no `eq<T>` or `hash<T>`.
Such a function would compare through the static view `T`, where `==` compares the concrete
record underneath (T4.3), so it would be a second equality, and a hash built on it would break
the contract a keyed container relies on.

## Binary formats: what the walk would need

Nothing below is built. It records what a binary codec written as a shape function needs beyond
the JSON codec, so the first slices close no door it would use.
- **Context passed down.** A shape function is an ordinary function, so a format version or a
  byte order is a parameter (`fromBytes<T>(r, ctx)`) each recursive call passes on. Nothing new.
- **Field order.** A binary codec walks only flat records (T4.8; Design record, entry 43). A
  structural record's field order is not part of its type (T4.1), so only a declaration lets an
  author state the order an external format fixes. T9.12's order stays as it is.
- **`f.offset`.** For a flat `T`, a field's byte offset as an `i32` literal beside `f.index`: T4.8's
  `P.f` constant, read from its one producer (`compiler/check_flat_layout.vl:flatConstOf`), never
  summed again by the walk, and read through `std:buffer`'s typed accessors chosen by `match F`.
- **Per-field codecs.** A field's encoding is its type: a `new` type, generic if it needs a
  parameter (`type Bits<N> = new i32`), whose module declares its codec (Overrides). Without
  attributes (Compared with serde), reading `N`'s value needs an `infer` pattern over a generic
  `new` type and a literal type argument read as a value.
- **Conditional fields and counted lists**, a later step. A flat field is fixed-width (T4.8), so a
  field present according to an earlier field (`Since<"version", 8, i32>`), a counted list
  (`CountedBy<"n", T[]>`) or a string first needs a record kind identified by its declaration
  whose fields are not all fixed-width, or a widening of T4.8. Reading one field from another
  would then need `r.[K]` (and `x.[K]` for the writer's count), with `K` a string-literal type
  naming a field of `T`, read on a record under construction once definite assignment (S2.3) says
  it is set; a field annotation carries only literals and field names, so it stays invertible for
  writing. A field present under a context value is a field type the codec's match arms on, which
  the first slices' design already expresses.
- **Spec additions.** Each addition here (`x.[K]` and `r.[K]` with a field-name literal type, an
  `infer` pattern over a generic `new` type, a literal type argument read as a value, `f.offset`,
  and a non-fixed-width declared record) is a spec rule and needs its review before it is built.

## Open questions

- A declared bound for a shape function's callers, as the alternative to transitive shape-ness. The
  candidate is a [T9.2](../../spec/functions.md#t9-2) method bound, `<U: { toJson(): string }>`,
  discharged at the caller's call, which would check the generic once, as Rust's trait bounds do.
  A shape function does not satisfy a method bound until this is designed (T9.11).
- The member walk over a union's members. It waits on the order it visits them in, which a codec
  that writes member indexes depends on; serde's structural fingerprint is the candidate. A binary codec's tag byte for a tagged union is that index (examples §9).
- A shape function used as a value where a type parameter is left open (`const p = show`), and a
  call T9.9 dispatches at run time. Both are refused until designed. A use whose expected type or
  explicit type arguments fix every parameter is the instance there (T9.11).
- Overrides, once built: the `new` type's own module declares its codec, and only that module may
  cross its brand, so serde's decision F (a newtype written as its base) holds with no brand made
  outside it. Until then a branded field meets the library's `refuse`.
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
- Duplicate keys: a record under construction keeps the last write, as `JSON.parse` does, and
  `parseJson` refuses a repeat today. Whether `fromJson` refuses one, with a bit per field kept
  by the decoder, is `std:json`'s choice at the slice.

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
    - Extended by entry 23: a record under construction is the per-field locals option, written
      `r.[f] = v`. A value's `x.[f]` still only reads.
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
    - Narrowed by entry 22: the acceptance measures the decoder the walk produces.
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
    - Decision: a `$walk` key entry for the check, and node copies from mono on (Instances).
      Lambdas and nested functions in a walk body are refused in the first slice. Coordinator
      rulings.
    - Reason: a lambda in a walk body needs one emitted function per field, and the emitter keys
      slots, not paths. The key entry keys the check's node types and call rows per field. Emit
      facts keyed by node and frame (a local's slot, a field read's recover, mono's argument pin)
      cannot hold a per-copy answer, so after mono each copy is its own nodes; T9.12's refusal of
      lambdas and nested functions means no copy needs an emitted function of its own.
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
    - Narrowed by entry 27: an override applies to `new` types only.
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
22. **What does the acceptance measure, and how does a scalar avoid a box?** Raised by: the
    performance cross-examination.
    - Finding: `scripts/perf/typed-decode/onepass.vl` writes fields in place, keeps a `seen` bit
      set and reads in one pass, none of which the design could express. The examples' decoder,
      expanded by hand, measured about 2.8 times the prototype and no faster than `parseJson`
      followed by deep `is`, and the main step was every leaf returning `X | JsonError`.
    - Options: an unboxed `T | JsonError` result; the error in a cursor slot with helpers that
      return `T`.
    - Decision: the acceptance measures the decoder the walk produces, and the error lives in the
      cursor; only `fromJson` returns the error, as `{ value: T } | JsonError` (entry 42). Coordinator ruling.
    - Refinement, made while writing the decoder: a helper that returns `T` needs a value of `T`
      on its error path, and a literal type such as `"order"` gives none. So a scalar is decoded
      where it is stored (a field of a record under construction, or a list's push) and tested
      there with `v is F`, which needs no value it lacks. A container helper returns `T | null`,
      one nullable reference with no box. The coordinator may rule otherwise.
23. **Per-field state: how is the decoder one pass in any key order?** Raised by: the performance
    cross-examination.
    - Finding: the two-pass read scanned a byte at record depth `d` about `d` times, and a fast
      path that retried per level on a key out of order cost `2^depth`. JSON from another producer
      is in its declaration order, so a walk-order fast path almost never fires on it.
    - Options:
      - a list indexed by `f.index`, which scalar replacement of a fixed-length list would turn
        into locals;
      - a write-once `x.[f] = v` into a record under construction, with definite assignment
        checked where the record is finished;
      - per-field locals declared by a walk.
    - Decision: a record under construction (S2.3), the coordinator's preferred mechanism, chosen
      by this lane with the architecture review's verdict.
      - Definite assignment where a loop cannot show it is a run-time test, `finish r`, which
        returns `null` instead of a partial record.
      - A repeated write keeps the last value, where the coordinator's sketch said write-once: a
        loop cannot show a field is written once, and a run-time refusal would need its own error
        channel. A decoder that refuses repeats keeps a bit per field.
      - No fallback rescans. The one second scan is on the missing-key error, to name the key.
    - Reason: it is serde's one typed local per field. Since the binding is not a value until
      finished, it is locals by construction, with no optimizer pass to decide it. It is a general
      feature: a record can be built field by field outside any walk.
24. **Who decides `v is F`?** Raised by: the performance cross-examination.
    - Decision: a value test whose pattern names a type parameter, an `infer` name or a walk name
      is decided at the key, by the discharge, not by the legacy constant-`is` folds. Coordinator
      ruling.
    - Reason: it is the decoder's hottest line, and the folds are legacy that INST I3 removes.
25. **A multi-member arm computes at the union.** Raised by: the performance cross-examination.
    - Options: a `Cost:` line; a lint on an operator over the scrutinee's value in a union-pattern
      arm.
    - Decision: the `Cost:` line in T9.12, and no new lint. Coordinator ruling.
    - Reason: the arm is checked once, so its nodes are typed at the union, and substitution does
      not change that type.
26. **When is an error's path built?** Raised by: the performance cross-examination.
    - Decision: while the error unwinds, one segment per level, reversed once at `fromJson`. The
      success path builds no path. Coordinator ruling.
27. **Overrides against an alias-erased key.** Raised by: the edge-case cross-examination,
    against entries 18 and 19.
    - Finding: the key erases aliases, so `{ name: string }` is one instance whether module A's
      `User` or module C's `Person` spells it, and it cannot take A's override for one and C's for
      the other.
    - Options: overrides for `new` types only (Roc's rule); a key that keeps alias names, and the
      split instances that costs.
    - Decision: `new` types only. Coordinator ruling, narrowing entry 18.
    - Reason: the key already keeps brands, and an alias is the type it names (T10.1).
28. **Does transitive shape-ness spread "not a value"?** Raised by: the edge-case
    cross-examination.
    - Finding: a hole parameter counts as a type parameter, so `function log(v) { print(show(v)) }`
      is a shape function, and `xs.map(log)` was refused for what `log`'s body calls.
    - Decision: a shape function named where the expected type fixes every type parameter is the
      instance at that key, and a value there. The refusal stays only where something is left
      open. Coordinator ruling.
29. **`T | JsonError` when `T` fits `JsonError`.** Raised by: the edge-case cross-examination.
    - Finding, probed on master: with a plain record `JsonError`, a wider record of `T` passes
      `r is JsonError` by width.
    - Options: an arm `JsonError => refuse` ahead of `record`; make `JsonError` a `new` type.
    - Decision: a `new` type. Coordinator ruling.
    - Reason: it holds by construction. Probed: a brand is told apart from a wider record, and a
      union of the brand with its exact base is refused by T10.2. `fromJson<JsonError>` meets the
      library's `refuse`, since a match does not see through a brand.
    - Reversed by entry 42.
30. **A null test on a value of `T` in the nullable arm.** Raised by: the edge-case
    cross-examination.
    - Decision: in the `(infer U) | null` arm, a value of `T` that a test against `null` narrows is
      a `U` (T9.11). Coordinator ruling.
    - Reason: every codec writes `if x == null { … } else { f<U>(x) }`.
31. **The examples' `readRecord` on an unknown key.** Raised by: the edge-case
    cross-examination.
    - Finding: `key` consumed nothing when no field matched, so `colon` met the key's quote.
    - Decision: the unknown key is skipped with `skipKey`, then its value with `skip`.
32. **A propagating `as` to a nullable heap type from a wider union.** Raised by: the edge-case
    cross-examination.
    - Finding: `f(k) as NStr` with `f` returning `string | null | E` is check-clean and an invalid
      module. Filed as a clause-1 row (the PR body names it); the coordinator routes the fix. The
      decoder in the examples no longer uses that cast.
33. **Questions the cross-examination left to the spec.**
    - A non-regular generic alias (`type Nest<T> = { v: T, next: Nest<T[]> | null }`): refused by
      T9.8, probed on master, so parts are finite. T9.11 now cites it.
    - Tuples and optional fields: VL has neither (T6.3; an optional field is `T | null`, T5.1), so
      the parts list and the patterns are complete. T9.11 now says so.
    - Nesting: `open` and `more` share `std:json`'s cap of 128, so a recursive `read` or `skip`
      fails on hostile input instead of trapping.
34. **How is a record under construction finished?** Raised by: the spec review and the
    architecture review of entries 22 to 33.
    - Finding: `r as? R` gave `as?` a third meaning, which E8.7 refuses on a record. The finished
      spelling, `p as? P` on a value of `P`, is refused today as a no-op. The node also had two
      deciders: the discharge's test-at-key fact read its pattern, and S2.3 made it a run-time
      finish.
    - Options: amend E8.2 and E8.7 and classify each `as?` once at the template; a word of its own.
    - Decision: `finish r`, of type `R | null` with `R` the annotation, after which `r` is not used.
      Lane's choice under the coordinator's delegation for ruling 2; E8 is unchanged.
    - Reason: a node of its own has one decider by construction, and no `as?` reader can meet a
      binding under construction.
35. **What is `r` once every field is assigned?** Raised by: the spec review.
    - Decision: from there on it is the record, and a later `r.x = v` is an ordinary field store
      that T4.9 governs. Assigning `r` whole assigns every field. T4.9 says that a read-only field
      is assigned while its record is under construction, before anything can read it.
    - Reason: records are shared references (T4.2), so the output of `const a = p; p.x = 2` must be
      fixed. Swift's write-once constant properties are the prior art the S2.3 `Why:` now names
      against last-write-wins.
36. **A function-typed field in a record under construction.** Raised by: the architecture
    review.
    - Finding: S2.3 is general, so `let b: { f: () => i32 }; b.f = () => 1` would make the
      IR builder's field locals a new function holder after elaboration has decided storage.
    - Decision: refused until FNREP R4, as a walk that reads one is (T9.12).
37. **Value tests on a type parameter.** Raised by: the spec review and the architecture review.
    - Findings:
      - The bullet repeated N2.7 without linking it.
      - `x as? T` as a test disagreed with E8.1 at numeric types.
      - At a brand, the seed's N2.7 tests the erased representation, so a base value crosses the
        brand without `as`.
      - A template union `T | E` at `T` = `E`'s base is a union T10.2 refuses where it is
        written, and `is` answers wrongly for it.
    - Decision:
      - The bullet links N2.7 and extends it to `infer` and walk names; `as?` is dropped from it
        (by substitution it is E8 at the instance).
      - A failing test leaves `x`'s type.
      - A value never fits a brand it is not of.
      - The discharge refuses, at the key, a union whose substitution puts a brand beside its base.
      - The last two defects are filed as clause-1 rows (the PR body names them). The decoder's
        `as?` uses became `is` tests.
38. **Decoder edges in the examples.** Raised by: the architecture review.
    - `readRecord` returning `null` with no error would have made `fromJson` index an empty list.
      It now fails "missing key" when `missing` names nothing.
    - An escaped key (`"id"`) takes `key`'s decoding slow path.
    - `skip` goes through `open` and `more`, so it shares the depth cap.
    - `missing` scans once per field it checks, only on that error.
39. **The producer for a shape function as a value.** Raised by: the architecture review and the
    spec review.
    - Decision: the producer that already instances a generic named as a value at a closed type,
      with a hole parameter bound by the same solve (T9.6 from the destination). The example is
      `xs.map(label)`, since VL lists have no `forEach`.
    - A shape function still does not satisfy a method bound at fixed types: the bound promises
      that the bounded body was checked once, and a refusal would arise inside it (T9.11 `Why:`).
40. **Where the multi-member arm's cost is written.** Raised by: the spec review.
    - Decision: T9.11's own `Cost:` line, the rule it is about. T9.12's `Cost:` line keeps the
      walk and the per-field bits.
41. **Who owns a value test on a type parameter and the brand-beside-base refusal?** Raised by:
    the architecture re-review.
    - Finding: both arise in a generic that is not a shape function (a value test is not a type
      test), so listing them as discharge facts gave each two producers.
    - Decision: `inst` and N2.7 decide them at every instance key, for any generic, and the
      discharge reads them and reports them along its call chain. The discharge's own test-at-key
      fact covers `infer` and walk names, which only a shape function has. N2.7 now states the
      brand case.
42. **`JsonError`'s representation, reopened.** Raised by: the owner, who asked for a committee
    debate.
    - Options: a brand (entry 29); a structural wrapper around the success; something else.
    - Decision: `fromJson<T>(s): { value: T } | JsonError`, with `JsonError` a plain record like
      every other std error. Coordinator ruling, which the owner agreed to.
    - Reason: `{ value: T }` and `JsonError` share no field, so `is` separates them at every `T`
      and no instance is refused. A brand is erased at run time, so a `T` of its base reads as the
      brand. The wrapper is the one std result whose success type the caller chooses.
    - Out of scope: a common error base (a marker field or a hierarchy).
43. **Which records may a binary codec walk?** Raised by: the binary-formats analysis.
    - Options: flat records only; name order for every record; field ids through attributes.
    - Decision: flat records only. Coordinator ruling.
    - Reason: a structural record's field order is not part of its type (T4.1), and an external
      format fixes its order, which only a declaration lets the author state; T9.12 already walks a
      flat record in declaration order.
    - Out of scope: a flat field is fixed-width (T4.8), so conditional fields, counted lists and
      strings wait on a declared record kind whose fields are not all fixed-width, or a widening of
      T4.8.
44. **May an `infer` name reuse a name in scope?** Raised by: the infer sub-slice's architecture
    review (a reused `U` collided with the function's own in the discharge's key).
    - Options: hide the outer name, as S3.3 does for ordinary bindings; refuse it.
    - Decision: hidden until the arm ends, as S3.3 says; a name bound twice in one pattern is
      refused, S3.3's own one-binding-per-scope rule. Owner's ruling.
    - Decision: a name written again anywhere in its pattern, before or after its `infer`, names
      that binding, and the binder checks both places agree (`inferShapeBind`). Coordinator's
      ruling.
    - Reason: the `infer` keyword marks a new binding, so a pattern never reads the name as the
      outer type. The binding is named by identity (`compiler/check_shape_record.vl:shapeInferName`),
      the row's spelling made unique, in its type variable, the discharge's key and each
      substitution, so a hidden name never meets the one it hides.
    - Open: whether a walk name joins the rule, decided with the walk.
