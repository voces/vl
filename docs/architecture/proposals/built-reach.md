# Built reach (`built-reach`)

[Architecture](../README.md) › [Proposals](README.md) › `built-reach`

**Status:** planned

**Invariant.** A function slot is given an index, built and lowered only when a root or a built
body reaches it: by a call the IR builder writes, or by a function value it takes. What a body
reaches is read from the body as built, so an arm an instance decides, a branch a build-time
constant decides, and an instance minted with no live call all reach nothing.

## Prevents by construction

- A callee reached only from an arm an instance decides false is emitted and lowered:
  `show<T>`'s `string` instance keeps `heavyA` and `heavyB`, and `stdout.writeLine("hi")` lowers all
  of `std:fmt`'s number rendering.
- An instance the monomorphizer's call walk mints with no live call and no function value is
  built and lowered.
- A second reach disagreeing with the code: what is kept is what the built bodies name, so the
  internal error for a lowered call to a removed slot (`raiseDeadAsk`) cannot fire for a slot this
  reach dropped.

## How it works today

Three reaches decide what a program keeps, and none reads a decided arm.

1. `compiler/emit_reach_first.vl:reachFirstCompute` keeps top-level declarations by name, before
   the elaboration ([`global-reach`](../global-reach.md)).
2. `compiler/emit_sections.vl:dfeLiveSlots` runs in `emitModule` over the final `fnStmts`,
   instances included, again by name and by `identDeclOf`, walking every child node. Its answer
   fixes every user function's index (`fnLiveSet`, `compiler/emit_state.vl`) before
   `prebuildFns` builds the IR of every slot it kept.
3. `dfeFlush` reads the calls in the lowered bytes (`fbCall` edges) at every optimisation level,
   and replaces an unreached body by an `unreachable` stub, keeping its index, its type entry and
   its name. The body was lowered in full first.

The IR builder already writes no body for an arm an instance decides
(`compiler/ir_build.vl`'s decided-guard cut over `monoStaticIsResult`, `isDecidedFalse` and
`constBoolOf`). The callee stays live by name all the same, so (2) keeps it and it is built and
lowered; (3) only stubs it afterwards.

## How it would be built

**One worklist over built bodies, before any index.** The IR builder never reads a function
index (a call carries its callee's slot, `caCallee`; the index is read at lowering, `fnIdx`), so
building can move ahead of `fnLiveSet`:

1. The candidates are (2)'s answer, unchanged, as an upper bound.
2. The roots are (3)'s roots: the start and init bodies, the export targets, the host-boundary
   helpers, and every slot whose value the start or a global initialiser takes. The start and
   init bodies are built here, not at their claims, so their calls and values are read from IR too.
3. A slot leaves the worklist built: `prebuildSlot` as today. Its built body's call callees and
   function-value slots (each `ref.func`, table entry and closure lift the builder writes) are
   queued if they are candidates and not yet built.
4. When the worklist is empty, `fnLiveSet` takes the built set. Indices, the FNREP decision and
   rebuild, and lowering run as today, over that set.

**What it supersedes.** `dfeFlush` (3) is deleted: no slot reaches lowering unless a built body
or a root reached it, so the byte reach finds nothing more to stub. `dfeLiveSlots` (2) is kept
only as the candidate bound until the worklist's roots are shown to equal its tops, then deleted.

**Units lowering demands.** Tail helpers, closure thunks and conversion thunks are placed after
the user functions and are not user slots. Where a helper calls a user slot (a renderer, a
declared `==`), the IR node that demands the helper names that slot as a value, so the worklist
reaches it. A helper that calls a slot its demanding node does not name is the one way this can
disagree with the code; it fails the compile loudly through `raiseDeadAsk`, never silently.

## Interface

- **Producer:** `compiler/emit_sections.vl:prebuildFns`, a worklist over the built bodies (to be
  renamed `buildReach`).
- **Readers:** `fnLiveSet` and every reader of `fnIdx`/`fnIsDead`; `nameUserFns` (`--names`).
- **Read:** the built IR's call and value edges (`compiler/ir_build.vl`).

## How it would be checked

- The `show<T>` repro: `--names` lists no `heavyA` or `heavyB`.
- The dead-instance cells of the monomorphizer's call walk: no dead instance is named or built.
- `stdout.writeLine("hi")` and `stdout.writeLine(n)` at the default build: function counts and
  bytes before and after (66 functions, 6,831 B and 7,199 B today).
- The corpus oracle, regress, the witnesses and the self-compile fixpoint unchanged in output;
  the L2 self-compile fuel and heap before and after.

## Gaps

- A slot whose value a unit lowering demands, named by no IR node, is reached only after the fact
  (`raiseDeadAsk`, loud).
- The top-level reach (1) still goes by name before the elaboration; this page narrows what
  (2) keeps, not what the elaboration checks (DX's lazy std checking owns that).

## Open questions

- Whether the start and init bodies can be built before `mAssignTypeIndices` and the dry type
  section, which run between `fnLiveSet` and `buildCodePayload` today.
