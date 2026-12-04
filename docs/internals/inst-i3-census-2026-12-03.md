# INST I3-0: the hole-function substitution census, 2026-12-03

INST-7. Before any I3 code is written, this census names the populations the review's §6 risk row for I3 says to name
([soundness review](soundness-architecture-review-2026-11-30.md) §5.1 lane 4, §6). The
coordinator ruled I3 census-first (DECISIONS.md, "INST I3 starts with a census"). The ruling also set a
stop condition: stop and report if a risk population is larger than about 10 programs, or if any
instance's type cannot be expressed by the template.

**Verdict: STOP.** The second population is about 1,485 corpus programs. Every one of them runs today, and none of
them can be keyed by substitution until L2 adds two template facts (§Mechanisms). The first population is
one program. I3-1, the shadowed scheme key, does not start until the coordinator rules on the L2 dependency.

Measured at master `b490bf9b`, on a fixpoint seed (the third `refresh-compiler.sh` was
byte-identical), with the tooling compiler built from it. The instrument is P4's own
(`compiler/inst_ty_census.vl`, `$VL_TY_CENSUS=1`; [P4 census](inst-substitution-census-2026-11-30.md)
§Instrument), and its row columns are unchanged. Only the grouping below is new. That grouping is a different rule from P4's,
so its pair counts are not comparable to P4's groups one for one.

## Population

| reading | value |
|---|--:|
| corpus programs (`distilled/cells`, `distilled/named`, `tests/cases`) | 27,799 |
| programs that elaborate at least one key | 10,905 |
| (node, key) pairs graded, all declarations | 275,196 |
| printed pairs (some answer differs, or S open), hole functions / declared generics | 26,429 / 12,750 |
| hole keys: closed framed / closed unframed / open framed / open unframed | 15,007 / 2,813 / 3,190 / 572 |

## Risk population 1: polymorphic recursion through an un-annotated function

These are `poly` rows: a key whose body reaches another key of the same declaration. Over hole functions there are 297 distinct
(key, reached key) pairs in 118 programs:

- 141 render the same binding;
- 147 add or drop an entry (`~o.0`, `?ret.`);
- 9 change a value.

Of the 9, eight reach a closed twin from an open arrow key, for example `?f.0=(_) => _` → `?f.0=(i32) => i32`. That is
mechanism A1 below, not recursion at a new binding. **One program's binding grows**:
`tests/cases/inference/hole-param-nullable-self-ref-field-arg.vl`, `depth` at `L` reaching
`depth` at `L | null`. This is the same single program P4 found, and it converges in one step. **The population is 1
program, under the threshold.**

## Risk population 2: an instance type the template cannot express

A pair counts here when it is not dead and not a `$rep.` storage key, the elaboration's record
is closed, and substitution of the template's column is open or differs from that record. **8,766 pairs in
1,485 programs: 951 in `tests/cases` and 534 in `distilled/named`.** By origin, the distilled ones are
grids `lt` 178, `d3204` 152, `d15068` 36, `d3125` 36 and `nj2` 34. Every one runs today, because every reader takes
the elaboration's answer.

| mechanism | pairs | programs | the template's fact that is missing |
|---|--:|--:|---|
| **A1** the key holds an open arrow: the argument is an un-annotated function value | 6,346 | 820 | the parameter's arrow, bound from the callee's call sites |
| open key, other (a holder of function values, `{[string]: ((i32) => i32)[]}` read `_[]`) | 1,060 | 408 | the same, one level down |
| **C2** a numeric literal's width at its instance (`1` beside an `f64`) | 684 | 372 | a literal type variable in place of the default `i32` |
| C6 / residue on a closed key (template joins, generic function values) | 518 | 64 | per P4 §C6 |
| **C7** a narrowed read (the template holds the test's type) | 117 | 40 | the meet of the parameter and the test |
| C5 the column the last instance's re-check overwrote | 32 | 7 | an instance column, not the template's |
| A1, a hole call's result named only by a `?ret` entry | 9 | 5 | the call node typed `ret(?f.0)` |

The `elab=<error>` pairs are graded apart: 98 pairs in 54 programs.

## Mechanisms, by ablation

**A1** (`function lap(f) { print(f(2.5)) }` with `lap((a) => a + 1)`). The key is `?lap.0=(_) => _`, and the call
`f(2.5)` has no template type: gen `_`, sub `_`, elab `f64`. The deciding ingredient is that the argument is an
un-annotated function value.

| spelling | key | disagreement |
|---|---|---|
| `lap((a) => a + 1)` | `(_) => _`, open | `f(2.5)`, and the lambda's literal (C2) |
| `lap(inc)`, `inc(a)` un-annotated | open | `f(2.5)`, and `inc`'s literal |
| `lap((a: f64) => a + 1)` | closed | none |
| `lap(inc)`, `inc(a: f64): f64` | closed | none |
| `lap<R>(f: (a: f64) => R)` | `R` | none |

**C2** (`function h(x) { return x + 1 }` with `h(2.5)`). The `1` is gen `i32`, sub `i32`, elab `f64`. The
deciding ingredient is the instance's width. At `h(2)` there is no disagreement. A `const one = 1` spelling
disagrees the same way. **A declared `h<T>(x: T)` disagrees the same way at `T=f64`**, so C2 also stands
between INST I2's declared generics and a substitution reader. L2 §3.3's literal bounds are
in the solver, but the template column still records the default.

The five ablation programs run and print `3.5`; `depth` runs and prints its pinned eight lines.

## What this means for I3

- I3-1's key, `(decl, TyId[])` over the S4 scheme, would be closed. But reading the template under it gives
  `_` at A1's call nodes and `i32` at C2's literals. A substitution reader would therefore read 1,485
  running programs at types the instance does not have.
- Both missing facts are L2's to add (review §6, "an inexpressible type is a missing bound kind
  and goes to L2"):
  1. the arrow bound from call sites (S3.4d's arrow facts, which S3.4d without its storage half
     was to carry);
  2. a literal type variable in the template.
- The polymorphic-recursion population (1 program) does not block I3.
- The clone ≠ subst population for hole functions is 3,887 pairs in 1,243 programs. Of those, 1,904 pairs in 766
  programs are mono's clone keeping the template's column where subst and the elaboration agree (P4's B2).
  A subst reader removes that group, so it is not a risk.

## Named sets

- `scripts/silent-sweep/distilled/named/i3c_*` holds the five ablation witnesses (A1 ×2, C2 ×3) and a copy of `depth`. Each
  `runs` today. A substitution key that reads a template type the instance does not have
  breaks one of them. They are recorded at block `i3-0-hole-census`.
- `scripts/silent-sweep/census/i3-0-hole-census.json` lists the members of population 2 by path and
  mechanism. These are corpus programs, already graded where they live, so the set is a list for I3-1's shadow to
  read, not a copy of each program.

## Reproducing

```sh
vl build compiler/entry_tooling.vl --compiler build/vl-compiler.wasm -o tooling.wasm
export VL_TY_CENSUS=1 VL_STD=$PWD/std
(ls scripts/silent-sweep/distilled/cells/*.vl scripts/silent-sweep/distilled/named/*.vl; \
  find tests/cases -name '*.vl') | xargs -P4 -n1 sh -c \
  'vl build "$0" --compiler tooling.wasm -o /dev/null 2>&1 >/dev/null | grep "^\[tyat\]" > "out/$(echo "$0" | tr / _)"'
```

Write one file per program. A shared pipe interleaves long rows: in one pass, 883 of 382,863 lines were torn.
That pass took 6 m 24 s wall and 17 m 34 s user at 4 jobs.
## F4c: the unframed open key beside a closed one (parked behind FNREP R4)

Measured on the F4e seed (2026-12-04; coordinator ruling: parked behind FNREP R4, recorded here so it is not re-measured):
- **Count.** Of the census's 654 unframed open keys, 501 sit beside a framed closed key of the same declaration, in 192 programs (17 of them A1). No row under any of them has a mono clone. 1,024 of their 1,138 rows return a type from the elaboration's reader.
- **Dead keys.** 37 keys have no body row at all. They are keys of unread parameters, uncalled hole functions, and generic lambdas handed to an unread parameter.
- **Per-call coverage.** A scratch call→key map over every call in every emitted function (root-frame calls not included) found, in 16 of the 17 A1 programs, no emitted frame calling the open key. In `closures/set-call-arms-agree-through-a-parameter-beside-a-direct-call`, `take`'s frame calls `t5`'s and `t5b`'s open keys twice each.
- **A/B.** A scratch build that stops minting such a key had a firing counter, because a first build's open test matched nothing and its clean readings were vacuous. The counter showed it suppressing 6 keys in that program and 25 in `generics/hole-call-generic-lambda-arg`. The first program's output moved from `4` / `3.5` to a loud emit reject ("a generic function taken as a value reaches no call that fixes its type").
- **Conclusion.** So the keys are live, and not minting them is not a fix. F4c's remaining shape, binding a closure's captured names from its maker's keys, waits on FNREP R4's set-call-arms storage case.

## F4d: a generic callee's type parameter left in a hole function's template (parked with F5)

Measured on the F4e seed (2026-12-04). The coordinator parked F4d with F5: small yield, large blast radius, nothing clause 1.
- **The census measure.** Rows in a hole function whose substituted type names an upper-case type name that neither the closed elaboration nor the key carries: 87 rows in 55 keys in 24 programs.
- **Alias display, not leaks (16).** The name is a `type` alias (`K`, `J`, `Color` …): the substituted type prints the alias while the elaboration prints its structure. A future measure must exclude aliases (check `type NAME` in the source).
- **Real leaks (7, 5 of them A1).** These leak a generic callee's own type parameter through a hole call: `a3_f5_annotated_generic`, `a4_f4d_generic_empty_literal`, and `generics/hole-call-generic-lambda-arg`, `hole-call-of-generic-at-its-own-instance`, `hole-param-fn-value-into-generic`, `closures/generic-written-into-map-through-param-called-at-two-types`, `record-seeded-by-hole-param-field-called-at-param-type`.
- **Outcome.** All 24 run correct.
- **Why parked.** Closing the 7 needs the hole-call solve to instantiate a generic callee's type parameters per call (`?tp@<call>.T`, coordinator's naming). An elab-only entry binds nothing, because the template names the declaration's own `T`.
- **Closed-but-wrong family B, parked here too (coordinator ruling, 2026-12-04).** Three programs whose key carries an annotated generic's own type parameter (`?w.0=(T) => T`), and whose template is typed at the last call's width, with the elaboration correct and each run correct: `named/dord024`, `named/lt_r2d_016`, `closures/written-let-handed-only-to-open-param-at-two-types`. Writing the `let` as `const` does not change them. They close with `?tp@<call>.T`.
