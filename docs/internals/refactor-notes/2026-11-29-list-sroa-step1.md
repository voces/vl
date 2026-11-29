# Local-list scalar replacement, step 1 (review item 10): plan and measurements

Coordinator ruling 2026-11-29 (COV-CALL lane). The seam was agreed with COV-START the same day.

## Why
The allocation census of the self-compile (`scripts/alloc-census.ts --self <named seed>
compiler/entry.vl --by-fn`, master `e8f85a73c`) counts 106.47M list headers against 60.19M
backings. The surplus is empty lists, not headers sharing a backing:
- a `[]` builds a header with no backing, and the backing comes on the first push, in `__grow_N`;
- 65.41M headers come from functions that allocate no backing;
- the grow helpers allocate 29.51M backings;
- so at least 35.90M headers (33.7%) belong to lists never pushed to.

## The predicate (`compiler/ir_list_sroa.vl` at 8155c4f40, back with the rewrite)
An **alias class**:
- **root:** a variable an empty `RMakeList` defines;
- **members:** the root, plus every variable whose only definition is an `SAssign` copy of a member. A `const xs = []` lowers as a temp plus that move.

The class is split only if every read of every member is a receiver-only use:
- the receiver of an `RListPush` (not a staged receiver);
- an `RListGet`;
- an `RListLen`;
- the list of an `SListSet`;
- an `SBoundsCheck`;
- a copy into the class.

Anything else escapes the whole class, decided once from the complete use sets.

## Reach on the self-compile (probe rows under `VL_IR_SHADOW`)
**395 of the 9,561 empty-literal roots form a splittable class.** The others escape as:

| how the root escapes | roots |
| --- | ---: |
| passed to a call | 3,688 |
| assigned to a global | 2,968 |
| another rhs | 1,060 |
| returned | 700 |
| copied into a multi-def variable | 230 |
| used by a for-in | 186 |
| stored into a field | 130 |
| staged push receiver | 93 |
| pop | 55 |

COV-START's list-walk PR turns the for-ins into length and index uses.

**Dynamically,** the 82 functions holding a class account for 22.8M backing-less headers, an upper bound of 21% of all headers. The biggest:
- `narFitElemsOf`: both of its lists, 11.0M;
- `elabLitKids`: 2 of 3 lists, about 3.4M;
- `initJoinsWiderRecord`: 3.4M;
- `elabKeyAtPos`: 1.1M.

## The rewrite (to build)
- **Where it runs:** one pass, `irListSroa(ib)`, in `claimFn` and `claimStart` after `irBce`, at every rung. It rewrites only what `irBce` left.
- **Locals:** a class becomes three locals, a nullable backing, a length and a capacity.
- **Rewrites:**
  - `RListLen` becomes a read of the length;
  - an `SBoundsCheck` becomes an unsigned compare against the length, and a trap;
  - get, set and push become split kinds over the three locals;
  - the grow path, inline: 4 slots when the list has none, else twice its capacity, copying the live prefix (`irListGrowFnCode`'s policy).
- **Verifier:** no list op may name a split variable, and the backing rep is admitted only for split variables.
- **Not yet split:** a push whose value is used; a list whose element is packed or boxed, until each has a lowering.

## Proof bar (coordinator)
- **The position matrix,** plain and `-O`: field, list and map stores; return; argument (std included, and a callee that pushes); closure capture; alias then push; conditional alias across a join; for-over while pushing; `.length` after pushes in a loop; a list of lists; a generic instance; `?? []`.
- **Measurements:** this census; self-compile fuel and L2; peak live and collections; bench fuel.
- **Sweeps:** 0 runs → not-runs, rep-fuzz, and an identity diff limited to programs with a local list.
