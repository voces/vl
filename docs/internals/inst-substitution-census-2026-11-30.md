# The substitution census (INST P4), 2026-11-30

INST-P4. The go/no-go reading for INST ([soundness review](soundness-architecture-review-2026-11-30.md)
§4.2, step P4 of §5.0). It asks, for every (node, instance) the corpus compiles, whether
`subst(templateTy(node), instance binding)` gives the type today's producers give. It is shadow only:
a post-compile pull that nothing in the pipeline calls.

Measured at master `296145af` plus the instrument (this branch). Each figure names its population.

## Verdict

**Substitution does not yet reproduce the instance's types, and the gap is the template, not the
substitution.** Over the 259,153 (node, instance) pairs of the 10,382 corpus programs that elaborate
an instance key, subst is closed and agrees with every other answer on 200,460 (77%); 23,835 (9%)
have no template type (a node minted after the elaboration took the column); 27,962 (11%) stay open
under subst; 6,887 (3%) are closed and differ. Of the 34,870 pairs printed (open or differing):

- **23,727 (68%) are function-typed references that every producer leaves open** (`(T) => T`,
  `(_) => _`). That is F1c's population (storage, FNREP), not an INST disagreement.
- **About 4,900 are cases where subst is right and a producer is not**: mono's clone column holds the
  template's type unsubstituted (B2, 3,318), or the elaboration's record stays open (B1, 1,061).
  A single reader built on subst removes these.
- **About 5,800 are cases where the elaboration (and mono) are right and subst cannot be**, because
  the template does not hold a type over the instance's variables. They are five mechanisms (A1, C2,
  C5, C6, C7 below). Each one is a template fact that L2 or the checker must change before I1's one
  reader can be subst; none of them is a substitution bug.

So I1 is a **go** as "one reader over today's producers" (the review's I1 wording), and a **no-go**
as "one reader that is subst" until A1, C2, C5, C6 and C7 are closed in the template.

## Instrument

- `compiler/inst_ty_census.vl`, exported as `tyCensusBuild`/`Len`/`At`; the host prints its rows
  under `$VL_TY_CENSUS=1` as `[tyat] <path>: <row>` and bypasses the compile cache for it.
- It runs after the module is final and reads what the compile leaves: the instances
  (`ekDecl`/`ekNames`/`ekTys`), each instance's node records (`elabNodeTys`), the template column as
  the elaboration took it (`elabGenTy`), mono's frames (each `fnStmts` slot's key, `elabKeyAtPos`) and the clone
  nodes' column (through `nodeSrc` back to the template node).
- Per (template node `t`, key `k`): **S** = `elabSubstOpen(elabGenTy[t], k)`; **E** = the
  elaboration's record at `k`, and **R** = its reader `elabNodeTy(t, k)`; **M** = the column of a mono
  clone of `t` in a frame keyed `k`. A node an instance body shares with its template is marked
  `shared`, since its column is the template's.
- Tags: `dead` (the node sits in an arm the instance makes dead), `repkey` (a `$rep.<i>` storage
  entry), `unbound` (a default only unbound calls key), `SEid`/`SMid` (equal by `tySame`, different
  `TyId`), `Soutlier` (E = M, S differs), `retyped` (the template column changed after the
  elaboration took it), `narrowed` (a narrowed read).
- Also: one row per key (open or closed binding, framed by mono or not), recursion at a changed
  binding (`poly`), each `is` test's `isVarTyIx` column against the instance's own tested type, and
  under `-O` each mono frame no key types (`ufr`).
- Cost: nothing on a normal compile (no call site). The seed grows 18,820 bytes (+0.27%), inside
  the seed-size gate, so no baseline is written. Under the variable, a corpus program pays a few ms;
  the 26,750-program pass took 5 m 47 s wall at 4 jobs.
- **Limit.** M is the clone's column at the end of the compile, not at mono's re-check: an emit pass
  that retyped a clone reads as mono's answer. `retyped` marks the template-side form of that.
  637 pairs carry it.

  **Erratum (frame key).** The mono walks read `nodeTyIxIn(ix, fe)` with `fe` a `fnStmts`
  position, where per-frame records are keyed by the function node (`fnStmts[fe]`); corrected in
  #11106. Measured on master 1b2e02853 over 26,804 programs with both keys and a counting probe: of
  219,180 mono-frame reads, the old key never matched a per-frame record, and the corrected key
  matches 48 reads, in 5 named cells (d15293_bare_record, d15293_called_two,
  d15293_two_instances, d15296_two_instances, d15549_list_field). All 48 are on nodes an instance
  body shares with its template, and the census takes mono's answer only from clone nodes, whose
  own column either key reached. Every group is unchanged to the pair (A3 23,931 vs 23,932, from
  interleaved output). #11106's own figure, 15 moved `tyat` rows in one program
  (`tests/cases/closures/hole-fn-list-alias-in-generic-at-instance-type.vl`), counts a different
  unit over a different corpus: rows deduplicated by program, node, key and place, over
  `distilled/` and `tests/cases`. That program is the key's control,
  `tests/vl_inst_ty_census_frame_test.ts`, which reads the census's `frameown` rows: a shared
  node a frame records apart from the template's column.

## Population

| reading | value |
|---|--:|
| corpus programs built (`distilled/cells`, `distilled/named`, `tests/cases`) | 26,750 (22,147 build, 4,603 refuse) |
| programs that elaborate at least one key | 10,382 |
| keys | 33,929 |
| (node, key) pairs graded | 259,153 |
| S closed, and no answer differs from it | 200,460 |
| S absent: no template type (a node minted after the elaboration took the column) | 23,835 |
| S open | 27,962 |
| S closed, and some answer differs | 6,887 |
| pairs printed (some answer differs, or S stays open) | 34,870 |
| the self-compile (`compiler/entry.vl`) | **0 keys**: no self population |

Keys: 14,283 hole-function keys and 12,557 declared-generic keys are closed and framed. **3,114 framed
keys are open** (2,782 hole, 332 declared): mono emits an instance whose binding is not a closed
type. 3,361 closed keys are unframed (computed, not emitted; COV-CALL's "merged" column).

## Groups, by mechanism

Grouped by the agreement pattern and the node, then one witness per group ablated (one ingredient
at a time, §Ablations). Pairs are (node, key) pairs; programs are distinct files. Counts are from
the third pass, which carries every tag.

| group | mechanism (from the ablation) | pairs | programs | who is right |
|---|---|--:|--:|---|
| **A3** | a function-typed reference no producer closes: a generic function value (`(T) => T`), a hole lambda (`(_) => _`) | 23,727 | 2,212 | none: storage, F1c |
| **A1** | an instance keyed at an **open arrow**: a hole function value is the argument, the key holds its open type (`?m1.0=(_, _) => _`), and the call's result is a hole the key does not bind. 86% of A1 pairs sit on an open key | 3,772 | 797 | E (and M) |
| **B2** | mono's clone keeps the template's column: an un-annotated `let` of a composite literal mentioning `T` reads `T[]`, `(i32 \| T)[]`, `_` | 3,318 | 1,445 | S = E |
| **B1** | the elaboration's record of a hole function's literal `let` stays open where its reader already substitutes | 1,061 | 429 | S |
| **C2** | a numeric literal typed by its instance (`7` beside `x: T` at `T=f64` is `f64`); the template holds its default `i32` | 1,005 | 418 | E |
| **A2** | a list or record literal of hole lambdas that only mono closes | 446 | 83 | M |
| **N** | a node in an arm this instance makes dead (excluded: no instance type) | 332 | 172 | — |
| **C3** | a list or record literal built at another row (`null[]` at `(K \| null)[]`): the built-at stamp, BUILT's fact, not INST's | 283 | 203 | separate fact |
| **C5** | a hole function's node whose column the last instance's re-check overwrote (`string` where this instance has `i32`) | 190 | 90 | E |
| **C6** | residue, closed against closed; includes the **template join** `T[] ⊔ string[]` recorded as `T[]` at a valued `if`/`match` (19 pairs, 9 programs, D2836's spelling) | 216 | 73 | E |
| **C7** | a narrowed read: the template holds the test's type (`f64[]`), the instance reads another (`i32[]` at an unwritten list's default) | 160 | 60 | E |
| **C4** | a union narrowed per instance to the arms it admits | 141 | 66 | E |
| **E** | the reader `elabNodeTy` differs from S where the record agrees | 115 | 50 | read |
| **R** | a `$rep.<i>` storage key: the parameter row is the entry's by design | 28 | 4 | by design |
| **X** | two clones of one node under one key disagree | 19 | 10 | read |
| D, Z | mono closed and different; small residue | 56 | 29 | read |

Also measured:

- **`is` tests** (COV-IS's D18061 shape): 218 (test, key) pairs in 93 programs where the
  `isVarTyIx` column holds one check's concrete type (`f64[]`) and the instance's own test is another
  (`i32[]`, `never`). Subst of the column is the column, so subst cannot answer these either; the
  template's tested type must be the parameter's.
- **Identity apart from equality**: 13,216 pairs where S and E are equal by `tySame` but are two
  `TyId`s, 4,005 of them in printed rows. A reader that returns subst's row loses any identity-keyed
  fact on E's row (COV-CALL's `listTyUnwritten` case). Types are not hash-consed even for scalars
  (`R=i32` reads two ids).
- **Keys with no binding at all** (`-O` only): 873 mono frames in 543 programs are union or width
  pin copies with no key (850 pin one parameter). Their bodies share the template's nodes (17,042
  shared, 82 cloned); the instance's types come from the pins, which no key records. An INST key
  must carry them, or they stay a second typing path (D17931).
- **elab `<error>`**: 118 pairs in 60 programs where the elaboration's re-check failed on a key
  (A1, C5): keys such as `?apply2.0=i32` for a list-held hole function, a guess no call makes.

## Ablations

**A1** (`function m1(g) { print(g(1, 2)) }`): needed ingredient, the argument is a hole function value.

| spelling | framed key | the call `g(1, 2)` |
|---|---|---|
| `m1((a, b) => a + b)` | `?m1.0=(_, _) => _`, open | S open, E = M = `i32` |
| `m1((a: i32, b: i32) => a + b)` | `(i32, i32) => i32` | all agree |
| `m1(add)`, `add` annotated | `(i32, i32) => i32` | all agree |
| `m1(add)`, `add` un-annotated | open | S open, E = M = `i32` |
| `m1<R>(g: (a: i32, b: i32) => R)` | `R=i32` | all agree |
| two lambdas at two signatures (`sig2`) | two open keys framed; their closed twins `(i32, i32) => i32` and `(i32, i32) => f64` computed and unframed | S open both |

In every open case the elaboration has already computed the closed key; mono frames the open one.

**B2** (`function f<T>(x: T) { const l = [7, x]; print(-l[0]) }`): needed, an un-annotated `let` of a
composite literal mentioning `T`. `const l = [x]` keeps `T[]`; `const l = x` and `const l: T[] = …`
agree. The same holds in a hole function (`(i32 | _)[]`).

**C6** (D2836's `return match k { 0 => ys, _ => xs }` over `ys: string[]`, `xs: T[]`): the template's
`if`/`match` node is `T[]`; `if` in place of `match`, and a return annotation, keep it; the scalar
`T | string` spelling agrees. It runs today because every reader takes E.

**B1** (`function t(r) { let s = 0; … }`): needed, a hole function; `t<R>` agrees.

**C2** is the literal ingredient of B2's witness at `T=f64`; **C7**'s witnesses are the inventory's
own (D17951, D17971, D17973, D18001).

## Which open rows each group explains

Graded by running every F1c and F2 row's witness (review §1.2) under the census.

- **F1c → A3, and A1's open keys.** 23 of the 25 F1c rows whose witness compiles land in A3, and 18
  of them carry an open framed key (D17933, D17939, D17941, D17953, D17964, D17970, D17985,
  D17998–D18000, D18007, D18008, D18011, D18012, D18025, D18030, D18034–D18036, D18041). D17940,
  D17952 show no disagreement. A3 is FNREP's population: storage, not instance typing.
- **The review's "reader asks the template" rows** (D18016, D18036): A3 plus A1 and B2.
- **F2, empty-list `is` group**: D17951, D17971, D17973, D18001 land in C7 and in the `is` rows.
  **D18013, D18019, D18022, D18037, D17968 and D18010 show no type disagreement**: their defect is the
  key (a defaulted `V=i32` is the same key as a bound one), which a type comparison cannot see. The
  key must name the default apart (§4.2's "none yet" element) for subst to separate them.
- **D18015** (closed): A1 on an open key `?one.0=(_) => _`, and B1.
- **D18028**: no key and no mono frame at all, plain or `-O`. One instance of a non-generic
  `f(a: A | B)`; it is not an instance-typing defect, and INST does not reach it (UNION's layout).
- **D18002, D18003, D18020, D18040**: check rejects, so the census does not see them.
- **D18061** (COV-IS): the 218 `is` rows.

## D18037's branch (COV-CALL), measured the same way

`origin/cov-call-d18037` with this instrument merged, over its own corpus (26,780 programs; the branch
adds `d18037_*` and `d18022_*` named cells). Against master: 259,519 pairs (+366); framed closed keys
26,886 (+46); `$rep.` storage-key pairs 224 (from 67), group R 43 (from 28); `is` rows 257 (from
218), the new ones in the branch's own `d18037_*`/`d18022_*` cells, where the fix keys the instances
apart and the one `isVarTyIx` column cannot answer both. Every other group is unchanged to the pair
except A2 −1, A3 +3, N +2.

## What an instance type cannot express (for L2, CENSUS)

Each is a template fact the binding does not reach; under subst each needs a bound kind or a typed
template node.

1. **The result of calling a hole parameter**, and the parameter's own arrow when the argument is a
   hole function value (A1, C5). Some keys already carry a `?ret.<hole>` entry; the template's call
   node does not name it, and a key whose argument is a hole function holds `(_, _) => _`. Needs the
   arrow bound from the callee's call sites (S3.4d's arrow facts) as the key, and the call node typed
   `ret(?f.0)`.
2. **A numeric literal's width at its context** (C2): needs a literal type variable in the template,
   not the default `i32`.
3. **A narrowed type** (C4, C7, the `is` rows, dead arms): the template holds the test's type; under
   subst it must be the meet of the parameter and the test (`V ∧ f64[]`, `never` in a dead arm).
4. **A union or width pin** (the 873 unkeyed `-O` frames): not a type-parameter binding at all.
5. **The unwritten-list default apart from a binding** (D18037's group): the key, not a node type.

## Polymorphic recursion through an un-annotated function (L2 choice 3)

Among the 33,929 keys: 266 distinct (key, reached key) pairs of one declaration in 93 programs. Of
them, 144 render the same binding (a set or storage split), 6 permute (`swap(A, B)`), and 116 add or
drop an entry (`#r.0`, `?ret.`). **One** binding grows: `depth(q)` at `L` reaches `depth` at `L | null`
(`tests/cases/inference/hole-param-nullable-self-ref-field-arg.vl`), and it converges in one step.
No program in the corpus reaches the 20,000-key cap; the most keys in one program is 134. Choice 3
(monomorphic recursion in an un-annotated function) changes one program's instances: it runs today
at two instances, and spelled at the joined binding (`function depth(q: L | null)`, one instance)
it prints the same eight lines. No corpus program depends on polymorphic recursion.

## For I1

- Route readers through one `tyAt(node, inst)` over E first (COV-CALL's order), not subst: B1 and B2
  then vanish, and A1, C2, C5, C6, C7 keep their answers.
- Return E's row, not a fresh equal one: 13,216 pairs differ by identity alone.
- The `is` column (218 pairs) and the unkeyed pin frames (873) are readers I1 must route too, or
  name as out of scope.
- C6's template join is a checker fact to fix before any subst reader: it would make a `string[]`
  value read `f64[]`.

## Reproducing

```sh
export PATH=$PWD/scripts/vl-host/target/release:$PATH VL_TY_CENSUS=1
(ls scripts/silent-sweep/distilled/cells/*.vl scripts/silent-sweep/distilled/named/*.vl; \
  find tests/cases -name '*.vl') | xargs -P4 -n1 sh -c 'vl build "$0" -o - 2>&1 >/dev/null | grep "^\[tyat\]"'
# -O frames: add VL_WASM_OPT=/bin/true and -O (the rows print before wasm-opt runs)
```

Row kinds: `sum` (counts by pattern), `row` (a printed pair: class, kind, declaration, `hole` or
`tyargs`, line, node, key, `gen` `sub` `elab` `read` `mono`), `isrow`, `key`, `poly`, `ufr`, `urow`.
