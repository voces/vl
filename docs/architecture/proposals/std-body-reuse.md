# Emitted-body reuse (`std-body-reuse`)

[Architecture](../README.md) › [Proposals](README.md) › `std-body-reuse`

**Status:** proposed; nothing built. The key below is incomplete until the module-relative id scheme
is settled (see Owed).

**Invariant.** The lowering of a function body has one producer, the lowering itself. A store of
lowerings is a memo of that producer: a read through it returns exactly what a rebuild returns for
the same key, and no reader can tell which one answered.

## Prevents by construction

A wrong body served from a stale entry, and the opposite failure, a compile that rebuilds the same
lowering for the same inputs every time, so that the cost of a program tracks the code it reaches
instead of the code it wrote.

## How it works

- **The memo is not a second producer.** Every fact in a stored body (node types, bindings, reps,
  function storage) is produced by the lowering that ran when the entry was made. Readers of a hit
  function's signature and representation still read the check's facts; the store replaces only the
  construction of the body's IR. A hit is therefore sound only where the check ran for the function,
  so this page alone does not shorten the check. Skipping the check for a hit body is
  [`lazy-check`](lazy-check.md)'s and the per-module memo's to decide, and the key must then carry what
  they read.
- **The key is the complete input of the lowering.** One list, each member read by name: the body's own
  source hash; the content hash of every dependency the body calls into, transitively, because the
  body is lowered against their signatures, representations, function-storage decisions and inline
  choices; the instance's binding of each type parameter as a content hash, never an interned id
  and never type text (a body whose holes are typed from its caller is keyed by that typing);
  whether the function is address-taken or direct-call only, which decides its table slot and
  closure representation; the compile mode (optimisation level, fuel instrumentation, target
  flags); and the compiler's own identity. A key that omits an input is the one defect class this
  mechanism has, so the verify mode below grades the key, not only the value.
- **The value is relocatable.** Stored ids are module-relative: symbols, and also type ids, global
  indices and instance hashes, which are per-compile today. A value that holds a per-compile id is
  not storable; the page owes the scheme before any step builds.
- **A hit and a rebuild are byte-identical, checked.** Verify mode rebuilds every hit and compares; the
  matrix mutates one input at a time (a callee's body, a flag, a type argument, an address-taken use)
  and requires a miss.
- **A miss rebuilds and emits the same diagnostics.** A refusal or lint a body raises on a miss is part
  of the entry and is replayed on a hit, so a cold and a warm compile print the same.
- **One mechanism, every module, no list.** User code and std use the same store; there is no set of
  cached modules and no annotation. This is why it is not a saved std snapshot: any module hits, a
  miss is an ordinary build, and nothing marks std as isolated. Std hits most because its demand is
  stable.
- **It amends a stated principle.** [`README` §4](../README.md) says no fact survives from one compilation
  to the next, and [`phase-life`](phase-life.md) releases every table at its phase boundary and traps a
  read after. If the idea is accepted, §4 is amended in place: a stored fact is allowed only as a
  memo under a complete key with a read-through equal to the rebuild. phase-life is unaffected: the
  store is read at a body's construction, before the phase that releases the tables a rebuild
  would have read.

## What it measures, and what it cannot reach

The measurements are in the PR body that carries this page. The claim they support: std demand is
nearly constant across programs and almost every emitted std body repeats one already emitted, under
a normalisation looser than the key, so the repeat share is an upper bound on the hit rate, taken
from a sample of the corpus that is not shown to represent user code. The build's lowering share,
build minus check by guest fuel, is the most this mechanism can remove; the check share of the same
std bodies stays until the check skips them. Wall time is not assumed proportional to fuel.

## Owed before any code

1. The module-relative id scheme for type ids, globals and instance hashes (the symbol-id work of the
   phase-products plan covers symbols only).
2. The rendered-spelling key family gone, or step 2 gated on it: a store keyed over type text is a
   second producer of type identity.
3. Store location, growth, eviction and concurrent writers: a coordinator ruling.
4. Acceptance rows: the class "a wrong body served because the key misses an input", each witness one of
   the mutations above.

## Steps

1. Agree the key list and the id scheme with the phase-products plan; record both here.
2. A read-through store with verify mode on, reached by the general path for any module.
3. Measure the `std:io` set; the reading names which of the lowering and the check moved.
