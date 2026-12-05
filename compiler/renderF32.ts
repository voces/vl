// `Number::toString` for an f32 held exactly in a JS number: the shortest digits that read back
// as the same f32, the closest of them, then the even last digit (unfiled: D18496). A candidate is
// accepted by an exact rational test against the f32's rounding interval, never by rounding
// through f64, so the result matches the native host's `js_f32_to_string` byte for byte.
// `scripts/vl-host/src/engine_shim.mjs` carries the same function for the node engine.

const f32b = new Float32Array(1);
const u32b = new Uint32Array(f32b.buffer);
const f64b = new Float64Array(1);
const u64b = new BigUint64Array(f64b.buffer);

// The exact value of a finite f64 as [numerator, denominator].
function ratOf(x: number): [bigint, bigint] {
  f64b[0] = x;
  const bits = u64b[0];
  const be = Number((bits >> 52n) & 2047n), frac = bits & ((1n << 52n) - 1n);
  const m = be === 0 ? frac : frac | (1n << 52n), e = (be === 0 ? 1 : be) - 1075;
  return e >= 0 ? [m << BigInt(e), 1n] : [m, 1n << BigInt(-e)];
}

function f32At(bits: number): number {
  u32b[0] = bits;
  return f32b[0];
}

export function renderF32(v: number): string {
  if (!Number.isFinite(v) || v === 0) return v === 0 ? "0" : String(v);
  const a = Math.abs(v);
  f32b[0] = a;
  const bits = u32b[0];
  const lo = bits === 0 ? 0 : f32At(bits - 1);
  const hi = bits === 0x7f7fffff ? a + (a - lo) : f32At(bits + 1);
  // The rounding interval's ends are midpoints of adjacent f32s, exact in f64.
  const [ln, ld] = ratOf((lo + a) / 2), [hn, hd] = ratOf((a + hi) / 2);
  const even = (bits & 1) === 0;
  const [an, ad] = ratOf(a);
  const reads = (c: bigint, e: number): boolean => {
    const [n, d] = e >= 0 ? [c * 10n ** BigInt(e), 1n] : [c, 10n ** BigInt(-e)];
    const cl = n * ld - ln * d, ch = n * hd - hn * d;
    return even ? cl >= 0n && ch <= 0n : cl > 0n && ch < 0n;
  };
  // |c × 10^e − a|, scaled by a positive factor common to every c at one e.
  const dist = (c: bigint, e: number): bigint => {
    const x = e >= 0 ? c * 10n ** BigInt(e) * ad - an : c * ad - an * 10n ** BigInt(-e);
    return x < 0n ? -x : x;
  };
  for (let p = 1; p <= 9; p++) {
    const [mant, ex] = a.toExponential(p - 1).split("e");
    const c = BigInt(mant.replace(".", "")), e = Number(ex) - (p - 1);
    // The p-digit candidates around `a` that read back: the closest wins, an exact tie the even.
    let best = 0n;
    for (const t of [c - 1n, c, c + 1n]) {
      if (t <= 0n || !reads(t, e)) continue;
      const better = best === 0n || dist(t, e) < dist(best, e) || (dist(t, e) === dist(best, e) && t % 2n === 0n);
      if (better) best = t;
    }
    if (best !== 0n) return (v < 0 ? "-" : "") + String(Number(`${best}e${e}`));
  }
  return String(v);
}
