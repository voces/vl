# Hole inference (`hole-infer`)

[Architecture](../README.md) › `hole-infer`

**Status:** partial

**Invariant.** A hole's type, and a join's type over a parameter, are solved at each pin from one
constraint scheme over the body's demands and its call sites, a join as the concrete join of its
arms' types there; no reader decides either.

## How it works

An un-annotated parameter is a **hole**: a type variable of its function. Its type is a fact of the
function's **interface**, a scheme `∀ᾱ. B ⇒ τ̄ → ρ` whose bounds `B` are the demands the body makes
of its holes.

1. **Order.** Un-annotated functions are checked callee-first over the strongly connected
   components of the call graph. A later declaration that owns constraints is checked ahead of the
   statement that calls it, so its bounds exist before any call reads them. A call infers the
   declaration its scope resolves, never one found by name, so a nested function sharing an
   enclosing function's name is its own node in the call graph. Inside one component
   the members share monomorphic variables; the component generalises when it closes.
2. **Body check, once.** Each operation on a hole appends a **bound** to its owner's interface
   instead of judging the hole: a row read or write, a call through it (its result hole carries the call's
   argument arrow, so every binding, the template's included, reads one variable per argument
   shape; a callee that is itself a call's result moves with its own call's arrow; a literal
   argument takes its width at the callee's parameter, `HD_LITW` over `HD_PARAM`, on its node and in
   the arrow alike (`compiler/check_num_adopt.vl:numLitDstHole`), and a literal at a parameter its
   own argument binds keeps its own type, as the direct call builds it; a width the callee's binding
   decides is not part of a call's shape, so a reader that names the shape or binds the callee's
   own parameter from the call reads that literal at its own type
   (`compiler/check_hole_pins.vl:holeArgOwnTy`, `compiler/check_coal.vl:hdOwnArrow`)), a container demand, an operator (over a number literal operand or default, the result computes
   beside the literal's own width at the pin, `HD_LITW` rule `op`,
   `compiler/check_coal.vl:litOpHole`), a lower bound from a write, a narrowing, a deferred
   member resolution, a nested generic instantiation. A type parameter, written or a hole, handed to
   a bounded parameter of another generic carries that bound the same way: the nested call is
   re-checked at each instance (`compiler/check_call_bounds.vl:checkBoundsAtCall`), and only a parameter
   with a written bound of its own is judged against it at the declaration ([types.md
   §T9.7](../../spec/functions.md#t9-7)). Bounds keep body order, which is the order
   the solver replays them in. A derived hole (a field, element, return or operand read off another
   hole, the width a literal takes beside one, or its join with an arm of literals) records its derivation, so a later pin can
   re-base it on the hole it came from, and the template's column holds it where the type depends
   on the hole. A deferred join (a returned hole beside other returns) is a destination that stands
   for one hole, its join at each pin (`HD_ARMJ` of one fact, read at its non-null face where the
   join bears `null`, `compiler/check_tp_join.vl:tyDeliveryHole`, the one resolver of a delivery's
   hole): a list or record literal delivered there has its parts delivered at that hole, so each
   pin builds them at the join's own answer. A hole argument (a receiver included, a union of holes
   through its view) at a generic's structured parameter binds that parameter's variables to the
   hole's parts (`HD_ELEM`, `HD_FLD`, through `null` at the hole's non-null face, `HD_GNOT`; `compiler/check_relate_core.vl:bindGenWalk`),
   so an argument at such a variable is delivered at the hole's part, as each pin of the hole gives
   it. Every reader reaches a derived hole's root by one walk over the kinds it crosses
   (`compiler/check_hole_pins.vl:hdRootThrough`). A binding that moves a derivation's type side
   input (a default, a tested type, a written or joined fact, an operand) but leaves its base open
   re-mints the derivation at the moved input, one rule for every kind
   (`compiler/check_relate_core.vl:hdSideReMint`); a call's result re-mints at its argument arrow. A read off a narrowed hole derives from the narrowed hole, so at each pin it reads
   the members that pin's test leaves. A union of inference holes (`_ | _`, an `if` over two
   parameters) reads as one hole that each pin answers as the union substituted
   (`compiler/check_tp_join.vl:tyHoleUnionView`, an `HD_ARMJ` of one fact), so a field, element or
   loop read off it derives from every member, and a call of it calls the view. A parameter's hole or a declared type parameter, or a
   read off either, joined with `null` or a closed type is kept apart as their union, which each pin
   joins again
   (`compiler/check_tp_join.vl:tyParamBesideBare`, `joinTyParamNull`). So is a value computed
   off one, a call's, an operator's or a default's result (`x.f(1)`, `x.n + 1`, `x.n ?? 3`): one
   walk decides what is computed off a parameter (`paramHoleRootVia`, `HDW_PLACE_RESULT`), and the
   join's view of a union reads its members by the same walk (`tpGradualMember`), so an operator
   over a kept-apart union, a recursion partner's call included, is checked at each pin. Beside a
   closed type, a join an earlier arm kept apart or another read off a parameter's hole counts as
   closed: `x.s`, `true` and `x.m * 2` are three members at every pin. Two bare parameter holes
   are the hole-union view's, a lambda's two included (`compiler/check_tp_join.vl:tpOpenJoin`,
   `lambdaOwnHole`). In an arm join (`if`, `match`, a list literal's elements) a lambda's hole is
   an implicit type parameter of that lambda, apart from a closed type at the top and from a
   distinct hole at the top and under a list or record constructor
   (`compiler/check_type_shape.vl:tyParamsPart`); outside an arm join (a record's field join, a
   return set) a join of only a lambda's own holes is kept apart too (`tpOpenJoin`). In every join
   form a declared parameter or a parameter's hole under a constructor is apart from a concrete
   type and from a term derived beside it, through a null (`compiler/check_type_shape.vl:tyParamsPart`): `T[]`
   beside `string[]` is `T[] | string[]`, which each pin's substitution re-joins. A join of two or more values whose face holds a parameter of
   the body being checked is a join term (`HD_JOIN`), minted once at the value join's exit for an `if`, a
   `match`, a list literal's elements, a return set, a loop's `break` values and a `??`
   (`compiler/check_value_join.vl:valueJoinEnd`, `compiler/check_coal.vl:mkJoinHole`). Each pin
   answers it as the concrete join of its leaves' types there, by its form's own rule: a `??`'s as
   the concrete `??` joins its operands (`compiler/check_relate_core.vl:coalJoinAt`), a return set's
   as its returns fold (`retFoldTys`), every other
   form's (`compiler/check_relate_core.vl:armJoinAt`) the held record where every held leaf is that
   record and every literal fits it (`heldJoinOf`, [records.md §T4.5](../../spec/records.md#t4-5)),
   else the leaves joined as an
   `if` joins them; `HD_LITJ`'s arm join answers by the same function. Each held leaf is a delivery
   into the term the pin asks by the storage rule
   ([records.md §T4.2](../../spec/records.md#t4-2); `compiler/check_demands.vl:dstPinAsk`). A
   binding that leaves a held leaf open (a caller's own parameter) re-mints the term over the
   substituted leaves, rooted at that parameter, so the caller's pin answers it; the fit
   (`joinArmFits`) walks a record literal part by part, reading a non-literal part its template
   node types at a parameter at its type in the arm at the pin. In an `if`, a
   `match`, a `??`, a list literal's elements, a return set and a loop's `break` values, a number in
   a list or record literal arm takes its width where another arm's part at the same path, through
   a list element, a nullable or a record field, is one parameter
   (`compiler/check_value_join.vl:valueJoinArmTys`; the return set meets its logged witnesses, a
   returned `if` or `match` by each value leaf, once the body ends, `valueJoinRetFold`, deciding
   member types while the return's delivery at the result types the nodes): a literal list
   element `HD_LITW` rule `dst`, a typed list element rule `conv` (the part at the pin where it is
   that type or T2.6 converts it, else its own type), a record field the field's join. A list
   whose element type is a number, or a union of numbers, takes one `conv` term for its elements, rooted at the list, as
   the concrete join of two lists meets their element types; that term is the list's one term,
   which the list's delivery and a later join of the same value read as built
   (`compiler/check_hole_pins.vl:tyConvListRoot`). A rule whose answer at a pin that is no union
   is that pin or the term's own type (`compiler/check_num_adopt.vl:numLitRulePinOrOwn`: `conv`,
   `dst`) leaves a member at its base under an `is` test of the member's own type
   (`compiler/check_narrow_flow.vl:elseRemainderTy`, `tyLitWidthFace`; the own type is the pin's
   reading, `litWidthOwnTy`). Beside `T | null` a list part's term
   has the pre-type `own | null`, its nullable bit: `null` comes with the width where the pin takes
   it, else the part keeps its own type (`numLitWidthAtPin`, every rule). Beside two or more
   distinct parameters a literal keeps its own type. Beside one parameter, or a part of one, a
   list or record literal of numbers only meets that part's element (`HD_ELEM`) or fields
   (`HD_FLD`, each naming the literal): its width is derived there
   (`compiler/check_value_join.vl:paramPartCps`) and answered at each pin where the pin has that
   part, else at the literal's own type (`compiler/check_relate_core.vl:litDstPartAt`). A record
   literal's field is its part only where the whole literal fits the pin's record
   (`compiler/check_num_adopt.vl:numLitRecFitsAt`), as a fresh record adopts its destination
   ([records.md §T4.5](../../spec/records.md#t4-5)). A list
   whose numbers take two widths fits a pin only where every number does (see the gaps). A list
   holding anything else fits a pin only as a whole, so it keeps its own type. A leaf in a node that never runs at the
   pin joins nothing: liveness at a pin is the instance liveness rule
   (`compiler/inst_live.vl:liveDeadOf`) over its `is` tests' verdicts there, through the bindings a
   term re-minted at a caller's pin was minted under. In the body the term is the gradual union its
   face is for every gradual-union rule (`compiler/check_tp_join.vl:tyIsGradualTerm`), and the
   join is gradual: a member whose only variables are width terms is closed at its own face
   (`tpGradualView`), and a read over a parameter's list beside such a list is typed per arm and
   lowered by each instance (`luReadsPerArm`). A width term parts from another and from a
   closed type under a constructor (`tyParamsPart`), so a moved arm stays its own member until the
   pin. So `[t]` beside `[1]` is `T[] | W[]`, one `f64[]` at `T := f64` and `string[] | i32[]` at
   `T := string`. A pin re-joins the members it substitutes: a member holding a width term is a
   fresh literal, which the re-join may build at another member, and any other is stored as built
   (`compiler/check_relate_core.vl:substRejoinApart`): the literal's freshness is its member's
   term. An instance records such a join at the template's term
   (`compiler/inst_lit_width.vl:elabLitWidthBank`), and a read over a union of lists one of whose
   elements is such a term is typed and lowered per arm (`compiler/check_list_union.vl:luReadsPerArm`),
   at a record pin too: a record element enters the element union at the arm its producer
   injects it at (`compiler/ir_union.vl:injectRecArm`, read by `compiler/wasmEmit.vl:armElemRowOf`),
   an element stored as a union box is read as stored, and any value holding the union but an
   element read is a receiver each arm re-reads (`compiler/emit_classify.vl:armSiteReads`).
   Not yet: a fresh literal with no term (`[t]`, a list beside two parameters) is stored as built
   at the pin, where the concrete join may build it at another list; the concrete `if` and
   `match` meet `[1]` beside `i32[]` and `[2.5]` differently. A `??` default is delivered at the
   left side's value (`valueJoinArmTys` at a destination), its list's elements at their widths
   one by one, where the concrete `if` joins a list literal arm by T2.6 over its element type, so
   `xs ?? [1.5]` and its `if` spelling build different lists at `f32`; removed when the
   concrete `??` and `if` meet a list literal by one rule. An `is` else's remainder is fixed at
   the template, so at a pin where a member's answer is the tested type a later test reads a box
   as one list; removed when the remainder is re-read at each pin. At a union pin a list
   element's `dst` term answers the member its literal adopts, not the list's element slot the
   concrete delivery builds; removed when a list part's width at a pin is its slot.
   Not yet: at a brand and its base, a record field or a closure result the return set joins still
   reads as the first binding at the pin, which emit then refuses. Two reads through the two sides of one `is` test are the guard
   view's (`readsOneTest`).
   The field demand of a read off a record `is` remainder goes to the hole the remainder narrows,
   so the call's argument check sees it member by member. A record `is` on a bare hole narrows it
   to a derived then-face (`HD_GIS`), symmetric to the remainder, and its field reads to the
   tested record's fields. Each pin answers the face as the concrete test does
   (`compiler/check_narrow_flow.vl:isThenFaceTy`), and so does the reachability of a guarded return
   (`HD_GALT`) and of a then-arm a call's body walk skips (`pinPassesTest`). So `u`, `[u]` and
   `{ v: u }` read the pin's member that passes by its fields' values, as the annotated spelling
   does.
3. **Return inference.** An un-annotated return is inferred from the body's returns once the body is
   checked. A recursion group has no callee to check first, so its members settle by a fixpoint:
   each member settles, tentative answers a cycle break left are reset, and the group settles
   again until no fewer remain. A join term's evaluation at a binding (`compiler/check_relate_core.vl:joinTermAt`)
   is cut where it meets the same term again under its own leaves, keyed by the term's row: the
   inner ask answers that the leaf does not close, and no memo keeps an answer the cut was under.
4. **At each call.** The solver instantiates the scheme with fresh variables, unifies each
   parameter with its argument's type, and solves the bounds in body order (rows by width
   subtyping, arrows against the argument's function type or each member of its set at the call
   shape, operators by the operator table, narrowings by subtraction). A failed bound is reported
   against the call (where: see Open questions). The solved instantiation is a vector of `TyId`s,
   which is the instance key the [`inst`](../inst/README.md) mechanism builds from. Every pin a
   call owes its callee's rows (an open list's first write, a hole lambda argument's parameters)
   is an arm of its row's rule in this one walk (`compiler/check_demands.vl:elemPinArm`,
   `compiler/check_assignable.vl:lamPinArm`), so a pin is in force from its row on, and a row
   earlier in body order reads the element open and re-defers; no other pass over a callee's
   rows decides a type in body order. A pin, like every rule, runs under the call's strict
   context, so an owner-less row is not pinned in an instance re-check. The method spelling
   (`ufcsRevalidatePins`) applies the element pins but not the lambda pins. The walk's head
   (`compiler/check_assignable.vl:solveHeadAt`) runs before the notes and every rule step: it
   rebinds the call's binding by each literal argument a hole call takes, from the callee's
   hole-call `BND_ARG` rows grouped by hole. Its group step
   (`compiler/check_calls.vl:holeCallSteps`) then judges and pins each function value a hole is
   bound to at the instances the calls through that hole ask. It finds those calls from the
   callee's use rows (`compiler/check_relate_core.vl:holeUseCalls`): a body's own check records,
   on the declaration whose variable it is, a `BND_ARG` row for each call through a type
   variable (`ACF_HOLE_CALL`) and for each hand-on of one, as another call's argument
   (`ACF_HANDON`, followed into what that call runs) or inside a literal argument
   (`ACF_HANDON_LIT`, open) (`compiler/check_calls.vl:noteCallHoleUses`), and each name read of
   an un-annotated parameter (`ACF_HOLE_READ`), from which a literal hand-on's follow counts the
   receiver's other reads (`holeBindLitForward`). The group runs ahead of the rows because its
   pins feed the call's binding notes and `cstrPinBinding`, which builds the walk's own binding.
   The
   instance-allocation, elaboration and binding notes, the declared bounds
   (`checkBoundsAtCall`), record-delivery validation (`validateRcwPins`), the coalesce bank
   (`bankCoalHoles`) and the return chain run around the walk by design: they record the call
   or produce its result, and judge no row.
5. **Uncalled holes.** A hole function no call reaches has no instance. An argument made only of
   such functions is keyed at the `() => void` stub, so the caller's instance is still closed.
6. **Narrowed unwritten collections.** An unwritten collection a vacuous test narrows has one type,
   shared by every write and value use through the narrowed row. A test an unwritten collection passes vacuously ([records.md
   §T6.1](../../spec/records.md#t6-1)) narrows it to the tested row. A write through that row, or a
   read of it that flows on as a value, is a demand on the collection, which pins it to the tested
   row (`compiler/check_relate_core.vl:narPinUseAt`, `narPinDemandAt`); one already pinned apart is
   refused. A read that only looks into a collection itself unwritten (a member's object, an index's
   list, a `for`'s iterable, a test's operand) is no demand, since the collection is empty forever.
   A hole's narrowing reads at a row of its own, mapped to the hole it narrows (`noteHoleNarrow`,
   through a test's remainder to its base), so a demand through that row is a `BND_NARROW` bound of
   the body's scheme (`compiler/check_cstr_rows.vl:noteNarrowCstr`). Each call solves a callee's
   narrowing bounds together at its `SS_NARROW` step (`compiler/check_assignable.vl:narrowRule`):
   the value bound to each hole, a field or element hole included, meets every demand it passes
   only through an unwritten collection at once, so two that disagree are refused and one pins it
   (`narrowDemandsJudge`). A bound the call's bindings leave a hole is the caller's own, which its
   calls make. Across tests and calls the answer does not depend on order: a later test apart from
   the collection only through a demand's pin (`rowPinnedByDemandOnly`) reads its arm at the tested
   type (`IST_CLASH`, `compiler/check_narrow_flow.vl:isThenCase`) and keeps that arm's first demand;
   the program's end refuses it unless a write, or a value use that hands the collection on, outside any arm fixed the row
   (`compiler/check_hole_links.vl:narClashRefusals`). Either way the test is false at run time.

7. **Null bindings.** An un-annotated binding initialised by a `null`-typed value is an
   A-infer-null hole, a nullable whose inner a later write fills. Its type is decided at one point:
   a binding no write can reach, a `const` whose initializer is no narrowed read
   (`compiler/check_fit_rules.vl:constBindsNull`), is `null` where it is declared and closed there
   (`compiler/check_null_holes.vl:noteNullConst`), at the module hoist and in the body alike; any
   other closes at scope end, at its fill or at `null`. A `const` cannot be assigned. The rule covers
   the `const` temporaries a lowering mints (a `?.` or `??` operand's) as it covers a written one.

A hole function parameter's **type** (its arrow bounds and the solved instantiation) is this
mechanism's; its **storage** (tag, closure, bundle) is not, and belongs to
[`fnrep`](../fnrep/README.md).

## Interface

- **Producers** (write the fact):
  - `compiler/check_iface.vl:bndPush`: records one deferred demand on its owner's interface.
  - `compiler/check_coal.vl:mkDerivedHole`: a derived hole and its derivation, answered at a pin
    by `compiler/check_relate_core.vl:substHoleTyReal`.
  - `compiler/check_hole_rows.vl:holeDemandTy`: a hole's demanded shape from its body's uses.
  - `compiler/check_calls.vl:unboundCallPinsOf`: the type parameters a call leaves open, its
    arguments fixed, each `never` (or a row slot's record) in the call's result (functions.md T9.6)
    and in a binding call's instance key, computed once per named call.
  - `compiler/check_inferred_return.vl:finishInferredReturn`: an un-annotated function's return.
  - `compiler/elab_stub.vl:elabStubArgsPrime`: the stub key of an argument of uncalled hole
    functions. A written value the fnrep decision stores as a tagged id (its leaf,
    `compiler/check_elab_cap.vl:fnTagLeafSetOf`) needs no instance and takes no stub key, so the
    keys are read after `ftDecideByRule`.
  - `compiler/arrow_sites.vl:arrowSiteEntries`: an instance key's arrow-bound entries. For each
    hole of a parameter the binding answers a function type, the parameter itself or any
    derivation off it but a call's result (`compiler/check_arrow_shapes.vl:arrowHeldSites`;
    holes of one name are one holder), it binds each call's result through that hole to the
    function's result at the call's argument types, every member agreeing. It never binds a
    function-typed result and never decides storage.
  - `compiler/check_write_scan.vl:fnInferKey`: the key a declaration is inferred under, read by
    the infer stack's readers: its name for the registered top-level declaration, its name at its
    original node for any other named one, its node for a lambda.
  - `compiler/check_value_join.vl:valueJoinEnd`: a join over a parameter, the join term
    (`HD_JOIN`) its forms' exit mints, answered at each pin by `armJoinAt`.
  - `compiler/check_cstr_rows.vl:noteDstRow`: a hole parameter delivered to a closed destination
    in its function's own body check, a fresh literal's parts included
    (`compiler/check_leaf_steps.vl:noteDstParts`), a `BND_DST` row owned by that function, one per
    site.
  - `compiler/check_poly_growth.vl:pgrRefusals`: the refusal of a reached recursion whose calls
    bind a hole or type parameter to a type built from itself ([functions.md
    §T9.8](../../spec/functions.md#t9-8)), decided once over the call edges of declarations and
    lambda bindings alike.
- **Readers** (consume it):
  - `compiler/check_assignable.vl:ifaceSolveAt`: the call-site solver, which walks the callee's
    bounds in body order.
  - `compiler/check_relate_core.vl:dstPreBind`: at each call, ahead of its argument, binds a hole
    parameter at the first destination row that binds (`dstBindTy`; a union of several reps, a
    function type met at two or called otherwise, and a write into a nullable place only check;
    a destination the argument's own type meets is a bound, and the hole binds at the argument as
    an unbounded `<T>` does: a name declared with a type, or any argument at a number type but a
    literal that type must give its width, `dstArgOwnHolds`),
    so the argument is delivered there as at an annotated parameter, a lambda's too; the call's
    shape reads the argument at that type (`compiler/check_hole_pins.vl:holeArgOwnTy`), and so
    does a function-holding place's call slot (`compiler/emit_elab.vl:eplArgTy`).
  - `compiler/check_relate_core.vl:dstRowsHold`: a function value instanced at a closed function
    type holds each destination row at its binding.
  - `compiler/check_pins.vl:expInferParam`: an exported function no call instances, by the
    parameter's hole.
  - `compiler/check_calls.vl:callFtyPinCstrs`: validates a call's pins against the callee's
    bounds and answers the substituted return.
  - `compiler/check_demands.vl:validateRcwPins`: asks each record delivery row at a call's
    bindings, a held leaf's delivery into a join term by `dstPinAsk`.
  - The [`inst`](../inst/README.md) mechanism, which keys instances by the solved instantiation.
  - `compiler/check_arrow_shapes.vl:arrowResultSites` and `arrowSiteOf`: the arrow solve's sites,
    each a hole call's result at the argument arrow its row carries.
  - `compiler/check_hole_pins.vl:holeArgOwnTy`: an argument's type as its call's shape reads
    it, a literal whose width the call's own callee decides at its own type; every reader that
    names a call's shape, or binds its callee's own parameter from the call, reads through it.
  - `compiler/check_fn_decl.vl:lateLetTy`: a lambda binding read before its statement runs (its
    own body, a sibling's) reads the lambda's signature, its holes included, as a letrec.
  - The pending null-hole rows: a `?.` read (`opPend*`) or a `??` left operand (`chPend*`) typed
    against a null hole is re-derived at the hole's fill, and one nothing filled is judged always
    `null` at the program's end (`compiler/check_relate_core.vl:judgeOptHoleHints`), for the
    findings [`narrow`](../proposals/narrow.md) names.
  - `compiler/check_relate_core.vl:genericFnAssignable`: a generic function value at a concrete
    function slot holds each bound its binding closes (`argCstrsHold`, `binCstrsHold`), deferring
    every bound that still carries a hole.

## Entry points

- `compiler/check_infer_groups.vl:inferCycleMembers`: the recursion groups among un-annotated
  functions.
- `compiler/check_fn_decl.vl:inferGroupFixpoint`: settles a recursion group's inferred returns.
- `compiler/check_fn_decl.vl:checkFuncDeclNode`: checks a declaration's body once, recording its
  bounds.
- `compiler/check_iface.vl:bndPush`: the one writer of a bound.
- `compiler/check_assignable.vl:ifaceSolveAt`: solves a callee's bounds at a call.
- `compiler/elab_stub.vl:elabStubArgsPrime`: keys uncalled hole-function arguments at the stub.

## How it is checked

`scripts/arch-ratchets.vl` counts the `hole*` judge functions and the reads of the quiet-mode flag;
each may only fall against the change's measured base (`scripts/arch-ratchets-check.vl`).

## Prevents by construction

A call through a function held anywhere in an argument (a list element, an iterated element, a
field, at any depth) keyed at another result than the same call gets through the function passed
directly; a literal binding pinned beside one call reading a join of the holder's other calls. A
hole parameter whose type depends on which reader asked, in what order, or under which quiet
re-check. A check that does not end on a recursion whose bindings grow, or on a bound whose relation re-enters
the solve that consults it. A call that infers, or
bounds as self-recursion, a declaration other than the one its scope resolves, such as a nested
function sharing its encloser's name. An index read or store
through a hole whose pin is indexed answering no type, or another type than the concrete index
site at that receiver. A call through a hole read at two argument shapes, as a lambda forwarding its
parameter to it is, typed at one result variable. A literal delivered at a destination derived from
a parameter hole (a hole call's parameter, a `.push` argument on a hole receiver, an argument at a generic's
variable a hole argument's part binds) built at
another width than the direct spelling builds it at each pin, or two calls whose
shapes differ only by a width the callee's binding decides keyed apart. A body hole and a later
number at one type parameter bound by which argument came last, rather than by T9.6 at each pin. A
free call's structured parameter at a body hole bound by a later argument rather than at the
hole's parts. An operator's or `??`'s
result over a number literal operand computed at a pin at another width than the literal takes
beside the pinned operand, as the direct spelling computes it. A float intrinsic's result over a
hole operand, beside a hole, a literal or a concrete operand, computed at a pin at another width
than the direct spelling computes it at those operands. A join of arms over a parameter,
in any join form, typed at an instance otherwise than the concrete join of its arms' types at that
pin.

An un-annotated binding no write can reach typed otherwise than its annotated `null` twin, by the
spelling of its `null`.

## Status and gaps

Partial: the scheme, the callee-first order and the one solver walk exist, but other deciders
still answer part of a hole's type.
- A join term met again while its own leaves are substituted (a join of a generic function and a
  slot read of one, related by generic-function assignability inside a generic) is cut and stays
  open, so a call through it is refused at emit where the run needs the tagged id's conversion to
  the join's closure rep. Removed by FNREP's boundary conversions.
- A destination still pins a hole ahead of an argument whose own type the call cannot read before
  checking it (a call, a field read, an un-annotated binding a later use types) at a non-number
  destination, so such an argument is delivered at the destination where `<T>` binds at the
  argument. Removed by binding at the checked argument and checking the destination after it.
- A demand's pin is final: a write outside any arm after it, of another type, is checked against
  the pin and refused, where T6.1 ranks the write first; a user function called as `x.f()` is
  taken as a look-in, so it is no demand; and any value use after the arms that is not a look-in
  counts as fixing the row, an untyped alias (`const ys = xs`) included, so that clashing pair is
  accepted with a dead arm where T6.1 refuses it. Removed by a pin an outside write replaces while
  forward inference still reads it, and by telling a delivery that fixes the type from one that does
  not.
- A lambda argument's hole parameter is typed when the call checks that argument, so the
  argument order co-decides it: `compiler/check_generic_args.vl:argOpenMeetsTyVar` moves an
  argument holding an open function literal at a type-variable place of its parameter after the
  values that bind the variable. Removed when a hole lambda's parameter reads the call's solved
  substitution, the step that also has `holeLambdaSeedTy` read the walk's rows.
- Legacy: per-position `hole*` judges in the relate and fit rules accept, refuse or pin a delivery
  that meets a hole, beside the scheme; removed by L2 S5. `compiler/check_demands.vl:holeDemandOk`
  still judges a hole's demanded shape at a UFCS receiver and at an operator's operands, and at
  every hole argument `holeMapDemandPinned` pins a map demand's key and value through
  `assignableExpr`, a co-producer beside the solver.
- Readers that key in-progress inference by a bare name, correct only for a top-level
  declaration: `compiler/check_member_call.vl:ufcsCallee` and `ufcsOverloadRefuses`,
  `compiler/check_calls.vl:checkHandedFns`, `compiler/check_relate_core.vl:setMemberInfer` and
  `opSelfFnKeyFor`, the operator key in `compiler/check_operators.vl`, `compiler/typecheck.vl`'s
  value read, and the tentative set (`compiler/check_inferred_return.vl`). Each goes when it reads
  `fnInferKey`; a UFCS call to a nested `self` function shadowing a top-level name is refused at
  emit meanwhile.
- `HD_BINOP`'s arm re-mints its own operand in place, beside the shared rule (L2 S5).
- `min`/`max`/`abs` over a hole are judged at the pin by `compiler/check_leaf_steps.vl:minMaxPinOk`,
  a rule of their own beside the direct spelling's assignability; removed when they share the
  float-only intrinsics' judge (`floatIntrPinOk` over `floatIntrWidth`/`intIntrWidth`).
- The arrow solve (`compiler/check_arrow_shapes.vl:arrowSiteOf`) reads a call's argument arrow at
  the template's shape, so a closure returned two calls deep has its parameter demands read at one
  shape for every binding; removed when the arrow solve reads the row moved under the binding
  (L2 S5).
- Co-producers of a hole call's arguments or result beside its row's arrow:
  `compiler/check_relate_core.vl:holeCallNodeTy` and `holeLamBind` (a lambda argument, read off
  its node), `holeCallArgTy`'s node fallback (a map member call's result row,
  `compiler/check_member_call.vl:checkMemberCallNode`, is minted with no arrow, so its arguments are read
  off the nodes and two argument shapes share one variable) and
  `compiler/emit_elab.vl:elabRetHoleRecGate` (the re-check record ahead of substitution, for the
  result and a literal's width beside an arrowless member call's result); the
  member-call fallback goes when that row is minted with its arrow, the rest by INST I3. A lambda
  delivered at a hole (`check_calls.vl:lambdaHoleDstLink`) also mints `HD_RET`, with no call and no
  arrow, outside step 2's claim. The literal solve's annotation re-mints its pin hole by the
  recorded name (`compiler/check_statements.vl:lbiHolePinTy`, `compiler/check_coal.vl:hdMintAs`),
  which keeps a call's site but not its arrow; removed with the literal variable of L2 §3.3.
- A literal's width is a derived hole only where the shared adoption writer
  (`compiler/check_num_adopt.vl:numLitAdoptDst`, `numLitAdoptPeer`, and `litTreeHoleNote` beside
  an operand, which types every node of a literal tree as the tree's width at the pin, rule `tree`,
  decided by `litTreePeerWidth` as the concrete operator decides it) meets a hole that derives, through
  a member call's result minted with no argument arrow too
  (`compiler/check_member_call.vl:checkMemberCallNode`; the receiver's pin answers it), from
  a parameter of the body being checked (a nested declaration's own included, though its encloser
  owns its constraints, `compiler/check_tp_join.vl:gradualParamOfOpenBody`), or of the lambda whose
  body holds the literal, that body known while it is checked
  (`compiler/check_program.vl:litHoleKeyed`): an operator
  operand, a match pattern and a delivery that reaches the writer, which a deferred delivery at a
  hole destination hands it too (a hole callee's argument, and a literal a forwarder hands on through
  another call's hole parameter, both by `compiler/check_assignable.vl:litDeliverAtHole`, the second
  where `argJudgeRow` moves the demand out; a `.push`
  argument at a hole receiver's element hole, `compiler/check_member_call.vl:bmArgOk`, for the
  forms `bmFormDelivers` names; each number literal tail of a join so delivered; each part of a list
  or record literal so delivered, at the destination's element (`HD_ELEM`) or field (`HD_FLD`)
  hole, `compiler/check_num_adopt.vl:numLitPartsAtHole`, which a pin answers from the
  destination's pin by the delivery's own rule, its one list or record arm,
  `compiler/check_relate_core.vl:litDstPartAt`); beside a nullable hole the
  literal meets the hole's value, as the concrete rules strip `null`. An operator's or `??`'s own
  copy of the literal's width (`compiler/check_coal.vl:litOpHole`) is minted at every hole base:
  it is never a node's type, so it binds nothing a key leaves open; the gate scopes only the
  stamp. These still record the
  default: a list element, a join whose tails are list or record literals at a hole destination
  (refused at check), a map
  `.set` or `.add` argument on a hole receiver (its key and value are no derived hole; pinned by
  `holeMapDemandPinned`), an argument at a generic's variable bound through an overloaded `self`
  (`ovHoleCallTy`), a hole nested in a concrete argument (`[x].f(…)` at `self: T[][]`), a map
  `self` or a `self` whose element is a union of arms, which `bindGenWalk`'s hole arm does not
  walk, a hole argument after a closed argument already bound its variable (`both(0.1, xs)`,
  `pick(0.1, y)`), a
  list literal at the first argument after a hole receiver's `self`, read at the receiver's
  element (a nullable `self` builds an invalid module), a free call's hole argument that
  `argHoleKeyed` does not key (another declaration's hole, a union of holes), which takes no
  hole arm and is rebound by a later argument, a literal aggregate's part that is a generic
  call (`two(xs, [id(0.1)])`), which each pin asks at the call's own type where the annotated
  call binds the call from its destination, a lambda's parameter hole beside a later number, which the later argument binds (a lambda no
  instance keys has no pin to answer the binding; removed by INST I3 with the lambda's key), a
  later argument of a type other than a number beside a body
  hole, which still rebinds the variable to its own type (the open-binding rule), a value join
  of number literals as the later argument, bound at its joined type where the annotated call
  types it at the pin (`pick(y, if c { 0.1 } else { 2 })`), a float literal argument after a
  value argument the pin does not widen to at the same variable (`pick3(y, w, 0.5)`, `w: i32`),
  whose width over that binding is not delivered, so emit refuses, a
  method argument (a hole callee's built-in method of a pinned receiver keeps its literal's own type
  through the receiver arm of `compiler/check_relate_core.vl:paramCalleePinned`; removed when a
  built-in method's parameter resolves through `memberCallRetAt`), an intrinsic's argument
  (`max(x, 1)`), a list or record literal holding a nested one, or a join ending in one, at a deferred join (its nested parts keep the template's own element join, which the open stamp at the join's hole would split from the parts' widths, `compiler/check_fit_rules.vl:ctxTyStamp`), a value `if` arm bound to an un-annotated local before it is returned, a radix tree past `i32` delivered to a
  destination, a literal tree whose shift count is typed a hole, a literal tree in a lambda's own
  body (removed by INST I3 with the lambda's key), a literal in
  a nested lambda beside an enclosing lambda's parameter, a literal beside the parameter of a lambda
  no instance keys (one stored uncalled, or a callback a method types), which gets its default back
  once the elaboration settles (`compiler/hole_lit_defaults.vl:elabUnkeyedLitDefaults`; removed by
  INST I3, when every lowered lambda has a key, a callback a method types included), and a literal
  beside a call's result minted with an argument arrow
  or anything derived from it, whose width the arrow facts decide (L2's arrow bound); a literal
  pushed onto such a result's element, or in a callee a caller's frame key instances, takes
  `HD_LITW` over a hole that key leaves unbound, an open derived hole and not a default (INST I3). A literal
  binding (`let t = 0`) is the literal variable of
  [the L2 design](../../internals/l2-inferred-interfaces-design.md) §3.3, not a derived hole.
- A valued `if` or `match` whose one non-literal value arm is typed an inference hole of the body
  and whose every other value is a numeric literal is one derivation of that hole, a hole reached
  through an arrowless member call's result included (`HD_LITJ`,
  `compiler/check_num_adopt.vl:numLitJoinHole`), answered at each pin by T3.6: the pin where every
  literal holds its value there, else the pin joined with the literals' own type. Each literal
  takes its width at that join (`HD_LITW`, `dst`); the join reads its hole arm's value as a place
  read does, so a closed arm beside it is kept apart; in a return tail it stands for the arm
  values seeded below it as one seed. A declared type parameter beside literals is their written
  union of the parameter and each literal's width at it (`HD_LITW`, `dst`,
  `compiler/check_num_adopt.vl:numLitParamJoin`), which re-joins at each pin as T3.6 joins the
  literal there; a list literal of one parameter, declared or the body's own parameter hole,
  and bare numeric literals is written so. On a call, a type parameter bound to a hole argument
  off a named body's own parameter (`compiler/check_program.vl:argHoleKeyed`) meeting a later
  argument's number, at any depth of the parameter, binds to the same derivation with a rule (`ARGJ_VAL`, or `ARGJ_LIT` for a bare
  number literal; `compiler/check_num_adopt.vl:numArgJoinHole`), answered at each pin by T9.6 as
  the checker's own widen arm decides it (`compiler/check_relate_core.vl:t96Widens`): the later
  type where the pin widens to it, else the pin. The later argument is asked at that answer as a
  `BND_ARG` row, a literal at its width there (`compiler/check_calls.vl:callArgJoinCstrs`), which
  refuses it at a pin neither holds. A free call binds a structured parameter at a keyed hole
  argument's parts as a member call does (`bindGenWalk`'s hole arm). A literal aggregate keeps
  that binding and is delivered at it, as the annotated call binds it, and each pin asks the
  delivery itself of its node, a composite argument's row (`ACF_COMP`), so each part takes the
  destination the delivery gives it there. A hole argument meeting a part binding is asked at it
  (`tyParamsOnly` reads a place derivation as its base). Not yet
  one: a join whose non-literal values are two holes, such a join beside a second hole arm, beside
  a recursive call's result; a declared parameter's value `if`, `match`, `??` and multi-`return`
  joins with a literal, a list of two parameters and a literal, and a list element that is itself
  a join of literals, which keep the literal's default member; removed by L2 S5's one join rule.
- Legacy: an instance's re-check solves what the template left open again at its own bindings;
  removed by INST I3.
- In a lambda's body no key binds a literal's width beside its encloser's parameter, so such a
  literal is delivered at the parameter's part (`compiler/check_value_join.vl:freshLitAt`), the
  template's collapse; removed when a lambda's instance keys its body.
- A literal aggregate inside an arm, beside a parameter above it, is delivered at that parameter
  (the template's collapse), so at a pin where the concrete join keeps them apart only the
  instance's re-check refuses it, and at a module-scope binding emit does; removed when a
  literal's width is derived at a part of a parameter.
- A list literal of numbers of two widths, returned beside a bare parameter at a pin only some
  of them fit (`[1, 2.5]` at `T := i32[]`), re-joins as one list where the concrete join keeps it
  apart, an emit refusal; removed when the return set's re-join builds a width-term list at its
  own type wherever a member's element does not hold every number.
- A literal beside a written union of parameters (`[a, b, 2.5]`) keeps its own type, and the pin
  folds it into the union's members, kept apart, by the written union its join row names
  (`compiler/check_types.vl:TyUnion.uRejoin`, read by `substRejoinApart`); removed when a
  literal's width is derived over two or more parameters.
- A `??` whose default is itself a join of fresh record literals over a parameter (`r ?? (if b {
  { f: t } } else { { f: 3 } })`) is answered over the whole operand, and the instance builds the
  inner join's arms otherwise, an emit refusal at a widening pin; removed when an operand's own
  join is built at the term's answer.
- A per-arm read over a union of lists whose receiver is not a place (`[f(x)][0][0]`) has no
  lowering at the instance, and a printed one builds invalid wasm at the second of two instances;
  a union of maps whose value holds a record declines its per-arm read at the pin
  (`luPinDeclines`), removed when a map arm's value enters the value union by the element-union
  arm rule.
- A derived hole's answer at a pin (`compiler/check_relate_core.vl:substHoleTyReal`) restates the
  checker's rule per derivation kind. `HD_GNOT`, `HD_GIS` and `HD_HWR` read the checker's
  predicates (`elseFaceEmpty`, `isThenFaceTy`, `tyIsMapCellRecv`) and a coverage fact recorded at
  the mint; `HD_COAL` and `HD_COALD` share one restatement
  (`compiler/check_relate_core.vl:coalJoinAtPin`) of the concrete `??` tail, which omits its
  container-read delivery and list-storage steps; `HD_DISC` and `HD_TVW` still restate theirs, and
  `HD_OFLD` restates T5.2: its read at a pin that
  is only `null` is `null` (`compiler/check_relate_core.vl:optFieldAtPin`), as is a call off it,
  and its call result otherwise (`compiler/check_relate_core.vl:optCallPinRet`) is the pinned
  function's return, nullable where the receiver's pin admits `null`,
  beside the checker's own test of the receiver and the landing slot. `HD_ELEM` and `HD_ELEMV`
  read one answer (`compiler/check_relate_core.vl:pinIndexTy`), the concrete index rule at every
  index-shaped pin, a declared `"[]"` / `"[]="` through the checker's own resolver and slot
  (`opSelfFnKeyFor`, `opIdxSlotTy`); their rows are shared per base, so the mint's site scopes
  the operator's module and binds a key-generic operator's key as the newest mint's. `gnotDeadAtPin` drops an arm's diagnostics by the
  template's wider rule (every variant passes the test), while the arm's type reads the
  instance's (`elseFaceEmpty`), since an empty list passes every list test. Removed by INST I3,
  where the instance reads the template's answer.
- A lambda's call is re-checked at its bindings rather than solved from its scheme, so a call
  binding the lambda's own hole to a type built from itself stops at the call
  (`compiler/check_calls.vl:checkCallOnFuncTyGo`); a lambda takes its encloser's owner, so one
  is refused when its encloser is reached, called or not, where an unreached named function is
  not, since a lambda's holes take its encloser's owner (`tyVarOwner`); removed by INST I3,
  where a lambda's call reads its scheme's solve, and the template fact it reads, which this
  mechanism does not yet record: a lambda parameter linked to the hole callee's parameter it fills.
- A read off a parameter is kept apart from a closed type only in the innermost body declaring
  it; a read inside a lambda joined with a closed type other than an arm of literals still folds into the read; the template's join
  skips the checker's literal-union step (`litJoinOf`); removed when that step is folded into
  `armJoinAt`.
- A join term's answer applies the join's own steps but not each form's post-steps
  (`listJoinApart`, `floatLitJoinOf`, `litJoinOf`), which the template applied to its face; removed
  when they are folded into `armJoinAt`.
- A written union with no fresh arm is re-joined at the pin by `substRejoinApart` /
  `joinKeepingStorage`, a second answer to "a value adapts to an existing sibling"; removed when it
  calls `armJoinAt` on its members.
- The delivery seam's contextual typing (`assignableExpr`, through `joinArmDeliver` and
  `adoptJoinArmAt`) restates the fit `joinArmFits` answers, the one fit both the concrete join and
  the pin read; removed with value-join's contextual rule. A divergence there is a loud refusal.
- A hole lambda's join (no key binds a lambda's own hole) mints no term and is an emit refusal;
  removed when a lambda's call reads its scheme's solve (INST I3).
- `HD_LITJ` still mints its own term for a hole arm beside number literals, answered by
  `armJoinAt`; removed when `valueJoinEnd` mints for number-literal leaves too.
- The term is minted for a fresh record literal at a join's top only: `[{ f: t }]` beside a held
  `{f: i64}[]` keeps the template join, refused at check where the concrete join adopts; removed
  when the gate looks through list and record literal nesting.
- Only a union whose every member is an inference hole reads as one view
  (`compiler/check_tp_join.vl:tyIsHoleUnion`). A union holding a hole beside a concrete member reads
  as its concrete part in the template, and one beside a declared type parameter as its first
  member, while the instance's re-check reads the whole union. A demand a read off the view makes
  is judged only at the pin, and its diagnostic names the union's first parameter. Removed by L2
  S5.
- `compiler/emit_mono.vl` refuses at emit an instance that grows on every call, for a cycle the
  call edges do not record; removed when every call edge, through any function-holding place,
  is recorded.
- The invariant is not checked mechanically.
- A lambda argument's type is also read from callee `BND_ARG` rows outside the walk, by folds
  that refuse when two rows disagree (`compiler/check_assignable.vl:holeLambdaSeedTy`,
  `holeLambdaDefers`, `holeFnArgRetTy`, `compiler/check_calls.vl:holeHandOnAdopt`); they filter
  by declaration rather than by the walk's ownership. Removed when they read the walk's rows.
- The substitution context the solver runs under is ambient module state, so a rule's answer can
  depend on its caller's mode.
- A never-filled hole is a nullable of the sentinel `-1` rather than a type index
  (`compiler/check_null_holes.vl:noteNullHole`, `compiler/check_null_holes.vl:flushNullHoles`,
  `compiler/check_leaf_steps.vl:dstTyOpen`, `compiler/check_leaf_steps.vl:noteLitElemCstrs`), so
  a non-null of it cannot return the hole (`compiler/tyquery.vl:nonNullTy` returns the nullable
  itself); a hole should carry a type index (a `TyHole`). So `HD_OFLD`'s pin rule answers `null`
  at a pin that is `null` alone but leaves the closed never-filled nullable open, which the
  checker reads as `null`.
- Un-annotated locals, fields, module bindings and open `[]` or `Map()` elements are not in the
  scheme: the first destination wins and the answer can depend on declaration order.
- A written generic taken as a function value, whose body hands its type parameter to another
  generic, has that nested call checked at the unbound default `i32` rather than at the value's
  delivered type.
- Function-holding places (slots, fields, re-pointed bindings, captured cells) are judged
  position by position, with no check-time class joining them by moves.
- A `const` copy of a narrowed read keeps an A-infer-null hole rather than `null`: the emitter
  cannot yet read a narrowed nullable reference at the `null` unit (`print` of the copy is
  refused). The step that removes it is that emit read; then `constBindsNull` drops its
  narrowed-read exclusion.

## Open questions

- Where a failed bound is reported: at the call against the printed signature, or at the body
  operation with the call named (today: the body, with an "(in the call of `f`, at …)" note). No
  spec rule says which.

## Detail

Planned level-2 topics (pages arrive when the matching docs/internals pages move here):
- demand-rows: from `docs/internals/l2-inferred-interfaces-design.md`
- return-inference (the SCC fixpoint): from `docs/internals/return-context-inference-design.md`, `docs/internals/l2-inferred-interfaces-design.md`
- uncalled-stubs: from `docs/internals/l2-inferred-interfaces-design.md`, `docs/internals/write-inference-through-narrowed-params.md`
