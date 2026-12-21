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
type-argument binder's callee lookup decline an instantiation; the alias producers do not (Status
and gaps). A lowering that replaces the name
node moves the key with it, and a called one (`(f<A>)(x)`) is the call `f<A>(x)`
(`compiler/lower.vl:parenNamesCollapse`).

## Why per-type copies

A generic function's code at an instance is its template lowered under the instance key; no body
takes a runtime type table. The table model (one shared body per generic, its type-dependent steps
read from a table the caller passes) closes no row family this page leaves open, adds a second
lowering beside this one, and its shared boxed body measured 2 to 13 times slower than the copy on
three kernels, so every hot generic would be specialised anyway. Inference is the same in both,
because [T9.1](../../spec/functions.md#t9-1) and [T9.7](../../spec/functions.md#t9-7) put the instance's decisions in the key. Equal-body sharing (one emitted body
for instances whose lowering reads equal answers) is a key merge built on this page's substitution,
not a memo, and waits until that lands.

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
- **An unwritten collection argument keys its call's instance.** A call handing an un-annotated
  parameter a collection nothing writes, still open or closed only by the default, keys the
  callee's instance with an open-argument entry `~o.<i>` (`compiler/check_elab_cap.vl:openArgEntries`),
  whether the call names a declared function, a nested one or a lambda (its hole named by
  `paramHoleName`, the one spelling), at a root call and at an instance's call alike, unless the
  callee never reads that parameter nor hands it to one it reads
  (`compiler/check_capture_walks.vl:holeParamUnreadIn`), where no test can observe it; an instance's call also forwards one its own key
  holds (`elabForwardOpenEntries`). At an instance's call a frame allocation is read at the key's
  copy (`compiler/check_hole_links.vl:argOpenAt`), which is unwritten only where the default closed
  it; a key that binds no copy holds no open one. A write is any that reaches the row, a callee's
  replayed one included (`bmRule`). The key's open positions are derived from its names
  (`openArgEntryPos`), their one source. The template's unwritten collection passes a test
  that names its kind as a member (`Set<string> | null`, `isOpenMemberOf`), and so does a keyed
  map or Set argument.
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
- **Liveness is each test's verdict at the key.** A test's verdict at key `k` is whether it never
  holds, always holds, or may hold there: a type test's arm the discharge recorded at the key, else
  an `is` test's rule over its operand and pattern at the key
  (`compiler/inst_is.vl:instTestVerdictAt`, `compiler/check_operators.vl:isVerdictAt`).
  The emitter's `never` at `k` reads that verdict (`inst_is.vl:instIsTestAt`). An empty list
  fits every list type, so a list test is `never` at `k` where the key's own list is fixed and
  apart from the pattern (a value of that key, which an open empty list is not), or where every
  pin's is and no open empty list reaches the test (`check_operators.vl:listFixedApartAt`). An arm is dead at `k` exactly where its condition, folded through `!`, `&&`, `||` and parentheses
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
  - `compiler/check_calls.vl:callFtyPinCstrs` records whether the callee is a
    value with its resolved declaration (`compiler/check_elab_cap.vl:elabCallDeclNote`).
    Resolving an alias to one declaration does not turn the read into a direct call.
    `compiler/emit_elab.vl:elabSetCallRows` and `elabClosedValueCallRows` read
    `elabCallByValue` and the callee's member set in the calling frame.
    `compiler/check_elab_cap.vl:elabCalleeSource` records the source of that set
    on the call row. The callee supplies it except where a written binding has
    exactly one write. There the initializer supplies the members and the
    written type supplies the signature, including argument conversions.
    For a binding written again, a read's set can omit a function supplied
    by another parameter. `compiler/check_elab_cap.vl:elabFrameWriteTargets`
    extends a copy of that set with the initializer and assignment sources
    in this frame. A parameter supplies the named functions handed to it
    by this key's calls. If a source is unknown the read keeps its old set.
    A written callback slot can erase the members entirely. In that case
    `compiler/check_elab_cap.vl:elabFrameSlotTargets` projects the slot
    from arguments at the calls reaching this key. Both paths require
    positional arguments. They decline implicit receivers, named arguments,
    rest parameters and spreads through the selected position. The existing
    open-call resolver and the hand back to the caller are unchanged.
    A representative signature can erase the set. For a slot read from a
    parameter, `compiler/elab_slot.vl:elabParamSlotOf` identifies the parameter
    and path. The members come from that path in the binding the key records
    before erasure (`compiler/emit_elab.vl:elabBindSetOf`). This requires a
    binding declared by that parameter and a unique function-bearing path.
    The join compares only the first set, so a record with another function
    field cannot prove the path. A map alone supplies no binding set.
    A direct dispatch arm reaches only its member even when its type carries
    the entire set.
  - `compiler/emit_elab.vl:elabParentForAt`: a key's parent, from the demanding frame's chain.
    Where it answers that no instance of the open encloser is on the chain, a demand a call
    through a value makes (`compiler/inst_made_state.vl:instDemandVia`, set by `elabSetCallRows`'
    member, `elabDemandFrom` and a root call row and taken by `elabEnqueueAt`; an instance's call
    row notes its own; a root hole-pin row at a call, `instHoleRowRoute`) is recorded
    (`instOrphanNote`) and replayed by `compiler/inst_made.vl` under each frame `instMadeFramesOf`
    traces: the backward flow from each place of the demanding call (its callee and its arguments;
    a place not holding the value adds no frame) to the classes holding a value of the declaration and the frame
    it was created at (EPL's `made`, noted where a named function is read as a value or a lambda
    placed), stopping at an argument edge `eplCallTargets` fans out to every instance of its callee
    (`wideDst`). A demand made under a guess, a candidate or a representative, ambient or in its
    frame (`elabFrameReal`), is not replayed; nor is one another reader makes (a delivery at
    parameter types, a credit, a hole copy's replay).
  - `compiler/inst_copy_table.vl:copyTableNote`, through `check_relate_core.vl:instCopySiteNote`:
    the one record of each copy a call mints (`instFreshOf`), its minting call, the entry it copies
    and, for a built value's hole, its name (`copyTableIsHole`). Read by `elabHoleDeclOf` and by
    `compiler/inst_copy_reads.vl` (`instCopyBindAt`, `instValueSiteKey`, `instCopiesBindIn`), which the elaboration reaches through the table's hooks; a value's copies
    are read through one reader, `compiler/check_relate_core.vl:instValueHoleCopy`
    (`holeValueSiteRow`, `instValueBindParams`).
  - `compiler/check_inferred_return.vl:finishInferredReturn`: `ikResultAllocNote`, whether a
    declaration's inferred result holds an open allocation of its own frame
    (`compiler/check_relate_core.vl:instTyHoldsOwnAlloc`, one walk with `tyHoldsAllocName`), over
    the result at the frame's allocations as that pass types them
    (`compiler/check_assignable.vl:instFrameAllocsRebase`), for a named function read only as a
    callee (`compiler/check_write_scan.vl:ikCalledOnly`).
  - `compiler/check_node_tys.vl:nodeTyIxOf`: the template column.
  - `compiler/check_elab_cap.vl:adoptTyNote`: the one writer of a numeric literal's adopted width,
    the column on the template's check and the instance's record on its re-check, which is the
    template's term at the key wherever the template holds that width (`HD_LITW`;
    `compiler/inst_lit_width.vl:elabLitWidthBank`, which the bank writes too). Every width
    writer in `compiler/check_num_adopt.vl` writes through it or behind `adoptUnrecorded`
    (`litTreeAdoptLeaf`'s re-check table), and it writes nothing while
    `adoptUnrecorded` holds: a quiet probe, or a pin's judge of a node every instance shares
    (`templateMute`, set by `compiler/check_assignable.vl:argCstrFitsAt`), which mutes the rep
    stamps (`compiler/check_fit_rules.vl:repStamp`), the box stamps (`boxTyStampOne`), a list
    literal's shape adoption (`litAdoptTyNote`), adoption terms (`adoptEnterAt`), and a list or
    record literal's part's destination stamp (`ctxTyStampOne`) over the open one the template's
    own delivery wrote at a hole's part (`litLeavesCtxAtHole`), which each instance reads as a
    term, so a string literal or `null` there is stored as each pin stores it. The
    shape loses nothing: a non-empty list delivered at a hole is stamped as the open hole
    (`compiler/check_fit_rules.vl:litLeavesCtxAtHole`), so each instance reads its own adoption
    term; nor does the box, which each instance folds from its own writes. A record literal is
    neither judged under the mute (`argCstrFitsAt` asks `fitsExpr` of it, quietly) nor stamped
    as the hole: the record solve's closed stamp is where it is built.
    A radix literal's 64-bit width (`compiler/check_fit_rules.vl:radixLitAdoptDst`) is written
    neither under the mute nor while a pin holds the stamps (`stampsHeld`): each instance takes
    its pin's width (`HD_LITW`).
    It is narrower than `stampsHeld`: the null-leaf stamps
    (`compiler/check_fit_rules.vl:stampNullLeaves`) are not muted, because an instance's re-check
    records no null stamp at a hole callee's pin, so the pin's write is the only one.
  - `compiler/emit_elab.vl:elabRun`: enumerates instance keys.
  - `compiler/check_elab_cap.vl:instFitPendNote`: a test an instance's banked check finds
    decided by what the value holds (`compiler/check_annot_resolve.vl:isFitDecides`, the builders'
    own guards), at the key's operand and pattern types; `compiler/inst_is.vl:instFitMintAll` mints
    the chain's check for each, read by key through `instFitFnAt`.
  - `compiler/inst_is.vl:instTestVerdictAt`: each test's verdict at the key, the `is` rule
    (`compiler/check_operators.vl:isVerdictAt`) or the type test's discharged arm; folded into the key's dead
    nodes by `compiler/inst_live.vl:instLiveBank`, which `compiler/inst_live.vl:elabDeadAt` (the
    elaboration's result and narrowing readers, the census) and `instFirstLiveDiag` (the key's
    error) read. Beside it, the arms a type test alone decides (`LIVE_SHAPE`), the arms the IR
    builds no code for: `compiler/inst_live.vl:elabShapeDeadAt`, read by the re-check through
    `compiler/check_core_state.vl:elabDeadNowFn` (`elabShapeDeadNow`, installed by
    `compiler/inst_is.vl:instIsInstall`), by mono's walk (`elabShapeDeadInFn`), by the value keys
    and by the per-call facts.
  - `compiler/emit_elab.vl:eplValueTy`: the type a call argument is built at where the instance
    the call reaches leaves the parameter open only by unreached function values
    (`elabCallParamTyFrom`, the one reader). The plan it builds draws its classes from template
    types under the key's binding and reads no node's type at an instance, so the term it serves
    cannot re-enter it.
  - `compiler/check_assignable.vl:instAllocsOf`: the one writer of a frame's or recursion group's
    allocation list, its own open containers and the copies its calls leave unpinned;
    `instGroupChecked` replays a group's calls against the rows their callees record later and
    fixes the list once every member is checked.
  - `compiler/check_relate_core.vl:instAllocSlotFor`: the one producer of an allocation's slot
    variable, per entry and slot; `instAllocSiteOf` names the entry and frame from the node.
  - `compiler/check_relate_core.vl:instDeliveryHeld`: the one decision that a container held in a
    call's argument is typed by its delivery; `instAllocsOf` and `instAllocSiteOf` read it (a bare
    argument: `instArgBare`, gap below). Its one exception, a delivery at a parameter hole of the
    container's frame chain, is marked where a call through a hole value seeds its argument
    (`instDeliveryToHoleNote`, `compiler/check_calls.vl:checkCallNodeGo`).
  - `compiler/check_calls.vl:settleHeldPins`: a call that holds a per-binding list for its type
    parameter binds that parameter to the list's slot variable, which each key answers.
  - `compiler/check_bind_adopt.vl:callBindAdoptReps`: the one decision of each generic call's
    bind row, keyed, delivered or mixed (the rule under "A declared generic's call is pinned at
    its key"); `callBindKeyTysAt` is the bindings the elaboration keys the call's instance at,
    and `compiler/emit_elab.vl:elabStorageEntries` its `$rep.<i>` entries.
  - `compiler/inst_frame_keys.vl:instFrameCheck`: the one writer of an instance's call rows
    (`elabCallIx`, `elabCbD`): its body's calls checked at the key, reads answered by key except
    a function-holding binding its units declare, which their check binds.
  - `compiler/check_assignable.vl:instTplClosedCopy`: a call's pinned copy at a re-check's key, read
    from `instAllocBound`'s copy by substitution.
  - `compiler/check_assignable.vl:instKeyEntryTy`: an entry's type at a re-check, the key's
    binding, else the re-check's copy at the call the entry names (gap below).
  - `compiler/check_assignable.vl:instAllocBound`, `instAllocPinFrom` and `instAllocSolvedNote`:
    a call's copy of each allocation, pinned by the body's deliveries at that call, and its entry
    in the call's row; `adoptRule`, a template adoption replayed onto the call's copy;
    `adoptRootReplay` and `adoptRootReplayLate`, the program's end replaying a keyless frame's
    adoption its call left open, before and after the defaults;
    and `instCopyOpenDrop`, the program's end unbinding a keyless frame's copy nothing closed or
    the replay marked.
  - `compiler/check_assignable.vl:holeDeclCstrsBind`: an argument read's copy, pinned by the
    replay of the function's constraints at the instance its delivery calls it at.
  - `compiler/inst_built_row.vl:instKeyAllocs` at `compiler/emit_elab.vl:elabEnqueueAt`: each
    entry a minted key's bindings lack, solved at its bindings
    (`compiler/check_assignable.vl:instAllocSolvedAt`): a copy pinned by the replay of the
    declaration's own constraints there (strict ownership: a row the program re-recorded at a call
    is that call's), bound only when the replay wrote no older type, the copy holds no type
    variable, and no two of its line-ups disagree (`adoptDisagree`); a
    binding open only inside a function type is solved, but a copy still holding a type variable
    is not bound, since a key binds closed entries. `instAllocPinFrom` pins those copies only at the replay's own quiet
    level, and a write into an element derived from a receiver (`bmRule`, `HD_ELEM`) pins the
    receiver's copy from a list of the value. Its map twin: a write into a map or set slot of a hole
    receiver records a row at the receiver's `HD_ITER2` (a value) or `HD_ITER1` (a set's key)
    (`compiler/check_fit_rules.vl:noteHoleMapWrite`), and `bmRule`, at a key's allocation solve,
    pins the receiver's copy from the hole's demanded map (`holeMapOf`) under the solve's bindings;
    at a call's replay it records the closed demand as the row's callee write (`calleeWriteNote`),
    which settles the row at that map, as a list's write settles it at its element; each call copy
    of the allocation settles at the write its own minting call noted, where every such write agrees
    (`compiler/check_narrow_flow.vl:calleeWritePinCopy`), for a copy minted in a frame no key solves
    (a function with no instance per binding); a key's copies are its solve's, and a root call's
    keep the root path (gap below). A nested function (lambda or named) joins its encloser's frame
    (`instFrameCollect`) unless it has bindings of its own (`ikOwnBindings`): its constraints are
    the encloser's, replayed under the encloser's call bindings, so each call of the encloser copies
    its allocations. One key binds each entry: a keyed nested function's allocations are its own
    key's, the encloser's hold the rest. This is the allocation frame; `cwFrameOf` files scopes
    (where a name resolves) and keeps every nested function's body under it. A call's bindings name its own copies: a generic function
    handed to a hole parameter the body calls directly, instantiated there at an allocation
    (`instGenFnHolePins`), is read at the call's copy as soon as it is pinned, through any call
    that composes it (`$al.<call>.<node>`, a template one entry alone copies), before the call
    records or replays anything (`compiler/check_assignable.vl:instAllocRebindCall`), and calls of
    the hole at two open containers take no one instance (`holeBindPush`), so that hole call's
    result is each call's copy, never the template, and an arrow the binding moves only at the
    frame's allocations is the same call-shape variable (`holeCallShapeMoved`), so reading the
    call at its copy mints no key the elaboration did not foresee; a template's write answers no copy
    (`calleeWriteOwnGot`). A replayed write whose place stays derived from a receiver the call's
    bindings close is that call's, and is not re-recorded for later calls (`bmRule`): a list
    element's place is kept apart from a map slot's (`slotRow`) because only the latter's demand
    judges its write, and one predicate over any derived place whose base the bindings close
    replaces both.
    The row asks no fit of its own, and is re-recorded only while its destination stays a hole's
    slot, because a delivery's reverse pin closes the demand at that delivery's map. At every pin, a delivery
    (`holeMapDemandMet`) or a key's allocation solve, a hole receiver's map type is its demanded
    map under the pin's bindings; no reader rebuilds it from a write. An index store through a hole
    with no demand, which a list binding may take too, records a demand conditional on a map
    binding (`holeMapIfMapOf`), pinned and joined by every store as a demand is; a key's solve pins
    a map copy from it, a delivery does not ask it, and a use only a map has makes it the demand.
    `HD_ITER1`/`HD_ITER2` are a for-in's binders, the key and value only of a map: a row names them
    only where the hole holds a map demand, conditional or not, and asks no fit of its own.
  - `compiler/check_relate_core.vl:holeCallRetAt`: a hole call's result at a declared generic's or
    a hole function value's signature, under the call's bindings; a type variable it reaches is
    admitted only where the binding's allocation entries reach it (`tyOpenOnlyInAllocs`).
  - `compiler/inst_frame_keys.vl:elabAllocBoundAt`: a container node's copy as the key or its chain binds
    it, which `elabTplTyAtIn` answers and `compiler/inst_frame_keys.vl:instFrameReadOv` seeds.
  - `compiler/inst_built_row.vl:instKeyAllocs` at `elabEnqueueAt`, every key's intake: a copy no
    write closed (`listElemUnbound`, `instKeyTakesAlloc`) is set aside for the key's own solve, and
    kept only where that solve has no answer. `instRunEntries` binds only what the run's re-check
    pinned and leaves such a copy to the frame's read.
  - `compiler/inst_lit_rows.vl:arrLitInstKind`: the ref-list kind every instance of a shared list
    literal agrees on, read by the intern pass and the literal's element kind.
  - `compiler/check_elab_cap.vl:litAdoptTyNote`: a literal adopted at its destination's shape, in
    the column and, where the template adopted it too, in an instance's record.
  - `compiler/check_elab_cap.vl:adoptEnterAt`: the template's adoption terms, at the entries
    `recordRepTyAdopt`, `adoptLitAt`, `adoptJoinArmAt`, `stampNullLeaves`, `stampNullReturn`,
    `compiler/check_assignable.vl:adoptDeliveredLit` and
    `compiler/check_inferred_return.vl:adoptRetLitsAt`; `compiler/check_adopt_terms.vl` evaluates
    them by their entries, and `compiler/inst_adopt.vl:instAdoptBank` per instance: the producer
    of a literal's rep there (the gaps name its co-producers).
  - `compiler/check_elab_cap.vl:adoptCallNote`, from the delivered-type writer
    `compiler/check_fit_rules.vl:ctxTyStamp` at any adoption depth: a call whose result is open (a
    hole or a type variable) delivered at a destination is a term (`ADOPT_CALL`) that stamps
    nothing. The maker table records `ADOPT_CALL_USE` for a call it banks at a closed result from
    its uses (`elabMakerTermsPush`, `elabMakerTwinNote`): its instance is pinned there.
    `adoptCallTermOf` / `adoptCallDstOf` are the one lookup (a copy reads its source's), which the
    maker table's delivered branch, `compiler/inst_adopt.vl:instAdoptCallAt` and FNREP's delivery
    count read. The elaboration builds the call's instance returning that destination (`elabDemand`
    through `instAdoptCallHook`, a wide twin), its own `ADOPT_RET` term evaluated at the twin's
    result.
  - `compiler/inst_value_keys.vl:instValueKeysAt`: after a key's adoption bank, each read of an open
    declaration in its body that is not a callee is keyed at the closed function type it takes there.
  - `compiler/check_assignable.vl:genFnValueCstrsAt`: the type a declared generic read as a value
    is delivered at in the template (`genValueDstTy`; over a union, the one function arm it fits),
    which `tyAt` substitutes at the instance before any other arm; written only by the template's
    own check, never by a call's replay of its bounds or a re-check.
  - `compiler/check_relate_core.vl:joinTysRule`'s mark-minting arms: a union's join mark, the
    rule its caller asked for (`joinTysAcc` reads it once at entry), which every arm records and
    every nested join (a field, an element, a result) inherits. A declared union is no deferred
    join (`compiler/check_tp_join.vl:tyIsDeferredJoin`), so no collapse mints one over it.
    Beside it, joins that mint their own mark: a written union of parameters kept apart
    (`compiler/check_tp_join.vl:keptParamUnion`), a join of runtime parameter values
    (`compiler/check_fit_rules.vl:openParamJoinOf`), and `compiler/check_relate_core.vl:paramNullJoin`,
    which takes its operands' wider mark; and one re-marker, `compiler/check_tp_join.vl:markTpJoinApart`
    (gap below).
  - `compiler/check_relate_core.vl:linkedHoleTyAt`, read by substitution
    (`compiler/check_relate_core.vl:substHoleTyReal`) and by `compiler/check_relate_core.vl:linkedRowsAt`
    under `compiler/emit_elab.vl:elabEnqueueOne`: a hole lambda's parameter under an enclosing
    instance. A parameter of a lambda delivered at a hole (`compiler/check_expected.vl:seedExpected`,
    linked by `compiler/check_calls.vl:lambdaHoleDstLink`) binds what that instance closes the
    destination's parameter to, where it closes to a function type; elsewhere the lambda's own
    call demands key it (gap below). An allocation entry, or a name the declaration does not
    declare (`compiler/check_elab_cap.vl:elabOwnName`), the enclosing instance binds alike is
    that instance's frame's, not the key's own row, so a declaration nested in one instance is
    keyed once for that binding, whichever demand minted it; an entry bound otherwise stays in
    the key, a disagreement kept, not hidden. Every key text is spelled through
    `compiler/emit_elab.vl:elabKeyStrUnder`, so a lookup reads the key a demand minted.
  - `compiler/inst_call_reach.vl:instCallReachAt`: the instances a call reaches from a frame's key, one
    per declaration where they bind alike, read from four recorded sources and one match: a call naming its callee (by name, or a
    function literal called in place) reads its keyed callee (`elabCallInstFrom`). A name reads
    the latest key in the frame for the declaration it names now. A rewrite may have named one
    member after the call reached several. If the frame keyed only other members, the name has
    no key there. The source is `elabCallKeys`, which also holds each instance a call demanded
    (`compiler/elab_reach_state.vl:elabReachRecord`, so a value call that builds an instance reads its own
    reach, and each instance of a literal keyed under a frame, recorded with the call that calls it in place,
    `compiler/inst_call_reach_state.vl:instInPlaceCallOf`); a tagged set's arms' recorded instances; the
    value calls the frame ran (`elabValCalls`) and the call's own keys there; at the root, the
    instances its row's rep keyed (`instRepRowReach`). Per declaration the first source that gives
    one wins, in the order arms, the call's own latest key, value calls, rep rows, except the
    signature match, which is added beside them (gap below). Beside them, a
    call through a value reaches each callee member's one instance whose parameters are its argument
    types at the frame (`instSigInst`): alike as keys compare (`tySame`), naming the same set at
    each function type within a parameter that names one, and none where several match. Agreed reads take
    the reach only where it holds every function the callee's type at the frame may hold
    (`instCallReachFull`): a reach missing a member answers for that member alone. A callee's
    members are its type's own sets, through nullable and union members, never the sets its
    parameter or result types carry; a function member carrying no set leaves the reach not full,
    except at a call naming its callee, whose one callee is its declaration. The
    elaboration reads it through `compiler/inst_call_reach_state.vl`'s hook. `elabCallKeyAt` is its singleton, which binds
    the variables that call seeds; `elabCallParamBoundTy` filters it by
    declaration; `compiler/inst_delivered.vl:instDeliveredAt` and the call-result arm of `elabTplTyAtIn` read it agreed at position.
  - `compiler/inst_ret_credits.vl:elabReturnCredits`: a lambda an open function's instance returns,
    keyed under that instance at the pins a call through the returned value gives its holes (the
    value read directly or through a binding nothing reassigns), at each instance of the function
    holding the call; the callee read, its binding and the producing call are read there at that
    instance's signature, where every call through it reaches one instance. Its second source,
    `elabMakerArgKeys`, keys the lambda where the value is handed to an un-annotated parameter, at
    the types the callee's calls through that parameter pass (`compiler/emit_elab.vl:elabParamCallArgTys`,
    composed over hand-ons by `elabParamPins`), at the root and at each frame, before the call's
    row binds. Both key through one step, `elabKeyReturnedLam`. The source runs in the first
    root-row loop because an argument's own call row precedes the row of the call it is handed to,
    so the call is keyed once, at the lambda instance.
  - `compiler/emit_elab.vl:elabResultOf`: the result of an instance, the one producer of a
    call's type where its template is open. An instance returning its per-instance lambda answers
    first the signature F3 keys that lambda at under it (`compiler/inst_ret_credits.vl:elabRetLamSigAt`,
    where those keys agree): substituting the template's result keeps the lambda's hole, which
    every instance shares. `elabSetArgBind` binds an un-annotated parameter handed a call's value
    at that result where it is a closed function type; a value of another type binds from the
    checker's row. At an instance an open binding of a hole or type-parameter parameter is the
    argument's type at the instance (`elabNodeTy`), a dispatch arm's included, since an arm records
    its member as its callee (`fnTagArmMemberNote`); `elabHoleContainerClosed`'s default stands only
    for a root call.
  - `compiler/check_fn_decl.vl:fnDeclDeclareParams` (`fnDeclPushStorageVars`): a storage
    parameter's body type `readonly $E[]`, `$E` bounded by the declared element
    (`compiler/check_types.vl:tvStorageBoundOf`); `compiler/emit_elab.vl:elabSubstOpen`
    (`elabStorageVarBinds`) binds `$E` at an instance's storage entry, and the root read
    (`elabStorageVarsDeclared`) at the bound.
  - `compiler/check_inferred_return.vl:finishInferredReturn`: an inferred result read at `$E`'s
    bound (`compiler/check_rec_rows.vl:storageVarsDeclaredIn`), the one producer of the result;
    `compiler/check_fn_decl.vl:fnDeclStorageTailsAdapt` delivers each tail naming `$E` to it. A
    nested declaration's or lambda's re-check takes that closed result as written
    (`compiler/check_fn_decl.vl:fnDeclStorageBoundRet`, read by `fnDeclRetMode`); the key's own
    frame takes it from the template signature (`compiler/emit_elab.vl:elabOneAt`).
  - `compiler/check_assignable.vl:storageVarCstrsAtBound`: the bound's adjudication of the
    constraints the body records on `$E`; `storageHolderSlot`: a holder slot minted at the bound.
  - `compiler/check_assignable.vl:storePinTy`: an open slot's pin from a store (`storageHolderSlot`,
    then `cnhPinTy`).
  - `compiler/check_narrow_flow.vl:noteNarrowedRead`: a narrowed read's template storage and arm
    (`narrowedFromTyOf`, `narrowedArmTyOf`), written by the template's check alone; two emit
    rewrites copy them to a read they mint (`narrowedFromTyCarry` from
    `compiler/emit_rewrite.vl:drwNarrowedClone`, `narrowedFromTyCopy` from
    `compiler/emit_mono.vl:monoExprRemake`).
  - `compiler/check_node_tys.vl:narrowedTestOf` (written by `compiler/check_narrow_flow.vl:noteNarrowedRead`
    from the test `collectThenNarrowsRaw` last narrowed the place by) and
    `compiler/check_narrow_flow.vl:isThenCase`, the then-arm decision the checker's flow and the
    instance share: a narrowed read's term.
  - `compiler/emit_elab.vl:elabIsReadAt`: a narrowed read's arm and storage at an instance; read by
    `elabNodeTyAt` and, through `compiler/emit_elab.vl:elabNarrowTermIn`, by `readNarrowedStoreAt`,
    `compiler/emit_local_scope.vl:narrowedArmTyAt`, `narrowedStructArmVi` and mono's walk
    (`elabWalkNarrowedTy`), and graded by the census (`compiler/inst_ty_census.vl:tcGrade`).
  - `compiler/check_operators.vl:isTestedAt` (with `compiler/check_narrow_flow.vl:isTestMeetOf`
    and `isTestWideOperand`): the type an `is` test or a `match` type arm tests, the template's
    check and an instance alike; `compiler/inst_is.vl:instIsTestAt` evaluates it at a key over
    the operand's type there and the template's pattern under the key's substitution
    (`instIsPatAt`).
  - `compiler/check_elab_cap.vl:isTestedTyRecord`: a test decided per instance, for an `is`, a
    `match` type arm and a record cast over a hole, flagging its declaration and recording the
    tested type as written.
  - `compiler/check_fit_rules.vl:ctxTyStampOne` and `boxTyStampOne`, at the template only: a
    node's destination (`nodeCtxTyIx`, with `nodeCtxFrom` naming the join whose own type it is,
    where that is open) and, from its first write open under substitution, its ordered box writes
    (`nodeBoxWrites`: a join node or a type, with the `??` join flag), the term an instance folds
    by the same keep rule (`boxTyKeeps`). A write is open where it holds a variable, an allocation
    entry or a hole (`boxTyOpen`); an open destination is recorded as a box write though it is no
    union at the template. The value `if` and `match`, the `??` operands, a set call's member
    results and the valued loop name their join (`recordBoxTyOf`, `recordCtxTyOf`,
    `recordJoinBoxTy`, `recordJoinLeafCtxTy`). A store site (`.push`, `.set`, `.add`, an index
    write) records its value's destination once, after its open- and closed-slot branches; into a
    slot of a receiver typed as a hole it records the slot's derivation off that hole, a list's
    `HD_ELEM` and a map's key and value `HD_ITER1`/`HD_ITER2` (`recordMapSlotCtxTy`), because the
    hole's demanded map is pinned in place to the template's first write and is no term; it is
    the one producer both of a hole receiver's map pins read (Interface), and deriving its slots
    from the hole outright is the step that makes it a term. A
    record or list literal delivered at a hole records its adoption at the hole (an `ADOPT_HOLE`
    term, which an instance evaluates by the delivery's fit rule, so a literal that does not fit
    the closed destination keeps its own type), each field value at the hole's `HD_FLD` and each
    element at its `HD_ELEM`, to any depth (`litLeavesCtxAtHole`), and a hole callee's argument
    records its `HD_PARAM`; so one closed term at an instance decides both a literal's rep and its
    leaves' boxes, however deep it is held in other literals. A value `if`, `match` or block that
    ends in such a literal records its own `ADOPT_HOLE` term and is stamped at the hole, so the
    instance decides it by the rule a closed destination uses: it is built at the record or list
    its arms are adopted at, with every join on its spine, and the emitter reads that build type
    at the instance (`compiler/emit_classify.vl:joinStampedContainerTy`), a list join's as its type
    at every position (`compiler/ir_build.vl:exprTyOf`).
- **Readers** (consume it):
  - `compiler/inst_is.vl:instFitAt`: the content check an instance's test reads, its own fit or a
    call of the one minted at its key, read by `compiler/ir_build.vl:boxTest`; and
    `instFitReadsAt` (that check, or `instFitDecidesAt`), which `boxTest`,
    `compiler/emit_plan_union.vl:isPreArmOf` and `compiler/wasmEmit.vl:isDecidedFalse` read in
    place of a type rung. `instFitDecidesAt` re-applies
    `isFitDecides` at emit over `elabNodeTy` and `instIsPatAt`, which must agree with the re-check's
    operand and pattern types.
  - `compiler/check_write_scan.vl:ikOwnBindings` (a type parameter, an un-annotated parameter or
    `ikResultAlloc`): `ikGeneric`, `ikSharesEncloser`, `ikUnbound`, `ikBindsNothing`,
    `monoIsGenericDecl`, the redundant-annotation check and the function-rep hole member; the
    call route reads `compiler/check_calls.vl:callRunsDecl`, the one resolver of the declaration a
    call runs, whose constraint owner is the declaration the name itself declares.
  - `compiler/check_relate_core.vl:substTyDeep`: an allocation entry, through `instAllocName`,
    and a slot variable, through its entry's binding (`instAllocSlotSubst`).
  - `compiler/emit_capture_frames.vl:scopeTyAt` (through `compiler/inst_alloc_open.vl:instTyOpenAt`)
    and `compiler/fn_ret_shadow.vl:frsValuesStampRow`: a template type or stamp open under the
    frame's key (`compiler/check_relate_core.vl:tyOpenUnderKey`) is read through `elabNodeTyAt`,
    never as closed.
  - `compiler/check_assignable.vl:callResultTyAt`: a call's result, direct or UFCS, under exactly
    the allocation entries its row bound (`instAllocSolvedNote`, their one producer), and under the
    callee's ownership, so a variable another generic declares under the same name is that
    generic's, not the call's binding.
  - `compiler/check_relate_core.vl:holeCallNodeTy`: a call's result read off its callee's body
    (a hole lambda's parameter), under the same entries and the same ownership (`holeRetTyOf`).
  - `compiler/check_assignable.vl:instReadAllocTy`: a function read by name as a value, typed at
    its own copy of each allocation, which every holder inherits.
  - `compiler/emit_elab.vl:elabNodeTyAt`: the emitter's per-frame read, by substitution except
    where the template's type is a call-result hole no credit types
    (`compiler/emit_elab.vl:elabRecordDecides`, below) (`elabCallOwnersBuild` names each node's owning call; `elabRepReadTy` the storage-entry meet;
    `compiler/inst_delivered.vl:instDeliveredAt` the delivery fact).
  - `compiler/inst_ty.vl:tyAt` and `compiler/inst_ty.vl:tyAtIn`: the one reader, with and without
    a mono frame.
  - `compiler/check_relate_core.vl:substUnionTy`: a union's members at an instance, re-joined by
    the mark alone and otherwise merged only when one type (`substMembersOne`).
  - `compiler/check_node_tys.vl:nodeTyIxAtFrame`: a node's type at a frame other than the current
    one, through the installed reader, which derives the frame's instance only where its answer
    depends on it.
  - `compiler/emit_elab.vl:elabKeyStrFor`: the key a declaration would be instanced at for a
    binding.
  - `compiler/check_call_brands.vl:brandKeyMark`, from
    `compiler/emit_elab.vl:elabOneAt` at each instance key: the template column's
    unions at the key's bindings and its enclosing instances'.
  - `compiler/check_elab_cap.vl:templateDecidesLiveness` and
    `compiler/check_elab_cap.vl:elabLayoutOpenAt`: whether the template decides which arms of a
    test run, read by the checker's dead-arm and dead-test producers; and
    `compiler/inst_tpl_answers.vl:tplTyAnswers`, whether a template type is every
    instance's: one holding no type variable and no allocation name, substitution's domain
    (`compiler/check_relate_core.vl:tySubstOpen`), read by `compiler/emit_ty_canon.vl:nodeTyInOf` and
    `compiler/emit_capture_frames.vl:nodeRepTyAt`. `tySubstOpen` is the one answer to whether a
    template type varies by instance: the lambda keying, pin, clone and scope readers ask it
    (`elabClosedLamRootKeys`, `monoLamNodeIsTemplateCore`, `monoLamParamPinAnn`,
    `monoLamPinRetAnn`, `monoLamElabRet`, `monoCloneGenericCalls`, `scopeTyAt`), and a lambda's
    clone substitutes its enclosing instance key's allocation entries in the one binding that
    substitutes its type variables (`compiler/inst_ty.vl:instLamPinsUnderWalk`);.
  - `compiler/inst_delivered.vl:instDeliveredParamAt`: the one producer of an argument's
    parameter at an instance, agreed under the reach, else the callee's closed type in the frame;
    `instDeliveredAt` reads it for an unfixed literal alone.
  - `compiler/inst_delivery.vl:instCtxAt`: a destination at an instance (read by
    `compiler/emit_capture_frames.vl:ctxTyAt` and `numPairAt`): a join's own type there
    (`elabNodeTyAt`), an argument's parameter (`instDeliveredParamAt`), else the template's
    substituted.
  - `compiler/inst_delivery.vl:instBoxIn`: a box at an instance, the fold of `nodeBoxWrites` and,
    for an argument, of its parameter there as the delivery's write; read by `instBoxAt`
    (`compiler/emit_capture_frames.vl:boxDstTyAt`) and `instBoxDeliveriesAt`
    (`compiler/emit_plan_arm_lead.vl:armDeliveriesInto`, at the keys of the nearest declaration
    around the node that has any). A node minted after check reads its copy source's facts.
  - `compiler/inst_delivery.vl:instLitRepUnionAt`: the union a literal is adopted into an arm of,
    the template's substituted.
  - `compiler/emit_capture_frames.vl:numPairAt`: a numeric delivery's pair at an instance, the
    identity of a wide destination there (`instCtxAt`), else the template's record
    (`nodeNumPair`, written at the template only). A converting pair only an instance has is the
    site's own widening (`compiler/wasmEmit.vl:numWidenTail`), which the record only lets skip
    after a dead `never` operand.

## Entry points

- `compiler/check_calls.vl:solvedCallAt` / `solvedCallRepTyOf` / `solvedCallsAll` / `solvedCallAllocsInto` / `solvedCallAgreedHoles`: complete non-checker per-call type, rep, allocation, and agreed-hole binding boundary over `callBind`, `callBindKeyTysAt`, `elabCallDeclOf`, and `nodeTyOf`, read by all `emit_elab.vl`, `inst_key_bind.vl`, `inst_built_row.vl`, `fn_param_key.vl`, and `emit_mono.vl` consumers; `compiler/inst_ty.vl:instHeaderValueSlot` resolves function values, multi-instance lambdas, and builtin callback argument slots from `elabValueKeyFrom`, destination signatures (`dstTy`), and unique nested-frame slots (`instHeaderDeclSlot`) under `instHeaderKey` (carried on `RMapFilter.hfFe`), `compiler/inst_ty.vl:instHeaderDeclSlot` resolves unique nested-declaration call targets on the header's parent chain, and `compiler/inst_ty.vl:instHeaderParams` carries bundle-pinned parameters onto the header, so `compiler/emit_sections.vl:instHeaderSwitch` declines only keyless slots before building.
- `compiler/inst_ty.vl:tyAt` / `tyAtIn`: a node's type at an instance (bare or in a mono frame).
- `compiler/emit_elab.vl:elabKeyStrFor`: the elaboration's canonical instance key.

## How it is checked

- `scripts/arch-ratchets.vl` counts reads of each type producer (the column, the elaboration's
  typing readers, mono's re-check) against the change's measured base (`scripts/arch-ratchets-check.vl`); each
  may only fall.
- `tests/vl/inst_keys.test.vl` and `tests/vl/instance_split_pin.test.vl` pin how instance keys
  split and merge; `tests/vl/inst_ty_census_frame.test.vl` pins that a frame read answers at its
  own instance.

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
as having no one answer, Status and gaps); a value boxed at an instance
into a union other than the one its destination or join holds there; a literal built at the arm
or destination the template's adoption chose where the instance's destination chooses another;
a call reaching an
instance whose body does not check at its key running an unnamed `unreachable` instead of
stopping on a message naming the instance; and an instance's call keyed at a binding the body
walk's flow supplied, or at a binding declared outside the frame's units answered other than by its
declaring frame's key; a nested declaration's free name typed at the encloser's view where the
declaration sits, or at whichever key was walked first; and an arm's
liveness at a key taken from a side effect of checking its condition (a diagnostic raised in it, or
a test anywhere in it) and not from the condition's value; an instance's call handed its
frame's unwritten collection keyed as handed a written one at the default; and a generic function
value a call hands back typed at the call's binding of its maker's same-named parameter; and
explicit type arguments read from a callee's spelling, bound in one of two orders a callee's
functions declare, or dropped by a call path that binds none.

An `is` test that the contents, fields or record arm decide at an instance, answered by its types
there, or read through a check other than the one the template's chain mints for the same types.

A test's `never` at an instance key answered one way by the arm's liveness and another by the
emitter's rung, for any operand or pattern kind.

A declared generic's instance pinned at a binding or parameter type other than the one its call's
key gives under the caller's key, by inference from the arguments or from a type argument's
spelling, an encloser's type parameter in a parameter's annotation included (except the calls
the ladder keeps, Status and gaps).

## Status and gaps

Partial.
- Gap: the emitter's never rung (`emit_plan_union.vl:isArmOf`) also answers `never` from the
  template's column (`settleIsNever`) and a numeric literal's (`numLitDeclNever`) at every key,
  where the key's verdict may say `maybe`: liveness keeps an arm the rung cuts, so the answers
  are two though neither runs a wrong arm. Removed when the rung reads only `instIsTestAt` at a key.
- Gap: a function pattern at a key is `maybe` (`isVerdictAt`): a function place's type names one
  member, not the choice it holds; removed by FNREP's function cells.
- Gap: a content check is minted once elaboration's walk ends, so a key walked after it (a late
  demand) has none and its test is refused at emit; removed by minting at each `elabBankCap`.
- Gap: `compiler/check_match.vl` calls `recPartFitBuild` for a `match` pattern outside the builder
  chain, so a `match` arm's fit at a key is not the chain's; removed by routing it through
  `isFitMint`. A map beside a non-null kind is is-width's own gap.
- Gap: an instance mono's clone still builds (a keyless slot or an unkeyed value/lambda read)
  rebuilds the test's operand (`compiler/emit_mono.vl:monoReIsExpr`) into a node no key reads, so
  the test is answered by types; removed when those fallbacks retire and the clone no longer builds.
- Gap: a test at its storage (a narrowed receiver read as its declared box) takes the storage
  rung's own arm, which reads the box's arm, never the check minted at the key; removed by giving
  the storage rung the key's check over the box read.
- Gap: an instantiation still open in a generic body (`id<U>`) is refused as a value, because the
  alias producers (`identFnDeclOf`) alias its binding to the generic and a call would bind the
  generic from its arguments; removed by delivering it at each body instance as a closed one is.
  The three reads that decline an instantiation (`constRecFieldFnRead`, `cwHeldFnOf`,
  `bindExplicitTyArgs`) are deleted with this step, once `identFnDeclOf`'s callers read the node's
  type.
- Gap: the alias producers also alias a module-level binding of a closed instance to its generic,
  so a call re-infers a type parameter only the result names, and a global initializer has no
  coercion for an instance delivered at a converting function type; removed with the step above.
- Gap: a hole copy is minted per call of the frame building the value, not composed through a
  maker frame as a container copy is (`$al.<call>.<node>`): a maker returned through another
  un-annotated function, a value in a record field the maker builds and a lambda two levels deep
  refuse loud. A value whose type names copies of two minting calls or two members is read at its
  first copy (`instValueHoleCopy`). A copy row whose minting call is not keyed yet is demanded
  under the instance its row names (`instCopyBindAt` answers -1). One lambda slot called at two signatures takes the
  default (`fn_ret_shadow.vl:frsHoleLambdaRet`), each call reaching its own keyed instance. A
  callee nested in the frame being checked mints no copies, so two calls of a nested maker within
  one frame share its parameter holes, as before copies existed; the step that keys a nested
  maker's calls per call removes it. A
  copy row's pins are replayed, read as the holes they copy, under each encloser instance that holds
  no instance of the lambda once every demand has run (`compiler/inst_copy_reads.vl:instCopyRowsReplay`):
  a legacy filler that keys an unreached instance's lambda at a sibling's pins, the first row
  first, where its own default row should. A
  maker's per-call copy types share one set, whose rep FNREP decides as a closure where the template
  type's was an id. The set carry is narrowed to results that still name a copy: an unconditional
  carry lays record fields holding such values out as set reps. The emitter's read (`elabNodeTyAt`) answers from substitution, except where the
template's type is not every instance's (legacy below), beside its co-producer
`compiler/emit_elab.vl:elabEmitNodeTy` (above); its open work list is
the substitution worklist.
- Gap: ownership of a call's bindings covers the call's result (`callResultTyAt`, `holeRetTyOf`) and
  the own-parameter questions that pass their declaration to `tyMentionsTyVarNamed`
  (`elabParamsClosed`, `check_node_rules.vl`'s and `check_rtp_hold.vl`'s result gates). The result
  steps after it (the open-parameter substitution, `holeLitFwdRet`, `holeFnArgRetAt` in
  `compiler/check_calls.vl:callFtyPinCstrs`) and the other callers of `tyMentionsTyVarNamed` still
  match by name, and ownership is defined for top-level generics only (`substSkipsForeignVar`); a
  generic member declared inside another generic is matched by name. Removed by substitution
  keyed on the variable's binder, which every reader then asks.
- A returned literal's destination is also derived by enumerating its function's call sites
  (`compiler/emit_elab.vl:elabRetLitDstTy`, and a second copy inside `elabHeldValTy`), beside
  `ADOPT_CALL`'s term; the literal stamp pass (`elabHeldFnLitStamps`) reads it for list and record
  literals alike. Removed when the stamp pass reads the call's `ADOPT_RET` term.
- An argument's pin type (`compiler/emit_mono.vl:monoArgPinTyAt`, through `elabNodeTyOrChecked`)
  can key a map of a tagged set's ids by another call's key, so two calls of a declared generic
  name one instance; the pin is refused where its map keys disagree with the argument's checked
  type (`compiler/emit_plan_map.vl:mapPinRekeysAt`). Removed when the pin is the instance term
  evaluated at the argument's own key.
- An arm whose re-checked row leaves a type parameter open is keyed by the walk at its
  dispatching call's argument types (`compiler/emit_elab.vl:elabWalkFacts`), where a direct call
  with an open row takes the unbound-default bank (`compiler/check_calls.vl:elabUnboundCallNote`).
  Removed when the re-check banks an open-row arm there.
- A returned row slot's wide record beside a record literal, in a return set or a returned
  `if`, is delivered arm by arm at the inferred result, which names the declared record, so the
  slot's record converts by dropping a field and refuses at emit; through a binding it runs.
- Some delivery sites record no destination or box at the template where its type is open, so
  an instance has no term for them: a store into a receiver whose template type is a join of
  holes, a record field at an open object (`storeWritesResolve`), a fused map-read `??` default
  (`compiler/check_operators.vl`, `recordBoxTy` at the map's slot), a delivery whose fit fails at
  the template (`compiler/check_assignable.vl:assignableExpr`), and writes made where stamps do
  not stand at the template (`stampsStand`). Removed by recording each such destination as a term
  unconditionally where stamps stand, as the store sites do.
- The re-check of a generic's body at an instance retypes a member typed at the generic's type
  parameter, and the reads of a slot holding it, without the function set the tag decision gave
  the template (`compiler/emit_classify.vl:letLitHeldTy`); `elabLetSets` banks a literal over a
  parameter only, not one over a lambda or a nested function. FNREP holds such members as closures
  (`compiler/check_fn_tag.vl:ftIdOk`) until the re-check carries decided sets.
- A join of same-shape record literals delivered at a hole is fitted at its own record type at
  the instance, not arm by arm, so where the closed record stores a field differently it is not
  built there and emit has no conversion. Removed when an instance fits a join's hole term arm by
  arm, as a join of differing arms already is.
- A `??` is converted after its join, so its left join is stamped at the non-null destination
  and a list join under it is not built where its arms are: `??` with a list join on its left at
  a list of a union is refused at check or emit. Removed when `??` operands are built at the
  destination, as the arms of an `if` or `match` are.
- `instBoxDeliveriesAt` has the key but no frame, so a join term there reads `elabNodeTy`,
  not `elabNodeTyAt`, and an argument's parameter is not read. Removed when arm-lead runs per
  emitted frame.
- A literal's rep union is the template's substituted, or the template's own where that does not
  close; an adoption only an instance makes has none. Removed by reading it as the box term at
  the key.
- A node minted after check reads its copy source's facts one hop up (`nodeSrcOf`), where
  `boxDstTyAt` walks the carry chain. Removed when every mint records its source's facts.
- The copy a value read holds is found by scanning its delivered type for the copy's index
  (`instReadCopiesInto`). Removed by `holeDeclCstrsBind` walking the read's signature.
- A literal's rep at an instance is read from the adoption terms (`compiler/inst_adopt.vl`), with
  these deviations:
  - A read of a parameter its key delivers at a row is built at that row, a term at the key
    (`compiler/emit_elab.vl:elabReadRowAt`). The elaboration's own passes still hold a literal's
    rep beside the terms (`compiler/inst_adopt_state.vl:instHeldReps`): a held literal whose
    instance type holds open closure lists is built at the type its instance's calls close them to
    (`elabHeldListFacts`, `elabHeldFnLitInstFacts`), where no adoption builds it. They read the
    emit bank (`elabNodeTys`); removed with the bank.
  - A join arm's destination is the join node's type through `tyAt`, which reads the units' type
    record at the key for a join the template's type loses a member of (`{ f: 1 }` beside `{ f: t }`
    joins to `{ f: T }`). Removed when such a structural join carries its join mark.
  - An adoption happens at an instance only where the template's check reached its entry; an
    entry's own gate is evaluated at the instance. Removed when the template records each
    delivery as a term, adopting or not.
  - In a hole function, whose template is checked at one call's pin, a term's closed destination
    may be that pin's, so it is evaluated only in a declared generic's instance
    (`inst_ty.vl:tyAtDeclaredInst`). Removed when every entry records its destination node and the
    term is evaluated at that node's type at the instance.
  - The terms of one value and entry are the template's last, as its own stamps are: a body checked
    again (a re-inferred result) leaves its earlier terms behind. Removed when a body's check
    clears its declaration's terms as it restarts.
  - A reader the adoption answers nothing for falls back to the template's column: `elabStampAt`
    to `nodeStampTy`, `litRepTyAt` to its own-reading and stamp
    steps, `litRepTyIn` to the units' type record at the key. Removed with those readers' legacy steps
    (the delivered read for an unfixed literal, the type record's deletion).
  - A union delivery's term (`compiler/check_assignable.vl`, the `TyUnion` arms of a literal's
    delivery) is replayed by `recordRepTyAdopt`'s arm choice, not the delivery's own; they agree
    only because the delivery's fit term follows it. Removed when the union deliveries are an entry
    of their own, or record no term.
  - A literal delivered at a hole carries two terms, the delivery's `ADOPT_FIT` and its
    `ADOPT_HOLE`, and the later one's stamps stand; the hole's is recorded after the fit term.
    Removed when the delivery's own term records its destination node (the hole), so one term
    remains.
  - `litRepTyOneClosed` reads the keys of the literal's innermost instanced function, not every key
    whose evaluation holds it, so a literal of a nested function an outer key's walk reaches is
    not asked there. Removed when the evaluation indexes the keys it stamps each node at.
  - The units still stamp the type record of a built literal (`builtTyStamp` under
    `elabCapLive`), and no rep: `repStamp` and `repStampUnion` record only an instance's evaluation
    of its terms. A keyed call's and a held read's stamps (`repStampKeyedCall`,
    `repStampHeldRead`) are read at the instance only through the template's stamp. Removed when
    a built literal's reader takes its term at the key.
  - The evaluation reads node types through `tyAt` while the elaboration is still running, at the
    end of each instance's walk (as the deleted record was banked); a type the run settles later
    is not seen. Removed when `tyAt` answers from substitution alone.
- Two delivery reads do not go through the reach. A literal no item fixes, in a call that
  reaches no instance, is read at the callee's own closed type (`instDeliveredAt`). A call whose
  value is a generic function its instances leave open is decided at the type its destination, or
  the calls through its `const`, give (`elabCapValueTy`), which the elaboration banks while the
  read takes the place class's signature: two producers of one fact. Removed by reading the
  banked decision from the place class, and the argument-at-reach read as one of its edges.
- A value holding a function (a list, record, map or nullable) is not read at its place class:
  its slots keep their holders' reps (`fnTagHeldRepOf`), and the class does not decide a holder
  called at two signatures (a `let fs = [g, h]` called at `i32` and `string`). Removed
  when the class's holder rebuild (`eplHolderTy`) agrees with the holders' reps slot by slot.
- A function read delivered to a call can take the stored default's key (`elabStoredHoleDefaults`)
  where its delivery's binding is lost, so a call through its table thunk reaches the trapping
  body, seen only at run time. Removed by keying such a read at its delivery.
- A lambda a body-refused instance's body holds is still cloned and lowered at its key
  (`monoLamCloneSlots`), and refused at emit. Removed by not walking the body at a refused key.
- A call through a tagged set also has a value-call instance per member, which the reach drops for
  a declaration its arms give (`instCallReachAt`). Removed when the value-call recorder records no
  call whose arms are tagged, making the reach a plain union.
- The call-site type is re-decided by one reader on top of `elabNodeTyAt`, which takes its answer
  only where the two are related by `elabTyWidensTo` (`compiler/emit_capture_frames.vl:callTyAt`).
  Removed by routing a call through `elabNodeTyAt` in `scopeTyAt` and `nodeTyAt`, once a
  binding's held type and the module's interned shapes read a wider built result (`elabRetOf`'s
  built row) as the call does.
- A call through a value reaches a member's instance at its argument types beside the key an
  earlier source gave that member, which can be a hole row's twin key at another signature
  (`instSigInst`). Removed when R4-4 keys one instance per call.
- Per declaration the reach prefers the call's own latest key to the value calls the frame ran, because
  a superseded value-call instance would make `elabCallParamBoundTy` answer none. Removed when
  `elabValCalls` records only a call's latest instance per declaration.
- The functions a callee may hold are read three ways: the arm filter in `instCallReachAt` (the
  template's tag members), `instCallReachFull` (the callee's type at the frame, its own sets'
  members through nullable and union; the arm filter reads only the top-level set) and the member-count guard in `elabCallKeyAt`. Removed by one producer of the
  callee's members at a frame that all three read, `elabCallKeyAt` becoming the full reach's singleton.
- Three readers still answer the instance a call reaches without the reach: `elabWalkKeyOf`
  (`elabCallInstFrom`, then `elabValCallInst`), `eplCallTargets` (`eplCallTarget`, then the arms,
  then every instance) and the value-call read in the walk's call binding (`elabValCallInst`).
  Removed by moving each onto `instCallReachAt`, filtered by declaration.
- A call keyed at an open instance whose closed refinements are reached only through
  `elabKeyRefines` (a helper handed an un-annotated map at the root is keyed at the open instance, and the closed one at the type the map is read at is keyed by no call) reads
  its parameter from the argument's place (`eplValueTy`). Removed when the call is keyed at the
  closed instance, after which that rung is dead.
- A keyless caller reads a callee's `??` join at the template's result hole: the join is pinned on
  the instance side (`compiler/check_operators.vl`'s `coalNodeHole`, re-asked under a re-check),
  and no call binding names it, so the caller's type keeps it open, a loud emit refusal.
  Removed when the join's result is a row each call replays, as the copy's adoption is.
- An adoption replay at a union destination with more than one list (or map) member pins the
  copy to the first, where the template's own check at a closed destination refuses the delivery,
  and replays run in solve-step order, not the template's record order, so a copy a callee's
  argument pins after a join adopts it takes the join's answer. Removed when the replay judges the
  destination as the template's line-up does and the solve walks every row in record order.
- A copy that a value join (`if`/`match` arms) meets at another type after a line-up closed it
  gives the call and the instance two readings of the join's union (an invalid module): the value join is a producer outside the line-up. Removed when the value join's adoption is
  a `BND_ADOPT` row as `??`'s is.
- A copy the call marks (two answers, or an adoption a template frame handed on open) reads the template's type at
  the instance, while an instance value holding it (a list literal's element, a record the frame
  returns) is built at the call's closed answer: a loud emit refusal where master runs, as for
  `const z = [a.xs, e]; const y = b.ys ?? e; return { y: y, z: z }` at the root, or a
  template-frame caller `g(p) { return f({ xs: [p] }, { ys: [7] }) }`. Owed as T6.2's check refusal
  at the call: removed when the line-up judges a destination holding the source copy and
  the list literal's element join records `BND_ADOPT`.
- A root copy the program's end marks (`adoptRootReplay`, `adoptRootReplayLate`) is unbound from its
  row while the call's type stays built at its closed answer: a loud emit refusal
  (`convert i32 -> str`) where the check could see the clash, which T6.2 owes as a check refusal at
  the call. Removed when the line-up's clash, at the call or at the end replay, is T6.2's join refusal at the call
  rather than a mark.
- A call's copy is pinned from a write, argument or return twice: by that row's own rule and by
  its `BND_ADOPT` row, both through `instAllocPinFrom`'s one line-up. Removed when those rules keep
  only their assignability judgement and `BND_ADOPT` is the one row that pins a copy.
- A maker in a recursion group of two or more reads its members' results unrebased
  (`instFrameAllocsRebase` leaves a group alone), so its fact is decided per member, not in the
  group's fixpoint, and every call reads the template's row. Removed when the group's fixpoint
  decides the fact over its members' rebased results.
- A lambda, or a function read as a value (`{ m: mk }.m()`, `const f = mk`, `use(mk)`), whose
  result holds its own allocation is no maker (`ikCalledOnly`): it is one value every holder
  shares, so every call reads the template's one row, and two calls at two types are refused at
  the check, as a hole function's are not (`const f = id` and `use(id)` run). Removed when a value
  read keys its maker at the read's own copies (`compiler/check_assignable.vl:instReadAllocTy`).
  Dropping the guard alone does not finish the corpus oracle (repro: delete `&& ikCalledOnly(fnIx)`
  at `compiler/check_inferred_return.vl:finishInferredReturn`'s `ikResultAllocNote` call,
  `scripts/refresh-compiler.sh`, then
  `vl test tests/vl-oracle`).
- Two values a frame names apart (two bindings declared with an empty container, or two copies of
  calls it makes) that meet at a join or two returns take one answer per key only where a write
  ties them, so such a frame is no maker (`instFrameNamesOneAlloc`) and its calls read the
  template's one row; the same join in a hole function is refused at emit. Removed when a join's
  destination at an instance is a term the join's sources adopt.
- `instAllocSolvedNote` reads whether the frame holding a call has an instance per binding
  (`ikGeneric`) while that frame's own maker fact is still unwritten, on the pass that decides
  it: a call in a maker's body is sited as a keyless frame's there. Removed when the siting reads
  the frame's allocations (`instAllocsOf`) rather than its fact.
- The program's end pushes an allocation's default onto every copy no call's write settles
  (`defaultOpenHoles`), and a list template's first callee write onto the template itself
  (`calleeWritePin`), rather than asking whether each call solved it; a copy asks its minting
  call's write (`calleeWritePinCopy`), and the scope's default walk settles a row a callee's write
  fixed at that write (`defaultOpenHoles`); a root call's open binding is read at
  `elabHoleContainerClosed`'s default; and
  `flushUnfixedReads`, `flushOpenArgMaps` and `flushNullOnlyLits` read the template alone. Removed
  when the end asks each call's copy, the root asking its call's copy like any keyless frame once
  the late tag rows that settle exposes are fixed, and a root call's argument is read at its key.
- A nested function's allocations are its encloser's frame entries, so one called twice in one
  call of its encloser shares one copy. A hole-free one's allocation (`() => []` pushed at two
  types) and a keyed one's forwarded a hole (`(h) => h([])`, `(y) => a([])` handed to a callee)
  are entries no key binds. Removed when each nested function's allocations are entries of the key
  that solves them;
  `judgeFnArgHoleCalls`'s instance copies and the operator and index call sites' `callBindNote`
  read the binding unrebound; and `holeBindOpenInsts` merges instances by `tySame` apart from
  `holeBindPush`'s rule. Removed when every hole binding is minted under the call's copies.
- A frame with an instance per binding defaults its call copy (`$al.<call>.<node>`) before the
  key's write, so a hole callee's write at a non-default type is refused. Removed with
  the key's solve of its call copies.
- `substLeavesOpen` tests "holds a named allocation" and "reaches an empty hole" over the whole
  member, so a member holding a closed allocation and an unnamed foreign hole is written. Removed
  by one walk asking whether the member reaches an open slot of a named allocation.
- The return-set re-join (`substRejoinApart`) keeps a hole member apart under rule 1 too, where
  `refoldJoinLive` re-folds it. Removed when both readers take one predicate.
- A call with no row yet (a pass before any row exists) still takes its type from a re-walk of
  the callee's body at its parameter bindings alone (`directHoleBodyRet` → `holeLamRetAt`), which
  carries no allocation entry. Removed by passing the call's `$al` entries through that vector.
- A call's pinned copy whose substitution at a re-check's key still holds a hole or a type variable
  (a pin from a nested lambda) is minted open at the re-check, and nothing pins it. Removed when the
  re-check's environment binds every hole the template's pin names.
- A function value delivered to a hole the callee calls, in a frame with an instance per binding
  (`app(ret, h)`, `const g = ret; app(g, h)`, `app(q.f, h)` in `site(h)`), is keyed at the check
  but its callee's instance is not: the elaboration gives the call no key where an argument holds
  a tagged set (`elabDemandFrom`), so the callee's body is built at a slot no demand keyed and
  refuses. Removed when that delivery is keyed (FNREP R2).
- The open instances a delivered value's call replays are those whose arguments the callee hands
  on as they are, by position (`holeBindOpenInsts`, which skips a call with named arguments or an
  argument whose type is unknown); a hole the callee wraps in a lambda (`f((a, m) => h(a, m))`)
  or hands to a forwarder in a template frame (`app2(g, h)` calling `app(f, h)`) is not
  replayed, so the key leaves the read's copy open and the default refuses at the check. Removed
  when the replay follows the hole through the callee's own calls (`holeBindForward`) as the
  concrete instances do.
- A key minted with no call row is completed at its run's end with the entries its frame's own
  steps leave unpinned (`instAllocSolvedAt` replays only those, so a callee body's pin or a
  nested call's copy is not seen): each entry the run closes, an own one at its container's type
  and a call's copy at the copy the run held, is bound on the key and the keys nested under it,
  and the key is spelled by it (`compiler/inst_built_row.vl:instRunEntries`, run first by the
  run-end adoption bank, `compiler/inst_adopt.vl:instAdoptBank`). An allocation a line-up marked at
  any call (`instAllocCopies`, `adoptDisagree`) stays unbound. The completed spelling is written to
  the key index from `inst_built_row.vl`, only where it is free; a key nested under k gains the
  entries but keeps its old spelling, so a later call at its completed spelling mints a duplicate.
  Removed, with the extra spelling and the completed bindings, when the key's solve is the call's
  solve.
- A builtin `.map`/`.filter` whose un-annotated lambda's parameter still reads its own hole or a
  slot variable, over a call's or read's copy of a per-binding allocation or a list whose element
  is a slot variable, is refused at check
  (`compiler/check_narrow_flow.vl:refuseSlotElemMaps`): the lambda is keyed at the root, not under
  each key that solves the list, so it would be built at a default. Removed by INST I3 with the
  lambda keying below, which keys it under its enclosing instance.
- `compiler/emit_elab.vl:elabCanon` admits every allocation entry a demand carries, not only those
  the declaration's frame or a frame nested in it allocates (`allocEntryIn`): a lambda keyed off
  its encloser's chain (a builtin callback's, gap below) carries the enclosing allocation only in
  its own row. `compiler/check_relate_core.vl:linkedRowsAt` drops such an entry where the parent
  binds it alike. Removed with that gap's lambda keying, after which `allocEntryIn` alone admits
  an entry and the drop is deleted.
- A list callback lambda over a function's allocation returned through a function handed as a
  value (`[app(ret, h)].filter((o) => o[0] == o[0])`, and `.some` and `.find`) is refused at
  check: the lambda's result is not inferred (`cannot infer a return type`), where the emitter
  refused it before. Removed when the lambda's result is read at each key.
- A container that is itself a call's argument is an entry of the frame's list, so the call's own
  copy solves it (`a.push([])` then `a[0].push(x)`), but is no per-binding site: it mints no slot
  variable, and the delivery types it (`compiler/check_relate_core.vl:instArgBare`). A call through
  a hole value of the frame is the exception, whose result's writes pin its copy (a derived
  element's `push`, a map or set slot's write); a call
  through a field (`o.f([])`), a call's result (`h(x)([])`) and two containers into one call are
  refused. The mark is made only where a call through a hole value seeds its
  argument (`checkCallNodeGo`); removed when every argument delivery marks its container from its
  destination's type.
- `compiler/arrow_sites.vl:arrowUnwrittenAt` defaults an unwritten list's element without asking
  `openSlotsToVars`, a second producer of a container's type in a key's result entries; a key
  that binds the allocation first reads its copy instead. Removed when it leaves a per-binding
  allocation slot open.
- A call's or key's copies share a slot only where a row-level hole link records the join
  (`compiler/check_assignable.vl:instFreshCopyIn` reads `holeLinkClosure`): lists in record fields
  joined element to element (`tyLinkOrPinElem`) are not shared, a map linked at its key alone
  shares its value too, a batch is not seeded with the entries the key already binds, and
  `instKeyEntryTy` mints its copies one at a time. Removed when a copy's slot is shared by the
  template slot's hole root, as `holeLink`'s union-find joins it.
- A literal its instances share is split into per-instance rows only where they build it at
  different ref-list kinds (`compiler/inst_lit_rows.vl:arrLitInstRowsSplit`); a struct-element
  literal has its own per-instance arm (`compiler/emit_collect.vl:arrLitInstElemRows`) over another instance-type reader,
  and instances of one kind but different rows take the single row. Removed when one enumeration
  keyed by the instance's row interns every split, the struct arm folded into it.
- `instKeyAllocs` keeps a call's copy no write closed where the key's own solve answers nothing,
  in place of that solve closing the entry at the default itself, and `instRunEntries` leaves such
  a copy unbound, so the frame's default read decides it there: two places decide the default, and
  an unwritten `Map()` a maker returns inside an un-annotated function's instance is closed by
  neither. Removed when `instAllocSolvedAt` answers every entry it is given, its default included.
- A key's allocation solve replays only the rows its frame owns (`instAllocSolvedAt`, strict
  ownership): a pin recorded at module scope against the frame's copy (the root calling a closure
  the frame returns), a row owned by a type-test arm (`bndArmOwner`), by another member of a
  recursion group, or by the top level for a nested declaration called off its chain does not pin
  the key's copy. Removed when those rows are recorded against the frame whose allocation they pin.
- A literal no item of which fixes its type (an empty list, or a list or record holding only such
  literals) is read at the arm of its delivered type that fits it ahead of its template type,
  because the check closes the template at one call's pin (`compiler/emit_elab.vl:elabTplTyAtIn`).
  Removed when such a literal, and a list or record holding only such literals, takes a per-call
  copy as an allocation does. A literal argument's own instance type is that delivered read
  (`compiler/inst_delivered.vl:instDeliveredAt`), at the parameter it binds: for a method call,
  the one after `self`.
- A literal's stamp and the row the record solve notes a call built at (`callBuiltRowOf`) are
  read under the instance's key (`compiler/inst_built_row.vl`: `instStampAt`,
  `instKeyBuiltRowOf`). The record solve reads each hop's allocations through that call's row
  (`callBuiltTy`), so a noted row names only its caller frame's allocations, and emit reads it in
  the frames the call reaches the instance from (`instCallRowAt`). An allocation of a frame off
  the key's chain that substitution leaves in place reads as none, never at its default
  (`elabSubstClosed`, `instTyHoldsAlloc`): no key on the chain can bind it. An unbound
  allocation of the key's own chain is the frame's default (the gap above), and one a binding
  brings in is that binding's answer. Three deviations remain:
  - A hole pin row is still a co-writer of a call's key, completed from the call's row or its
    frame's key before the drain reads it (`instHoleRowComplete`, sources 1 and 2, beside the
    mint's source 3 in `instKeyAllocs`); a row pinned at the root takes
    the call row's entries as they are, so a row holding an open one mints no key and the call is
    keyed under each instance of its frame; a row pinned in a frame takes only the entries that
    close there. A derived hole's answer only joins a row its binding's direct pins opened and opens
    none (`compiler/check_elab_cap.vl:elabHoleDerivedPinNote`), since a read of a template column
    is no instance of its own. Removed when the drain reads the call's key
    (`elabCallInstFrom`) instead of minting one, and `elabOneKeyCheck` holds for every call.
  - A frame nested in a declaration on the chain counts as on it, so an allocation of a nested
    declaration with an instance of its own, unbound at the outer key, reads at its default.
    Removed when the test takes a nested frame only where it has no instance per binding.
  - A stamp holding a type variable is read as the template's (`instStampAt`), because
    substituting one lost a `null` to nullable conversion. Removed when stamp substitution handles
    a generic stamp.
- A re-check at a key whose binding lacks a group entry binds it at the re-check's own copy of
  the call the entry names (`instKeyEntryTy`), a second source for the entry that the group
  replay then pins. Removed when every re-check key binds every group entry.
- A row a call moves out dedups by allocation cell (`noteArgCstrCellAt`, `tyEqSameCells`) only
  where the callee is in the frame's recursion group (`instGroupCall`); other moved rows dedup
  by holes, so two calls' equal-looking copies can merge. Removed when every moved row dedups by
  cell.
- A node read (`elabTplTyAtIn`) substitutes with `elabSubstOpen`, without the off-chain test stamps
  apply (`instTyHoldsAlloc`), so a node holding an allocation of a frame off the key's chain reads
  at its default. Removed when the node read applies the same test.
- A callee body not yet typed when another body first calls it gets no copy at that call. An
  allocation's copy is pinned only by a write, a builtin method's argument or a call's argument. Removed when a callee's copies are minted at the call that first types it.
- A function read by name and held in a `const` alias or a list element is typed at its copy
  (`instReadAllocTy`), but the emitter builds the value's instance from the declaration, a loud
  refusal. A record field read is keyed where it is called (`instKeyAllocs`). Removed when
  the emitter builds a held value's instance at the read's type.
- Readers in emit_mono and emit_elab that ask `tyHasTyVar` whether a template type varies by
  instance still miss a type that varies only through an allocation. A hole lambda called directly
  on a frame allocation (`const f = (o) => o[0]; f(r)`, an alias of it, an immediately called
  lambda) is keyed at its call at the template allocation and refuses; a lambda over a callee's
  returned allocation (`[ret(h)].some((o) => o[0] == o[0])`) is keyed at no instance, since its
  hole row's element is open at the template. Removed when those readers ask `tySubstOpen` and a
  call's key substitutes its enclosing instance's allocation entries.
- An instance's units still write an `is` test's `isVarTyIx` column, now by the template's
  rule (`isTestedAt` at no key), and its dead-arm path asks `isFixedListApartAt` at the
  key; a reader the evaluator leaves without an answer falls back to that column. Removed when
  every such reader takes the test's verdict at the key.
- A call through a parameter a key binds to a function set (a per-call fact,
  `compiler/elab_facts.vl:elabFactNote`) has no type at the instance by substitution: its template
  is a hole the key binds open, and the members' agreed result is only in the fact, which
  `elabNodeTy` does not read. Removed when the call's term is evaluated through the set's reach
  from that fact.
- The null test's re-read that the `??` and `?.` desugar mints (`compiler/emit_rewrite.vl:drwNarrowedClone`)
  carries its source's storage and, as its arm, its own type, `nonNullTy` of the source's; over a
  hole or a type variable that is the source's type itself, so at a key binding it nullable the
  re-read reads with `null`. Removed when the desugar records the null test as the re-read's term
  (over a hole, the `HD_GNOT` remainder).
- A narrowed read records its test only for a positive `is` test. A read an `else` remainder, a
  `==` or `!=` test, a `match` arm, a write's re-narrowing or a list-union rewrite types is read by
  substitution of its storage and its own type (over a hole, the `HD_GNOT` remainder) or, at a storage entry, at the
  meet of the binding and the arm (`elabRepReadTy`); where the instance narrows otherwise, the
  read is open or differs (census group C7). A test whose operand an instance types with no fact
  (an `else` remainder) takes the read's storage. Removed when each narrowing records its term as
  the `is` test does.
- An unwritten list's vacuous pass of a list test (`isThenCase`'s open row) reads the template's
  arm, not the list's own row: a `for`'s variable over the read keeps the template's element
  type (an element or field read follows the read), and only the read itself would move. A slot
  read of any other read (a capture cell's minted element read, a binding term) keeps its
  template's slot; widening the projection to every object read moves a capture cell's refusal
  (`generic-captured-hole-lambda-two-instances.vl`).
  Removed when a node typed from a narrowed read is itself a term over it. The same holds of a
  node derived from a binding term: only a direct child's root hole is seeded, so `(v + 1) * 2.0`
  and `v + u` with `v` and `u` at two widths stay open; removed when a derivation row is evaluated
  at each operand's own instance type, as `isThenCase` is.
- An open `match`'s S7.2 refusal reads the units' record of the lowered `if`'s first
  test operand (`compiler/check_match.vl:matchPinScrutCheck`). Moves to a per-key check of the
  scrutinee's type, as the brand rule's is, with INST I3.
- The instance states S7.2's kinds as `compiler/check_match.vl:matchScrutKindOk`, beside the
  template's dispatch in `checkMatchExprAtScrut`; one predicate once that dispatch reads it.
- A compound or postfix index operator on a type parameter (`v[i] += 3`, `s += v[i]`) lowers
  from the template's shared node, which names one declaration, so at two declared types of one
  layout the keyed-apart instances are refused at emit. Removed when the monomorphizer resolves an
  operator per instance at a compound index's read and write as it does at a plain one.
- A function value read inside an instance and handed to a higher-order generic is keyed by that
  callee's called-member entry, which spells no declared type, so the two declared types'
  instances of a pick-holding function share one value instance. Removed when a called-member
  entry spells the declared type of a pick-holding member, as `elabKeyOf` does for a binding.
- T10.2's brand rule at an instance key is reported only once the program otherwise checks, since
  the keys are enumerated at elaboration. A key judges a union only where its chain of enclosing
  instances binds every parameter it names; a nested generic called through a value its encloser
  made is keyed under the traced creation frames (The parent, above). A declared generic's default
  key at an unwritten empty list is a guess, which reports nothing, where a hole function's is the
  program's and is judged. Removed when a declared generic's default key is the program's as a
  hole function's is.
- A call through a value whose creation `instMadeFramesOf` does not trace (a value `if` or `match`
  choosing between two maker calls) keeps its demand unkeyed, so a nested declaration it
  reaches is neither judged nor built per encloser instance. Removed by a flow edge from each arm's
  value to the join, as a `let`'s write draws one.
- A value delivered at an annotated function-typed parameter (`elabDemandFrom` with an argument
  node), or at a type-parameter-typed parameter and called in the receiver's instance, is not
  recorded with a call, so the nested declaration it reaches is keyed under no encloser instance.
  Removed by recording that delivery with the call that receives the value.
- The creation frames are may-flow (The parent, above): a `let` reassigned between two makers, or a
  generic forwarder keyed once for both, keys the call under both, so T10.2 may judge a union no
  run forms. Removed when a call's frames are read per value, flow-sensitively.
- `compiler/emit_elab.vl:elabHandedNote` keys a nested declaration an instance's call row reaches
  off its encloser chain under the callers that hand the value on, a second producer of that
  demand's frames beside `compiler/inst_made.vl`, which the same row also feeds. Removed by
  deleting the caller walk once the replay covers its rows.
- An instance's body is checked once, by its units (`instFrameCheck`), in the bracket
  `compiler/check_assignable.vl:monoRecheckBegin` opens without walking the body. Its gaps:
  - A `Map()` or `Set()` is answered at its copy only as a call's argument; elsewhere its unit
    checks it at its open type. Answered everywhere, a value `if` joining a `Set()` and a `Map()`
    into a binding handed to a call builds both arms at one member, a wrong value. Removed when a
    unit's join reads each arm at its own copy.
  - The diagnostics raised when the units' scope closes (an unfixed binding's) are not the
    instance's, which are read before the bracket closes. Removed when the units' scope closes
    before the instance's diagnostics are read.
  - `compiler/emit_elab.vl:elabLetSets` is banked from the units' record for `elabTplTyAtIn`'s
    other readers (a nested frame, the emitter) beside the units' own `let` check: a written
    `let`'s set at a key is the join of its writes' there, which no term evaluates yet.
- Liveness at a key (`instLiveBank`) has these gaps:
  - The shape dead set (`LIVE_SHAPE`, `liveCuts`) repeats the IR's arm choice
    (`ir_build.vl:shapeChainExits`, `shapeTestConst`) rather than the IR reading it. Removed when
    `ir_build` reads `elabShapeDeadAt` (shape-walk).
  - A value `match` arm's pattern and a `while` condition bank no liveness, so their arms are never dead
    at a key. Removed when the IR builder reads the arm choice per test and key (shape-walk).
  - A verdict written by a check that a rollback undoes at the bracket's own quiet depth, or by an
    adoption term evaluated under `elabCapPush`, stays written. Removed when the verdicts roll back
    with the checker's marks.
  - A diagnostic anchored outside the declaration, such as a callee's or one with no anchor, is
    graded by that anchor, not by the node of the declaration that raised it. Removed with per-instance
    diagnostics from units (INST BANK).
  - The emitter folds a test's answer at an instance from its own operand type
    (`compiler/emit_plan_union.vl:monoStaticIsResult`), not from the verdict. Removed when it reads
    the verdict.
- A storage-keyed parameter's declaration node carries its declared type as its template, so
  substitution reads it as every instance's. Its read at an instance takes the record, else the
  storage entry on its key's chain (`compiler/emit_elab.vl:elabRepBindAt`) where the record is
  missing or open (`compiler/emit_elab.vl:elabRecOrStorage`), and the frame read routes it there
  by that entry (`compiler/emit_elab.vl:elabTyRecorded`). Removed when the declaration's template
  is its body term `readonly $E[]`, evaluated at the key (term-first). The emitter's held-type
  read (`compiler/emit_classify.vl:exprStoredRepTy`), the argument storage
  (`compiler/emit_elab.vl:elabArgStorageTy`) and the element variables' binding
  (`compiler/emit_elab.vl:elabStorageVarBinds`) read the same chain; `elabOneAt`'s entry
  parameters with `compiler/check_elab_cap.vl:elabCapEntryParamIs` still read the key alone, and
  each moves onto `elabRepBindAt`. A hole lambda handing the encloser's storage-keyed parameter on to
  another storage parameter is refused (`convert list -> i32`) though the argument's storage reads
  the chain; the refusing reader is not yet located,
  and the gap closes with the term-first template.
- The emit half still reads the units' banked record (`elabNodeTys`): the emitter's reader
  (`compiler/emit_elab.vl:elabEmitNodeTy`) prefers it where it is closed at k, the template's term
  at k where it is open, and the checked type substituted where k recorded nothing or the emitter
  retyped the node since, and `compiler/inst_ty.vl:tyAt`'s derivation (adoption's join
  destinations) reads it the same way. That derivation moves once the template's term at the key
  answers what the record does for: a value join (`if`, `match`, `??`) of open arms, whose
  template join names no instance's and whose members keep the arms' order; a literal beside an
  open arm, at its width there; a method or function field read off a hole receiver; a record
  read at its declared name; a list slot a test narrows; a lambda in a tagged set's list; and a
  hole parameter read as a union of its callers' types. A read off a receiver the template types
  at a variable is already its term at the key (`compiler/emit_elab.vl:elabFieldReadAt`): a field
  read the receiver's field there, a loop variable the iterable's slot there, and a narrowed read
  the member of its storage there that its value there lands on (`writeMemberTy`).
  The rest are removed by the emit half's step. Mono's reader (`elabInstNodeTy`) still
  substitutes an open record; removed when mono reads `elabNodeTy` (or the term) and
  `elabInstNodeTy` is deleted. The plan's read-time reads (`eplBoundOf`, `eplArgTy`,
  `eplFrameResult`, `eplHolderTy`, and from `eplRebuildLeaf` `eplFrameMember`, `eplUnderFrame`,
  `eplAnyFrameInst`) still read the node at the key, so a term evaluated through `eplValueTy`
  can re-enter itself there: `eplBoundOf`'s memo cuts that path, and the others have none.
  Removed when they read template types under the key's binding, as the build does.
  A literal's width is the template's under substitution, a derived hole (`HD_LITW`) or its default ([`hole-infer`](../hole-infer/README.md) names the positions); the
  record is the template's term at the key for every node whose template holds it (a literal,
  and the list, record or join holding one), and for a join the template keeps apart (a
  join-marked type; `compiler/inst_lit_width.vl:elabLitWidthBank`), where it closes, its
  destination closes too, and a literal's value fits it. One place keeps the re-check's width: a
  width whose destination does not close at the key (a call through a value keyed at one member's
  own signature), where the template answers the literal's default rather than the width the
  call's dispatch delivers it at. The re-check's own join must equal the template's substituted;
  nothing checks it until I3.
  The record still types a node whose template type is a hole derived from a
  call's result that `compiler/inst_ret_credits.vl:elabReturnCredits` does not credit
  (`compiler/emit_elab.vl:elabRetHoleRecGate`, through `elabRecordDecides`): a hole function a
  set's call hands back, whose call through it reaches no one instance. Removed by a producer that
  keys such a function at the call through it. A node of a nested hole lambda read at its header's key is open under
  substitution: it is typed only at the lambda's own key. That key's parameter rows come from the
  header's key only where the lambda is delivered at a hole that closes to a function type there;
  elsewhere they fall back to the lambda's own call demands (a curried inner lambda, a nullable or
  union arrow, a record or list literal, a hole or generic callee instance, a declared hole
  function in between, a loop variable). The units walk the body with the first check's
  statement steps (`compiler/check_narrow_flow.vl:bodyWalkOpen`) and keeps its own clobber ledger,
  but its loop does not set the statement block (`chkStmtBlk`) or the return-tail flags
  (`retTailPos`, `markValDiscard`, `spineAt`) the first check's does.
- Legacy: an A-infer-null hole nothing filled keeps its template type `TY_OPEN | null`; the checker's
  answer, the `null` type, is only in its side list (`compiler/check_null_holes.vl:letNullHoleUnfilled`),
  which the reader answers for the declaring `let` (`compiler/emit_elab.vl:elabTplTyAtIn`). A node of
  another kind the hole types (a record field, a list element, a return) reads open. Removed when
  `flushNullHoles` closes the hole's own row to `null`, so every node it types reads that.
- Legacy: a nested declaration reads an encloser's hole through a read narrowed out of storage
  that names it (`compiler/emit_elab.vl:elabSubtreeReads`), so it is keyed under the encloser's
  instance (a test decided per instance, above). Removed when the per-encloser split reads the
  bindings `instNestDeclare` declares at the encloser's key, not a type-variable name in the
  declaration's subtree.
- A refusal the template derives from a per-instance narrowing still stands: a `match` over a
  field read narrowed by a layout `is`, in an un-annotated function called with an `A`
  (`{ n: i32 | string }`) whose closure loses the field. And a field read of a binding one
  instance narrows by name to another layout is read at that layout (`narrowed read`), a
  union-of-slots read. Removed when the checker's narrowing is keyed per
  instance (INST I3).
- A declaration holding a test decided per instance raises no dead-test warning, nor the
  impossible-test finding, for any test in it, a closed operand's included; a test checked before
  the flagging one is still decided by the template. Removed with the legacy reader below.
- Legacy: in a test decided per instance a node's type is its instance's re-check record
  (`compiler/emit_ty_canon.vl:nodeTyInOf` through
  `compiler/inst_tpl_answers.vl:tplTyAnswers`,
  `compiler/emit_classify.vl:readTypeVerdictGo`); where the instance recorded none, or a pass
  retyped the node since, the read takes substitution as master's reader takes the column. A reader of the template's stamp or column that bypasses `nodeRepTyAt` and
  `nodeTyAt` (`nodeRepTyIxOf`, `nodeTyIxOf`, `fnInferredRetTy`) still reads the template there. A
  name read's narrowing there is its record against its binding's
  (`compiler/emit_elab.vl:elabNarrowByDeclIn`), which a record `as?` or `as!` over an open operand
  also needs: its value-fit rewrite (`compiler/check_operators.vl:castFitAt`) is decided by the
  instance's re-check alone, and records no term. A record `is` on a hole records its then-face as
  the read's test, so the term is in place; the record is still read because a read at the
  instance's slot is delivered unconverted into a place typed at the template's union. Removed
  when delivery converts a read from the slot it is built at, and the cast's rewrite records its
  test as the `is` does; the clone's read with the clone.
- A narrowed read of an un-annotated binding stored at its initializer's slot is typed at the
  template's narrowing, not met with that slot as a storage entry's binding is (`elabRepBindAt`'s
  `gen`); its `is` storage is the slot, so an arm the slot excludes is refused (`narrowed read`).
  Removed with the delivery step above.
- A name read the template records as unnarrowed, which a pass then minted or retyped narrower
  than its binding (a union rewrite's receiver read in mono's clone of a declared generic), is
  narrowed at an instance where its type there differs from its binding's
  (`compiler/emit_elab.vl:elabNarrowByDeclIn`): a reader deciding from two columns what
  `noteNarrowedRead` records. Removed when the pass that mints or retypes a read records its
  narrowing (`narrowedFromTySet`).
- A field or element read whose storage the instance cannot name reads unnarrowed where its arm is
  dead at the instance, or its object's read there is known and names no such slot (a `.length`);
  any other such read is refused (`compiler/emit_elab.vl:elabNarrowTermIn`). A template narrowing over
  no variable or hole is every instance's, outside a storage entry.
- A `match` type arm's binding in a declaration holding a test decided per instance is read at the
  type as written, where an `is` keeps the binding: a `match u { B => ... }` on a hole `u` called
  with an `A` traps.
- Legacy: a list `map` or `filter` loop over a callback value is keyed at the value's built type
  (`compiler/ir_build.vl:mfLoopSig`), but its plan still reads legacy's per-node key
  (`compiler/wasmEmit.vl:mapFilterPlanOf`): its refusal when that key is not interned, the null-unit
  test (`mfNulUnitToRef`) and the open-parameter refusal (`MF_CB_OPEN`) follow a binding to its
  initializer at the read node, and a value whose built type is open or names no interned key is
  keyed by that reader. Removed when the plan takes the builder's key.
- Legacy: a non-generic nested declaration's slot under a header, called or read as a value, is
  its frame-local clone on mono's parent chain (`compiler/inst_ty.vl:instHeaderFnSlot` /
  `instHeaderDeclSlot`); removed by INST I2 when headers build nested slots. A function value's
  read the elaboration leaves open at the header takes its destination's type (`dstTy`,
  `compiler/ir_build.vl:dstTyAt`) as its signature in `compiler/inst_ty.vl:instHeaderValueSlot`;
  removed by [`fn-family`](../proposals/fn-family.md), since a value called at several signatures
  has no single key. `mapFilterRhs` and `tagSetCloKey` pass no destination, so an open callback
  or arm there declines. A value read no
  key names is the family member the header keys at the read's signature
  (`compiler/inst_ty.vl:instFamilySlot`, over `elabFamilyKids` and `elabReaches`), or for an open
  read the one member the header reaches; both removed by [`fn-family`](../proposals/fn-family.md)
  step 2. The IR's call and value builds
  share `instHeaderFnSlot`, but `instHeaderCalleeSlot` and `instHeaderMemberSlot` (the legacy
  emitter's return-rep and print-arm readers, and UFCS member calls) still read the key alone;
  removed by INST I2.
- Legacy: a pin's judge writes the template's null-leaf stamp at that pin's type
  (`compiler/check_fit_rules.vl:stampNullLeaves`); removed when an instance records its own null
  stamp.
- Legacy: other adoptions retype a node outside `litAdoptTyNote`: a numeric literal's width per
  instance (`compiler/check_elab_cap.vl:adoptTyNote`), a built literal
  (`compiler/check_fit_rules.vl:builtTyStamp`), and the column alone for a float or radix literal
  join (`compiler/check_relate_core.vl:joinFloatLitTails`, `compiler/check_fit_rules.vl:radixLitAdoptWidth`, which an instance's re-check never writes)
  and a `??` filling a hole (`compiler/check_relate_core.vl:fillCoalHoleNodes`,
  `compiler/check_relate_core.vl:fillJoinRebank`), and a function-value join, `??` or fresh lambda
  (`compiler/check_assignable.vl:fvaAdaptJoin`, `compiler/check_assignable.vl:fvaAdaptCoalesce`,
  `compiler/check_assignable.vl:fvaLamFreshAt`); removed by INST I3.
- Legacy: an optional call's guard whose receiver an instance closes with no `null`
  (`compiler/inst_ty.vl:optGuardRecvClosed`, read by the type reader and the lowering) is lowered as
  its call by each IR position that asks (`compiler/emit_plan_null.vl:optGuardCallOf`: a valued
  `if`, a tail `if`, a printed union, a chain link); the legacy emitter never asks. Removed by INST
  I3's substitution build, which builds the instance's node, not the template's guard.
- Legacy: an arm of a call through a tagged set takes its member's signature result at the
  site's argument columns where every variable in it is bound by the enclosing declaration's key
  (`compiler/check_relate_core.vl:memberRetTermAt`). An instance walk re-types the arm's column with
  its own closed result, and an arm whose result holds a variable that key does not bind (a
  function value handed in, which fn-param-key still keys at its own open type) keeps that result
  (`compiler/check_fn_tag.vl:ftArmBind`); removed by INST I3.
- Legacy: a hole function's result at a pin is re-joined from its returned values at the pin's
  types (`compiler/check_relate_core.vl:bodyRetTyAt`), a second producer beside the template's
  term; it declines where the values that differ are not all scalars, because a record or list
  join does not commute with substitution. Removed when the template's join decision is read at
  the key (INST I3).
- Legacy: a dispatch arm's callee is typed at its set's leaf type, set included
  (`compiler/check_fn_tag.vl:ftArmBind`), so a reader of the callee's type sees the whole set;
  `compiler/check_elab_cap.vl:elabCalleeTargets` reads the name's declaration instead. Removed when
  the arm's callee is stamped at its member's own signature, or by INST I3.
- Legacy: `compiler/emit_elab.vl:elabSetCallRows` still selects a constant
  list element's hole function and reads an open parameter's actual arguments
  through `elabParamArgTargets`. INST I2 removes both selections when the
  callee type's set records the exact functions reached in those frames.
- Legacy: mono clones and re-checks each instance and re-runs collect passes over what it minted,
  and the IR builder builds from the clone (`compiler/emit_mono.vl:monomorphize`); removed by INST I2
  for declared generics and INST I3 for hole functions.
- Legacy: mono's walk visits only the bodies holding a generic, a name bound to one, a concrete
  higher-order call, a tagged arm or a function-holding or open value
  (`compiler/emit_mono.vl:monomorphize`), and every body when the elaboration keyed a callback
  (`elabCbAnnKeyedAny`) or a reached node was minted after the write index; its generic half goes
  with INST I2 and I3.
- Legacy: two producers build a hole lambda's instances, split by how it is reached: the call walk
  for a direct call, and a signature demand for a reference no unit serves
  (`compiler/inst_sig_demand.vl:instSigDemands`), which mono instances; removed by INST's one
  builder, where every instance of a declaration is built from its key by one producer.
- Legacy: a key with no unit of its own is served by a sibling's unit at the same parameter types,
  a twin-key fallback (`compiler/inst_sig_demand.vl:servedAtSameTys`, and
  `compiler/ir_fnrep.vl:memberUnitAtTy`'s lookup by equal parameter types): two keys of one
  declaration at one set of parameter types stand where one should; removed by the same one
  builder, with one key per declaration and parameter types.
- Gap: a key reader handed no result pin (`ret` -1: `eplRebuildLeaf`, `monoBundleNamedPin`,
  `monoCoerceListCbArg`, the `elabHeld*` readers) takes the first key at its parameters, so a
  value whose result alone names a variable, read where its destination's result is on another
  node, keys another instance, so a generic body keys one element instance for every instance
  of the body; removed by INST I3.
- Gap: the delivery of a read's base reaches one list level at a function type, so an element
  read off a nested list or a member read off a record literal is not delivered its destination;
  removed by delivering a read at type D its base at the container whose read slot is D, at
  every level.
- Gap: a callee parameter naming a type variable an earlier argument has already bound is still
  treated as deciding nothing for the delivery, so a list read handed there is not delivered the
  bound type; removed by delivering at the parameter under the bindings the judge reads.
- Gap: the value judge reads as the call's bindings only the destination's and those of the
  parameters written before the argument, guessed from their types rather than read from the
  binder, so a variable a later argument binds is refused; and a call through a value reads
  "open" by name (`compiler/check_statements.vl:tyUnscopedVarFrom`), so an enclosing type
  parameter sharing the name decides it; removed by the binder recording the argument that first
  bound each variable, read by one open-set reader.
- Gap: a call through a value is judged by its destination only, not held open for its result's
  uses as a declared callee's is (`compiler/check_rtp_hold.vl:rtpHoldOpen` reads the
  declaration); removed by holding open from the callee's type.
- Gap: a list literal whose elements are names bound to a generic, not the declaration, is not
  delivered its destination, since retyping it re-keys the name's one instance; removed by INST
  I3.
- Legacy: mono binds the destination's result a second time (`compiler/emit_mono.vl:monoInstanceForReq`,
  `monoBindArenaFullTys`) and keys the instance on it; removed by reading those bindings from the
  elaboration's key, by INST I2.
- Legacy: a declared generic's call the key does not pin takes mono's ladder, which binds its
  type parameters from its arguments and pins its parameters from them
  (`compiler/emit_mono.vl:monoInstantiateCallIn`), the elaboration's key overriding a binding of
  another representation (`compiler/inst_key_bind.vl:instKeyBindTy`). For a declared generic's
  call the ladder has one entry, `monoKeyLadder`, and a keyed call runs none of it; a call's
  explicit type arguments still name its instance there (`monoBindExplicitTyArgs`), until the
  ladder goes. The entry is
  reached for two reasons only: a function value whose representation FNREP has
  not decided (`instKeyFnUndecided`: no key or no entry, a type parameter bound or open at a
  function type, a declared generic's function value at a function-typed parameter), removed by
  INST I2 S5 once FNREP decides it; and one bin the key does not yet answer, refused under the
  `nokeypin` test fault: a binding with no nominal spelling (`never` and `void` spell as
  themselves). S5 returns the legacy emit ratchets (`legacy-emit-lines`,
  `frozen-fns:emit_mono.vl`) to or below S4b's base. A call the key neither pins nor sends there fails as a compiler
  invariant (`monoKeyInvariant`).
- Legacy: a function value whose read at its instance names no slot keeps mono's clone
  (`compiler/inst_ty.vl:instHeaderValueSlot` answers -1, `compiler/ir_build.vl:cloValueFeOf` or
  `compiler/ir_build.vl:mapFilterRhs` declines); removed by [`fn-family`](../proposals/fn-family.md).
- Legacy: which instance a column read answers depends on a frame its caller set in global state
  (`compiler/check_node_tys.vl:nodeTyInstEnter`); removed by INST I1. A read handed a frame takes
  its base type at that frame (`compiler/emit_capture_frames.vl:scopeTyAt`, the union pin
  `compiler/check_union_inst.vl:unionPinReadTy`, an un-annotated lambda's result
  `compiler/emit_fn_ret_kinds.vl:lambdaCheckedRetTy`). Two reads beside it still answer at the
  current frame: a minted copy's fallback to its source (`compiler/emit_elab.vl:elabCheckedTyOf`),
  because a lambda under its header's key leaves its records in the header's frame, not its own;
  and a parameter's annotation fallback (`compiler/ir_build.vl:paramCheckedTy`), which reads as
  legacy's valtype does. A frame of -1 means the current frame.
- The instance key carries storage and delivered-rep entries beside the solved types, so storage
  can split or merge instances. A
  union-member copy is keyed by a `$rep.<i>` entry at its member
  (`compiler/emit_elab.vl:elabStorageEntries`, from `compiler/check_union_inst.vl:unionInstNote`'s
  per-argument note); its re-check decides tests of that parameter as it does a type variable's.
- The checker reads `$E`'s bound directly at assignability, a join, the `print` and `==` operands,
  a bounded callee's bound and rendering; every other use is a constraint adjudicated at the bound
  after the body (`compiler/check_assignable.vl:storageVarCstrsAtBound`). A cast of an element read
  (`q[0] as i32`) records no constraint, as for a declared type parameter, and is refused only at
  emit. Removed when a cast of any operand records its constraint.
- The slot rule (a slot never names `$E`) runs at each store position
  (`compiler/check_assignable.vl:storePinTy` at push, `.set`, `xs[i] = v`, `m[k] = v`;
  `storageHolderSlot` at a list literal's element and spread, a push's spread, a record field, and
  a list assignment's first write), not at the slot's one writer (`compiler/check_types.vl:tyPinElem`,
  `tyPinVal`). A body's write into a list a call hands it (`compiler/check_demands.vl`'s callee-write
  pin), a store into a nested slot already minted (`cnhFill`) and a compound store
  (`compiler/check_narrow_flow.vl:asgReadElemPin`) pin without it. Removed when the one writer
  refuses a pin naming a storage element variable, and each store delivers its value at the bound.
- Legacy: a storage alias's element read is still recognised by its spelling
  (`compiler/check_assignable.vl:fvaCovRead`'s `recCovArgOf` arm). Removed when a storage alias is
  typed at `$E` as the parameter is.
- Legacy: an untagged set and a call inside an instance key at the argument's own open type
 .
- Legacy: a `let` whose instance's tag decision types it at a function set where its template has
  a variable it shares with its seed, there or under it through a nullable's inner type, an
  element, a map value or a field, four levels at most (an un-annotated copy of a parameter, a
  literal over one, or an annotation another value overrides), carries its instance type as a
  storage entry of the instance key, outside the key's identity (`compiler/emit_elab.vl:elabLetSets`,
  written where `elabOneAt` banks the instance's types); removed by FNREP R4. A binding
  typed structurally (a hole function's own type), or whose variable sits above the set (`let r =
  a` with `a` holding a record of a set), has no variable at the set and takes no entry; a union is
  not walked. The slot facts (`compiler/emit_elab.vl:elabSlotTys`, read by `elabSlotTyAt`, an
  instance's fact else the program's) are a second producer of a `let`'s closed type at an instance
  for the legacy emitters, and mono carries one to its reads by enumerating their spellings
  (`compiler/emit_mono.vl:monoRetypeMapReads`, a list's element read and a `for` over it); they go
  with the holder storage tables in FNREP R4.
- Gap: the record reads `elabRetHoleRecGate` and `elabLetSets` (above) have no keyed producer
  yet. A keyed `compiler/elab_fn_id.vl:idSetOf` (a parameter at what the key binds it, a call at
  what its reached instances return, a `let` the join of its writes there) serves a set at a
  binding's own variable, and the emitter's read (`elabEmitNodeTy`) can then take the template
  first behind a (node, key) re-entry guard, since a key's argument types re-enter it through
  `elabCallKeyAt`. Two halves are owed first: a set at a nullable, element, map-value or field
  slot, whose type must be the storage the decision built there (FNREP R4-6, storage by slot);
  and a hole function handed back through a call on a set, keyed at the call through it
  (`compiler/fnrep_state.vl:fnrepCallStorage`). The gates and `elabLetSets` are deleted with both.
- A copy of a declaration that binds nothing has no key where no root walk keyed a call to it,
  and its slot builds mono's clone. Keying it waits on lifting mono's copy decision
  (`compiler/emit_mono.vl:monoMakeInstanceGo`, which reads pins under the instance being walked)
  into one predicate `elabRun` also reads; minting it at the demand instead is refused for its
  late demands.
- Legacy: `compiler/check_union_inst.vl:unionPinReadTy` types the reads of a union-member copy
  that has no key (one under a keyless walk); removed when those walks are keyed.
- An annotation node at a keyed frame the elaboration recorded no type for reads its template type
  (`compiler/emit_capture_frames.vl:scopeTyAt`), so an annotation naming a type parameter bound to
  a generic function stays open; `compiler/emit_classify.vl:letBindTy` holds such a binding at its
  own type. Removed by INST I3's substitution.
- A hole lambda delivered at a wider numeric result takes that result from the bounds its slot walk
  reaches (`compiler/emit_elab.vl:elabLamDeliveredNumRet`, the slot fallback beside the wide twins);
  a delivery site the checker's adapter rewrote is bounded at the type its value enters the adapter
  at (`compiler/check_core_state.vl:fvaAdaptedFrom`); a recorded type still holding a hole or a type
  variable leaves the site unbounded. A hole value is adapted from its maker's instance only where
  `compiler/check_assignable.vl:fvaHoleInstTy` resolves it to the maker's one returned lambda through
  `const`s and calls; elsewhere one instance delivered at two results shares one closure. The
  delivered result belongs in the key, I3's substitution, which deletes the fallback, the twins,
  `fvaHoleInstTy` and the slot walk's read of `fvaAdaptedFrom`.
- The result a call's instance is built returning has deviations from the one term:
  - The maker table writes `ADOPT_CALL_USE` during the elaboration as well (`elabMakerTwinNote` from
    `elabSlotMakerTwins`, and `elabMakerCoverLift`), after the terms are shut, so a demand before
    that write sees no term. And the hook reads the maker's withdrawal live (`elabMakerOpen`,
    decided during the run by `elabMakerBlock`). Removed when the slot sigs and the cover are
    decided before the elaboration runs.
  - Mono's `retWidenTy` still comes first where it is passed: the annotated boundary, a function
    value, which is no call and stays.
  - Mono still builds a maker's twin itself where the elaboration holds one (`elabMakerTwinHeld`):
    a maker read as a value builds it from `elabMakerCallSig` (`monoMakerTwin`, whose request
    passes `retWidenTy`), and a relay twin copies each maker call noted per twin
    (`ELAB_MAKER_PER_TWIN`, no term) so that every twin reaches its own. Removed when mono takes a
    twin's key from the elaboration (`elabWideTwinOf`, the call's reach under the twin's key) in
    place of `retWidenTy` and the per-twin copies.
  - FNREP's delivery count reads the same term (`adoptCallDstOf`): a call building its instance at
    its destination is no delivery of its set. The `.map` converting copy (`fvaRecFnCopy`) still
    converts a list a call not instanced by its call delivers.
- `elabValueKeys` has writers beside `inst_value_keys.vl`: the seven `elabValueKeyNote` sites in
  `compiler/emit_elab.vl`, and the producer's own fallback to the template type where a read has no
  adoption rep. Removed as each writer's reads become value reads the producer keys.
- A declared binding's call with no value key at (read, from) falls back to the slot mono picked
  when that slot's own signature is `sig` or unreadable (`compiler/inst_ty.vl:instSlotAtSig`); removed
  when every reaching read is keyed by `instValueKeysAt`, after which a missing key is a closure call.
- An `if` or `match` value under a declared union destination is typed at the fieldwise value join
  of its arms (`{f: i32 | T}` for `{f: i32} | {f: T}`), not at the destination: a join over runtime
  values that records the fold rule; removed by `value-join`, which
  types such a value at its destination. The flow merge of a place's narrowings
  (`compiler/check_narrow_flow.vl:narJoinTys`) joins them as values the place holds: apart, each
  record a member.
- `compiler/check_tp_join.vl:markTpJoinApart` re-marks a return join and an arm join apart after
  they are formed, at their top level only: a second writer of the mark. Deleted once every caller
  asks its join for the rule (`joinTysRule`) instead.
- The caller's rule still enters `joinTysAcc` through the one-shot `njApart` global, which it reads
  once; inside, the rule is a parameter. Removed when each caller passes the rule.
- An unwritten empty list has no "none yet" element type, so a key cannot tell a defaulted type
  parameter from one bound by such a list, and `is K[]` on it is decided per instance.
- A handed-back lambda is typed only at the three reads `elabReturnCredits` credits, in the
  function holding both calls, and, handed to a parameter, at each maker instance whose result
  flows into the argument's place class (`instMakerKeysOf`: every value stored to a binding it
  reads). Refused today, each removed by keying the credit by the value
  rather than by node position: a read captured by a nested lambda (`() => f(x)`), a `let` of it
  reassigned on a branch, one value called at two types or handed to two parameters called at
  two types, a value in a holder (`take([mk(2)])`), and the value returned to a caller that
  calls it. A value reaching the parameter through a call that returns it (`take(id(mk(2)))`) or
  an `if` arm is not keyed: one closure signature at two pins traps. Removed by reading the
  argument's value source as the class of places `eplValueTy` walks, and keying each maker call
  in it. The hand-on composition (`elabParamPins`) serves this source only, so a set member's
  signature (`elabMemberCallSig`) still gets no pins through a forwarder, and is refused. Two instances of the holding function at two maker instances key both lambdas, but
  the second closure signature does not reach the `$fnsig` pool.
- A root hole-pin row with no call (`pc < 0`, pinned at a declaration's annotation) or of a
  lambda keyed per encloser instance (`elabLamPerEncl`) is still keyed under every encloser
  instance (`elabHoleDeferred`), a co-producer of the parent fact. Removed by recording the pin's
  value place with the row and replaying it as a call's row is.
- The made-frames backward flow does not follow field or element containment, so a value handed
  inside a record or list traces no maker frame and keys nothing.
  Removed by following containment in `instMadeFramesOf`.
- `instMakerKeysOf` reads a class's call from `EPL.boundSrc`, which keeps the first call only, so a
  class two calls yield reports one. Removed by reading the makers from EPL's `made` fact over the
  backward flow, as `instMadeFramesOf` does.
- `elabArgCallBind` reads a direct call argument at its own instance's result, not the class's
  instances: a call's class can reach instances its value never holds. Removed with the query
  above, once it answers per value rather than per class.
- A class holding two maker instances whose lambdas close at different types is one slot at two
  closure signatures, and traps. Removed by deciding the bind per (callee, parameter)
  over every call's class, or one representation per class.
- The invariant (instance type equals substituted template type) is not checked mechanically; the
  substitution shadow reports where it fails.
- A keyed list, or a keyed union, tested by a union type (`f([])` with `x is string[] | null`)
  answers as written: the list arms test a list type only. Removed by one vacuous-fit rule read by
  every list arm.
- Under a union test (`x is Set<string> | null`) a vacuous pass's narrowed read of an unwritten
  collection is refused at emit; under a plain test it is a fresh empty one of the tested type
  ([`collections`](../collections/README.md)). Removed by reading it so under any test.
- A hole callee nested in an un-annotated or generic declaration is keyed open at its call. Its own
  `is` test still answers as written for a nested function, and is refused at emit for a lambda.
  Removed by answering a nested declaration's tests at its own key.
- A callee that only a parameter names (`function apply(k, v) { k(v) }`) resolves to no declaration,
  so its call keys no open entry. Removed by keying the declarations the parameter's function set
  holds.
