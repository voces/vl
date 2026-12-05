## `std:simd`

Slice S3 of `docs/internals/simd-design.md` — the `F32x4` surface over the `__…_f32x4__` /
`__…_v128__` intrinsics, the `std:buffer` shape.

- **`v128` is spellable.** A brand needs a base the checker can resolve, so `v128` joined
  `primTyOfName`/`builtinTyNames`. §E allows a program its own `new v128` brands; O9 is
  honoured at the API — no `std:simd` export takes or returns a bare `v128`. An `as`
  between two v128s (brand or not) is an identity re-brand, as between two `new i32` brands.
- **Operators on a non-object.** #3003 dispatched binary operators only on an object left
  operand; a `new v128` brand has no arithmetic of its own, so `tyIsV128Brand` admits it at
  both the declaration gate (`binOpDeadSelf`) and the site (`checkBinary`). A `new i32`
  brand is deliberately not admitted: its `+` is the language's own.
- **`reduceAdd` order.** Two shuffles: `s = v + v.zwxy`, `t = s + s.yxwz`, lane 0 of `t`
  is `(x + z) + (y + w)`. Documented in the export because a scalar oracle has to copy it.
- **`cross`** is `a.yzxw * b.zxyw - a.zxyw * b.yzxw` with lane 3 then replaced by `0.0`; the
  raw lane 3 would be `aw*bw - aw*bw`, which is NaN for an infinite or NaN `w`.
- **`dot`/`normalize` read all four lanes** (vec4 semantics). A vec3 is "padded" with `w = 0`,
  which makes the four-lane and three-lane answers equal; O7's "ignored" is only literally
  true of `cross`. Flagged to the owner with D1980.
- **Unsuffixed methods own their names.** `dot`/`cross`/`normalize` (O7) are ordinary
  functions, so a later `F64x2` must use `dotF64x2`. A caller module with its own `dot` loses
  the no-import spelling (D1984); the header documents the aliased-import workaround.
- **Containers are refused in the checker, including at a generic pin** (D1981): the direct
  site, an annotation, and a generic body's `[x, x]` re-asked at the call that binds `T`.
- **Lane read-back** (D1980, closed; `property-access-design.md` §E3, F3(a), F4(b)).
  `lane(i)` / `withLane(i, x)` take `i: Lane4` (`0 | 1 | 2 | 3`) and are a four-arm `==`
  ladder, each arm passing a LITERAL to the intrinsic, so the intrinsic's literal-lane check
  holds inside std and no compiler line was needed. A literal argument folds to one
  `f32x4.extract_lane N` / `replace_lane N` at `-O`/`-O3` (`tests/vl-opt/opt_folds.test.vl`);
  a runtime `Lane4` keeps all four arms; a plain `i32` is refused (`expected Lane4, got i32`).
  At `-O0` a literal read is a call plus up to three compares. Unsuffixed because D1984 landed:
  a caller's own `lane` for another `self` type steps aside (`f32x4-lanes-own-names.vl`).
  `.x/.y/.z/.w` are getters v1 (`export get`), one intrinsic each, inside the body contract.
- **What grades it.** `tests/cases/simd/f32x4-std-surface.vl` (every op, lane order, NaN and
  -0.0), `f32x4-geometry.vl`, `f32x4-kernel-vs-scalar.vl` (bit-identical to scalar),
  `f32x4-positions.vl`, `f32x4-lanes.vl`, and the `error-*` refusals.

- **Integer shapes (S4 tier 2, #9678).** `U8x16`, `U16x8`, `I16x8`, `I32x4` and the masks
  `Mask8x16`/`Mask16x8` (`Mask32x4` is shared with `F32x4`) wrap tier-1 rows only, so the IR
  lowers them through the same `simdTableBuild` rows as legacy and no compiler line changed.
  Signedness belongs to the type, not the call: `minU16x8` is `min_u`, `minI16x8` is `min_s`,
  which is why `U16x8` exists beyond the issue's three shapes (aillu's u16 owner column, and the
  landing shape of u8 widening). Names were width-suffixed (`minU8x16`) until receiver
  overloading reached one module (#9946, `receiver-overloading.md`); the keyed rename collapsed
  them to `min` per receiver, with `select` keyed on the value (D3) and the mask ops on the mask.
  `splat`, `load` and `store` keep the suffix: no vector receiver names the shape.
  `narrowSatToU8x16` on `U16x8` is `min_u` with 255 then `narrow_i16x8_u`, since the
  wasm instruction reads its input as signed and would send 32768..65535 to 0.
  `andNot` is wasm's `a & ~b`. Not built: integer lane access, shifts, integer `*`, `abs`/`neg`,
  `avgr`, `popcnt`, an `I8x16`/`U32x4`; each is a tier-1 intrinsic already, so adding one is a
  wrapper. Cost: a plain build links every function of an imported module, so every
  `std:simd` importer's plain build grew about 1.4 KB; `-O` drops the functions and keeps a few
  dead function types (6 to 13 bytes on 5 of 24 corpus programs).
- **What grades the integer shapes.** `tests/cases/simd/int-std-arith.vl` (splat low bits,
  wrap and saturation at 0/255, 0/65535, -32768/32767, signed vs unsigned min/max),
  `int-std-compare.vl` (every compare's mask lanes and bitmask bits, mask logic, select,
  bitwise), `int-std-widen-narrow.vl` (each widening and narrowing at its bounds) and
  `int-std-cell-pass.vl` (a 4096-cell regrowth/depletion/owner-count/sum pass equal to a
  scalar loop). The `simd/` directory runs on both V8 and wasmtime.
