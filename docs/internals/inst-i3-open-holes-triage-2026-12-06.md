# INST I3: the open-hole and null-member populations, by mechanism (2026-12-06)

Two populations of the [I3 census](inst-i3-census-2026-12-03.md) stand between INST I3 and a
substitution reader. This page splits each by the one producer that would close it. It changes no
compiler behaviour and writes no baseline.

Measured at master `212b3359a1`, on a fixpoint seed, with the tooling compiler built from it, over
28,229 corpus programs (`distilled/cells`, `distilled/named`, `tests/cases`). The default seed is
byte-identical with and without this PR's instrument change.

## Instrument

`compiler/inst_ty_census.vl` (`$VL_TY_CENSUS=1`) keeps its row columns and adds two at the end of
each `row`:

- `holes=`: every inference hole in the template's type, by name, binder and kind. `tyToStr` renders
  each one as `_`. The name carries the derivation, for example `?fld.s.?gnot.338.?fld.h.?F.0`.
- `fail=`: where substitution at the row's key stops on that hole's derivation chain. It names the
  innermost link whose base substitutes closed while the link stays open, as `KIND.field<-base at
  the key`, or the root's state when the root does not close: `root-open:<name>` (the key binds it
  to an open type) or `root-unbound:<name>` (the key has no entry for it).

**The population rule** is the 2026-12-03 doc's population 2: rows not `dead` and not `repkey`,
with the elaboration's record closed, where substitution is open (`So`) or differs from the
record (`SE!`). That gives 13,916 pairs in 2,313 programs.

- **(a)** is the subset where `gen` and `sub` are both exactly `_`.
- **(b)** is every other row where exactly one of `sub` and the record has a `null` member.

These rules are written down here, but they are not the ones behind the brief's figures (674 / 302
and 114 / 73 + 37 / 29 at `44749e46126`, which is four commits behind this head). Only the
instrument is the same, so the two sets of counts do not compare row for row.

## (a) The template is a bare hole that substitution leaves open: 841 pairs, 352 programs

| sub-bin | pairs | programs | `fail=` | the producer that closes it | owner |
|---|--:|--:|---|---|---|
| a1. narrowed hole place | 306 | 229 | `FLD`/`ELEMV` over a union base | BK_NARROW: a narrowing test on a hole-typed place re-bases each later read on a derived hole (`HD_GNOT`/`HD_GALT`/`HD_DISC`) | this lane |
| a2. A1 open arrow | 157 | 49 | `root-open` | L2 S3.4d: the parameter's arrow bound from its call sites | TOTAL-2 (A1) |
| a3. lambda parameter missing from its encloser's key | 144 | 16 | `root-unbound:?#L…` | L2 §3.2: a lambda's bounds belong to its encloser's scheme, so the encloser's key binds them (through the arrow it is handed to) | with a2 |
| a4. call through a binding pinned to a non-function | 105 | 31 | `RET`/`OFLD` over `null`, `void`, `i32` | none: the node is dead at that instance (`?.` on a null pin, a stub key `() => void`). The elaboration's dead set (`elabDeadKs`) covers only `is` arms | INST-3 |
| a5. member read resolved by method, getter or index overload | 80 | 20 | `FLD`/`ELEMV` over a record or primitive with no such field | BK_MEMBER: a member read on a hole records a member derivation that resolves at the pin as the call does, not as a field | this lane |
| a6. another declaration's hole read in this frame | 36 | 8 | `root-unbound:?f.N` | a generic function taken as a value, instantiated per call (`?tp@<call>`, F4d) | parked with F5 |
| residue (`GALT` over a record, `ITER`, `BINOP`) | 13 | 5 | | | |

**a1 has two shapes.** In 174 pairs, a local bound to a derived hole (`const h = z.h; if h is A
{…} else { h.s }`) is narrowed, and the read derives off the unnarrowed hole with no narrowing link
at all. In 127 pairs, nested tests on one place (`if !(z.h is A) { if !(z.h is C) { z.h.s } }`)
record only the outer `HD_GNOT`. The base after it is still `B | C`, so `.s` does not resolve. 210
of the 229 programs are the `d3204` grids in `distilled/named`, and 19 are in `tests/cases`. This
is C7 of the 2026-12-03 doc, measured here on hole places.

## (b) A null member differs: 301 pairs, 166 programs

| sub-bin | pairs | programs | direction | the producer that closes it | owner |
|---|--:|--:|---|---|---|
| b1. a literal recorded at its own type | 119 | 105 | record +null | none in hole-infer. The template holds the destination's type (`R`, `(string \| null)[]`), and the instance's re-check records the literal's own type (`{s: null, n: i32}`, `string[]`). Here the template's answer is the checked one | INST-3 (elaboration) |
| b2. non-null face of an open type | 47 | 21 | sub +null | hole-infer: a never-filled hole is a nullable of the sentinel `-1`, and `nonNullTy` of a type variable is itself. A `TyHole` (and a remainder for `T`) lets a narrowed read (29 / 10), a non-null of a type variable (11 / 4) and a read dead at a null pin (7 / 7) derive their instance type | this lane |
| b3. `is`-remainder over null | 44 | 10 | both | a1's producer: `HD_GNOT`'s remainder at the pin | this lane, with a1 |
| b4. `?.` call result | 39 | 6 | sub +null | `optCallPinRet` types `r?.f()` as `ret \| null` at every pin. [types.md T5.2](../spec/records.md#t5-2) says `a?.f` is `a.f` when `a` is not `null`, and `optFieldAtPin` already reads the pin's non-null face | TOTAL-2's file (`substHoleTyReal`) |
| b5. written place (`HD_HWR`, `HD_TVW`) | 16 | 6 | both | the write's re-narrowing at the pin | later |
| residue (a nullable function value, map values, a `void` member call) | 36 | 22 | | | |

## Order

1. **a1 + b3**: one producer, the narrowing of a hole-typed place, on the hole-infer page's
   BK_NARROW. 350 pairs. This sits next to TOTAL-2's `HD_ARMJ` (C6 joins), so the PR names the
   boundary before it adds a producer.
2. **b2**: the `TyHole` for a never-filled null hole. This is the hole-infer page's own listed gap. 47 pairs.
3. **a5**: the member derivation. 80 pairs.
4. **b4** goes to TOTAL-2's file with T5.2 cited. **a4 and b1** go to INST-3: neither is a missing
   template fact. **a2, a3 and a6** wait on A1's arrow facts and F4d. a3 is re-measured after A1.

## Reproducing

```sh
vl build compiler/entry_tooling.vl --compiler build/vl-compiler.wasm -o tooling.wasm
export VL_TY_CENSUS=1 VL_STD=$PWD/std
(ls scripts/silent-sweep/distilled/cells/*.vl scripts/silent-sweep/distilled/named/*.vl; \
  find tests/cases -name '*.vl') | xargs -P6 -n1 sh -c \
  'vl build "$0" --compiler tooling.wasm -o /dev/null 2>&1 >/dev/null | grep "^\[tyat\]" > "out/$(echo "$0" | tr / _)"'
```

Group the `row` lines by the rules above. Sub-bin (a) by the `fail=` column's kind and its base,
and sub-bin (b) by the derivation in `holes=` (`?ofld.`, `?gnot.`, `?hwr.`, `?tvw.`) and then by
node kind.
