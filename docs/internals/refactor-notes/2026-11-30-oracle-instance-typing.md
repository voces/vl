# The instance-typed oracle: grading INST I3's hole-function instances (design, 2026-11-30)

Lane CENSUS, for the coordinator and COV-CALL. The coordinator ruled the scope: the oracle grades
I3's hole-function instances (`TYAT_HOLE_FN`: D18098a, D18101, D18070 and the 7 hole-lambda traps)
at their delivered and argument types. It gates I3, not I2 (inst-i2-design.md, rulings 3 and 4).

## What the oracle does today

- **A hole function runs untyped.** A parameter with no annotation has no type. A call runs the
  body on the argument values, and each value carries its own runtime type (an integer width, a
  float width, or the type a container or record was built or delivered at). So the program's
  output is already per call. What the oracle cannot say is *which type a frame built a value at*.
  An empty `[]` that a hole frame allocates is "open" (no built-at type). A hole lambda a maker
  returns is typed only when it is delivered (`convert` fills its unwritten parameters from the
  destination's function type).
- **A declared generic erases `T`.** `callFn` binds a type parameter only when the destination
  binds it (`bind`, D3539). Otherwise `T` resolves to `any`, so `const q: V[] = []` in an instance
  fixes nothing. The parser also drops explicit type arguments (`g<i32>(…)`). This one gap is
  behind 15 of the 28 open tests/cases DISAGREE cells: the `empty-list-fixed-by-annotation-or-write`
  and `is-by-box-tag-of-shared-struct` families.
- **Grading is whole-program.** A verdict compares printed lines. A wrong instance type is visible
  only if it changes what prints.

## The change: one mechanism, two uses

**O1. An instance key per call.** At each call of a hole function, or of a declared generic, the
oracle computes a key: the callee's declaration, each argument's type, and the delivered type
(the call's context type, when it has one). An argument's type comes from its static type where
the oracle has one (`staticTy`), else from its value: the numeric width, the built-at or
delivered-at type, or a function value's tag.

- For a declared generic, the key binds each `T` by unifying the parameter annotations with the
  argument types, and by explicit type arguments once the parser keeps them. The frame then sets
  `env.types` to those bindings rather than `"param"`. This is the existing `bind` path, widened
  from "the destination binds `T`" to "the arguments bind `T`".
- For a hole function, the key gives each un-annotated parameter the argument's type. An
  allocation or lambda in the frame whose type mentions a hole parameter is then built at the
  substituted type, as the compiler's instance would build it.

Bindings are cached per (declaration, key), so a frame pays one substitution per distinct
instance, not per call.

**O2. A per-instance table.** `oracle.ts instances <file.vl>` prints one line per
(callee, key, site). The site is an allocation (`[]`, `Map()`, a record or list literal), or a
lambda literal with its parameter and result types, and each line gives the type it was built
at. The table is the instance-level answer that I3's output is graded against.

**O3. Grading.** This works one of two ways, and COV-CALL should choose:

- **(a) Compiler dump.** I3 exposes its instance table: `(function, key, site, type)`, for
  example from a `$VL_INSTANCES=1` dump at elaboration time. `oracle.ts instances --diff`
  compares the two line by line. This is exact, but it needs a compiler hook.
- **(b) Probe cells.** Each I3 case becomes a `capability-matrix` template whose cells print a
  value that only the right instance type produces. That is the existing instrument, and the
  oracle grades it by output. It needs no hook, but it is coarser.

## Acceptance

- D18098a, D18101 and D18070 each have a per-instance oracle table. D18070's 5 matrix positions
  (`maker-lambda-at-delivered-fn-type`) are graded at the delivered `(x: i32 | string) => …`.
- The 7 hole-lambda traps (`hole-fn-list-in-generic-*`) are graded per instance.
- tests/cases: the 15 instance-typed DISAGREE cells move to AGREE, and 0 AGREE are lost. The
  distilled corpus has 0 new disagreements.
- The `oracle adoptions` row stays under ~95 CPU-s (today 82.8 median), or the new ceiling is
  measured and ruled.

## Staging

1. O1 for declared generics only: argument-bound `T` and explicit type arguments. Measured on
   the 15 cells. This step needs no I3 input.
2. O1 for hole functions, plus O2's table.
3. O3, in whichever form COV-CALL picks.

Each step is one PR with the usual per-case diff, the distilled comparison and the adoptions
median.

## Open questions for COV-CALL

1. Does I3's instance key include the delivered type for every hole function, or only for one
   whose result mentions a hole (D18070's lambda)? The oracle's key should be no finer than the
   compiler's.
2. Which grading form, (a) or (b)?

## Resolved (COV-CALL, 2026-11-30)

- **Key:** (declaration, argument types). The delivered type is added only where the elaboration
  adds a binding for it (the `#r.<param>` delivered-row entries and the delivered-rep paths of
  `emit_elab.vl`), so the oracle is never finer than the compiler.
- **Grading:** (b) first, the capability-matrix templates `maker-row-per-call` (D18098a),
  `call-node-shared-allocation` (D18101) and `maker-lambda-at-delivered-fn-type` (D18070). Then
  (a), a `$VL_INSTANCES=1` dump at elaboration, once I3 is scheduled.

**The table.** `oracle.ts instances <file.vl>` prints one line per (instance, site), and the
compiler's dump uses the same columns, tab-separated:

```
<callee>@<decl line>   <key>   <site kind>@<line>:<col>   <built-at type>
```

- The key is the `;`-joined `name=type` bindings: each type parameter the call binds, then each
  un-annotated parameter at its argument's type.
- A site kind is `list`, `map`, `set`, `record` or `lambda`. A lambda's type is each function
  type it was delivered at.
- Two lines for one (callee, key, site) are an instance the key is too coarse for, as in
  D18098a. There, `mk`'s one key builds both `(f64)[]` and `(string)[]`.
