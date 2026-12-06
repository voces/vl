# Narrowing demand, 2026-12: what a postfix `x!` would be asked to do

Question (coordinator, for the owner's ruling on a checked postfix `x!`): how much code works
around a value its author knows is non-null, and how much of that is missing narrowing rather
than a fact no narrowing rule can reach? The residue in the last section is the honest demand
for `x!`.

## Method

`vl run scripts/narrow-demand.vl -- --tsv <file>` (3 s) lexes every `.vl` file under `compiler/`,
`std/`, `scripts/`, `tests/`, `lsp/`, `bench/` and the ```` ```vl ```` blocks of `docs/spec/` and
`docs/guide/` with the compiler's own lexer, and records four site kinds:

| site | what it matches |
| --- | --- |
| `?? <literal>` | a default that is a number, string, boolean or `[]` (not `?? null`) |
| `as!` | `x as! T` with `T` not a numeric or `v128` type (those are conversions) |
| fail-guard | `if x == null { … }` whose block calls `fail`, `die`, `trap`, `panic`, `*Fail`, `*Refused` |
| temp | `const t = <operand>` whose next line tests `t` against `null` or with `is` |

Each site is grouped by the fact found earlier in its function (a `has` of the same key, a store
to it, a `.length` test of the popped list, a null test of the same place, iteration over the
same map) or, failing that, by how the default is used (compared against a literal afterwards,
stored back, accumulated). Everything else is `unproven/<operand shape>`. The grouping is
textual, so it was graded by hand on samples (below); the table counts are the script's, the
precision notes are the samples'.

Two populations, never added together:

* **hand-written**: `compiler/`, `std/`, `scripts/` (less the two corpora), `tests/` (less
  `tests/cases/`), `bench/`, spec and guide examples. 9,310 sites in about 632,000 lines.
* **corpus**: `scripts/silent-sweep/` (census and distilled cells), `scripts/capability-probes/`,
  `tests/cases/`. 12,013 sites. These programs exist to exercise `??`, `as!` and narrowing;
  a hand sample of 10 `unproven` corpus sites found every default reachable or the subject of
  the test, so the corpus measures the feature's coverage, not demand. It is reported for
  completeness only.

## Census

Hand-written population, `?? <literal>` and `as!` sites (`vl run scripts/narrow-demand.vl`, master
`6c7f291f7c`):

| group | `??` | `as!` |
| --- | ---: | ---: |
| default/sentinel-tested | 1,000 | 0 |
| default/then-stored | 282 | 0 |
| default/accumulate | 84 | 0 |
| pop/after-length-test | 200 | 0 |
| place/after-test | 27 | 4 |
| map/after-has | 77 | 0 |
| map/after-set | 132 | 0 |
| map/key-from-iteration | 102 | 0 |
| unproven/index | 1,109 | 0 |
| unproven/get | 212 | 0 |
| unproven/call | 102 | 1 |
| unproven/pop | 68 | 0 |
| unproven/other, name, field | 155 | 6 |

Fail-guards: 51 (compiler 20, scripts 23, tests 4, bench 3, docs 1). Temps: call 5,335, index
200, field 87, get 62, other 11, pop 3.

## Families

Each family is named by the fact that would make the workaround unnecessary.

| # | fact | hand sites | status | row |
| --- | --- | ---: | --- | --- |
| 1 | first `pop()` under a `.length` test (N3.5) | 200 | ruled, built: the default is dead and warned | none |
| 2 | a null test or write before the read (N2.1, N3.2, N4.1) | 27 | ruled, built; the dead default is not reported | D18673 |
| 3 | a guard whose helper never returns (S8.2) | ≈120 | ruled: the helper must be declared `never` | none (re-spell) |
| 4 | `m.has(k)` before `m[k]` | 77 | decided as a spelling (lint `map-has-guard-reread`) | D18675 |
| 5 | `m[k] = v` or `m[k] != null` before `m[k]` | ≤132 | ruled, planned (N1.1, D18526) | D18526 |
| 6 | `k` taken from iterating `m` | 102 | no fact owed: `for k, v in m` | none |
| 7 | `k.push(v)` before `k.pop()` | 12 | unruled (N3.5 has no write producer) | D18674 |
| 8 | `k.length > e`, `e` not a literal | 8 | not provable: `e` may be negative | residue |
| 9 | a parallel list's `.length` tested | 31 | not provable | residue |
| 10 | a push in another function (enter/leave) | 16 | not provable | residue |
| 11 | a key inserted by an earlier pass | ≈35 (sampled) | not provable | residue |
| — | none: the default is the meaning | ≈2,950 | not demand | — |

### 1. Proven first `pop()` (relics)

All 200 are compiler sites written before N3.5 and already warned by `dead-coalesce-default`
("the `todo.length` test guarantees this first `todo.pop()` returns a value"):

    compiler/emit_elab.vl:7996      const x = todo.pop() ?? -1
    compiler/check_decl_scan.vl:1092  const at = stack.pop() ?? -1

Not demand: deleting the `?? -1` is the fix.

### 2. Dead default after a test or write (D18673)

The read is already narrowed, so the default can never be used, but `checkCoalesceBinNode`
exempts every narrowed place from `dead-coalesce-default`, so nothing reports it:

    scripts/day-one/sample.vl:937   if n == null { return usageError(…) }
                                    if a == "--seed" { seed = n ?? 0 }
    scripts/day-one/minimise.vl:136 if n == null { return usageError(…) }
                                    index = n ?? 0

Not demand: narrowing already holds. D18673 asks for the warning, which would make the checker
the instrument for this family and for every later relic.

### 3. Path-ending helpers not declared `never`

`scripts/lib/common.vl:die` (imported by 56 scripts) and about ten local `die`/`fail`/`usage` copies (`scripts/lib/wasm-cases.vl:fail` among them)
under `scripts/` call `exit` but are not declared `: never`. S8.2 and T1.5 rule that `never` is
never inferred (`tests/cases/functions/error-unannotated-trapping-function-does-not-narrow.vl`
pins it), so `if x == null { die(…) }` does not narrow `x`, and the author pays for it three
ways:

    scripts/sentinel-census.vl:1310  if v == null { die("…", 1) }
                                     limit = v ?? 0
    scripts/spec-links.vl:72         if t is IoError { die("…") }
                                     return t as! string
    scripts/dup-census.vl:157        die("dup-census: cannot list …", 2)
                                     return

About 110 `return` lines directly after a `die`/`fail`/`usage`/`bail` call under `scripts/` and `tests/`, the
4 hand-written `as!` presence assertions after such a guard, and about 15 of the `place/after-test`
and `unproven/name` defaults. (The compiler's `emitFail(…); return -1` is excluded: `emitFail`
records a diagnostic and returns by design.) The fix is `: never` on the helpers, a tree cleanup;
no language change and no row.

### 4. `has` then read (D18675)

    compiler/check_alias_transparent.vl:156  if !cUserTypes.has(name) { return -1 }
                                             const ti = cUserTypes[name] ?? -1

A `has` test is not a narrowing (N2 lists no such test), and the language has decided the
spelling instead: `map-has-guard-reread` reports the double probe and advises
`const v = m[k]` narrowed once, or `m[k] as! T`. It fires on `if m.has(k) { m[k] }` (26 sites)
and misses the negated early-exit form (40 sites); D18675 files that gap. Whether `has` should
narrow `m[k]` instead is a coordinator question the lint already answers no to; nothing here
argues for reopening it, since the single probe is also the faster program.

### 5. Store or test then read (D18526)

`m[k] = v; … m[k] ?? d` and `if m[k] != null { … m[k] … }` need `m[k]` to be a place. N1.1's
[planned] paragraph rules exactly that (a `const` or unreassigned `let` key, ended by any write to
the container or a call that may write it), filed as D18526. The textual group overcounts: in a
sample of 9, the store dominated the read once; the others stored in another branch or loop.
D18526's grading list should gain the write spelling (`m[k] = 4; return m[k] + 1`), which N4.1
plus N1.1 make owed.

### 6. Key from iterating the same map

    compiler/check_fn_tag.vl:1400   for o in ftLeafTys.keys() { … const lt = ftLeafTys[o] ?? [] … }
    compiler/check_bind_rows.vl:744 for nm in callBindAgreed.keys() { const t = callBindAgreed.get(nm) ?? -1 … }

`for k, v in m` already binds the value with no lookup. Not demand.

### 7. Push then pop (D18674)

    compiler/check_elab_cap.vl:1399  const own = qpOwn.pop() ?? false   (pushed earlier in the function)

N3.5's fact has a test producer and no write producer; D18674 files the spec gap. Most of the 12
sites cross a call between push and pop that may write the list, so the rule would remove fewer.

### 8–11. The residue: facts no narrowing rule reaches

These are the sites where the author holds an invariant the checker cannot see from the
function. They are the demand for `x!` (or for `?? panic(…)`, or for `as! T`, which already
exists):

* **Parallel lists** (31): one list's `.length` is tested and its siblings, pushed in lockstep,
  are popped.

      compiler/check_fn_tag.vl:5297   while xs.length > 0 {
                                        const x = xs.pop() ?? -1
                                        const p = ps.pop() ?? -1
                                        const g = gs.pop() ?? -1

  A list of records is the re-spelling that needs no assertion and is one allocation.
* **Balanced push and pop across functions** (16):

      compiler/wasmEmit.vl:32233      luOvLocalLeave(armOvMarks.pop() ?? 0)   (pushed by armSiteArmEnter)
      compiler/ir_lower.vl:7024       lwFloor = lwFloors.pop() ?? 0

* **A bound that is not a literal** (8): `while b.length > at { tail.push(b.pop() ?? -1) }`
  (`compiler/ir_build.vl:16758`) is non-null only because `at >= 0`, which no rule tracks.
* **A key inserted by an earlier pass** (≈35): in a sample of 38 `unproven/index` and
  `unproven/get` compiler sites, 37 were sparse side tables where a miss is meaningful (`false`,
  `[]`, `-1` passed on or returned) and one assumed presence:

      compiler/check_access.vl:900    elabCallDeclNote(ix, fnDeclIx[rfn] ?? -1)

  Scaled to the 1,321 sites that is about 35, with a wide interval. Add the one hand-written
  `as!` of this kind, `scripts/spec-links.vl:290` (`chapterOf(id) as! string`), and the
  compiler's 20 internal-invariant fail-guards (`if st == null { return emitFail("… has no store
  plan") }`), which are the checked spelling an `x!` would replace with a trap.

**Total honest demand in hand-written code: about 90 to 110 sites in about 632,000 lines**
(31 + 16 + 8 + ≈35 + 1, plus the 20 compiler guards if their recoverable refusal is counted as
an assertion). For comparison, about 450 sites (families 1, 2, 3, 6) need no language change, and
about 220 (families 4, 5, 7) are owed by a rule already filed or a spelling already decided.

## What the numbers say

* Weak inference is not where the dummies come from. The largest workaround family by far is the
  sparse side table (`m[k] ?? -1`), where the default is the meaning; it asks for nothing.
* Of the sites that do work around a known non-null value, more than three quarters are already
  provable today (families 1, 2), need a one-word annotation (3), or are owed by a filed or decided
  rule (4, 5, 7). An `x!` would let those stay unfixed, which is the owner's worry.
* The residue is mostly two shapes: parallel lists and enter/leave stacks. Both are
  representation choices of this compiler's code rather than missing facts, and `as! T` already
  asserts them with a checked trap. The one shape `as!` handles badly is the map read, where
  `m[k] as! V` repeats the value type; the lint already offers it.

## Rows filed

* D18673: a dead `??` default over a narrowed place is not reported (code row, ruled).
* D18674: the first `pop()` after a `push` is `T | null` (spec gap, N3.5).
* D18675: `map-has-guard-reread` misses the negated early-exit guard (code row, ruled).

D18526 (computed-index places) already covers family 5. Family 3 is a scripts cleanup, routed to
the coordinator.
