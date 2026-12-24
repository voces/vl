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
   else the leaves joined as an `if` joins them; `HD_LITJ`'s arm join answers by the same function. Each held leaf is a delivery
   into the term the pin asks by the storage rule
   ([records.md §T4.2](../../spec/records.md#t4-2); `compiler/check_demands.vl:dstPinAsk`). A
   binding that leaves a held leaf open (a caller's own parameter) re-mints the term over the
   substituted leaves, rooted at that parameter, so the caller's pin answers it, one term for the same
   types and open parameter (`joinTermLike`); the fit (`joinArmFits`) walks a record literal part by part, reading a non-literal part its template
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
   (`compiler/inst_live.vl:liveDeadOf`) over its `is` tests' verdicts there, each operand's
   template type at its test (`isObjTyAt`) under each re-mint's binding. In the body the term is the gradual union its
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
   injects it at (`compiler/ir_union.vl:injectRecArm`, read by `compiler/ir_build.vl:walkElemInto`),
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
4. **At each call.** The solver instantiates the scheme with fresh variables, unifies each parameter
   with its argument's type, and solves the bounds in body order (rows by width subtyping, arrows
   against the argument's function type or each member of its set at the call shape, operators by
   the operator table, narrowings by subtraction). A failed bound is reported against the call
   (where: see Open questions). The solved instantiation is a vector of `TyId`s, which is the
   instance key the [`inst`](../inst/README.md) mechanism builds from. Every pin a call owes its
   callee's rows (an open list's first write, a hole lambda argument's parameters) is an arm of its
   row's rule in this one walk (`compiler/check_demands.vl:elemPinArm`,
   `compiler/check_assignable.vl:lamPinArm`), so a pin is in force from its row on, and a row
   earlier in body order reads the element open and re-defers; no other pass over a callee's rows
   decides a type in body order. A pin, like every rule, runs under the call's strict context, so an
   owner-less row is not pinned in an instance re-check. The method spelling (`ufcsRevalidatePins`)
   applies the element pins but not the lambda pins. The walk's head
   (`compiler/check_assignable.vl:solveHeadAt`) runs before the notes and every rule step: it
   rebinds the call's binding by each literal argument a hole call takes, from the callee's
   hole-call `BND_ARG` rows grouped by hole. Its group step
   (`compiler/check_calls.vl:holeCallSteps`) then judges and pins each function value a hole is
   bound to at the instances the calls through that hole ask. It finds those calls from the callee's
   use rows (`compiler/check_relate_core.vl:holeUseCalls`): a body's own check records, on the
   declaration whose variable it is, a `BND_ARG` row for each call through a type variable
   (`ACF_HOLE_CALL`) and for each hand-on of one, as another call's argument (`ACF_HANDON`, followed
   into what that call runs) or inside a literal argument (`ACF_HANDON_LIT`, open)
   (`compiler/check_calls.vl:noteCallHoleUses`), and each name read of an un-annotated parameter
   (`ACF_HOLE_READ`), from which a literal hand-on's follow counts the receiver's other reads
   (`holeBindLitForward`). The group runs ahead of the rows because its pins feed the call's binding
   notes and `cstrPinBinding`, which builds the walk's own binding. The instance-allocation,
   elaboration and binding notes, the declared bounds (`checkBoundsAtCall`), record-delivery
   validation (`validateRcwPins`), the coalesce bank (`bankCoalHoles`) and the return chain run
   around the walk by design: they record the call or produce its result, and judge no row.
5. **Uncalled holes.** A hole function no call reaches has no instance. An argument made only of
   such functions is keyed at the `() => void` stub, so the caller's instance is still closed.
6. **Containers a call fills.** `compiler/check_narrow_flow.vl:calleeWritePinRead` settles an open list
   at a hole callee's first write, a map where all agree, at a `for` that uses its element.
7. **Joined empty lists.** An open list joined with a typed one is a join row
   (`compiler/check_open_join.vl:openListJoin`), settled at the program's end. The code that joins
   the arms a body writes says so (`compiler/check_relate_core.vl:joinWrittenSet`), and that row fixes
   its members, whose literals carry no open mark. Not yet: other rows fix none.
8. **Narrowed unwritten collections.** An unwritten collection a vacuous test narrows has one type,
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
9. **Null bindings.** An un-annotated binding initialised by a `null`-typed value is an
   A-infer-null hole, a nullable whose inner a later write fills. Its type is decided at one point:
   a binding no write can reach, a `const` whose initializer is no narrowed read
   (`compiler/check_fit_rules.vl:constBindsNull`), is `null` where it is declared and closed there
   (`compiler/check_null_holes.vl:noteNullConst`), at the module hoist and in the body alike; any
   other closes at scope end, at its fill or at `null`. A `const` cannot be assigned. The rule covers
   the `const` temporaries a lowering mints (a `?.` or `??` operand's) as it covers a written one.
10. **A solve ends.** One derivation read twice is one variable: a derived hole is minted once per
   name and base (`compiler/check_coal.vl:hdMintNamed`), and one substitution answers each hole
   once (`compiler/check_relate_core.vl:substHoleTy`). A binding that puts a call inside its own
   shape (`g(g(x))` at `x := g(g(x))`, as a recursion handing it on binds it) closes on no shape,
   so the call stays the variable it is (`shapeNests`). A finite set of the rows a recursion
   group's calls hand on nests no deeper than the group's deepest arguments together, so a deeper
   row is not handed on (`compiler/check_assignable.vl:instGroupChecked`): one of a parameter read
   ever deeper (`x.next`) is judged at each instance, and a parameter growing in itself has no
   finite set of instances, so `pgrRefusals` refuses it by name and nothing composes them.
   An instance's result read off its live returned values asks no key twice: a returned call that
   leads back to one adds no type (`compiler/inst_credit_state.vl:instEnter`).
11. **Element reads before the first write.** A read of an element no write has typed yet is banked
   and typed after the last pin (`compiler/check_operators.vl:resolveOpenElemReads`). What cannot
   wait is refused by name: a store through such an element, a map key and a loop variable's read.
   A record field holding one stays `TY_OPEN` (`_` in a message), so a walk over a record's field
   types tests each before it reads its row. A declared nullable field the record flows into
   supplies the type; a read of the field, or a declared field of another type, is refused.
12. **An integer literal's width.** An integer literal argument binds its hole at `i64` where a
   callee's row is an `i64` or `i64 | null` ([§T9.5a](../../spec/functions.md#t9-5a)). No row
   records a use that needs an `i32`: a refused program is compiled again from its parse with fewer
   such holes (`compiler/check_literal_width.vl:widthsOwed`). All are out first, for the refusals no
   width causes. Then each hole is in for its own set of a few compiles; a refusal in exactly those
   makes it a suspect, and halving finds what no set names. A suspect stays out only where the
   program is refused with it alone put back. Each program resets the search, not the per-compile
   registry.

A hole function parameter's **type** (its arrow bounds and the solved instantiation) is this
mechanism's; its **storage** (tag, closure, bundle) is not, and belongs to
[`fnrep`](../fnrep/README.md).

## Interface

- **Producers** (write the fact):
  - `compiler/check_iface.vl:bndPush`: records one deferred demand on its owner's interface.
  - `compiler/check_coal.vl:mkDerivedHole`: a derived hole and its derivation, answered at a pin
    by `compiler/check_relate_core.vl:substHoleTyReal`.
  - `compiler/check_hole_rows.vl:holeDemandTy`: a hole's demanded shape from its body's uses.
  - `compiler/check_calls.vl:unboundCallPinsOf`: the type parameters a call leaves open, each
    `never` in the call's result and instance key ([functions.md §T9.6](../../spec/functions.md#t9-6)).
  - `compiler/check_inferred_return.vl:finishInferredReturn`: an un-annotated function's return.
  - `compiler/elab_stub.vl:elabStubArgsPrime`: the stub key of an argument of uncalled hole functions.
  - `compiler/arrow_sites.vl:arrowSiteEntries`: an instance key's arrow-bound entries, each call's
    result through a hole the binding answers with a function type.
  - `compiler/check_value_join.vl:valueJoinEnd`: a join over a parameter, the join term its forms'
    exit mints, answered at each pin by `armJoinAt`.
  - `compiler/check_cstr_rows.vl:noteDstRow`: one `BND_DST` row per delivery of a hole parameter.
  - `compiler/check_relate_core.vl:dstLitWidens`, `compiler/check_literal_width.vl:widthsOwed`: step 12's holes.
  - `compiler/check_poly_growth.vl:pgrRefusals`: the refusal of a reached recursion whose calls bind
    a hole to a type built from itself ([functions.md §T9.8](../../spec/functions.md#t9-8)).
  - `compiler/check_open_join.vl:openJoinFix`: the join row a body's own text fixes (item 7).
- **Readers** (consume it):
  - `compiler/check_assignable.vl:ifaceSolveAt`: walks the callee's bounds in body order.
  - `compiler/check_relate_core.vl:dstPreBind` and `dstRowsHold`: a hole parameter bound at the first
    destination row that binds, ahead of its argument, unless `dstArgOwnHolds`: the argument
    is a name annotated with a type that meets it, or the destination is a number type the
    argument's own type meets. The second holds a function value to each row.
  - `compiler/check_hole_pins.vl:holeArgOwnTy`: an argument's type as its call's shape reads it.
  - `compiler/check_calls.vl:callFtyPinCstrs`: validates a call's pins against the callee's bounds.
  - `compiler/check_demands.vl:validateRcwPins`: each record delivery row at a call's bindings.
  - `compiler/check_pins.vl:expInferParam`: a function the host may call that no call instances.
  - `compiler/check_arrow_shapes.vl:arrowResultSites` and `arrowSiteOf`: the arrow solve's sites.
  - `compiler/check_fn_decl.vl:lateLetTy`: a lambda binding read before its statement runs.
  - `compiler/check_relate_core.vl:judgeOptHoleHints`: a null hole nothing filled, at the program's end.
  - `compiler/check_relate_core.vl:genericFnAssignable`: a generic function value at a concrete slot, held to its
    own body's bounds and any over its parameter stored outside, bare or in a container (`cstrReadsBound`).
  - The [`inst`](../inst/README.md) mechanism, which keys instances by the solved instantiation.

## Entry points

- `compiler/check_infer_groups.vl:inferCycleMembers`: un-annotated functions' recursion groups.
- `compiler/check_fn_decl.vl:inferGroupFixpoint`: settles a recursion group's inferred returns.
- `compiler/check_fn_decl.vl:checkFuncDeclNode`: checks a body once, recording its bounds.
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
re-check. A check that does not end on a recursion whose bindings grow, or on a bound whose relation
re-enters the solve that consults it. A call that infers, or bounds as self-recursion, a declaration
other than the one its scope resolves, such as a nested function sharing its encloser's name. An
index read or store through a hole whose pin is indexed answering no type, or another type than the
concrete index site at that receiver. A call through a hole read at two argument shapes, as a lambda
forwarding its parameter to it is, typed at one result variable. A literal delivered at a
destination derived from a parameter hole (a hole call's parameter, a `.push` argument on a hole
receiver, an argument at a generic's variable a hole argument's part binds) built at another width
than the direct spelling builds it at each pin, or two calls whose shapes differ only by a width the
callee's binding decides keyed apart. A body hole and a later number at one type parameter bound by
which argument came last, rather than by T9.6 at each pin. A free call's structured parameter at a
body hole bound by a later argument rather than at the hole's parts. An operator's or `??`'s result
over a number literal operand computed at a pin at another width than the literal takes beside the
pinned operand, as the direct spelling computes it. A float intrinsic's result over a hole operand,
beside a hole, a literal or a concrete operand, computed at a pin at another width than the direct
spelling computes it at those operands. A join of arms over a parameter, in any join form, typed at
an instance otherwise than the concrete join of its arms' types at that pin. An empty list a body's
text joins, fixed by the types one call gives that body. An un-annotated binding no write can reach
typed otherwise than its annotated `null` twin, by the spelling of its `null`. A check that refuses
a program for the `i64` a literal argument takes.

## Status

Partial. The scheme, the callee-first order and the one solver walk exist, and other deciders
answer part of a hole's type. Step 10 has gaps: an `if` whose arms repeat arithmetic, in a group
of three, costs a multiple per arm; so does each lambda a group rotates beside its other parameters;
and an un-annotated function returning a record that holds its own call never settles. Step 12 tries holes apart, so one whose type must agree with another's may stay out, and it asks the check alone, so a width emit cannot lower stays. The other open
defects are the known cases that name this mechanism:
`grep -rl "^// Mechanism: hole-infer$" tests/cases/known`.

## Open questions

- Where a failed bound is reported: at the call against the printed signature, or at the body
  operation with the call named (today: the body, with an "(in the call of `f`, at …)" note). No
  spec rule says which.
