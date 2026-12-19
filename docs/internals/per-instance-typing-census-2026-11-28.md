# Per-instance typing — yield census and minimal shape, 2026-11-28

COV-UNION. Design only, nothing built (coordinator ruling, 2026-11-28). This builds on I8-PREP's
`per-instance-rep-stamps-2026-11.md`. It asks which open rows and probes are blocked by "a per-node
stamp read by an instance that needs another type", and what the smallest change is that serves
them.

## Population and how it was screened

- **Rows:** the 155 rows `vl run scripts/inventory/ls.vl -- --status open` lists, plus
  D17887 (I8-PREP, filed by #10871).
- **Screen:** a text match over each row (`per instance`, `per node`, `stamped once`,
  `instance key`, `elabNodeReps`, `litRepTyAt`, `D17874`). It found 15 rows. This is a message
  screen, not an ablation: a row that does not use those words is not excluded by it. Each of the
  15 was then sorted by its own Mechanism section into the tables below.
- **Probes:** `vl run scripts/capability-probes.vl` on a fixpoint seed of master `714bdea61`. 289
  of 297 probes run and 8 refuse; one of the 8 is in the family.
- **Witnesses:** every row below was graded on the same seed with
  `check-filed-witnesses.vl -- --strict` over both inventories. Each one is `as filed`, and the run
  shows 0 MOVED out of 5957 graded.

## In the family: a node's one stamp, or one row, read by instances that need different types

| row | today | the per-node store | where it was located | evidence |
| --- | --- | --- | --- | --- |
| [D17797](inventory/archive.md) | emit reject | maker literal `{f: f}` stamped at the set's id record; call `mk(inc0)`'s rep the same | `litRepTyAt`'s closed-stamp branch; the call node's `nodeRepTyIxOf` | traced (probe below) |
| [D17874](inventory/D17874.md) | check reject | maker literal stamped at one record (`recordRepTyAdopt`) | `recGenericOneInstance`, `recGenericLandsApart` | traced by I8-PREP |
| D17887 | emit reject | hole instance keyed at the container's checker type, not its build | `cbaRow` does not read a `Map()` binding's build | traced by I8-PREP |
| [D16213](inventory/archive.md) | emit reject | literal `{ f: half }` stamped once (`repStampHeldRead`), two sets across instances | `mintStoreNote` marks it `-2` | traced in row |
| [D5472](inventory/D5472.md) | check reject | one type row for the template literal `{ x: 1, ys: [] }` | `objFieldHolesToI32` / `calleeWrittenElem`; the clone keeps the shared row | traced in row |
| [D16976](inventory/archive.md) | check reject | the elaboration types a template's allocation from the template node | `instAllocsOf` excludes these | measured in row |
| [D3286](inventory/archive.md) | check reject | join rows banked once per `if` node | `applyArmJoins` declines `T`/hole keys | traced in row |

Probe: `generic-maker-at-two-instances-at-two-records.vl` (D17874's).

## Beside it: an instance key that cannot tell two needed instances apart

These need the key to carry more information, not a per-node stamp. The shape below serves them
only if its key carries the delivered type.

| row | today | the key's missing part |
| --- | --- | --- |
| [D16923](inventory/archive.md) | emit reject | the result (twins share a parameter list) |
| [D14888](inventory/D14888.md) | emit reject | the enclosing generic's instance, for a hole lambda delivered inside it |
| [D16926](inventory/D16926.md) | emit reject | the callee it calls, re-instanced per twin |

Beside these, a fact the key cannot carry:

| row | today | why the delivered-rep key does not close it |
| --- | --- | --- |
| [D17773](inventory/archive.md) | emit reject | the map's closed slot type exists only inside mono, after the last tag decision; it needs that slot fact earlier, or a post-mono redecide (I8-PREP's probe) |

## Out of the family

| row | why not |
| --- | --- |
| [D14401](inventory/D14401.md) | one module-level map slot holds two instances; that needs a bundle, not a per-instance stamp |
| [D16881](inventory/D16881.md) | a decision emit makes that `vl check` never asks (a check/emit split) |
| [D17620](inventory/archive.md) | the arrow facts stop at a closure call `h()` |
| [D17885](inventory/archive.md) | the tag decision refuses an annotation naming `T`; CENSUS owns it |
| [D17035](inventory/archive.md), [D17886](inventory/archive.md) | unlocated; each row names the first measurement |
| probe `nested-fn-record-list-through-hole-param.vl` | a check refusal of a joined set's store (D16860) |

**Yield:** 7 rows and 1 probe in the family, and 3 more rows if the key carries the delivered type.
No distilled or corpus cell is counted here; I8-PREP's census found 0 for D17874's shape alone.

## The store exists; the readers do not ask it

`litRepTyAt` (emit_elab.vl) already reads `elabNodeReps`, per (node × instance key), first.
`elabNodeTyAt` gives a node's type per key. What the D17797 probe found:

- **The probe:** on branch `cov-union-d17797a`, plus a bypass of `cbaRowRepKeys`, kept in a
  scratch tree and never pushed. `mk`'s instance is keyed at `(i32) => i32`, and the IR reads
  `mk(inc0)` at `{f: (i32) => i32}`.
- **Two readers still give the shared answer:**
  - the call node's rep (`nodeRepTyIxOf`) and the literal's closed stamp, which `litRepTyAt`
    returns ahead of the instance's own type (its `nodeRepStamped` branch). Both give
    `{f: (_) => _}`.
  - the row registration (emit_collect.vl), which collects records from node types. So
    `{f: (i32) => i32}` has no row, and the member read refuses ("member record with no row").
- **Why the bypass was needed:** the transparency rule in `cbaRowRepKeys`
  (`cbaParamRepTransparent`, D15172) keys an instance at its rep only where no read in its body
  changes. That is exactly the case these rows are not.

## Minimal shape

1. **The key carries the delivered rep.** This is the rep row (`callBindRepTys`), keyed via
   `callBindRepKeyed` and read by `elabRowTys`. Its writer `cbaRow` adds two delivered types: a
   closure delivery (`fnCloCoerceTyOf`; WIP on `cov-union-d17797a`), and a container binding's
   build (for D17887). No side table.
2. **A keyed instance's reads go through its key.** In an instance whose key moved a binding, a
   node the moved type variable reaches reads `(node × key)` before any shared stamp. The readers
   that change:
   - `litRepTyAt`: the `nodeRepStamped` branch yields to `elabNodeReps` / `elabNodeTyAt` under such
     a key;
   - a keyed call's result: the callee instance's `elabRetOf(k)`, which is `callKeyedRetTy` on the
     check side;
   - emit_collect's row registration: it also collects each keyed instance's elaborated literal
     and result types.
3. **Then the transparency test retires for keyed rows.** It exists because body reads did not
   follow the key; once they do, it guards nothing. It stays for unkeyed adoption.

`nodeRepTyIxOf` has 77 grep-matched lines across emit_*.vl, the largest counts in emit_elab (21),
emit_classify (16) and emit_mono (9). That is a line count, not a census of readers. The first
build measures which of them an instance reaches, the way I8-PREP's probe did for D17874: bypass
the test and record each refusal on this census's witnesses.

**Clause-1 hazard to pin first:** a keyed instance whose body still reads a shared stamp builds
invalid wasm rather than refusing. D17797's earlier WIP did exactly that. So does I8-PREP's c1
under its probe (`global initializer coercion`).
