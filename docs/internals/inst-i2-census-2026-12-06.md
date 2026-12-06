# INST I2-0: which declared-generic slots build from their header, 2026-12-06

INST-3. This census comes before any I2 code, as the coordinator ruled (2026-12-06). It bins every declared-generic
instance slot by whether `compiler/emit_sections.vl:instHeaderSwitch` builds it from its header
(the template built under its elaboration key) or from mono's clone, and, where from the clone, why. The I2 PRs take the bins one
mechanism per PR. The bin that waits on L2's literal type variable (C2,
[I3 census](inst-i3-census-2026-12-03.md) §Mechanisms) is TOTAL-2's to unblock.

Measured at master `dee1951d3` (after D18641's header lift, #12197) over the 8,799 `@run`
programs under `tests/cases`. The instrument is `scripts/inst-header-census.vl`, which reads the `inst decl` and `inst hole` rows that `$VL_IR_SHADOW`
already prints.

## Declared generics

| slots | programs | bin |
|--:|--:|---|
| 7,450 | 1,985 | built from the header |
| 453 | 149 | `rewrite none -> type`: mono spelled an annotation the template leaves out |
| 187 | 65 | `open function value` |
| 63 | 22 | `lambda at several instances` |
| 57 | 19 | `hands on a function at several instances` (declined before building) |
| 25 | 7 | `open function binding` |
| 25 | 6 | `a key binds a dead type` (declined before building) |
| 24 | 14 | `bundle argument closure` |
| 23 | 13 | `call routed through a closure` |
| 112 | — | 29 smaller bins (≤ 14 slots each) |
| 8,419 | | total |

So 969 slots (11.5%) build from the clone. The tail includes 10 slots in 6 programs whose frame
refuses with `parameter … names a type parameter no call binds` (`{[string]:V}`, `T[]`). That is a
checker rule the frame says should have refused the call, and it goes to the coordinator separately.

### `rewrite none -> type`, by parent

Measured once, with a scratch probe that named the parent of the first node mono's clone respells
(`instCloneShape`); the row does not carry it.

| slots | programs | where mono adds the annotation |
|--:|--:|---|
| 288 | 93 | a lambda's result type |
| 136 | 48 | a lambda's parameter type |
| 29 | 12 | a `let`'s type |

This is one mechanism. The header already reads each of the three at the instance (the lambda's result through
`compiler/emit_fn_ret_kinds.vl:lambdaCheckedRetTy`, a parameter through `ir_build.vl:paramCheckedTy`, a
binding through `emit_classify.vl:letBindTy`), so an annotation mono adds is a respelling, as
`instCloneShape` already treats one that mono changes. It is the first I2 PR. It does not need C2.

## Hole functions (for I3, recorded here)

| slots | programs | bin |
|--:|--:|---|
| 11,013 | 2,749 | built from the header |
| 433 | 149 | `call of a non-declaration` |
| 222 | 103 | `open function value` |
| 127 | 86 | `keyless` (parked on the copy-decision lift) |
| 123 | 62 | `tag dispatch lambda arm` |
| 95 | 32 | `call routed through a closure` |
| 91 | 28 | `lambda at several instances` |
| 62 | 30 | `hands on a function at several instances` |
| 256 | — | smaller bins |
| 12,422 | | total |

## What C2 blocks, and what it does not

Header switching and substitution are separate readings. A slot built from its header still reads
its node types through the elaboration's per-instance record (`elabNodeTyAt`). C2 (a numeric
literal's width at `T=f64`) blocks *replacing* that record with substitution, which is I2's last
step. It blocks none of the bins above: each one is a lowering or key gap that makes the header
decline, and closing it moves a slot off mono's clone whatever the reader is. The I2 order is:

1. this census;
2. the respelled annotation (`rewrite none -> type`, 453 slots);
3. `open function value` and `open function binding` (212 slots), one mechanism if their ablation agrees;
4. the several-instances bins (`lambda at…`, `hands on a function at…`, 120 slots);
5. the closure-call bins (`bundle argument closure`, `call routed through a closure`, 47 slots);
6. the reader swap to substitution, after C2.

## Reproducing

    scripts/refresh-compiler.sh
    JOBS=6 vl run scripts/inst-header-census.vl -- tests/cases            # declared generics
    JOBS=6 vl run scripts/inst-header-census.vl -- --hole tests/cases     # hole functions
    vl run scripts/inst-header-census.vl -- --list "rewrite none -> type" tests/cases
