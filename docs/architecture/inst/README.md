# Instance types (`inst`)

[Architecture](../README.md) › `inst`

**Status:** partial

**Invariant.** A node's type, destination and box at an instance are its template's term
evaluated at the instance key. A node's type at an instance is `subst(templateTy(node), inst.args)`, and an
instance key is the solved `TyId` vector of its declaration's variables and of its frame's open
allocations. A narrowed read's template is a term, its storage and its test, which substitution
evaluates by the checker's own narrowing. A call's template is a term, the result of the
instance it reaches, which substitution evaluates through the reach. A delivery's destination
and box at an instance are terms (a declared type, a join node's type, a call parameter through
the reach), and the box is the checker's keep rule over the template's ordered writes evaluated
at the key. A literal's rep at an instance is a term, its adoption entry and destination, which
substitution evaluates by the checker's own adoption rule.

A node's type at an instance has one producer for the checker's and the elaboration's readers,
outside the instance check's own scratch: the template's term evaluated at the key
(`compiler/emit_elab.vl:elabTplTyAtIn`, read closed through `elabNodeTy`). The emitter's readers
have a co-producer, a gap: `compiler/emit_elab.vl:elabEmitNodeTy` answers the elaboration's banked
record first (a callee's slot type before it), then the template's term at the key, then the
checked type under the key's substitution. An instance's write over a column the template holds
open lives in the instance's frame record alone (`compiler/check_node_tys.vl:nodeTyRecord` under
a frame with an instance key); the template's column is the template's, so one instance never
reads another's type off it. A delivery decided at an instance (a node's type, or the instance
name a read is rewritten to) is written on the instance's copy alone; the template's node is
never rewritten, so no instance reads another's delivery off it. The instance check's node table (`compiler/check_elab_cap.vl:elabCapTy`) is its
scratch: the checker reads it only inside the check's bracket, and no checker reader takes its
banked copy. An optional call's guarded return, a test's verdict, a delivered parameter's read
row and a literal's rep at an instance are terms at the key like any other node's type.

A call's explicit type arguments bind the type parameters of the functions its callee runs (the
declaration its name resolves to, else the set its type carries), in their declared order, at the
point inference binds them (`compiler/check_relate_core.vl:bindExplicitTyArgs`); a call whose
arguments no binding took refuses them once, at `compiler/check_calls.vl:checkCallNode`. An
instantiation with no call (`f<A>`) is keyed in the same side table on the value it names. One
producer binds and bound-checks them as a call does (`compiler/check_call_bounds.vl:tyArgsInstTy`,
which `typeof f<A>` also reads), and the node's type is the instance, so every reader sees it
(`compiler/check_calls.vl:instExprTy`). A name's instance is delivered at the name, as an annotated
binding's is; one read through a field or element is related and carries the read's function set.
The direct-call read of a `const` record's field, the write scan's held-function read and the
type-argument binder's callee lookup decline an instantiation; the alias producers do not. A lowering that replaces the name
node moves the key with it, and a called one (`(f<A>)(x)`) is the call `f<A>(x)`
(`compiler/lower.vl:parenNamesCollapse`).

## How it works

A generic function (declared `<T>`, or un-annotated, whose holes are solved per call) is compiled
once per **instance**: one wasm function per distinct binding of its type parameters. Two facts
define an instance.

- **The key.** The binding the checker solved at the call: a vector of `TyId`s, one per type
  parameter, in canonical order. Two calls with one solved vector share one instance. A nominal
  type keys apart from its base (T10.2): a brand is its own `TyId`, though its representation is
  the base's (`compiler/check_canon_key.vl:elabCanonGo`). Besides the
  types, a parameter the body calls by name enters the key as the functions its argument may be
  (a called-member entry `~f.<i>`, `compiler/elab_fn_id.vl:idCalledEntries`; a forwarded parameter
  reads the enclosing key's entry), so one key, and one slot, holds one called class. A template
  that holds a per-instance pick, encloses a function that does, or names a function keyed so
  (the closure `compiler/ov_pick.vl:ovPickOf` reads) keys instances by its pins' checker types,
  because two same-shape records from different modules can carry different type-bound members,
  and one caller instance shared by two declared types calls one callee instance for both. A key binds no derived hole that the entries it keeps evaluate to the
  bound type, each decided in binding order against those kept so far
  (`compiler/emit_elab.vl:elabCanon`): its base's binding decides it, so a binding that repeats
  such a hole keys the same instance. A derived hole's name determines its derivation from its
  base's name, so the hole the name minted last stands for it.
  A generic read as a value is keyed where it lands: the destination function type's parameters
  bind first, then its result binds each variable no parameter bound (T8.3). One binder does it
  (`compiler/check_relate_core.vl:bindGenAtSig`), read by the checker's value check and the
  elaboration's key readers, so a value whose result alone names a variable is one instance per
  destination result. An inference hole is decided by its base, never by a result. A list a
  function is read off is delivered at a list of the destination's type
  (`compiler/check_expected.vl:seedExpected`'s one record, `arrLitWantAt`), and a literal whose
  elements name generic declarations takes that type as its own (`compiler/check_container_lits.vl:litAtFnWant`); a
  callee parameter naming a type variable decides nothing. Where
  nothing at the read binds a variable only the value's result names (no parameter of its type, no
  destination), the read or call is refused with the direct call's sentence
  (`compiler/check_node_rules.vl:rtpValueRefuse`). One judge decides a generic value handed to a
  parameter, whatever its spelling (`compiler/check_calls.vl:argFnValueJudge`), under the call's
  bindings.
- **The parent.** A key of a nested declaration that reads an open encloser's type variables has,
  on its parent chain (`ekParent`), an instance of that encloser, so its free names resolve at it;
  `compiler/emit_elab.vl:elabParentForAt` gives it from the demanding frame's chain. A call
  through a value that reaches such a declaration from a frame whose chain holds none (the value
  escaped its encloser, or was handed in) keys it under every frame the value is traced to have
  been created at (`compiler/inst_made.vl:instMadeFramesOf`): the class's frames, every creation
  that flows to the call in any order.
- **Arm names.** A type match's arm binds `infer` names the frame's body reads (T9.11). The
  template types an `infer` name `U` as a type variable of the frame named for its pattern row
  (`compiler/check_shape_record.vl:shapeInferName`, `U` with a `$b` suffix messages strip), so
  two matches naming `U` over different subjects bind two names; the arm's own scope binds the
  spelling `U` to it. The key binds that name as an entry beside the type
  parameters and every reader substitutes it as one: a written type argument (`label<U>(x)`,
  which mono clones at the key's bindings) and a local typed by it (`const y: U | null`). The
  entry is canon's (`compiler/emit_elab.vl:elabCanon`, through
  `compiler/inst_arm_names.vl:keyDerivedEntries`), the one place every key string passes through,
  and its type is the discharge's record at the key's shape key
  (`compiler/check_shape_record.vl:shapeEveryInferAt`): the taken arm's names first, then each
  untaken arm's own record, which closes a dead arm's clone. A name is derived from the key's type
  parameters and is no member of the shape key (`nameIsOwn`), so it splits no instance. A key
  string the discharge mints for itself (`ikKeyFor`, before it records the key) carries no arm
  entry; the discharge reads such a string only for whether the key is open, never comparing it
  with a later one. A match's own value as a name of the frame is the
  shape-walk match-value step's.
- **Allocations.** An empty `[]`, `Map()` or `Set()` the frame allocates with its element still
  open is a new value per call, so each call solves it apart: the call's vector binds it as an
  entry `$al.<node>` to a copy only that call's deliveries pin
  (`compiler/check_assignable.vl:instAllocBound`), and substitution reads the entry where the
  template's type is that allocation's, as it reads a type variable's binding. A call's copies keep
  the template's slot sharing: allocations whose slots a hole link joins (two `[]` in one literal)
  share one slot in their copies (`instFreshCopyIn`), so one delivery pins both. A call an instance
  makes gets its own copy, and the call's type is built at it, in every frame; a call with a row
  takes its type from the row's vector, not from a re-walk of the body at its parameters. The row binds every entry: a copy its call leaves with an unpinned slot
  is an allocation of the frame holding the call (`$al.<call>.<node>`), so the frame's key carries
  its entry and each call of the frame solves it apart. In a frame with no instance per binding
  (the root, or a declaration nested in no template), which has no key, the row binds open each copy
  of the callee's own allocation, of one a maker callee composes from a call it makes and hands
  on, and of a read the callee's frame holds outside any call's argument
  (`compiler/check_relate_core.vl:allocEntryHeldRead`; a read held in a call's argument is that
  delivery's to type, `instDeliveryHeld`); another composed copy reads the template's row, as two such meeting at a join must. A
  declaration with no hole whose inferred result holds an allocation of its own frame
  (`compiler/check_relate_core.vl:instTyHoldsOwnAlloc`, decided once at `finishInferredReturn`,
  over the result read at the frame's allocations as that pass types them, so a self-call's
  earlier observation names the same allocation: `instFrameAllocsRebase`), and every read of
  which is a call's callee (`compiler/check_write_scan.vl:ikCalledOnly`), in a frame that names
  at most one allocation apart (`compiler/check_assignable.vl:instFrameNamesOneAlloc`), has an instance per binding of it: `ikOwnBindings`, which `ikGeneric`
  and `ikSharesEncloser` read, the call route (`callRunsDecl`, a call whose callee names the declaration) and
  `monoIsGenericDecl` read that one record, so each call of a maker binds its own copy. Every join
  or delivery the template could not decide, a source that touches a hole and a destination a
  call's bindings can still close (`adoptDestOpen`: a hole, a type variable or an open allocation of
  the frame; `compiler/check_fit_rules.vl:constrainEmptyExpr`), records the adoption (`BND_ADOPT`). Each call's solve replays it at its bindings
  (`compiler/check_assignable.vl:adoptRule`) by the template's own line-up (`constrainEmpty`,
  writing only the call's fresh copies), so the copy takes what the instance's own join gives it.
  A replay a template frame's bindings leave open is that frame's own `BND_ADOPT`, which its calls
  replay in turn. The line-up that writes a copy (`instAllocPinFrom`) marks one it reaches
  already closed at a destination that answers it another way; in a template frame, the replay marks
  one whose destination the call's bindings leave open, once the frame's solve closes it. In a frame
  with no instance per binding, a replay its call leaves open is replayed again at the program's
  end, after every write and before any default (`compiler/check_assignable.vl:adoptRootReplay`),
  and one whose destination only a default closes is replayed once more after the defaults
  (`adoptRootReplayLate`); its line-up marks as any other does. A marked copy has no answer of the
  call's: the call's type is not built at it, its row does not bind it, and a re-check does not read
  it (`instTplClosedCopy`), so every reader takes the template's type. A copy marked at the
  program's end keeps the call's type built at its closed answer, and only its row is unbound (gap
  below). The program's end defaults the copy, then unbinds one still open (`instCopyOpenDrop`). A
  call of a declaration on the frame's chain binds each entry to the frame's own, which the enclosing key substitutes. A recursion
  group (`inferCycleShared`), whose edges are the declarations each body's nodes resolve to
  (`compiler/check_infer_groups.vl:igResolvedDecls`: a name's binder, a method-style call's
  `self`-function, an operator site's targets), is one frame: every member's key carries the group's allocation
  entries, a call within the group binds each to the frame's own, and a group's calls re-judge
  the rows their callees record until every member is checked, which fixes the frame's list. A
  re-check at a key binds each entry at that key, else at its own copy of the call. A template
  type that reaches an allocation is open under a key as a type variable is, though the
  program's end defaults the template's (`tyOpenUnderKey`). In a frame with an instance per
  binding an allocation's open slot is never defaulted: every place that defaults a container asks
  `compiler/check_narrow_flow.vl:openSlotsToVars` first, which solves each open slot to the slot
  variable of its entry, a parameter of the frame that only a key's binding of the entry answers
  (`instAllocSlotSubst`). Whether an allocation is per binding is decided from its node and the
  frame holding it (its own container node, or the call or read its copy is minted at), never from
  when the frame's list was named: any function with keys, a declared generic's as an un-annotated one's, whose keys carry allocation
  entries, and not a container held in a call's argument through literals, fields and
  parentheses, which that delivery types, unless the delivery's destination derives from a
  parameter hole of the container's frame or one enclosing it, which only that frame's key types
  (a call through a hole value): one decision
  (`compiler/check_relate_core.vl:instDeliveryHeld`) that both the frame's list (`instAllocsOf`)
  and the entry's name (`instAllocSiteOf`) read, so a container a bound or returned literal holds
  is the frame's. A re-check at a key reads the key's binding of a call's or
  read's copy; for a call's copy the template's check pinned, it reads that copy under the key's
  substitution (`compiler/check_assignable.vl:instTplClosedCopy`); it mints one of its own only
  where neither closes (`instFreshOf`). An instance's spelling, which mono's typed-key reuse
  compares (`elabInstSpelling`), keeps every allocation entry its key keeps (`elabCanon`): a
  declaration reads each entry its frame or a frame nested in it allocates (`allocEntryIn`). A function read
  as a value takes a copy. A value delivered to a call's argument is the read whose copy its type
  holds, whatever holds it (a name, a binding, a field), so a solve through it builds at that
  read's copies (`compiler/check_assignable.vl:instCallValueCopies`). Its delivery to a hole the
  callee calls is a call of that read's declaration at each instance those calls ask for
  (`compiler/check_calls.vl:judgeFnArgHoleCalls`), an instance still open at the caller's own
  holes included: that call is solved hole to hole as a direct call in the caller's template is,
  so the caller's key solve replays its constraints and binds the read's copy. That call binds
  the hole to the read's type at its copy. A key a call reaches binds that call's
  row, allocation entries included, whichever row keys it. A key minted with no call row and off
  the frame's chain (a function read as a value, then called through a record field or a
  forwarder) solves each entry its bindings lack at those bindings, as a call solves its copies
  (`compiler/inst_built_row.vl:instKeyAllocs`); a binding open only inside a function type (a
  function value's open signature) is no open binding there. That solve pins only the copies it
  minted, at its own quiet level. A container node the key or its chain allocates is read at that
  entry's copy by every reader (`elabTplTyAtIn`), so a call's argument is the key's copy, not the
  literal's default. In the frame's unit check an allocation that is no call is answered at its
  copy. A call's allocation copy no write closed (still
  open, or closed by the unbound default) is a key's entry only where the key's own solve has no
  answer for that allocation, decided at the key's intake (`instKeyAllocs`). A
  literal holding such a container is read at each
  instance's type through it; where instances that share the literal close it at different list
  kinds, no frameless row is built, and each instance's row is minted and read by its own type
  (`compiler/inst_lit_rows.vl:arrLitInstRowsSplit`). A template type holding an allocation is no
  instance's answer, as one holding a type variable is not (`tplTyAnswers`): it is read at the key.
  A function value the frame builds with a parameter hole its signature leaves open is an
  allocation too (spec T9.3) when its signature hands the value back: each call outside the
  frame's chain, of a callee not nested in the frame being checked (which that frame's own keys
  instance), binds the hole, by its own name,
  to a copy that call alone mints (`instFreshOf`), so the value the call hands back names the call's
  copies. Every copy, a container's or a hole's, is noted once
  in the copy table (`compiler/inst_copy_table.vl`) with the call that minted it and the entry it
  copies. A reader that instances such a value's member reads the minting call's instance off that
  table, never off the copy's spelling (`compiler/inst_copy_reads.vl:instCopyBindAt`,
  `instValueSiteKey`). `compiler/check_relate_core.vl:substTyDeep` carries a function type's set
  to a newly minted result whose parameters still name a call's hole copy; a result that binds the
  copy away, or one already in the arena, carries none.
- **An unwritten collection's type keys its instance.** A list, map or set nothing writes has a
  type of its own: its element is the open element (`compiler/check_types.vl:openElemTy`), which
  lays out and prints as `i32`, or the collection is a row apart from the written one, one per closed
  type (`compiler/check_hole_links.vl:instOpenTy`), told apart through `rowSettled`. A key spells it with a mark (`compiler/check_hole_links.vl:unwrittenMark`),
  so an unwritten list and a written `i32[]` key two instances at a call, through a function value
  and in a closure. Where two instances sit in one closure entry one answers for both
  (`compiler/emit_elab.vl:elabKeyServesOver`, `elabKeyServingAll`): the unwritten list's, whose
  list test reads the list's run-time mark, and the written map's, as maps carry no mark. Where
  neither serves at every binding, the elaboration keys one that does (`elabCrossedKeysEnqueue`). A
  stored function's calls take the serving instance too (`compiler/ir_fnrep.vl:creationUnitAt`). A
  list holding an unwritten one answers a list test by its contents
  (`compiler/inst_built_row.vl:instReadsHeldUnwritten`), or its type where the arm reads it as
  stored. In an instance a join or literal beside a written value has the written type
  (`compiler/check_elab_cap.vl:instReadTy`); a call binds the mark its argument's own type has, and
  the written type where two arguments meet at one variable
  (`compiler/check_calls.vl:instRebindOpen`). An argument whose mark differs from its type
  parameter's binding is a `$rep.<i>` storage entry.
- **A write in an instance reaches the bindings it writes through.** After an elaboration round,
  each write an instance's check made, and each delivery at a parameter the checker itself typed,
  is carried through the calls that reached it to every binding it writes
  (`compiler/check_elab_cap.vl:instWrittenNews`), and a new one runs the next round with that
  binding's reads at the written type (a test that runs above the write: see [Status](#status)).
- **A lambda has an instance per frame that wrote it.** A call that reaches a lambda from another
  function's instance keys it under each frame traced to create the value, beside the caller's own
  key (`compiler/emit_elab.vl:elabLamMadeNote`, `compiler/inst_made.vl`).
- **An instance's calls are keyed by their own check at the key.** A call's row at key `k` is
  the call check's at `k`. The units run in a body scope of their own, over the declaration's
  parameters at `k`, so the flow in force at a read is the units' own. A nested declaration's free
  names resolve at its encloser's key: its units' scope declares each binding of an enclosing frame
  its body reads, at its declarer key on `k`'s chain (a parameter at that key's parameter type, a
  storage entry's at its storage), and a place read rooted at one (a name, a field or an element
  read) with no call under it is answered there (`elabTplTyAtIn`) without being walked, with the
  narrowings the template kept through the capture (spec [N5.3](../../spec/narrowing.md#n5-3)). A
  frame enclosing `k`'s declaration that no key on the chain declares is read at the template's
  (`compiler/inst_frame_keys.vl:instBindKeyAt`, `instNestDeclare`). An encloser's parameter is
  declared at the parameter type its key's check declares (`elabKeyCheckParamTys`), the producer
  that check itself uses; a read of it is answered by `elabTplTyAtIn`, which agrees by the key's
  bindings but is not the same producer. Neither depends on where the
  declaration sits among its encloser's statements, nor on the order the keys are walked. Every binding the frame itself
  declares (a parameter, a `let`, a loop variable, a closed nested function's parameter) is read in
  the units' scope at the binding its unit's check made at the key, a `let` by the checker's `let`
  typing, with the flow in force there; the key answers a binding's type but not which function it
  holds. The declaration's own function-holding parameter is answered at the key, whose binding
  carries the set it holds where the units' scope does not. The units are the instance's only
  check of its body (`compiler/inst_frame_keys.vl:instFrameCheck`): its diagnostics, rows, pins and
  node records are theirs. No answered read covers a call but an allocation
  handed to a call: a place holding one is checked, and only the binding reads inside it are
  answered (`instFrameReadOv`). The units partition the
  body: each statement, in order, through the body walk's own statement steps
  (`compiler/check_assignable.vl:bodyStmtsWalk`), and a flow fact a unit opens (N3.5) is released
  at the walk's end. A call in an arm
  the key makes dead is checked too: the key's liveness is banked after its units run. An arm a
  type test or type match alone decides (T9.11) is the exception: the IR builds no code for it,
  so its liveness is banked before the units run, and a call or name in it is neither checked nor
  instanced at the key (`compiler/inst_live.vl:elabShapeDeadAt`, read by the re-check, mono's walk,
  the value keys and the per-call facts).
- **A declared generic's call is pinned at its key.** Mono pins each type parameter of a call to
  a declared generic at the closed binding of the callee key the call's own check recorded under
  the caller's key (`elabCallInstFrom`), and each annotated parameter at its type at that key: the
  key's storage entry `$rep.<i>` where it has one, else the annotation under the key's bindings
  (`compiler/inst_key_bind.vl:instKeyParamTy`); a type parameter of an encloser that a binding or
  annotation names is read at the caller's key. The argument's storage type the pin column carries
  beside it is the reader's fact, read through the test the ladder shares (`monoArgPinTyAt`): it
  decides the pin's kind and binds no type parameter. A call handed an argument built at another
  record row returns at the instance's row.
- **A call's bind row binds a moved variable once.** Where an argument is built at another record
  row than its own type, the checker moves the variable it binds there. A declared type parameter
  binds at that row, so the instance is keyed at it; a hole stays at its binding, its argument
  stored at the build, unless every parameter it types only hands its value on. The row
  is mixed where two arguments are built at different rows for one variable, which the key binds
  at its binding, or where a literal holds a binding at its own type, which the key binds
  at the row unless a `return` reads that literal's parameter
  (`compiler/check_bind_adopt.vl:callBindKeyTysAt`). Each argument of a mixed row held at another
  row than its parameter's type at the key is a `$rep.<i>` storage entry at that row.
- **Liveness is each test's verdict at the key.** The checker marks an arm dead for the whole program
  (`compiler/check_side_rows.vl:deadArmNote`) only where every instance agrees: never for a test of
  a list, map or set each instance or call solves apart
  (`compiler/check_narrow_flow.vl:rowSolvedApart`). A test's verdict at key `k` is whether it never
  holds, always holds, or may hold there: a type test's arm the discharge recorded at the key, else
  an `is` test's rule over its operand and pattern at the key
  (`compiler/inst_is.vl:instTestVerdictAt`, `compiler/check_operators.vl:isVerdictAt`).
  The emitter's `never` at `k` reads that verdict (`inst_is.vl:instIsTestAt`). An empty list
  fits every list type, so a list test is `never` at `k` where the key's own list is fixed and
  apart from the pattern (a value of that key, which an open empty list is not), or where every
  pin's is and no open empty list reaches the test (`check_operators.vl:listFixedApartAt`). A list
  test no value passes keeps its arm where the emitter reads the list as one nothing wrote
  (`compiler/check_elab_cap.vl:TEST_APART`: the arm is built and never taken), and where every
  instance answers so the program's arm is dead
  (`compiler/inst_is.vl:instIsSettleApart`), so a function the arm creates is reached by no call. An arm is dead at `k` exactly where its condition, folded through `!`, `&&`, `||` and parentheses
  from those verdicts, never holds (the then arm) or always holds (the else arm and every later
  link), and a block's rest is dead after a chain every live path of which exits
  (`compiler/inst_live.vl:instLiveBank`). A diagnostic at `k` anchored at a dead node is not the
  program's. A second dead set takes only a type test or type match as deciding, and cuts a
  block's rest only after a chain a type test heads: exactly what the IR builds no code for
  (`ir_build.vl:shapeChainExits`, `shapeTestConst`).
- **A union under substitution.** A union's join mark is written only by the join that formed
  it and records that join's rule (1 re-folds its members at each instance, 2 keeps them apart);
  a union no join formed, a declared type or its substitution, carries none. Substitution re-joins
  a union only by its mark, and otherwise merges two members only when they are one type. A
  re-join joins its members as existing values: it never widens an existing record, and keeps a
  stored list apart where the fold would store it differently. Of two records each assignable to
  the other, any join names the declared one, in either arm order.
  Substitution writes no type but the call's own copies: a member it leaves open keeps a re-join
  apart. A member reaching a frame allocation's open template type, which no binding of the
  substitution writes, stays apart under either rule (`compiler/check_relate_core.vl:substLeavesOpen`);
  a hole member stays apart under rule 2 and re-folds under rule 1, where the instance pins it.
- **The node types.** The template is checked once. Every node's type at an instance is its
  template type under the key's substitution. Under a key, a node's substituted type is its answer
  when it holds no allocation part and every variable it still holds is a hole of a function value
  no key on the chain binds, which the root leaves open alike
  (`compiler/check_relate_core.vl:instKeyNodeAnswer`). A variable in a node's template type is bound by the
  key of the instantiation that seeded it, innermost first: a call's argument and the callee value
  it reads take the variables that call instantiates from the instance it reaches, and the
  enclosing frame's key binds what remains. A variable the frame's key chain already binds stays
  the frame's: a call of a declaration that chain instances (recursion, or a call back to an
  enclosing declaration) rebinds nothing. A call through a value binds variables only where it
  reaches one instance; its positions are read agreed over its reach. A call is the result its
  reached instance is built to return, its template type open or closed, since that is what the
  call's code returns; a call through a value held at a closed signature calls through that
  signature and returns its result; where it reaches several, their agreed result when that is closed, since
  an open one names no instance's holes and is left to the credit read. A call parameter the instance it reaches leaves open only by function
  values no instance reaches is the type its argument is built at (`eplValueTy`: the class of the
  place the argument's value is yielded from), so a value a storage place holds takes that place's
  type; an uncalled function leaf the class reaches is built at its default (`elabHoleFnClosed`,
  T9.5). A parameter open for any other reason (a function set) is left to mono: building a
  set-holding literal at its class's type loses the set. A storage-parametric declaration's readonly function-list parameter
  `i` is typed in its body at `readonly $E[]`, where `$E` is a type variable of the body bounded by
  the declared element. The checker decides every use of a `$E` value at that bound: the
  constraints the body records on it are adjudicated at the bound once the body is checked, as a
  call binding a declared parameter adjudicates them. An instance binds `$E` at the element of its
  `$rep.<i>` entry, else at the declared element (the root too), so every node the body derives
  from the parameter is typed at the storage, and a call of a `$E` value is typed at the
  per-instance result, with no adapter. The signature keeps the declared type. An inferred result
  reads `$E` at the bound, and every instance's re-check takes that closed result as the
  declaration's, as it takes a written one (`compiler/check_fn_decl.vl:fnDeclStorageBoundRet`), so
  a nested declaration's or a lambda's emitted signature is its template's; a holder's slot (a list element, a record field, a map value) never
  names `$E`: each value naming it is delivered to the bound. A `$E`
  value delivered at a closed function type goes through an adapter whatever its spelling, and a
  list of `$E` handed to another storage parameter is handed on at its storage. A variable rather
  than the meet, because a derived node has no declaration a storage entry can key; `$E` borrows
  its declaration's type-parameter slot at the parameter's index, sound because a
  storage-parametric declaration declares no type parameters. Any other declaration a storage
  entry keys (a union-annotated parameter's `$rep.<i>`, a `let`'s function set) is the template's variable for its own type: a read of it is the meet of that
  binding and the read's narrowing. A storage entry binds a parameter of its own key's
  declaration: a child key inherits its encloser's variable bindings but not its storage entries,
  which a read finds on the key's chain at the owning key (`compiler/emit_elab.vl:elabRepBindAt`).
  A nested declaration is keyed under a storage-keyed instance where it reads the entry's variable,
  `$E` for a storage-parametric declaration, else the parameter
  (`compiler/emit_elab.vl:elabReadsRepEntry`). A read through an element or a field of such a read, or of
  a narrowed read (a one-variable `for`'s variable included), is that slot of the read at the
  instance, met with the read's own template type: the instance's slot wherever each of its values
  is a value of that type, at any depth (a scalar only at its own type, whose representation is
  its own), so a field of a narrowed read follows the record the instance holds. An un-annotated
  binding is stored at its initializer's read at the instance where that is met alike, as the
  instance's check types it. A read that is a union has at each slot the union of its members' slots. A
  capture's template type is not the binding's: a read inside a capturing function is decided by
  the binding all the same. A read an `is` test narrows records that test: at an instance
  it is the checker's then-arm decision (`isThenCase`) applied to the instance's type of the test's
  operand and the test substituted, so an enclosing test on the same place narrows first; its
  storage there is the binding's storage at the instance (the storage entry's binding, or the
  initializer's, `compiler/emit_elab.vl:elabRepBindAt`), else the storage substituted. A read with no
  recorded test is narrowed at an instance where its own type there differs from its storage
  there: the template's storage substituted, or for a field or element read the template leaves
  open the slot of its object's read; an unwritten list's vacuous pass reads the list at its row
  (`compiler/emit_elab.vl:elabNarrowTermIn`). Nothing records a narrowing per instance. A node's
  template type is the column the elaboration took, or the type a pass rewrote it to since; a
  node minted with no template carries the type its minting gave it. Where the frame leaves a
  node open, what seeded its variables there binds them: an un-annotated binding nothing reassigns,
  whose template type is its initializer's own (the checker copied it; a binding an adoption retyped
  is not followed), is a term over that initializer, read in the function that declares it; and a
  root hole a direct child is typed at binds to that child's read, where every such child agrees
  (`compiler/emit_elab.vl:elabSeededAt`). Where neither closes it, an argument, or a literal no
  item fixes nested in a literal argument, is read at the parameter it is delivered to, at its place in that type:
  under the instances its call reaches, where they agree, else, for such a literal in a call that reaches none (through
  a value of a declared signature), the callee's own type in the frame (`compiler/inst_delivered.vl:instDeliveredAt`),
  when that type is closed given the tag decision (`compiler/check_fn_tag_facts.vl:tyClosedGivenTags`): a set's
  value is its member's id where the set is tagged, and a closure called at the call's own signature where
  it is not, whatever closes its signature; a storage reader takes `fnTagStoredTyOf`, which leaves a
  closure-held set open, and the per-instance slot rebuild (`eplRebuildGo`) still closes such a leaf,
  keeping only a tagged set whose members write their parameters' types as it stands (`fnTagTyIsDeclaredSigs`). A function-typed value no call holds as
  an argument (a `const`, an `if` or `match` arm, a call's result) is read at the one signature its
  place class is called at in the instance (`eplValueTy`), unless it is a function read by name or
  holds a tagged set's id; a generic function value the frame binds nothing of is read there when
  that signature is an instance of it. The template's own type, left open
  only by its function values' holes, is the answer under the same test; otherwise the read is -1.
  Nothing re-checks the body per instance, so a reader
  that asks the template and a reader that asks an instance cannot disagree, and narrowing in an
  instance is the template's narrowing under the substitution, except for a test decided per instance.
- **Tests decided per instance.** A record `is` on an operand an instance types (a hole or a type
  variable) narrows the binding at one instance and not at another: a tag-apart `B | C` passes
  `is B` only with a `B`, where `A | B`, or a lone `A`, may pass it with an `A` and keeps the
  binding, narrowing only its field reads. No template narrowing is each instance's under
  substitution (keeping the binding at its hole refuses `if u is B { takeB(u) }` called with
  `B | C`), so an instance's test is the test's rule over the template's pattern and the
  operand, evaluated at the key (`compiler/inst_is.vl:instIsTestAt`). On a hole, the test's then-face is
  derived and answered at each pin by the concrete test's rule ([`hole-infer`](../hole-infer/README.md)). Inside a declaration holding such a test,
  or one nested in it (`compiler/check_elab_cap.vl:isTestedTyRecord`, for an `is`, a `match`
  type arm and a record `as?` or `as!` over a hole alike), no decision the template derives from a narrowing about which arms run is the
  program's (`compiler/check_elab_cap.vl:templateDecidesLiveness`): no arm is stamped dead, no
  dead-test warning nor the impossible-test finding is raised, and the tested type is recorded as
  written. A node's type there is its instance's, and an instance's dead arm is folded from its
  own operand type (`compiler/emit_plan_union.vl:monoStaticIsResult`).
- **A test the contents decide at the key.** Where the builder chain `checkIsExprAt` tries, with
  its guards (`compiler/check_operators.vl:isFitMint`), mints a check at the key's operand and
  pattern types, the instance reads the values through that check, never a second builder or
  ordering. The instance's banked check notes each such test (`isFitDecides`, the chain's own
  predicates); once elaboration's walk ends, one check is minted per test, operand type and pattern
  type, into a table keyed by the key and never the template node's own `isFit`
  (`compiler/inst_is.vl:instFitMintAll`). It is a new root declaration over a parameter typed at the
  key, checked like written-out code (not quiet, the capture off), so it re-checks no template body.
  Emit reads an instance's fit at its key (`instFitAt`); a fit's operand is read from the fit as
  stored, whatever its shape.
  Past the storage rung, `boxTest` asks `instFitReadsAt` (a check reads the test, or the contents
  decide it) before any type rung and refuses one with no check; `isPreArmOf`'s pin rung and
  `isDecidedFalse` ask it too. The other callers of `isPreArmOf` only route the test. The readers that judge a test at a binding answer MAYBE where that
  predicate holds, as they do for a template fit; the narrowed face stays `instIsTestAt`'s. So a
  test reads the same values at an instance as where its type is written out. A test the chain
  cannot mint for at the key is refused at the mint, and one at a key walked after it at emit; none
  is answered by its types.
- **A literal's build type.** The type a literal is built at, its rep, is decided by an adoption
  at its destination. The template's check records each adoption it makes outside another as a
  term: the value, the destination it was handed before any union arm is chosen, and the entry
  that made it (a delivery's fit, a literal, a join's arm, a function's returned values, a
  returned or joined `null`). An instance evaluates, once its walk is banked, the terms of every
  node its walk reaches (its declaration's body, and a nested function's with no instance of its
  own under it), each by that entry's own rule, at the destination under its substitution and at
  its own node types (`compiler/inst_adopt.vl:instAdoptBank`); the rep is what that evaluation
  stamps. A join arm's or a `??` default's destination is the join's own type at the instance, and
  a nested function's result its type there. A width is not decided there: a literal's width is
  the template's under substitution (`HD_LITW`). A node a rewrite copied is built where its source
  is.
- **An instance with no valid typing.** A stored default whose body does not check at its key
  (`compiler/emit_elab.vl:elabKeyBodyRefused`) is built as a trap naming the instance and key
  (`compiler/trap_build.vl:refusedInstBody`), never as an empty body padded with `unreachable`:
  `instHeaderSwitch` (`compiler/emit_sections.vl`) admits it directly from the template header and
  `emit_mono.vl` skips body cloning and rewriting. A source call at that key is a check error, so
  only a delivery keyed at the default reaches the trap (gap below).
- **A `match` over an un-annotated scrutinee.** A `match` with a `_` arm over an un-annotated
  operand is asked S7.2's scrutinee kinds at each instance, at the scrutinee's declared type there,
  so it agrees with its annotated twin; a declared `T` is its own (`compiler/check_match.vl:matchPinScrutCheck`). One with no `_`
  asks the call the arm union's argument question instead (`checkMatchOpenScrut`).

The data flow: the checker records each template node's type (the per-node column) and each
call's solved vector. The emitter enumerates instances as `(declaration, TyId[])`, the IR builder
builds each from the template under its substitution, and every typed read in emission goes
through one reader that applies it.

An arm of a call through a tagged set is keyed as the direct call it spells: at its own row from
the instance's re-check (`compiler/emit_elab.vl:elabOneAt`), so an arm and its spelled direct call
reach one instance, and the walk keys no arm the re-check keyed.

T10.2's brand rule holds of every union a template spells with a type parameter, at each instance
key: a consequence of the invariant, since the instance's union is that template union under the
key's substitution. It is judged at each key the elaboration enumerates, under its enclosing
instances' bindings too, with the template site named, reported at the key's first call, or at its
declaration where no call keys it (`compiler/check_call_brands.vl:brandKeyMark`): every called
key, a key with no checked call (a generic handed as a value) and one an enclosing instance
composes alike. Each binding
substitutes its own declaration's parameter (a key's own entries bind its declaration's, the
entries it inherits its encloser's), and a type parameter is one by its declaration slot, never by
its name, so a join of two parameters named alike of two declarations is their union. The refusal is one more of the instance's
diagnostics, reported under the gate its re-check's are.

### Union-member bank

`lazy-check` holds a std union-parameter
function's references and releases, at the drain's end, only the sites live for some use's member.
The dead set is `liveDeadOf` under `LIVE_AT_PIN` with the parameter pinned to the member, the cut
rule a member copy's key uses. `unionInstNote` still decides at emit; a site never released keeps
its callee pruned, so a disagreement is a loud internal error, not a silent one.

## Interface

- **Producers** (write the fact):
  - `compiler/check_node_tys.vl:nodeTyIxOf`: the template column; `compiler/check_node_tys.vl:nodeTyRecord`
    under a frame with an instance key writes the instance's own column.
  - `compiler/check_assignable.vl:instAllocsOf`: a frame's or recursion group's allocation entries;
    `compiler/check_relate_core.vl:instAllocSlotFor` an allocation's slot, and
    `compiler/check_assignable.vl:instAllocSolvedNote` the entries a call's row bound.
  - `compiler/inst_frame_keys.vl:instFrameCheck`: an instance's call rows, from the re-check at its key;
    `compiler/inst_built_row.vl:instKeyAllocs` the copies each key takes in.
  - `compiler/inst_call_reach.vl:instCallReachAt`: the instances a call reaches from a frame's key.
  - `compiler/check_elab_cap.vl:adoptTyNote` and `litAdoptTyNote`: a literal's adopted width and
    shape; `compiler/check_elab_cap.vl:adoptEnterAt` the adoption terms at a key's entries.
  - `compiler/check_narrow_flow.vl:noteNarrowedRead`: a narrowed read's template storage and arm.
  - `compiler/check_elab_cap.vl:isTestedTyRecord` and `compiler/inst_is.vl:instTestVerdictAt`: a
    test decided per instance, and its verdict at a key; `compiler/inst_is.vl:instFitAt` the content
    check minted at the key.
  - `compiler/check_types.vl:openElemTy` and `compiler/check_hole_links.vl:instOpenTy`: an unwritten
    collection's type.
  - `compiler/check_relate_core.vl:bindExplicitTyArgs` and `compiler/check_call_bounds.vl:tyArgsInstTy`:
    explicit type arguments.
- **Readers** (consume it):
  - `compiler/inst_ty.vl:tyAt` and `tyAtIn`: a node's type at an instance, bare or in a frame;
    `compiler/check_hole_links.vl:unwrittenMark` whether it is an unwritten collection's.
  - `compiler/check_node_tys.vl:nodeTyIxAtFrame`: a node's type at a frame other than the current one.
  - `compiler/check_relate_core.vl:substTyDeep` and `substUnionTy`: a type and a union's members at a key.
  - `compiler/check_relate_core.vl:tySubstOpen` and `compiler/inst_tpl_answers.vl:tplTyAnswers`:
    whether a template type varies by instance.
  - `compiler/check_assignable.vl:callResultTyAt` and `compiler/check_relate_core.vl:holeCallNodeTy`:
    a call's result under the entries its row bound.
  - `compiler/inst_delivered.vl:instDeliveredParamAt`: an argument's parameter at an instance.
  - `compiler/inst_delivery.vl:instCtxAt`, `instBoxIn` and `instLitRepUnionAt`: a destination, a box
    and a literal's union at an instance, read through `compiler/emit_capture_frames.vl:ctxTyAt`
    and `boxDstTyAt`.
  - `compiler/inst_is.vl:instIsTestAt`, read by `compiler/ir_build.vl:boxTest` and
    `compiler/emit_plan_union.vl:isPreArmOf`: a test's check at a key.
  - `compiler/check_elab_cap.vl:templateDecidesLiveness` and `compiler/inst_live.vl:elabDeadAt`:
    which arms run at a key.

## Entry points

- `compiler/check_calls.vl:solvedCallAt` / `solvedCallRepTyOf` / `solvedCallsAll` / `solvedCallAllocsInto` / `solvedCallAgreedHoles`: complete non-checker per-call type, rep, allocation, and agreed-hole binding boundary over `callBind`, `callBindKeyTysAt`, `elabCallDeclOf`, and `nodeTyOf`, read by all `emit_elab.vl`, `inst_key_bind.vl`, `inst_built_row.vl`, `fn_param_key.vl`, and `emit_mono.vl` consumers; `compiler/inst_ty.vl:instHeaderValueSlot` resolves function values, multi-instance lambdas, and builtin callback argument slots from `elabValueKeyFrom`, destination signatures (`dstTy`), and unique nested-frame slots (`instHeaderDeclSlot`) under `instHeaderKey` (carried on `RMapFilter.hfFe`), `compiler/inst_ty.vl:instHeaderDeclSlot` resolves unique nested-declaration call targets on the header's parent chain, and `compiler/inst_ty.vl:instHeaderParams` carries bundle-pinned parameters onto the header, so `compiler/emit_sections.vl:instHeaderSwitch` declines only keyless slots before building.
- `compiler/inst_ty.vl:tyAt` / `tyAtIn`: a node's type at an instance (bare or in a mono frame).
- `compiler/emit_elab.vl:elabKeyStrFor`: the elaboration's canonical instance key.

## How it is checked

- `scripts/arch-ratchets.vl` counts reads of each type producer (the column, the elaboration's
  typing readers, mono's re-check) against the change's measured base (`scripts/arch-ratchets-check.vl`); each
  may only fall.
- `tests/vl/instance_split_pin.test.vl` pins how instance keys split and merge.

## Prevents by construction

A nested declaration's instance, reached through a value its encloser made, keyed with that
encloser's bindings open, so a judgement at its key is skipped or one encloser instance's clone
runs at another's binding.

A caller instance shared by two declared types of one layout, calling one callee instance for
both, so that callee's per-type pick runs at the wrong type.

A reader of a node's type at an instance getting the template's open type, another instance's
type, or a join over every instance; a delivery or result position read at the frame's binding of
a variable its call instantiates; and a template node whose type a parameter decides recorded
at a default that substitution cannot correct, such as a literal operand's width; a narrowed read
at an instance typed at the narrowing of the template's open storage where the instance's closed
storage narrows otherwise; a node derived
from a storage-keyed parameter typed at its declared type while its operand is built at the
storage; a node's type at an instance whose evaluation re-enters itself through the delivery
plan; a call or function value in an arm a type test never takes at a key, checked or instanced at
that key; and, at an
instance key, an instance holding a union two of whose members share a run-time representation; and a
decision about which arms run that the template derived from a binding narrowing an instance
keeps only as a path fact; a declared union, or a join of runtime values, read at an
instance as the numeric or structural join of its substituted members; a lambda an instance
hands back, called or handed on, typed at the template's or another instance's signature; a call
read at its template's closed result where the instance it reaches is built to return another
type; a container a callee allocates, read through a caller, or through a function value its
frame holds, at the template's type or at another call's solution, or defaulted before the
delivery of that function value that pins it, whatever holds the value (except a copy the call marks
as having no one answer); a value boxed at an instance
into a union other than the one its destination or join holds there; a literal built at the arm
or destination the template's adoption chose where the instance's destination chooses another;
a call reaching an
instance whose body does not check at its key running an unnamed `unreachable` instead of
stopping on a message naming the instance; and an instance's call keyed at a binding the body
walk's flow supplied, or at a binding declared outside the frame's units answered other than by its
declaring frame's key; a nested declaration's free name typed at the encloser's view where the
declaration sits, or at whichever key was walked first; and an arm's
liveness at a key taken from a side effect of checking its condition (a diagnostic raised in it, or
a test anywhere in it) and not from the condition's value; an instance handed a collection nothing
wrote keyed as one handed a written collection of the default type, or the reverse, after a write
to the binding itself, through a call's parameter or through what a literal, a `let` or a join
holds; and a generic function value a call hands back typed at the call's binding of its maker's
same-named parameter; and explicit type arguments read from a callee's spelling, bound in one of
two orders a callee's functions declare, or dropped by a call path that binds none.

An `is` test that the contents, fields or record arm decide at an instance, answered by its types
there, or read through a check other than the one the template's chain mints for the same types.

A test's `never` at an instance key answered one way by the arm's liveness and another by the
emitter's rung, for any operand or pattern kind.

A declared generic's instance pinned at a binding or parameter type other than the one its call's
key gives under the caller's key, by inference from the arguments or from a type argument's
spelling, an encloser's type parameter in a parameter's annotation included (except the calls
the ladder keeps).

## Status

Partial. The emitter's readers keep the co-producer the invariant names (`elabEmitNodeTy`), and a
test's check, a function value's instance and a callee's bundle parameter are decided in part
outside the key at some sites. A map called
through a returned lambda that a written map shares fails a test it passes alone; an entry per
instance removes that. A written list can fail a wider element's test its elements fit, and an
unwritten one fails it where the arm reads the list. A callback's arm cannot read a list that holds
an unwritten one.
Open defects: `grep -rl "^// Mechanism: inst$" tests/cases/known`.
