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
rows in `docs/internals/inventory/`.

## 1. What the compiler guarantees

VL compiles a statically typed, structurally typed language to WebAssembly with the GC proposal.
The compiler is written in VL and compiled by its previous build (the seed). The standing goal has
two clauses:

1. **Soundness.** If `vl check` accepts a program, it builds and runs correctly. Check-clean
   invalid wasm, a wrong value, or a trap the program did not ask for violates clause 1.
2. **No capability refusals.** The compiler rejects only what the language design forbids. A
   refusal raised after `vl check` returned 0 violates clause 2 by construction.

Each mechanism below holds part of that goal as an invariant. **Every defect is a hole in a
mechanism's invariant; its inventory row names the primary one** (its `Mechanism:` line). A defect
that fits no mechanism proposes one in [`proposals/`](proposals/README.md). The right behaviour
comes from the language spec first: a defect the spec does not decide gets its rule there before
the page is widened, and the fix follows the page, not the row. A page is widened only where a
plain reading of its invariant does not already cover the defect; a defect the invariant covers
is cited, not written in. Why (owner, 2026-12-06): a page that grows a precise clause per defect
stops being readable as the mechanism's contract.

Memory safety comes from the target, not from the compiler. Heap values are WasmGC structs and
arrays, so the engine's collector manages memory and the wasm validator proves memory safety. There
is no second, self-managed object model: a linear-memory heap would need a hand-written collector
and a shadow stack, and would lose the validator as the memory-safety proof. Linear memory is an
opt-in tier, and byte-level work uses the scoped `Buffer` tier
([memory-gc-design](../internals/memory-gc-design.md)).

## 2. The pipeline

```
source ─► lexer ─► parser ─► node arena ─► checker ─────────► IR ───────────────────► lowering ─► module bytes ─► host
          tokens   AST                     (inference,       (build every function,   (one code    (-O: opt_pipe
                                           instances,        optimise, verify)        entry per    + wasm-opt)
                                           refusals)                                  function)
```

- **Driver** (`compiler/driver.vl`): `compileSrc` and `checkSrc` reset the module state, load and
  parse one module or a module graph, and check. `compileSrc` then elaborates instances, emits and
  appends the `vl-src` section. Return codes: 0 success, 1 lex or parse error, 2 type error, 3
  emit refusal. `compiler/entry.vl` is the seed's export surface.
- **Lexer** (`compiler/lexer.vl`) turns source into tokens. **Parser** (`compiler/parser.vl`)
  builds the node arena; a node is its index. One lexical binder walk per module
  (`compiler/bind.vl`), ahead of checking, writes every identifier's declaration, module bindings
  first so a forward function resolves; nothing else resolves a name, because resolving through the
  checker's scope stack as it walks would be a second, late producer of the same fact. An identifier
  minted after binding takes its declaration from its source, never from its name. Emit's shadow
  respell (`shadowRespell`), which exists because a capture is asked by name within a frame, reads
  the binder's shadow rows (`declShadowOf`): it respells within a function holding a closure only
  when a binding the function binds or the closure reads hides another. It decides no binding of
  its own; a closure reading one name at two bindings, or at none, also respells, as a safety net.
  A rebinding in a sibling block hides nothing, so it is not respelled: captures resolve by
  binding there.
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
  last phase ([`phase-life`](proposals/phase-life.md)) traps instead.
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
  [`phase-life`](proposals/phase-life.md) (planned).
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
| [`hole-infer`](hole-infer/README.md) | an un-annotated parameter's type is solved from one constraint scheme over its body's demands and its call sites | partial |
| [`inst`](inst/README.md) | a node's type at an instance is the template's type under the instance's substitution | partial |
| [`fnrep`](fnrep/README.md) | every class of function-holding places joined by moves has exactly one representation | partial |
| [`union-arms`](union-arms/README.md) | a union value's layout is a pure function of its type, and `is` reads its tag | partial |
| [`rep`](rep/README.md) | a value's wasm type is a function of its rep alone, over an exhaustive match | partial |
| [`records`](records/README.md) | a record's layout is its name-sorted row; a wider record stands in by prefix subtype or a reader specialised to its row; a delivery never makes an observable copy | partial |
| [`collections`](collections/README.md) | lists are a header over a typed backing; maps are insertion-ordered per key kind with JS-Map walks | partial |
| [`strings`](strings.md) | a string is an immutable UTF-8 slice view; building a string is a lowering, never a spelling | built |
| [`num-lits`](num-lits.md) | a numeric literal or constant tree is evaluated exactly and rounded once, at its use's width | partial |
| [`effects`](effects.md) | a call's write effect summarises what it may run; a narrowing dies only by a write that reaches it | partial |
| [`refusals`](refusals.md) | a refusal is decided once by the phase owning its rule and names its contract | partial |
| [`ir-closed`](ir-closed/README.md) | the IR builder reads only types and rows; lowering is exhaustive over op × rep kind | partial |
| [`ir-verify`](ir-verify.md) | every IR move and declared slot is checked against the destination's rep | partial |
| [`loop-chunk`](loop-chunk.md) | every loop of run-once code runs in a chunk its driver re-enters, counted for its first calls | partial |
| [`member-call`](member-call.md) | a member call has one callee per site and receiver type, decided once by the checker and read by every later pass | partial |
| [`global-reach`](global-reach.md) | a function, or a pure scalar or list global, is emitted only when reached code reads it | partial |
| [`std-resolve`](std-resolve.md) | `std:` resolves from one root per compilation; each source file has one module key and one root; one resolver decides every specifier | partial |
| [`host-floor`](host-floor.md) | every host-floor import is one `FS_FLOOR` row; each host provides exactly the rows' names, with their signatures, and nothing else | partial |
| [`fmt`](fmt.md) | `vl fmt` changes layout only: the output keeps the input's tokens and every comment's anchor, and is its own fixed point | partial |
| [`type-query`](type-query.md) | hover and `vl type` answer a name's type with one ladder over one symbol check, so they print the same text | partial |
| [`oracle`](oracle.md) | generated well-typed programs that check must build and match the oracle | built |
| [`gen-erase`](gen-erase.md) | the typed generator erases an annotation only where inference yields the type it intended | partial |
| [`typeof`](typeof.md) | every `typeof x` in the standing check pass resolves to the binding type that pass gives `x`'s declaration | partial |
| [`check-run`](check-run.md) | every table a quiet probe can leave behind is a column of one rollback family, marked, cut and checked by one walk | partial |
| [`init-order`](init-order.md) | every binding a run point can touch is assigned in the start order, which one check-time move plan may change from source order | partial |
| [`built-ty`](proposals/built-ty.md) | every delivery's conversion is a function of the built type and the place type | planned |
| [`stackify`](proposals/stackify.md) | evaluation order is the order of `let`s; lowering proves no order | planned |
| [`strict-anf`](proposals/strict-anf.md) | every operand a reader reads is an immediate, a temp bound in operand order, or a variable no later operand writes | planned |
| [`eq-plan`](proposals/eq-plan.md) | `==` is decided by one plan per type that checker and emitter both read | planned |
| [`list-elem-fact`](proposals/list-elem-fact.md) | an unannotated empty list is built open and its first write fixes its element representation; `is K[]` reads the allocation | planned |
| [`op-admission`](proposals/op-admission.md) | an operation is admitted by one structural relation over a type's shape | planned |
| [`place-sig`](proposals/place-sig.md) | each class of function-holding places, per instance, has one member set decided at check | planned |
| [`views`](proposals/views.md) | a value stored at one row and read at another goes through a view, never a copy | planned |
| [`place-solve`](proposals/place-solve.md) | every un-annotated place's type is solved from all its writes before any reader | planned |
| [`reach-writes`](proposals/reach-writes.md) | a read of a re-pointed binding sees only the writes that reach it | planned |
| [`assign`](proposals/assign.md) | whether a value may be delivered to a place is one check-time relation over the type pair and freshness | planned |
| [`narrow`](proposals/narrow.md) | every read of a place reads the one narrowing fact a test or a write produced; coverage reads it too | planned |
| [`arm-lead`](proposals/arm-lead.md) | a record's row leads with every arm it is delivered at, boxed or bare | planned |
| [`lower`](proposals/lower.md) | no record the parser built changes after the parse; every later change is a fresh record in a working slot or a column keyed by node | partial |
| [`is-width`](proposals/is-width.md) | record `is` holds of every arm assignable to the pattern, one set every reader asks | planned |
| [`join-tail`](proposals/join-tail.md) | a join's tail is delivered through the join, once: one tail traversal, logs at one term per join | partial |
| [`value-join`](proposals/value-join.md) | one join for every joining construct; one contextual rule for a literal against a union | planned |
| [`scope`](proposals/scope.md) | every name use resolves to one binding from the scope chain, the ambient names outermost | planned |
| [`fn-param-key`](proposals/fn-param-key.md) | a key entry a function value binds is its solved type; its member set is one separate entry | planned |
| [`recv-lookup`](proposals/recv-lookup.md) | a method call and an operator use find their declaration by one lookup: the use's scope, then the receiver type's module's exports | planned |
| [`call-bind`](proposals/call-bind.md) | a call's binding of arguments to parameters is decided once at check; an omitted parameter is filled by the function the call reaches | planned |
| [`thin-host`](proposals/thin-host.md) | every decision of `vl` no seed-free path needs is made in the seed; the host answers each `CMD_*` and decides nothing | planned |
| [`io`](proposals/io.md) | every byte a program writes to or reads from a host stream passes through its one window, whose output is empty whenever the host has control | partial |
| [`built-reach`](proposals/built-reach.md) | a function slot is built and lowered only when a root or a built unit names it | partial |
| [`wasm-embed`](proposals/wasm-embed.md) | a VL program reaches a wasm guest only through `std:wasm`; each handle names at most one guest for the run, and every guest failure is a `WasmError` value | partial |
| [`js-embed`](js-embed.md) | every crossing kind a JS host needs is in the module's `vl-abi` section; one loader turns a user module into an instance | built |
| [`phase-life`](proposals/phase-life.md) | every compiler table is released at the entry of the phase after its last reading phase, through the per-compile reset's registry; a read after release traps | planned |
| [`write-sites`](proposals/write-sites.md) | every write to a place reaches every analysis that reads writes, through one enumeration of write sites and carriers | planned |
| [`shape-walk`](proposals/shape-walk.md) | a shape function compiles to ordinary `inst` instances: its type match is decided at the key, an untaken arm is dead there, and a field walk is one sub-key per field | planned |
| [`findings`](proposals/findings.md) | a finding is decided once, by the phase that decides the fact its condition reads, and its severity is a function of its code | planned |
| [`home-methods`](home-methods.md) | a built-in head's home module is its STD1 module, so a list's, a string's or a number's method call nothing in scope takes finds its std export with no import | built |
| [`field-defaults`](proposals/field-defaults.md) | a field's default is part of the record type's structure, read only by an object literal | deferred |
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
  demand record (`compiler/host_demand.vl`) saw demand one and where it is written. This prevents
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
  in place. Its calibration is measured in
  [`docs/internals/review-calibration.md`](../internals/review-calibration.md).
- **Spec coverage.** [`spec-coverage.md`](spec-coverage.md) maps every spec rule to the mechanism
  that implements it, and names the mechanism each unowned rule should belong to. It is an index
  page, not a mechanism page, so the list of what a page holds does not apply to it.
- **Rows.** An inventory row's `Mechanism:` line names one id from the table above (or proposes
  one), so `vl run scripts/inventory/ls.vl -- --status open --by-mechanism` counts the open defects against each
  mechanism. Owners and order are in `ROADMAP.md`.
