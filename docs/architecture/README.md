# VL compiler architecture

This directory is the compiler's implementation spec, organised by **mechanism**. A mechanism is
one fact the compiler decides, with one place it is decided and an invariant that says what the
fact guarantees. This page is level 0: what the compiler is, its pipeline, its core data
structures, and the table of mechanisms. Each mechanism has a level-1 page with the spec; a
mechanism that needs depth is a folder whose pages under it are level 2.

**The language spec and this spec.** `docs/spec/` is normative for what VL programs mean; this
directory is how the compiler implements it. Links go one way, from here to the spec: the language
spec never names a mechanism. A refusal cites the spec rule it enforces.

This directory is normative for the implementation. When the code and a page disagree, one of them
is a defect: either the code breaks the invariant (the page's status and gaps say so), or the page
is wrong and changes in the same PR as the code. A mechanism's reason lives in its page; a
language rule's in the spec rule's `Why:` line. The order of work is `ROADMAP.md`; defects are
known cases in `tests/cases/known/`.

## 1. What the compiler guarantees

VL compiles a statically typed, structurally typed language to WebAssembly with the GC proposal.
The compiler is written in VL and compiled by its previous build (the seed). The standing goal has
two clauses:

1. **Soundness.** If `vl check` accepts a program, it builds and runs correctly. Check-clean
   invalid wasm, a wrong value, or a trap the program did not ask for violates clause 1.
2. **No capability refusals.** The compiler rejects only what the language design forbids. A
   refusal raised after `vl check` returned 0 violates clause 2 by construction.

Each mechanism below holds part of that goal as an invariant. **Every defect is a hole in a
mechanism's invariant; its known case names the primary one** (its `Mechanism:` line). A defect
that fits no mechanism proposes one in [`proposals/`](proposals/README.md). The right behaviour
comes from the language spec first: a defect the spec does not decide gets its rule there before
the page is widened, and the fix follows the page, not the case. A page is widened only where a
plain reading of its invariant does not already cover the defect; a defect the invariant covers
is cited, not written in. Why: a page that grows a precise clause per defect
stops being readable as the mechanism's contract.

Memory safety comes from the target, not from the compiler. Heap values are WasmGC structs and
arrays, so the engine's collector manages memory and the wasm validator proves memory safety. There
is no second, self-managed object model: a linear-memory heap would need a hand-written collector
and a shadow stack, and would lose the validator as the memory-safety proof. Linear memory is an
opt-in tier, and byte-level work uses the scoped `Buffer` tier.

## 2. The pipeline

```
source ─► lexer ─► parser ─► node arena ─► checker ─────────► IR ───────────────────► lowering ─► module bytes ─► host
          tokens   AST                     (inference,       (build every function,   (one code    (-O: opt_pipe
                                           instances,        optimise, verify)        entry per    + wasm-opt)
                                           refusals)                                  function)
```

- **Driver** (`compiler/driver.vl`): `compileSrc` and `checkSrc` reset the module state and hand the
  program to a core, a list of functions (`Core`) that the host's entry sets. Today's
  (`compiler/today_build.vl`) loads and parses one module or a module graph, merges it and checks;
  a compile then elaborates instances, emits and appends the `vl-src` section. Return codes: 0 success, 1 lex or parse error, 2 type error, 3
  emit refusal. `compiler/entry.vl` is the seed's export surface.
- **Lexer** (`compiler/lexer.vl`) turns source into tokens. **Parser** (`compiler/parser.vl`)
  builds the node arena; a node is its index. One lexical binder walk per module
  (`compiler/bind.vl`), ahead of checking, writes every identifier's declaration, module bindings
  first so a forward function resolves. A block's names are the block's from its start: its functions
  and each `let` are entered before its statements are walked. Every reader takes the declaration
  the binder gives, because resolving through the checker's scope stack as it walks would be a
  second, late producer of the same fact. Two rewrites resolve names themselves and keep the same
  rule: the module merge, which renames before binding (`compiler/today_build.vl:modRwBlock`), and the
  deep `is` walk, which moves reads after it (`compiler/json_walk.vl:jwDeclares`). Each goes once it
  can read the binder's answer. An identifier
  minted after binding takes its declaration from its source, never from its name. Emit asks about a
  capture by name within a frame, so `compiler/emit_rewrite.vl:shadowRespell` gives each `let` and
  loop variable a spelling of its own where a nested function captures or bears a name its top-level
  function declares twice or the module also binds, the module's own statements included. A captured
  parameter that a nested function's parameter hides is copied into a respelled local at the top of
  its body, because a named argument matches the parameter's own spelling.
- **Checker** (`compiler/check*.vl`) types every node, infers un-annotated parameters
  ([`hole-infer`](hole-infer/README.md)), decides instances ([`inst`](inst/README.md)), and owns
  every design refusal ([`refusals`](refusals.md)).
- **IR** (`compiler/ir*.vl`): every function is built to IR from its checked types, optimised,
  verified ([`ir-verify`](ir-verify.md)), then lowered ([`ir-closed`](ir-closed/README.md)).
- **Hosts:** the native host (`scripts/vl-host`, the `vl` binary, wasmtime) loads the seed, gives
  it files and runs the module it produces. Emitted modules also run in JavaScript (the
  playground and `vl run --engine=node|bun|deno`).

## 3. Core data structures

- **Node arena and columns.** `P.nodes` (`compiler/ast.vl`) is the arena. Facts about nodes live
  in parallel arrays indexed by node, owned by the phase that produces the fact, read through
  bounded accessors that return a declared sentinel past their length; a table released at its
  last phase ([`phase-life`](phase-life.md)) traps instead.
- **Type arena.** The checker's `T.tys` holds every type it builds as a `Ty` element; a node's
  type is `nodeTyIx[node]`. Structural identity and canonical spelling are
  [`ty-canon`](ty-canon.md).
- **Reps.** A rep is how a value of a type is laid out in wasm: a scalar, an atom, a struct, a
  list, a map, a tagged box, a nullable, a closure. The IR stores a rep id from the closed
  `RepNode` set, hash-consed. See [`rep`](rep/README.md).
- **Instances.** A generic or un-annotated function compiles once per distinct instantiation;
  an instance is identified by its key. See [`inst`](inst/README.md).

## 4. Cross-cutting principles

- **One producer per fact.** Every fact (a node's type, a call's binding, a value's rep, a
  function value's storage) has one producer, and every consumer reads it. A second producer is
  correct only while it agrees, and nothing checks that it does. Rendering a type and parsing the
  string back is a second producer by construction. Most mechanisms below exist to make some fact
  single-producer.
- **A refusal is decided once, by the phase that owns its rule.** See [`refusals`](refusals.md).
- **State lives from the phase that produces it to the last phase that reads it.** The driver
  releases it through one registry, the per-compile reset, so no fact survives from one
  compilation to the next. Releasing at the entry of the phase after the last reader is
  [`phase-life`](phase-life.md).
- **Sentinels are declared.** Every column accessor states its sentinel; a sentinel is never a
  valid index of the thing it stands for.

## 5. Mechanisms

Status: **built** (the invariant holds), **partial** (it exists, with known holes or a legacy
path that still decides part of the fact), **planned** (a proposal). The column follows where the
page lives: a page under `proposals/` is planned however much of it is built; its own Status
line says how much.

| mechanism | invariant | status |
|---|---|---|
| [`ty-canon`](ty-canon.md) | one structural type has one interned id and one canonical spelling | built |
| [`core`](core/README.md) | what a type is, what fits where and what a join gives are functions of the types alone; only the table closed after the last module says how a slot is stored | partial |
| [`hole-infer`](hole-infer/README.md) | an un-annotated parameter's type is solved from one constraint scheme over its body's demands and its call sites | partial |
| [`inst`](inst/README.md) | a node's type at an instance is the template's type under the instance's substitution | partial |
| [`fnrep`](fnrep/README.md) | every class of function-holding places joined by moves has exactly one representation | partial |
| [`clo-copy`](clo-copy.md) | a lowering names a closure call's function directly only where the closure is traced to the one place that made it; every other operand, value and trap is unchanged | partial |
| [`union-arms`](union-arms/README.md) | a union value's layout is a pure function of its type, and `is` reads its tag, then content where members share one | partial |
| [`rep`](rep/README.md) | a value's wasm type is a function of its rep alone, over an exhaustive match | partial |
| [`records`](records/README.md) | a record's layout is its name-sorted row; a wider record stands in by prefix subtype or a reader specialised to its row; a delivery never makes an observable copy | partial |
| [`collections`](collections/README.md) | lists are a header over a typed backing; maps are insertion-ordered per key kind with JS-Map walks | partial |
| [`strings`](strings.md) | a string is an immutable UTF-8 slice view; building a string is a lowering, never a spelling | built |
| [`eq-plan`](eq-plan.md) | `==` admits a pair by one overlap relation, and every position compares an admitted pair by the same relation over reps | partial |
| [`num-lits`](num-lits.md) | a numeric literal or constant tree is evaluated exactly and rounded once, at its use's width | partial |
| [`effects`](effects.md) | a call's write effect summarises what it may run; a narrowing dies only by a write that reaches it | partial |
| [`refusals`](refusals.md) | a refusal is decided once by the phase owning its rule and names its contract | partial |
| [`ir-closed`](ir-closed/README.md) | the IR builder reads only types and rows; lowering is exhaustive over op × rep kind | partial |
| [`ir-verify`](ir-verify.md) | every IR move and declared slot is checked against the destination's rep | partial |
| [`ir-unit`](ir-unit.md) | a unit handed over with no checker types compiles to code that is a function of its IR, the offered units it calls, its reps' content and noted heap types, and `-O` | partial |
| [`flat-lists`](flat-lists.md) | under `-O`, a list of small records is stored as its fields side by side only where no function writes, compares or exports such a record; one decision names those lists and every reader asks it | partial |
| [`loop-chunk`](loop-chunk.md) | every loop of run-once code runs in a chunk its driver re-enters, counted for its first calls | partial |
| [`record-fields`](record-fields.md) | under `-O`, a record crosses a call, a return or a module variable as its fields only where no function that can run while it is held writes or compares a record of its heap | partial |
| [`member-call`](member-call.md) | a member call has one callee per site and receiver type, decided once by the checker and read by every later pass | partial |
| [`global-reach`](global-reach.md) | a function, or a pure scalar or list global, is emitted only when reached code reads it | partial |
| [`lazy-check`](lazy-check.md) | leaving a dependency's function out of the parse or the check changes a compile's cost, and never what the program does or what a diagnostic about the program says | partial |
| [`std-resolve`](std-resolve.md) | `std:` resolves from one root per compilation; each source file has one module key and one root; one resolver decides every specifier | partial |
| [`cli-pump`](cli-pump.md) | the seed alone parses a command line and decides compile policy; the host serves its commands | partial |
| [`host-floor`](host-floor.md) | every host-floor import is one `FS_FLOOR` row; each host provides exactly the rows' names, with their signatures, and nothing else | partial |
| [`fmt`](fmt.md) | `vl fmt` changes layout only: the output keeps the input's tokens and every comment's anchor, and is its own fixed point | partial |
| [`type-query`](type-query.md) | hover and `vl type` answer a name's type with one ladder over one symbol check, so they print the same text | partial |
| [`oracle`](oracle.md) | generated well-typed programs that check must build and match the oracle | built |
| [`gen-erase`](gen-erase.md) | the typed generator erases an annotation only where inference yields the type it intended | partial |
| [`typeof`](typeof.md) | every `typeof x` in the standing check pass resolves to the binding type that pass gives `x`'s declaration | partial |
| [`check-run`](check-run.md) | every table a quiet probe can leave behind is a column of one rollback family, marked, cut and checked by one walk | partial |
| [`init-order`](init-order.md) | every binding a run point can touch is assigned in the start order, which one check-time move plan may change from source order | partial |
| [`held-headers`](held-headers.md) | a loop reads a list's or string's header once only where nothing in it can change the header, by reads that cannot trap | built |
| [`stackify`](stackify.md) | evaluation order is the order of `let`s; lowering proves no order | partial |
| [`phase-life`](phase-life.md) | every compiler table is released at the entry of the phase after its last reading phase, through the per-compile reset's registry; a read after release traps | partial |
| [`views`](proposals/views.md) | a value stored at one row and read at another goes through a view, never a copy | planned |
| [`mod-check`](proposals/mod-check.md) | a module's check is a function of its source and what it reads from its imports; a compile reads a kept check under the same key instead of checking the module again | planned |
| [`fn-family`](proposals/fn-family.md) | a function value created in a keyed unit names its declaration and the creator's key; fnrep resolves its unit at each decided signature | planned |
| [`js-embed`](js-embed.md) | every crossing kind a JS host needs is in the module's `vl-abi` section; one loader turns a user module into an instance | built |
| [`home-methods`](home-methods.md) | a built-in head's home module is its STD1 module, so a list's, a string's or a number's method call nothing in scope takes finds its std export with no import | partial |
| [`for-patterns`](for-patterns.md) | a pattern is a spelling of field reads of one value: each name bound as its plain spelling would be | partial |

## 6. Bootstrap and the seed

The compiler is the VL program rooted at `compiler/entry.vl`; `build/vl-compiler.wasm` is that
program compiled by the previous seed.

- **Refresh.** `scripts/refresh-compiler.sh` compiles `compiler/` with the current seed, runs a
  sanity program with the result, and replaces the seed only if it passes.
- **Fixpoint.** `refresh-compiler.sh --prove-fixpoint` compiles the compiler with itself until two
  successive builds are byte-identical; a change to code generation must reach it.
- **No host imports.** The seed loads with no host imports beyond its ABI. Every build of it sets
  `VL_NO_HOST_IMPORTS=1`, under which the import section refuses itself when it would write any
  entry (`emitImportSection`, so no reservation escapes the check), naming the first construct the
  demand record (`compiler/host_demand.vl`) saw demand one and where it is written. The new core refuses
  a file whose import list has an entry (`core/program.vl:otherNeed`), and names the first statement that asks
  for one (`core/glance.vl:hostNeed`). This prevents
  by construction a seed that cannot load for an import it declares.
- **Cost and size** are gated (`scripts/self-compile-time.sh`, `scripts/seed-size.vl`). A cost
  regression appears one bootstrap step late. A seed is sized only at its fixpoint, since one
  refresh off a stale seed measures the previous compiler.
- **Published seed.** The published seed is the fixpoint through `wasm-opt --no-inline=* -O`
  (`scripts/optimize-seed.vl`), and it ships only when it compiles the compiler back to the
  fixpoint. Inlining stays off because an inlined seed needs about twice the V8 stack. Every
  ratchet reads the plain fixpoint (`scripts/fixpoint-seed.sh`), so no baseline moves with the optimizer.
- **Native form.** Where a plain working seed exists, the host compiles with a native form only
  when its name carries the SHA-256 of the working seed it replaces, on the large seed stack, in
  an unmetered run; this prevents a native form derived from one seed running in place of
  another, and an inlined seed reaching a small stack or a graded cost reading. A release binary
  has only the native form (`vl-compiler.native.wasm`, published beside the plain seed and
  fingerprinted with it): it runs it on any stack and in any run, a chosen deviation, so a compile
  that overflows the small stack names that cause, and a release's cost readings are not the
  graded ones. `refresh-compiler.sh --native` and the publish derive the form from the fixpoint
  through `wasm-opt -O3`, inlining on, refused unless it compiles the compiler back to that
  fixpoint (`--prove-fixpoint` after a codegen change). `vl seed` writes no embedded seed, so V8
  consumers take the published `vl-compiler.wasm`. No release target (x86_64 and aarch64 Linux
  and macOS, x86_64 Windows) is known to refuse the large stack's reservation; a host with a hard
  stack limit or a 32-bit address space would.

## 7. How this directory works

- **Levels.** Level 0 is this page. Level 1 is a mechanism's spec: `<id>.md`, or
  `<id>/README.md` when it has detail pages. Level 2 is `<id>/<topic>.md`: the full algorithm,
  worked examples, edge cases, costs, alternatives. A fourth level only when one topic is itself a
  self-contained sub-system; nothing is deeper than `<id>/<topic>/<page>.md`. A page that grows
  past about 300 lines splits into sibling topics before it nests; a mechanism that needs more
  depth is two mechanisms.
- **Every page** links to its parent and its children. A level-2 page never restates the
  invariant; it links up to it.
- **What a page holds:** the invariant, how it works, its interface (producers and readers of the
  fact), entry points (`path:function`, checked to exist by
  `tests/vl-scripts/architecture_pages.test.vl`), how it is checked, the class of defect it prevents by
  construction, and its status. **Never** row ids, counts, owners, dates or history.
- **No addenda.** A design change edits its page in place, reason included; history is git.
- **Proposals.** A planned mechanism is a page in [`proposals/`](proposals/README.md) and a row
  above with status planned. On acceptance it becomes a level-1 page; on rejection it is
  deleted, and the reason goes in the page of the mechanism that stays.
- **Review.** A change that names a mechanism, or edits a page here, gets a pass from the
  `architecture-reviewer` agent (`.claude/agents/architecture-reviewer.md`): invariant stated,
  producers and readers named, the prevented class named, no per-spelling arms, the page edited
  in place.
- **Spec coverage.** [`spec-coverage.md`](spec-coverage.md) maps every spec rule to the mechanism
  that implements it, and names the mechanism each unowned rule should belong to. It is an index
  page, not a mechanism page, so the list of what a page holds does not apply to it.
- **Known cases.** A known case's `// Mechanism:` header line names one id from the table above
  (or `none` with a proposal), so `grep -rh "^// Mechanism:" tests/cases/known | sort | uniq -c`
  counts the open defects against each mechanism. Owners and order are in `ROADMAP.md`.
