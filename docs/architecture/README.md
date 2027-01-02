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
opt-in tier, and byte-level work uses the scoped `Buffer` tier. Native code has objects and a collector of its own, with
checks in place of the validator ([`native-code`](native-code.md)).

## 2. The pipeline

```
source ─► lexer ─► parser ─► node arena ─► core walk ──────────► IR ───────────────────► lowering ─► module bytes ─► host
          tokens   AST                     (types, instances,    (the passes over each   (one code    (-O: opt_pipe
                                           refusals, writes      function, verify)       entry per    + wasm-opt)
                                           the functions)                                function)
```

- **Driver** (`compiler/driver.vl`): `compileSrc` and `checkSrc` reset the module state, load and parse the
  module graph, and hand it to the core through one list of functions (`Core`). Return codes: 0 success, 1 lex or
  parse error, 2 type error, 3 emit refusal. `compiler/entry.vl` is the seed's export surface.
- **Lexer** (`compiler/lexer.vl`) turns source into tokens. **Parser** (`compiler/parser.vl`)
  builds the node arena; a node is its index.
- **Core** (`compiler/core/`): one walk of a function gives every expression its type, decides the instances it
  calls, refuses what the design forbids and writes the function's statements ([`core`](core/README.md),
  [its walk](core/walk.md)). When the last module is walked, the table of layouts is closed and says how each slot is
  stored.
- **IR** (`compiler/ir*.vl`): each function is a unit handed over with its reps ([`ir-unit`](ir-unit.md)). The passes
  run over it ([`ir-loops`](ir-loops.md), [`held-headers`](held-headers.md)), it is
  verified ([`ir-verify`](ir-verify.md)) and lowered.
- **Hosts:** the native host (`scripts/vl-host`, the `vl` binary, wasmtime) loads the seed, gives
  it files and runs the module it produces. Emitted modules also run in JavaScript (the
  playground and `vl run --engine=node|bun|deno`).

## 3. Core data structures

- **Node arena.** `P.nodes` (`compiler/ast.vl`) is the arena. Facts about nodes live in parallel arrays indexed by
  node, read through bounded accessors that return a declared sentinel past their length.
- **Types.** A type is a handle into the core's one `Types` table (`compiler/core/table.vl`), and a node of it is made
  once. `typeKey` is a type's identity between two tables.
- **Reps.** A rep is how a value of a type is laid out in wasm: a scalar, an atom, a struct, a
  list, a map, a tagged box, a nullable, a closure. The IR stores a rep id from the closed
  `RepNode` set, hash-consed. See [`rep`](rep/README.md).
- **Instances.** A generic or un-annotated function compiles once per distinct instantiation;
  an instance is identified by its key ([functions](core/functions.md)).

## 4. Cross-cutting principles

- **One producer per fact.** Every fact (a node's type, a call's binding, a value's rep, a
  function value's storage) has one producer, and every consumer reads it. A second producer is
  correct only while it agrees, and nothing checks that it does. Rendering a type and parsing the
  string back is a second producer by construction. Most mechanisms below exist to make some fact
  single-producer.
- **A refusal is decided once, by the phase that owns its rule.** A text the lexer or parser takes is refused by the
  core's walk. A build refuses only what `vl check` could not know, and each such refusal is a defect.
- **State lives from the phase that produces it to the last phase that reads it.** A phase
  keeps it in one value that its functions take, and a new value for the next program ends it: the
  driver's in `driver.vl:modReset` and `buildReset`, the syntax in `ast.vl:parserReset`, the core's in
  `core_build.vl:build`, the module being built in the `Module` that `ir_unit.vl:unitsOpen` gives. What a later compile may reuse is a cache keyed by the text it came from, or a
  counter, and its declaration says that it lasts. What only the walk reads is let go before code is
  made (`record.vl:dropWalks`). Two of these values are module variables: `ast.vl:P`, since a node goes by its
  index alone, and `driver.vl:driver`, since a host's calls carry no handle and only the functions a host can call read it.
- **Sentinels are declared.** Every column accessor states its sentinel; a sentinel is never a
  valid index of the thing it stands for.

## 5. Mechanisms

Status: **built** (the invariant holds), **partial** (it exists, with known holes or a legacy
path that still decides part of the fact), **planned** (a proposal). The column follows where the
page lives: a page under `proposals/` is planned however much of it is built; its own Status
line says how much.

| mechanism | invariant | status |
|---|---|---|
| [`core`](core/README.md) | what a type is, what fits where and what a join gives are functions of the types alone; only the table closed after the last module says how a slot is stored | partial |
| [`rep`](rep/README.md) | a value's wasm type is one function of its rep and the heap type noted for it | partial |
| [`collections`](collections/README.md) | lists are a header over a typed backing; maps are insertion-ordered per key kind with JS-Map walks | partial |
| [`strings`](strings.md) | a string is an immutable UTF-8 slice view; building a string is a lowering, never a spelling | built |
| [`ir-loops`](ir-loops.md) | a loop is written out, copied as a block or unrolled, and a call is inlined, only where the IR proves the same answers, order and traps | partial |
| [`ir-verify`](ir-verify.md) | every IR move and declared slot is checked against the destination's rep | partial |
| [`ir-unit`](ir-unit.md) | a unit handed over with no checker types compiles to code that is a function of its IR, the offered units it calls, its reps' content and noted heap types, and `-O` | partial |
| [`flat-lists`](flat-lists.md) | under `-O`, a list of small records is stored as its fields side by side only where no function writes, compares or exports such a record; one decision names those lists and every reader asks it | partial |
| [`loop-chunk`](loop-chunk.md) | every loop of run-once code runs in a chunk its driver re-enters, counted for its first calls | partial |
| [`record-fields`](record-fields.md) | under `-O`, a record crosses a call, a return or a module variable as its fields only where no function that can run while it is held writes or compares a record of its heap | partial |
| [`std-resolve`](std-resolve.md) | `std:` resolves from one root per compilation; each source file has one module key and one root; one resolver decides every specifier | partial |
| [`cli-pump`](cli-pump.md) | the seed alone parses a command line and decides compile policy; the host serves its commands; a kept result stands for a compile only where every fact it was told is the same | partial |
| [`line-profile`](line-profile.md) | `vl run --profile=lines` counts every object once, for the line or the function of the program that made it | partial |
| [`host-floor`](host-floor.md) | every host-floor import is one `FS_FLOOR` row; each host provides a subset of the rows' names, with their signatures, and nothing else | partial |
| [`fmt`](fmt.md) | `vl fmt` changes layout only: the output keeps the input's tokens and every comment's anchor, and is its own fixed point | partial |
| [`oracle`](oracle.md) | generated well-typed programs that check must build and match the oracle | built |
| [`held-headers`](held-headers.md) | a loop reads a list's or string's header once only where nothing in it can change the header, by reads that cannot trap | built |
| [`module-places`](module-places.md) | one function says which source line each byte of a module comes from; a source map of other code gives none | partial |
| [`stackify`](stackify.md) | evaluation order is the order of `let`s; lowering proves no order | partial |
| [`native-code`](native-code.md) | A program becomes a native file only if every part of its closed Logical IR has code, and its processor's `native/x64.vl` or `arm64.vl` alone makes the instructions, each operand exactly; every place in an old object that refers to a new one has its mark; every address behind a call has the place of the statement it was written for; every byte of code has one place, and one way back to its caller whatever way the code came there | partial |
| [`native-c`](native-c.md) | no C code that a native program calls runs on the program's stack or holds the address of an object after its call, and every register that the program counts on is as it was when C comes back | partial |
| [`native-macos`](native-macos.md) | A program for macOS reaches the system through functions of `libSystem` alone, and what surrounds such a call sees nothing but what a system call does | partial |
| [`native-threads`](native-threads.md) | No thread of a native program reads or writes another one's stack, block, heap or raw memory | partial |
| [`js-embed`](js-embed.md) | every crossing kind a JS host needs is in the module's `vl-abi` section; one loader turns a user module into an instance | partial |
| [`for-patterns`](for-patterns.md) | a pattern is a spelling of field reads of one value: each name bound as its plain spelling would be | built |

## 6. Bootstrap and the seed

The compiler is the VL program rooted at `compiler/entry.vl`; `build/vl-compiler.wasm` is that
program compiled by the previous seed.

- **Refresh.** `scripts/refresh-compiler.sh` compiles `compiler/` with the current seed, runs a
  sanity program with the result, and replaces the seed only if it passes.
- **Fixpoint.** `refresh-compiler.sh --prove-fixpoint` compiles the compiler with itself until two
  successive builds are byte-identical; a change to code generation must reach it.
- **No host imports.** The seed loads with no host imports beyond its ABI. Every build of it sets
  `VL_NO_HOST_IMPORTS=1`, under which the import section refuses itself when it would write any
  entry (`core/program.vl:otherNeed`), naming the first statement that asks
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
  fingerprinted with it). That form is the compiler with native programs (`scripts/lib/native_entry.vl`: the same
  exports, and `tools/vl/linux_target.vl`), which the plain seed, the editor and the playground lack. A release runs it on any stack and in any run, a chosen deviation, so a compile
  that overflows the small stack names that cause, and a release's cost readings are not the
  graded ones. `refresh-compiler.sh --native` and the publish have the fixpoint compile that entry and pass it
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
  fact, each named once as `path:function`, which
  `tests/vl-scripts/architecture_pages.test.vl` checks to exist), how it is checked, the class of defect it prevents by
  construction, and its status. **Never** row ids, counts, owners, dates or history.
- **No addenda.** A design change edits its page in place, reason included; history is git.
- **Proposals.** A planned mechanism is a page in [`proposals/`](proposals/README.md) and a row
  above with status planned. On acceptance it becomes a level-1 page; on rejection it is
  deleted, and the reason goes in the page of the mechanism that stays.
- **Review.** A change that names a mechanism, or edits a page here, gets a pass from the
  `architecture-reviewer` agent (`.claude/agents/architecture-reviewer.md`): invariant stated,
  producers and readers named, the prevented class named, no per-spelling arms, the page edited
  in place.
- **Known cases.** A known case's `// Mechanism:` header line names the mechanism that the defect was filed
  against; a new one names an id from the table above (or `none` with a proposal), so `grep -rh "^// Mechanism:" tests/cases/known | sort | uniq -c`
  counts the open defects against each mechanism. Owners and order are in `ROADMAP.md`.
