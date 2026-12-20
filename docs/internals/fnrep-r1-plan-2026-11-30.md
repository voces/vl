# FNREP R1: the shadow's implementation plan, 2026-11-30

Status: plan, docs only, nothing built. Lane FNREP-DESIGN, for builders COV-CLOS-3 and COV-UNION,
to start when W1b lands. It implements §3 of
[fnrep-design-2026-11-30.md](fnrep-design-2026-11-30.md) (the design); read that first. W1's
phases are [refactor-notes/2026-11-30-w1-whole-program-ir.md](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/refactor-notes/2026-11-30-w1-whole-program-ir.md).
Facts were read at master `da6c0fbf4`. Names marked **new** do not exist yet.

R1 changes no byte of any output. It is graded by the shadow's rows, never by the build.

## 1. Files and the hook

| file | what |
| --- | --- |
| `compiler/ir_fnrep.vl` (**new**) | the pass: place keys, union-find, the walk, the fixpoint, rep per class, today's answer per place |
| `compiler/ir_fnrep_rows.vl` (**new**) | the row bank and its exports; split out so the pass imports no printer |
| `fnrep-shadow.vl` (**new**, in the scripts directory) | runs builds with the shadow armed, parses rows, summarizes, and `--check`s the gate |
| `fnrep-shadow/lost-allow.txt` (**new**, beside it) | the filed rows `lost` may name, one `D<id> <program>` per line; it may only shrink |
| `tests/vl_fnrep_shadow_test.ts` (**new**) | the controls (§6) |
| `scripts/vl-host/src/main.rs` | one arm beside `VL_IR_GRAPH`'s (`main.rs:4708`): `VL_FNREP_SHADOW=1` calls the guest export `setFnrepShadow(1)`; a seed without it ignores it. Built per CLAUDE.md's shared-cargo rule (isolated `--target-dir`, copied over the worktree's binary) |

**The hook.** `irFnrepShadow(units: IrFn[], unitFe: i32[])` (**new**) is called once in W1's
phase 3, after the per-function passes over every kept unit, before phase 4's verify and before
W1b's side-table drop. It runs only when `gFnrepShadow == 1`; otherwise nothing is walked, so the
fuel gates see no change. Thunks and tail rows are not kept units at that point, and the pass does
not need them (design §3.1).

**Tables W1b must not drop before the hook.** `irNodes`, `irVars`, `irParams`, `irBody`,
`irNodeAt`, `irVarRow`, `irRowRep`, `irGlobalSym`. COV-START owns the drop list.

## 2. Places

A place is an `i32` id interned from a key. Every place is a node of the union-find.

| kind | key | from |
| --- | --- | --- |
| variable | (unit, var) | `irVars`; `vKind` says param, local or temp |
| result | (unit) | `irRetRep`; every `SReturn{rtV}` joins it |
| global | sym | `RGlobalGet{ggSym}`, `SGlobalSet{gsSym}` |
| field | (storage row, field index) | `RGetField{gfV, gfIx}`, `SSetField`, `RMakeRec`, and `RBoxField` (a field of the narrowed arm's record); the row is the slot's storage row (`recStorageRow`), never the rep: declared twin record types share one rep and keep separate rows, so one key per storage slot |
| element | list rep | `RListGet`, `SListSet`, `RListPush`, `RListPushMany`, `RMakeList`, `RListPop`, `SForIn`'s element |
| map value | map rep | `RMapGet`, `RMapGetOr`, `RMapSet`, `RMapIter`'s value |
| union arm | (box rep, arm tag), function arms only | a move into an `RBox` destination (injection), `RArmUnbox` (projection), and box-to-box moves (below) |
| env slot | (lifted unit, slot) | `REnvGet{evSlot}` in the lifted unit; `RMakeClo{mcFn, mcEnv}` writes slot i of `mcFn`'s unit |
| cell content | the pointee of the cell reference's class | `RCellNew{cnInit}`, `RCellGet`, `SCellSet` |

**Slots are keyed by the container's union-find class, not its rep** (coordinator's amendment to
the earlier ruling, 2026-12-01). A list, record or map value is a place like a function value, so
every move the walk joins carries containers too; a class owns its slots (`e` an element, `m` a
map value, `f:<name>` a field) and two classes merging merge their slots pairwise, edges both
ways. Keyed by rep, two unrelated lists of one rep shared an element place; keyed by declared
type, every argument, return, copy and capture of a container would have needed its own merge.
A rep-keyed slot survives only where no container place exists (a box, a staged push), counted
as `unkeyed container access with no place`.

**Cells are the one pointer, and the one unification that is not type-directed.** A cell reference moves between variables and env slots like any
value, so its content cannot be keyed by rep without merging every cell of one type. Each class
carries an optional **pointee** class: `RCellNew` gives the reference's class a pointee joined with
`cnInit`; `RCellGet` and `SCellSet` join with the pointee. When two classes merge, their pointees
merge (Steensgaard). Records, lists and maps do not need this, because their places are rows.
Every other join in this pass follows a move between places of one type; this one follows the
reference's flow (coordinator, 2026-11-30). §6 has its control.

**Which places are tracked.** A variable or row is tracked if its type holds a function at any
depth. That fact is memoized per type (**new** `tyHoldsFnDeep`). A record-typed variable is not a
place: its fields are rows, and moving the record moves nothing the rows do not already share. The
exception is a cell reference, which is tracked for its pointee.

## 3. The walk

One `_`-less `match` over every `IrNode` statement kind and every `Rhs` kind, in the
`kind-ladder` discipline (CLAUDE.md). A new kind does not compile until it is classified, and a
missed move would make the shadow lie. Each kind falls in one class:

| class | kinds (representative) | effect |
| --- | --- | --- |
| move | `SAssign`, `SLet` of `RCopy`, `RCoerce`, `RCast`, `RStage`, `RAsTail`, `RJoinNull`, `RTagClo`, `RCloTag`; valued `SIf`/`SBlock` outs (already `SAssign`s) | join the destination with the operand |
| creation | `RFnId{fiMember}`, `RMakeClo{mcFn}` | add the member (§4.1) to the destination's class; `RMakeClo` with a non-empty env marks the class as capturing |
| direct call | `RCall{caCallee, caArgs, caCaps}` | join each argument with the callee unit's parameter i, each capture with its capture parameter, and the call's destination with the callee's result |
| call through a value | `RCallRef{crFn, crArgs}` and `RCallRefHead`; the tag dispatch (`RTagStash{tgsV}` then its `RTagIs` arms) | record a pending call on `crFn`'s or `tgsV`'s class at signature s (§4.2). A tag dispatch's arms are direct `RCall`s and are walked as such, so the pass also sees today's member set |
| devirtualized call | an `RCall` whose source node (`irNodeAt`) is a `Call` whose `callFn` is an `Ident` bound to a `let` or parameter, not a `FuncDecl` | a call through that binding's class at s, recorded `today=direct`. A one-member tagged set's call is often lowered this way, with no stash (D18057's `h(3)` is `call $hdbl`), so without this row the pass sees no value call there and `lost` cannot fire |
| extern | `RCallHost` | each function-holding argument's class is marked extern |
| container | the field, element and map kinds of §2 | join the operand with the row's place |
| into a box | any move (`RCoerce`, `RStage`, `RCopy`, …) whose destination rep is `RBox` with a function arm | join the operand with the (box rep, arm) place for the operand's arm. With several function arms this is design §1.4's injection: each member joins its own arm's place, not one. A box-typed variable carries no function class of its own; copying a box moves nothing the arm places do not already share, like a record variable |
| out of a box | `RArmUnbox` at a function arm | join the destination with the (box rep, arm) place |
| box to box | `RAsUnion` (the box at a sub-union) and a widening coerce between two `RBox` reps (`emitWideRetagChain`'s shape) | for each function arm, join the source's (rep, arm) place with the destination's matching arm: the reps differ in `rbArms`, so the keys do |
| cell, env, global | §2's kinds | join with the pointee, the env slot or the global |
| equality | `RClosureEq{cqL, cqR}`, `RIdentityEq` on function values | join the two operands (design §1.4) |
| list copies | `RListCat`, `RListCopy`, `RListSlice`, `RListStage`, `RSpread` | join the element places of every list rep involved |
| record copies | `RRecCopyPure`, `RRecDown`, `RRecMember`, `RSharedRead`, `RSharedFieldSet` | join field places. `RRecDown` and `RSharedRead` read a field at another row, so they join the two rows' places for that field |
| box arms | `RToBox`, `RUnionStage`, `RVariantChain`, `RHoleOptBox`, `RNulNoneBox` (into a box); `RRetag` (box to box, like `RAsUnion`) | as the three box rows above |
| out of a nullable | `RNicheRead`, `ROptRead`, `RFieldNull`, `RNullOf`, `RRetNull` | moves. `ROptRead` and `RNicheRead` are how `if f != null { f(x) }` reads the function; the generator's `nullable` delivery depends on them |
| value wrappers | `RAsgParked`, `RAsgUnwiden`, `RAfterEffects`, `RRecover`, `RStashSet` (the tag stash's write side) | moves of their operand |
| today's bundle | `RBundlePick`, `RHolderPick`, `RHandPick`, `RResultPick` | the record read is a field read of the bundle record's row, so it joins like `RGetField` |
| no function value | arithmetic, strings, atoms, the `*Eq` helpers, `SBr`, `SLoop`, `SSwitch`, `REnvDrop`, bounds checks, `STrap`, `RBoxNarrow` (a record or an atom, never a function), the map and list ops on non-function rows | nothing |

Exported function values, and globals an export reaches, are marked open, as an extern is.

## 4. The fixpoint

### 4.1 Members and instances

A member is a source declaration: an instance unit's member is `monoInstOrig` of its slot
(`emit_state.vl:2591`, the registry `monoKeys` / `monoInstFe`), and a non-instance's is itself. A
lambda instance lifted in two enclosing instances is two units with one member (design §1.3,
column `env`).

**A lambda clone is its template's member** (D18092). Inside an instanced body a lambda is mono's
clone, a lifted `FuncDecl` with no `nodeSrc` entry and no `monoOrigNode` / `monoInstFe` slot, so
member identity by node splits one generic body's lambda into one class per instance. Map a clone
to its template before taking identity: `monoLamTplOf(ix)` (**new**, in a new module, since `emit_mono.vl` is frozen) follows a
clone back to the first template, as `monoCallTplOf` does for calls (D6743), from a map filled at
the four sites that already call `fnTagLeafCarry(clone, template)`: `monoLamInstallClone` and
`monoCloneLambdaPinned`'s installs among them. The tag id is already carried that way, so a test
by tag id is clone-safe; a test by node is not. `emit_mono.vl`'s function count may only fall (`frozen-fns`, `scripts/arch-ratchets.vl`, #11147), so the map and both functions live in the new module, and `emit_mono.vl` gains only the recorder calls beside its four `fnTagLeafCarry` lines. Control (§6): one generic body's lambda at two
instances is one member, and D18092's repro keeps printing its want. R2 deletes D18081's interim
decider, which asks membership at emit.

`inst(m, s)`: the unit of member m at s, from the same registry. Mono keys a generic or hole
member's instances by type arguments, not by call signature, so two signatures that seal to one
instance key are one unit. `inst` maps s to that key through the callee's parameter binding,
with `widenLitTy` applied to **both sides**, never by comparing the unit's `TyFunc` to s as
written: a literal-widened s must find an `i32` unit. It is keyed **new** by (member, instance
key) at the hook. Missing means no unit exists.

**Open framed keys.** INST-P4's substitution census (branch `inst-p4-ty-census`, master
`296145af`) finds 23,727 (node, instance) pairs in 2,212 programs whose substituted type stays
open, 95% of them function-typed. Half sit under an open framed instance key: a hole function
argument keys the instance at its open arrow (`?m1.0=(_, _) => _`), and the closed twin key is
computed but not emitted. `inst(m, s)` misses those units, so it reads the pair as missing. R1
prints each missing pair whose member has a unit at an open key as `openkey`, apart from `inst`,
`stub` and `open`, and its first run compares the `open` and `openkey` populations with INST-P4's
by program. 23 of the 25 compiling F1c rows sit in that group, 18 under an open key (INST-P4).

### 4.2 Signatures

`s` is an interned id of the call's sealed, literal-widened `TyFunc` (design §1.1): the parameter
types are `widenLitTy` (`check_relate_core.vl:13309`) of each argument's `nodeTyAt` at the unit's
instance (`emit_capture_frames.vl:570`), and the result is the call node's type. The source call
node is `irNodeAt` of the `RCallRef` or `RTagStash`. Two ids are equal when `tySameSealed` says so;
the intern table makes that one compare per new signature. `RCallRef.crSig` is a `$fnsig` index,
keyed by reps, so it is coarser than a VL signature and is not used.

### 4.3 The worklist

Each class root holds: members, signatures S, pending calls, the pointee, flags (capturing,
extern, open), place counts by kind, and today's storages (§5). Union by size; the smaller lists
are appended to the larger.

1. Walk every unit (§3). Joins happen at once; every new (class, member) and (class, call) pair
   is queued.
2. Pop a pair. For a member m and a call p at s on one class: if `inst(m, s)` exists, join p's
   arguments with its parameters and p's destination with its result. Otherwise record (m, s) as
   missing on the class.
3. A merge queues the cross pairs: the members of each side with the calls of the other.
4. Stop when the queue is empty. Joins only merge and the pairs are finite (members × calls), so
   this terminates. Union-find with path compression makes it near-linear in places plus pairs.

R1 does not build the missing instances. It classifies them (§5) and prints them. Building them is
R2a's.

### 4.4 Rep per class

As design §1.2: no members → no rep (an inert place); one member, no capture, no extern or open
flag → `Direct`; members none capturing, no extern or open flag → `Tag(n)`; else `Closure`.
`k = |S|`.

## 5. Today's answer, and the verdicts

**Today's storage per place**, read off what the builder already wrote:

| today | when |
| --- | --- |
| `tag` | the place's type is tagged (`fnTagTyIsTagged`, `check_fn_tag_facts.vl:28`), or its rep is `i32` with a function type, or it is a tagged id's `i32 \| null` box (`RTagClo.tcBox`, `RCloTag.ckBox`), whose rep is a box |
| `closure` | its rep is `RClosure` or its nullable |
| `bundle` | its type is a bundle record (`elabPinIsBundleOf`) or a field of one |
| `direct` | no place: a baked callback call has no value. It is counted from the call side, as a direct call to an instance whose declaration is a function-typed parameter's sole member |

**Today's members of a tagged place** are the members of its set (`fnTagMembers` of
`fnTagSetOfTy`). Those are what the `lost` verdict compares against.

**`lost` is judged at the dispatch** (coordinator's amendment, 2026-12-01). A tag id is its
member's declaration node, so any id fits any id slot: a place's narrower set loses nothing. What
loses a member is a call: one that reaches the callee along the directed edges (every move one
way, an alias both) and is absent from a tag call's set (`fnTagCallSetOf`), or is not a
devirtualized call's one callee. Members compare by source declaration name, keyed by node where
two source declarations share it. The gate reads reach along edges that pass no container slot;
a member that reaches a call only through a slot is `lost-slot-call`, and a slot place whose set
misses a reaching member is `lost-slot`, both counts until R2's allocation-site slots, because a
class of containers merges distinct objects' slots. D18092's repro is the `lost=0` control: it
runs, and the stage (d) count's `lost=1` on it was that imprecision.

**Missing pairs, split three ways.** For a pair (m, s) that `inst` did not find:
- `inst`: the checker typed the call at s and its own facts put m among its members
  (`fnTagArmsAt` at the call for a tagged set). This is a validated pair with no instance.
- `stub`: no checker fact puts m at that call.
- `open`: the class is a closure today, so no checker fact names its members. R1 cannot tell
  validated from not. The generator's oracle settles it per tuple: an AGREE tuple never reached
  the pair. This is R1's stated limit (coordinator, 2026-11-30). R1's first run reports the open
  population's size (pairs, classes, and programs with one) on the corpus, self and the
  generator's product, so R2 knows how much rides on it.

**The row per class** (design §3.3), banked by `ir_fnrep_rows.vl`:

```
fnrep class <id> places=<kind>:<n>,… members=<name>,… S=<sig>;… rep=<direct|tag:n|closure> k=<k> today=<tag:n,closure:n,bundle:n> inst=<n> stub=<n> open=<n> verdict=<lost,mixed-today,sig2,demote,promote,env,mixed>
fnrep lost class=<id> place=<key> today-set=<names> missing=<names> at=<file:line>
fnrep kind <param|local|result|global|field|element|map|arm|env|cell> classes=<n> sig2=<n> demote=<n> lost=<n>
fnrep summary classes=<n> direct=<n> tag=<n> closure=<n> bundle=<n> inst=<n> stub=<n> open=<n> openkey=<n> open-classes=<n> open-programs=<n> lost=<n> demote=<n> promote=<n> env=<n> mixed=<n>
```

A class row is printed only for a class with a call through a value or a container place. Other
classes are counted in the summary only. The `kind` rows are what the coordinator reads to set
R2's order (design §4: largest measured loss first among the kinds whose Bundle lowering is
ready). The bank is its own `Map`-keyed list, not `ir_build.vl`'s `count`, which is a linear scan
(`ir_build.vl:1400`) and would be quadratic over a self-compile's classes.

## 6. Controls, before any reading is believed

CLAUDE.md: never trust a probe until a control that must trigger it does.

| control | must show |
| --- | --- |
| D18057's witness (`docs/internals/inventory/D18057.md`), while the row is open | `lost=1` at its tag call, missing `hinc`. The row is parked on R2 (#11073), so this holds until R2 |
| D18092's repro (it runs) | `lost=0` |
| a program with no function value | `lost=0`, no class row |
| `VL_FNREP_SHADOW=dropctl`: today's member list of the first tagged place loses its last member before the compare (comparison only, no build change) on a two-member tagged witness | `lost=1`. This is the permanent control, since D18057's will close. Not built in stage (e): it needs a host arm (`main.rs`), and D18057's witness is the failing control until it lands, which must be before D18057 closes |
| a `sig2` witness (`f(3); f(2.5)` through one binding, design §0) | `k=2` and `verdict=sig2` |
| a capture witness | `rep=closure`, and `demote` where today tags |
| the cross-instance env witness (`run(hdbl)`, `run(gid)` with a nested lambda stored into one list, design §1.3); its generator half is member kind `encl` (`mk(hdbl)`, `mk(gid)`, a lambda capturing `mk`'s parameter), the generator's step 2 | `env=1` |
| a cell aliased through two closures: one `let h = inc` captured and written by one lambda and read by another, both stored in a list | the cell's content, both lambdas' env slots and the writer's source in **one class** |
| one generic body's lambda stored at two instances (D18092's repro, `mk("a", 4)`, `mk(2.5, 4)`) | the clones are **one member**; with `monoLamTplOf` bypassed, two |
| one program with no function value | no class rows, all-zero summary |
| any program, flag off vs on | byte-identical module (`cmp`) |

## 7. Readings, the gate, and the generator join

`vl run` of the new `fnrep-shadow.vl`, `-- <mode>`:
- `<programs>` prints the rows.
- `--corpus` runs the `tests/cases` `@run` files and `scripts/silent-sweep/distilled/cells/` and
  `named/`, then prints the per-kind and summary totals.
- `--self` runs the self-compile (`compiler/entry.vl`) and reports its summary and the pass's guest
  fuel with the flag on.
- `--check [paths]` (default `tests/cases/closures`) exits non-zero on any call-level `lost` not in
  `lost-allow.txt`, or on a control that fails (`scripts/fnrep-shadow/controls/`,
  `tests/vl_fnrep_shadow_test.ts`, which also shows the gate failing on D18057's witness).

**The generator join** is COV-CLOS-3's (offered in its review of the design): `fnval_report.ts`
reads each tuple's rows and adds three columns. **step** is the step that flips its last class
(design §4: the latest place kind any of its classes touches). **explains** says whether a
failing tuple has a `lost`, `mixed-today` or `sig2` class. **residue** marks a failing tuple
with none. COV-CLOS-3 builds it as a `--shadow <rows>` input reading §5's format. Run over the
full product: 24,437 tuples after the generator's step 2 (`encl`). Step 2 also makes `gsame`
print, so DISAGREE is expected to rise above 132 as an honest new reading, not a regression.

**R1's acceptance** (design §3.3, review §5.1): flag off vs on is byte-identical on the
self-compile and the corpus; every control passes; `lost` is 0 outside `lost-allow.txt` on
the corpus, `tests/cases` and self, judged at calls over non-slot reach, with the slot level
deferred to R2's allocation-site slots; and the summary and per-kind rows are reported for self, the
corpus and the generator's product. P3's 617 `sig2` `tests/cases` files each show a `sig2` class,
or are listed as a disagreement between P3 and the shadow, which is read before R2.

## 8. Order of work (one PR each, after W1b)

1. **The pass, the rows, the host arm and the controls.** It is report-only. The `kind`, `env`
   and `mixed` columns are printed but not gated.
2. **`fnrep-shadow.vl`'s `--corpus`, `--self` and `--check`, `lost-allow.txt` seeded from the filed rows
   the first run names, and the `gate.sh` row.** Before the gate row is added, its CPU is
   measured against the 1,100 CPU-s budget (CLAUDE.md, Gates). If it is too costly, it runs
   only on the distilled cells and the rest stays on demand.
3. **The generator join** (COV-CLOS-3). Its per-tuple step column becomes R2's computed
   acceptance sets.
4. **A value-call bench, in `bench/` under its per-benchmark fuel ratchet** (coordinator,
   2026-11-30). P3 found `bench/algorithms/lambda-hot` byte-identical under all-closure (lambda
   lifting leaves no value call), so no bench prices FNREP's demotions. One hot loop calls through
   a parameter, a field and a list element of a two-member set; a `sig2` variant calls one value at
   two signatures, so Bundle's dispatch is priced too. It lands before R2a with its baseline
   written on master as it stands, so R2a's change on it is a graded number.
5. **A compile-cost case R2 must measure: [D18100](inventory/archive.md)** (coordinator,
   2026-11-30). One function-typed value anywhere raises every function's build fuel by about
   16%, and the self-compile's L2 by 6.5 to 7.5%. R2 reads the row's two programs and its
   200/400/800 ratio before and after, beside the value-call bench's runtime reading.

Each PR carries the `sweep` label as a compiler change. None needs a fuel ledger line, because the
pass does not run unarmed. Say so in the PR body, with `self-compile-time.sh`'s reading as the
proof.

## 9. Code outside the corpus that relies on `sig2`

The review asks how much code outside the corpus calls one function value at two signatures: a
class with |S| ≥ 2, which Bundle's dispatch carries today and all-closure storage traps on (P3's
688). This is input for the owner's trade-off, not a ruling (coordinator, 2026-11-30). Measured on
master `f5fcd887e`, by inspection of every function-typed place.

| code | function-typed places | calls through them | `sig2` classes | programs that change or are refused |
| --- | --- | --- | --- | --- |
| `std/` (20 modules, 365 functions, 32 generic) | 7 callback parameters of generic `array.vl` functions (`some`, `every`, `reduce`, `mapIndexed`, `retain`, `sort`, `sorted`); `test.vl`'s `body` parameters and its three `(() => void)[]` lists | 11 in `array.vl`, 5 in `test.vl` | **0** | **0** |
| emoji-sheep-tag | not measured | — | — | — |

- **`std/`:** every function-typed place has one written signature at each instance: a callback
  parameter is `(T) => boolean`, `(A, T) => A` and the like inside a generic, and `test.vl` holds only
  `() => void`. No function is held in a binding and called at a second signature, so no class has
  |S| ≥ 2. A caller can still build one from std, by handing one held function value to two
  instances, but that is the caller's program, and the corpus and P3 count it, not std.
- **emoji-sheep-tag** (`voces/emoji-sheep-tag`, the Track B consumer): not measured, because this
  session could not attach the repository. The measurement is the same inspection over its `.vl`
  files once the owner adds the repository to a session, or R1's shadow once it runs (coordinator ruling: the shadow), `verdict=sig2` per class (§5), counted per program.

## 10. Heap headroom after W1b, and the frozen files

**Heap headroom.** W1b (#11141) keeps every unit's compacted IR from the prebuild until its claim.
The L2 self-compile peak live set is 1,466 MiB, 71% of the 2 GiB a copying heap holds.
`scripts/self-compile-time.sh` fails past 75%, which leaves about 67 MiB: this is the binding
constraint for R1 and R2 (COV-START, from FNREP-DESIGN's notes).
- R1 reports its own L2 peak live set against this figure (self-compile-time.sh's `peak live set`
  line) before READY.
- R2 moves the IR verifier after its cross-unit hook. Since W1b, each unit's verify runs inside the
  prebuild (`irPrebuildFn`, `ir_build.vl`), before any unit lowers. A cross-unit hook belongs after
  `prebuildFns`' loop (`emit_sections.vl`), with verify moved to run after it.
- Compaction at keep time (`irCompact`) empties the builder, pass and verifier tables and, on
  non-leaves, `irNodeRep` / `irNodeTy`. A hook that needs one reads it before compaction, or
  reclassifies the field in `tests/ir_compact_guard_test.ts`.

**Frozen files.** `scripts/arch-ratchets.vl` (#11147) counts the functions of `check_fn_tag.vl`,
`emit_elab.vl`, `emit_mono.vl` and every `recFreshConvert*`, and each count may only fall; a new
function in one reds unless the PR names a clause-1 row. R1 adds no function to them: its pass is
`ir_fnrep.vl` and `ir_fnrep_rows.vl` (§1), and `monoLamTplOf` lives beside them (§4.1). R2's fixes
land outside them, or as a merge of existing arms.

