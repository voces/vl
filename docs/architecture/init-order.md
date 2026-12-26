# Initialization order (`init-order`)

[Architecture](README.md) › `init-order`

**Status:** partial: step 2 leaves some run points open (its list); the run-time guard is still
emitted (step 4).

**Invariant.** At every run point, every binding the run can touch is definitely assigned in the
start order, which is source order except the declarations one check-time move plan places
earlier; otherwise the check refuses.

## Prevents by construction

A read or write of a global, or of a captured local with no initialiser, before its initialiser
ran passing the check: a run trap, or acceptance that depends on which calls a run takes. A
run-time guard deciding by spelling what the checker resolved. A local function reading a copy of a
local from before a later write, or a function value kept from an earlier run of its block.

## Interface

- **Producer, the touch set:** columns of the effect summary ([`effects`](effects.md) owns the
  write half; `compiler/check_effect_rows.vl` holds the rows), filled by its one bottom-up Tarjan
  walk. Per row, two sets of bindings keyed by resolved declaration, never by name: those read and
  those written (a mutation through a binding, `g.push(5)`, is a write). A row's sets join:
  - its own body's resolved reads and writes;
  - every callee row's sets, where a callee is any site→declaration reference recorded through
    `compiler/symbols.vl:siteDeclRecord`, the one site table:
    calls, binary and unary operators, getter reads, member calls, a template hole's renderer;
  - the body of every lambda and nested function the row creates, and every function it names, as
    edges of the same graph; the initializer of a binding never assigned again
    (`compiler/check_escape_parts.vl:esFixed`: a `const`, or an unexported `let` nothing else writes)
    that names or creates a function joins nothing, since each later mention of the binding does. So a cycle through one is one SCC. Touch edges join only
    the touch sets; cost and the other facts close over call edges alone, so a cycle closed through
    a lambda or a function named as a value is no recursion. A call deferred inside such a
    component is charged when the component closes, by walking its caller once more.

  A top-level lambda literal is walked as a row. A local a local function or closure reads (a
  captured no-initialiser `let`, or a binding declared below a local function, S9.1) is a
  binding of the sets like a global, keyed by its declaration. The sets span a module import cycle's members
  (M6.2), since keys are declarations.
- **Producer, the check:** the walk records each run point with the definite-assignment state
  there (`compiler/check_init_order.vl`); `compiler/check_program.vl:checkInitOrder`, after the
  effect rows close, asks that the run's touch set be assigned at each one. It does not grade a run point where a bound
  on the touch set already shows nothing late (`compiler/check_program.vl:ioGraded`): no `let` is
  unassigned there, and the function is another module's, which ran whole before
  ([M6.1](../spec/modules.md#m6-1); true while the loader refuses import cycles, so M6.2 must grade
  runs across a cycle), or is itself a top-level statement or a top-level binding's initializer and
  runs below the last top-level binding of its module, as written, that any function names. Run points: a call or other site reference; a function value escaping (passed,
  returned, stored anywhere but an `esFixed` binding, whose mentions are then the run
  points); and the end of the top level, which runs every entry export. A run point whose summary
  reaches an `extern` function that may call back, called or named as a value (the row's `ext`
  column), also runs every entry export (host re-entry). What any site runs is one answer,
  asked once every type is known: a name runs what `compiler/check_escape_parts.vl:esNameRuns`
  gives (the function, lambda or `extern` its chain of `esFixed` bindings ends at), and a member call what
  `compiler/check_escape_parts.vl:esUfcsCallee` does (the member the checker recorded for the call).
  The effect walk and `compiler/check_program.vl:ioRuns` both read it. A call also runs each default it leaves in place
  (`compiler/check_program.vl:ioRunsAll`); a call through a function value passes every argument, so
  handing a function on runs none, until such a call may leave one out
  ([E11.1](../spec/expressions.md#e11-1)). A function in its own
  binding's literal runs only through that binding, so there the binding counts as set
  (`compiler/check_program.vl:ioOwnBinding`). A std host import never calls back
  ([STD2.7](../spec/std.md#std2-7)), so `compiler/ast.vl:externMayCallBack` leaves out every
  `extern` naming one of `STD_HOST_IMPORTS`, whoever declares it and whether or not std is loaded. A refusal names the binding, its init point and the call chain.
- **Producer, the move plan:** where the check would refuse at `p` for global `g`, `g`'s
  declaration moves to before the top-level statement holding `p` when its initialiser's summary
  has no write to state it did not create, no host call and no call of a function value; its own
  needs are met there, by moves of the same rule; and no statement between changes what the
  initialiser reads (`compiler/check_program.vl:ioChangeWhy`): `g` or a `let` it reads, by the write
  set; a list, map or object from outside the statement, where it reads one from outside itself;
  linear memory, where it reads that; or a call of unknown effect. The effect rows carry where a
  written object comes from: the row created it, reached it through a parameter, which each call
  resolves to its argument, or got it from elsewhere (`compiler/check_getter_effects.vl:esOriginOf`,
  `compiler/check_getter_effects.vl:esCallWrites`). Moves are ordered by need, then source order. A
  failed move is the refusal, and is not tried again. Inside a function body, or a top-level block
  (graded as a body), the same plan moves a local declaration that a local function reads (S9.1)
  above the statement of its block holding the run point. A `const` folded to a constant (E9.1) is
  in no read set: S3.1 lets it be read above its declaration.
- **Type of a late local:** a function body checked before the declaration it reads takes the type
  `compiler/check_fn_decl.vl:lateLetTy` gives. An initialiser no function it reaches reads back is
  typed where it is read. One that reads itself, through no
  function with its result written (`compiler/check_fn_decl.vl:lateReach`), is
  typed as its own statement (`compiler/check_narrow_paths.vl:readerHide` sets aside what the reader
  stands under), once a pass, reading the types so far, until a pass changes none. A type that never settles (a function that returns a value built
  from its own result) is refused at the read, and one the declaration's own check disagrees with
  at the declaration (`compiler/check_fn_decl.vl:lateLetAgree`).
- **Storage of a captured local:** a function a block declares is made where it is first named or
  where it stands, whichever comes first in the order the plan gives the block
  (`compiler/emit_rewrite.vl:cboxScanFn`), and a new one is made each time the block runs, as a
  loop's turn (`compiler/ir_build.vl:envDrops`). A local written after that point is a cell the
  function shares (`compiler/emit_rewrite.vl:cboxByRef`). One declared after it is a cell from its
  block's entry (`compiler/emit_rewrite.vl:cboxSplitLates`), so the function reads what the
  declaration sets. The function's write of that cell traps in the store's index while the cell is
  unset (`compiler/emit_rewrite.vl:cboxLateStore`), so no write is lost to the initialiser, and where the
  write's value is read, that value is a copy of the literal stored, or a temporary the store reads
  too (`compiler/emit_rewrite.vl:cboxValueWrite`). A function's write of a later `let` of `null` alone
  or of a nullable set of number literals is refused at check, since the cell cannot hold those
  types (`compiler/check_operators.vl:lateWriteWhy`). A block inside a top-level binding's initializer
  follows the same rule.
- **Readers:** `compiler/check_init_order.vl:initMovesApply` puts each planned statement list
  in run order as check's last step before the elaboration (`compiler/today_build.vl`), in place,
  so that every statement-list reader gets the run order with no second carrier; the start order (`compiler/emit_state.vl:startStmtOrd`,
  `compiler/emit_state.vl:globalStmtOrd`), written by `compiler/emit_collect.vl:collectFns`, and
  every body's lowering read it, before `compiler/emit_mono.vl:monoFlowKeepIndex` inserts into it and before
  `compiler/emit_sections.vl` interleaves it into the per-module init windows; the M6.2 cycle
  check. [`global-reach`](global-reach.md) decides which globals exist; this page decides when
  they run.

## How it is built

1. **The touch set (built).** The column `touch` of
   `compiler/check_effect_rows.vl`, filled by the effect walk with the edges above. A row keeps its own
   bindings and which rows it joined, and `esTouched` makes the two sets when the check asks for them:
   kept whole, the sets of a program whose functions reach most of it outgrow its syntax tree;
   `VL_TOUCH_SET=1 vl check --codegen` dumps them; `vl build` and `vl run` drop them when emission
   begins (`compiler/check_pins.vl:checkedDrop`).
2. **The check (partial).** Run points come from the one site table: the listener
   (`siteRunSet`) records each name and site→declaration reference top-level code makes; a member
   call, which the binder records before the walk, is recorded again from its record
   (`memberDeclOf`) when the walk reaches it. A top-level run point grades the locals of its own
   statement's blocks by source order, as a body's run point grades its body's. Open:
   - a call through a field holding a function is graded where the function escapes, not where
     it runs;
   - creating a function value that reads a never-written local is not a run point;
   - only a top-level statement that names a function is known to run nothing;
   - the origin of an object is by name, with no alias sets. These count as changing any list: a local
     function that fills its maker's own list, a list handed to a recursive function that writes one, a
     write into what a function returned after reading a list, one inside a literal that also holds a
     list from outside, and a function value handed to another function. An initialiser that only names a
     list, as `{ items: xs }`, counts as reading it;
   - a `toString` that a text hole of a generic function runs is in no write set;
   - a change a host function makes to an `extern let` is in no write set;
   - a module-level list of std counts as none, since what its functions answer never depends on what an
     earlier call left there; `std:test`'s do, so its lists count
     (`compiler/ast.vl:ufcsModBoundAdd`);
   - a late local that does not read itself is typed under its reader's narrowings, not its
     declaration's, and nothing compares the two;
   - `lateReach` does not follow a member call to the function it runs, so a local that reads
     itself only through one is typed as if it did not;
   - a record's lambda that calls a function above the record that reads it, neither with its
     result written, checks clean and is refused at emit;
   - in start code each mention of a function a block declares makes a function value, so `===`
     between two mentions is false (`compiler/emit_sections.vl:envCacheOpen`);
   - emit cannot lower a callback inlined by `map` or `filter` that reads a late local, a call
     through a late record whose result rests on an un-annotated parameter, nor a push from above
     to a late record's empty list;
   - emit cannot lower the value of a write to a late `let` of a string-literal set where an `if`
     chooses what is written or the write is an arm of a `match`, nor the read of a later `let` of a
     nullable set of number literals, or of a nullable union with a list arm after a type test;
   - the effect walk resolves a getter read's callee by function name, and a member call the binder
     recorded no declaration for falls back to one (`compiler/check_callee.vl:memberCalleeFn`).
3. **The move plan (built).** A program's bytes change only when a move fires.
4. Once step 2 is whole, delete `initGuardScan`'s emission half and `igSettle`,
   `__init_fail__`, the progress cell and per-binding bit (`gInitBitIdx`), and `cboxUnsetRead`'s
   trap.

Across modules nothing else is needed: modules run dependency first (M6.1), so a dependency
reaches an importer's binding only through a callback the importer passes, which is a run point
in the importer's time.

## Open questions

- Whether a host that re-enters an export from inside an import called during start needs more
  than "a run reaching an `extern` runs every export".
- How a cell unset at its block's entry holds `null` alone, or a nullable set of number literals.
  Until it does, a function's write of a later `let` of those types is refused, and its read of one
  can fail to build.
- How the value of a function's write to a later `let` is read where it is not the cell's own. The
  emitter refuses a postfix step, a radix literal past `i32` that a chain or an `if` branch reads at
  two widths, and an `if` whose value is stored differently from the `let`'s type and which the
  store does not convert. It also refuses such a value where it becomes an element of a list of
  nullable lists, an `if` of literal-union and number arms read at a wider union, a returned list
  whose elements are nullable, a string literal that ends a function's chain into a union of
  literal and other arms, and an `if` whose arms are one record of a union of tagged records where a
  statement follows. A list literal that mixes a record with other types, written to
  a list of a union, traps when such an element is read, and so does `null` returned on one path
  beside a narrower number on another, wherever the `let` stands.
