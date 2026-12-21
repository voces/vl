// LZ77 compression of generated text. See main.vl for the shape.
const ROUNDS = 12;
const SIZE = 1 << 20;
const VOCAB = 2_000;
const WINDOW = 1 << 15;
const MIN_MATCH = 3;
const MAX_MATCH = 258;
const CHAIN = 24;
const HASH_BITS = 15;
const MOD = 1_000_000_007;

let seed = 1977;
function rand() {
  seed = (seed * 48271) % 2147483647;
  return seed;
}

function corpus(size) {
  const words = Array.from({ length: VOCAB }, () =>
    Uint8Array.from({ length: 2 + (rand() % 8) }, () => 97 + (rand() % 26)),
  );
  const text = new Uint8Array(size);
  let n = 0;
  while (n < size) {
    const word = words[rand() % (1 + (rand() % VOCAB))];
    const take = Math.min(word.length, size - n);
    text.set(word.subarray(0, take), n);
    n += take;
    const r = rand() % 16;
    if (n < size) text[n++] = r === 0 ? 10 : r === 1 ? 44 : 32;
  }
  return text;
}

const hash3 = (b, i) => ((b[i] << 10) ^ (b[i + 1] << 5) ^ b[i + 2]) & ((1 << HASH_BITS) - 1);

function compress(src, stats) {
  const n = src.length;
  const head = new Int32Array(1 << HASH_BITS).fill(-1);
  const prev = new Int32Array(n).fill(-1);
  const out = new Uint8Array(n + Math.ceil(n / 8) + 1);
  let len = 0;
  let flagAt = 0;
  let tokens = 0;

  const insert = (i) => {
    if (i + 2 < n) {
      const h = hash3(src, i);
      prev[i] = head[h];
      head[h] = i;
    }
  };

  for (let i = 0; i < n; tokens++) {
    if (tokens % 8 === 0) {
      flagAt = len;
      out[len++] = 0;
    }
    let bestLen = 0;
    let bestDist = 0;
    if (i + 2 < n) {
      const limit = Math.min(n - i, MAX_MATCH);
      let cand = head[hash3(src, i)];
      for (let chain = CHAIN; cand >= 0 && i - cand <= WINDOW && chain > 0; chain--) {
        let m = 0;
        while (m < limit && src[cand + m] === src[i + m]) m++;
        if (m > bestLen) {
          bestLen = m;
          bestDist = i - cand;
          if (m === limit) break;
        }
        cand = prev[cand];
      }
    }
    if (bestLen >= MIN_MATCH) {
      out[flagAt] |= 1 << (tokens % 8);
      const d = bestDist - 1;
      out[len++] = d >> 8;
      out[len++] = d & 255;
      out[len++] = bestLen - MIN_MATCH;
      stats.matches++;
      for (let j = i; j < i + bestLen; j++) insert(j);
      i += bestLen;
    } else {
      out[len++] = src[i];
      stats.literals++;
      insert(i);
      i++;
    }
  }
  return out.subarray(0, len);
}

function decompress(packed, size) {
  const out = new Uint8Array(size);
  let o = 0;
  let p = 0;
  while (p < packed.length) {
    const flags = packed[p++];
    for (let bit = 0; bit < 8 && p < packed.length; bit++) {
      if (((flags >> bit) & 1) === 0) {
        out[o++] = packed[p++];
      } else {
        const dist = ((packed[p] << 8) | packed[p + 1]) + 1;
        const len = packed[p + 2] + MIN_MATCH;
        p += 3;
        for (let k = 0; k < len; k++, o++) out[o] = out[o - dist];
      }
    }
  }
  return out;
}

function adler32(b) {
  let lo = 1;
  let hi = 0;
  for (const c of b) {
    lo = (lo + c) % 65521;
    hi = (hi + lo) % 65521;
  }
  return hi * 65536 + lo;
}

const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

function main() {
  const stats = { literals: 0, matches: 0 };
  let input = 0;
  let packedBytes = 0;
  let intact = 0;
  let check = 0;
  for (let round = 0; round < ROUNDS; round++) {
    const text = corpus(SIZE);
    const packed = compress(text, stats);
    if (equal(decompress(packed, text.length), text)) intact++;
    input += text.length;
    packedBytes += packed.length;
    check = (check * 31 + adler32(packed)) % MOD;
  }
  console.log([input, packedBytes, stats.literals, stats.matches, intact, check].join("\n"));
}
main();
