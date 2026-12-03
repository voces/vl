// `std:hash` against published vectors (FIPS 180-2 / NIST CSRC SHA-256 examples,
// RFC 4231 HMAC-SHA-256, the xxHash XXH64 seed-0 vectors) and against an independent
// implementation over a deterministic spread of random inputs.
//
// The SHA-256 and HMAC oracle is WebCrypto (`crypto.subtle`), the platform's own code.
// XXH64 has no platform implementation, so its oracle is a BigInt transcription of the
// xxHash specification below, which is itself pinned to the published vectors first.
//
// GATING: env-gated (`SELFHOST_NATIVE_ALIGN=1`) AND requires the built binary + seed
// wasm, so it self-ignores on a fresh clone and runs in `ci-native` (the `vl_` prefix).
//
// @test-timing native

import { makeTempDir } from "./support/filePath.ts";
import { COMPILER, ROOT, VL, exists } from "./support/tree.ts";

const STD = `${ROOT}/std`;

const GATED = Deno.env.get("SELFHOST_NATIVE_ALIGN") === "1";
const ENABLED = GATED && exists(VL) && exists(COMPILER);
if (GATED && !ENABLED) {
  console.warn("[vl-std-hash] skipped — missing vl binary or seed wasm.");
}

// One line per case: `<op> <hex a> <hex b> <chunk>`, `-` for an empty field.
//   S a        sha256(a)
//   I a _ n    a Sha256 fed in n-byte pieces, `digest` asked after every piece
//   H a b      hmacSha256(key a, msg b)
//   X a        hash64(a), as a decimal i64
//   E a b      constantTimeEquals(a, b)
const PROBE_SRC = (dir: string) => `import { sha256, Sha256, hmacSha256, hash64, constantTimeEquals } from "std:hash"
import { IoError, readTextFile } from "std:fs"
import { split } from "std:str"
import { toString } from "std:fmt"

function hexVal(c: i32): i32 {
  if c >= 48 && c <= 57 { return c - 48 }
  return c - 97 + 10
}

function unhex(s: string): u8[] {
  const out: u8[] = []
  if s == "-" { return out }
  let i = 0
  while i + 1 < s.length {
    out.push(hexVal(s[i]) * 16 + hexVal(s[i + 1]))
    i = i + 2
  }
  return out
}

function hexOf(b: u8[]): string {
  const out: i32[] = []
  let i = 0
  while i < b.length {
    const hi = b[i] >> 4
    const lo = b[i] & 15
    if hi < 10 { out.push(48 + hi) } else { out.push(97 + hi - 10) }
    if lo < 10 { out.push(48 + lo) } else { out.push(97 + lo - 10) }
    i = i + 1
  }
  return fromCodePoints(out)
}

function decimal(s: string): i32 {
  let v = 0
  let i = 0
  while i < s.length {
    v = v * 10 + (s[i] - 48)
    i = i + 1
  }
  return v
}

const txt = readTextFile("${dir}/cases.txt")
if txt is IoError {
  print("IOERR " + txt.msg)
} else {
  const lines = txt.split("\\n")
  let li = 0
  while li < lines.length {
    const line = lines[li]
    li = li + 1
    if line.length == 0 { continue }
    const f = line.split(" ")
    const op = f[0]
    const a = unhex(f[1])
    const b = unhex(f[2])
    if op == "S" { print(hexOf(sha256(a))) }
    if op == "H" { print(hexOf(hmacSha256(a, b))) }
    if op == "X" { print(toString(hash64(a))) }
    if op == "E" { print(toString(constantTimeEquals(a, b))) }
    if op == "I" {
      const n = decimal(f[3])
      const s = Sha256()
      let p = 0
      while p < a.length {
        const piece: u8[] = []
        let k = 0
        while k < n && p < a.length {
          piece.push(a[p])
          p = p + 1
          k = k + 1
        }
        s.update(piece)
        s.digest()
      }
      print(hexOf(s.digest()))
    }
  }
}
`;

const hex = (b: Uint8Array): string => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
const field = (b: Uint8Array): string => (b.length === 0 ? "-" : hex(b));
const ascii = (s: string): Uint8Array => new TextEncoder().encode(s);
const fill = (v: number, n: number): Uint8Array => new Uint8Array(n).fill(v);

const run = async (cases: string[]): Promise<string[]> => {
  const dir = await makeTempDir({ prefix: "vl_hash_" });
  try {
    const entry = `${dir}/probe.vl`;
    await Deno.writeTextFile(entry, PROBE_SRC(dir));
    await Deno.writeTextFile(`${dir}/cases.txt`, cases.join("\n") + "\n");
    const { code, stdout, stderr } = await new Deno.Command(VL, {
      args: ["run", entry, "--compiler", COMPILER],
      stdout: "piped",
      stderr: "piped",
      env: { RUST_BACKTRACE: "0", NO_COLOR: "1", VL_STD: STD },
    }).output();
    const dec = new TextDecoder();
    const out = dec.decode(stdout);
    if (code !== 0) {
      throw new Error(`\`vl run\` exited ${code}\nstdout:\n${out}\nstderr:\n${dec.decode(stderr)}`);
    }
    const lines = out.split("\n").slice(0, -1);
    if (lines.length !== cases.length) {
      throw new Error(`want ${cases.length} lines, got ${lines.length}: ${lines[0]}`);
    }
    return lines;
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
};

const expectAll = (what: string, got: string[], want: string[]) => {
  const bad: string[] = [];
  for (let i = 0; i < want.length; i++) {
    if (got[i] !== want[i]) bad.push(`${what}[${i}] want=${want[i]} got=${got[i]}`);
  }
  if (bad.length > 0) {
    throw new Error(`${bad.length} of ${want.length} disagreed:\n  ` + bad.slice(0, 10).join("\n  "));
  }
};

// xorshift32: exact in a Number, so the inputs are the same on every platform.
const rng = (seed: number) => {
  let s = seed >>> 0;
  return (): number => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s;
  };
};

const randomInputs = (): Uint8Array[] => {
  const next = rng(0x9e3779b9);
  const out: Uint8Array[] = [];
  const lens: number[] = [];
  for (let n = 0; n <= 140; n++) lens.push(n);
  lens.push(191, 192, 193, 255, 256, 257, 1000, 4097);
  for (const n of lens) {
    const a = new Uint8Array(n);
    for (let i = 0; i < n; i++) a[i] = next() & 255;
    out.push(a);
  }
  return out;
};

// ── XXH64, transcribed from the xxHash specification over BigInt ────────────
const M64 = (1n << 64n) - 1n;
const P1 = 0x9E3779B185EBCA87n;
const P2 = 0xC2B2AE3D27D4EB4Fn;
const P3 = 0x165667B19E3779F9n;
const P4 = 0x85EBCA77C2B2AE63n;
const P5 = 0x27D4EB2F165667C5n;
const rotl = (x: bigint, r: bigint) => ((x << r) | (x >> (64n - r))) & M64;
const rd = (b: Uint8Array, p: number, n: number) => {
  let v = 0n;
  for (let k = n - 1; k >= 0; k--) v = (v << 8n) | BigInt(b[p + k]);
  return v;
};
const round = (acc: bigint, input: bigint) => (rotl((acc + input * P2) & M64, 31n) * P1) & M64;
const merge = (acc: bigint, v: bigint) => (((acc ^ round(0n, v)) * P1) + P4) & M64;
const xxh64 = (b: Uint8Array): bigint => {
  const n = b.length;
  let p = 0;
  let h: bigint;
  if (n >= 32) {
    let v1 = (P1 + P2) & M64, v2 = P2, v3 = 0n, v4 = (0n - P1) & M64;
    for (; p + 32 <= n; p += 32) {
      v1 = round(v1, rd(b, p, 8));
      v2 = round(v2, rd(b, p + 8, 8));
      v3 = round(v3, rd(b, p + 16, 8));
      v4 = round(v4, rd(b, p + 24, 8));
    }
    h = (rotl(v1, 1n) + rotl(v2, 7n) + rotl(v3, 12n) + rotl(v4, 18n)) & M64;
    for (const v of [v1, v2, v3, v4]) h = merge(h, v);
  } else {
    h = P5;
  }
  h = (h + BigInt(n)) & M64;
  for (; p + 8 <= n; p += 8) h = (rotl(h ^ round(0n, rd(b, p, 8)), 27n) * P1 + P4) & M64;
  if (p + 4 <= n) {
    h = (rotl(h ^ ((rd(b, p, 4) * P1) & M64), 23n) * P2 + P3) & M64;
    p += 4;
  }
  for (; p < n; p++) h = (rotl(h ^ ((BigInt(b[p]) * P5) & M64), 11n) * P1) & M64;
  h = ((h ^ (h >> 33n)) * P2) & M64;
  h = ((h ^ (h >> 29n)) * P3) & M64;
  return h ^ (h >> 32n);
};
const signed = (u: bigint): string => BigInt.asIntN(64, u).toString();

// Published XXH64 seed-0 digests (xxHash's README and python-xxhash's documentation).
const XXH64_VECTORS: [string, bigint][] = [
  ["", 0xEF46DB3751D8E999n],
  ["a", 0xD24EC4F1A98C6E5Bn],
  ["abc", 0x44BC2CF5AD770999n],
  ["Nobody inspects the spammish repetition", 0xFBCEA83C8A378BF1n],
];

Deno.test({
  // The BigInt oracle is only an oracle once it reproduces the published digests.
  name: "std:hash: the XXH64 oracle reproduces the published vectors",
  fn: () => {
    for (const [s, want] of XXH64_VECTORS) {
      const got = xxh64(ascii(s));
      if (got !== want) throw new Error(`xxh64(${JSON.stringify(s)}) want=${want.toString(16)} got=${got.toString(16)}`);
    }
  },
});

Deno.test({
  name: "std:hash: published vectors — NIST SHA-256, RFC 4231 HMAC-SHA-256, XXH64",
  ignore: !ENABLED,
  fn: async () => {
    const sha: [Uint8Array, string][] = [
      [ascii(""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"],
      [ascii("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"],
      [
        ascii("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"),
        "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
      ],
      [
        ascii(
          "abcdefghbcdefghicdefghijdefghijkefghijklfghijklmghijklmnhijklmnoijklmnopjklmnopqklmnopqrlmnopqrsmnopqrstnopqrstu",
        ),
        "cf5b16a778af8380036ce59e7b0492370b249b11e8f07a51afac45037afee9d1",
      ],
      [fill(0x61, 1000000), "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0"],
    ];
    // RFC 4231 §4.2–4.8; test case 5 is truncated to 128 bits, so it compares a prefix.
    const key4 = new Uint8Array(25).map((_, i) => i + 1);
    const hm: [Uint8Array, Uint8Array, string][] = [
      [fill(0x0b, 20), ascii("Hi There"), "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7"],
      [ascii("Jefe"), ascii("what do ya want for nothing?"), "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"],
      [fill(0xaa, 20), fill(0xdd, 50), "773ea91e36800e46854db8ebd09181a72959098b3ef8c122d9635514ced565fe"],
      [key4, fill(0xcd, 50), "82558a389a443c0ea4cc819899f2083a85f0faa3e578f8077a2e3ff46729665b"],
      [fill(0x0c, 20), ascii("Test With Truncation"), "a3b6167473100ee06e0c796c2955552b"],
      [
        fill(0xaa, 131),
        ascii("Test Using Larger Than Block-Size Key - Hash Key First"),
        "60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54",
      ],
      [
        fill(0xaa, 131),
        ascii(
          "This is a test using a larger than block-size key and a larger than block-size data. The key needs to be hashed before being used by the HMAC algorithm.",
        ),
        "9b09ffa71b942fcb27635fbcd5b0e944bfdc63644f0713938a7f51535c3a35e2",
      ],
    ];
    const cases = [
      ...sha.map(([m]) => `S ${field(m)} - 0`),
      ...hm.map(([k, m]) => `H ${field(k)} ${field(m)} 0`),
      ...XXH64_VECTORS.map(([s]) => `X ${field(ascii(s))} - 0`),
    ];
    const got = await run(cases);
    const want = [
      ...sha.map(([, d]) => d),
      ...hm.map(([, , d]) => d),
      ...XXH64_VECTORS.map(([, d]) => signed(d)),
    ];
    // Truncated vectors compare only the bytes the RFC prints.
    const gotCut = got.map((g, i) => g.slice(0, want[i].length));
    expectAll("vector", gotCut, want);
  },
});

Deno.test({
  // Every length 0..140 (all padding shapes around the 55/56/64 boundaries) plus long
  // inputs, against WebCrypto for SHA-256 and HMAC, and the oracle for XXH64.
  name: "std:hash: sha256, hmacSha256 and hash64 agree with independent implementations",
  ignore: !ENABLED,
  fn: async () => {
    const inputs = randomInputs();
    const next = rng(0x1234567);
    const keys = inputs.map((_, i) => {
      const k = new Uint8Array([0, 1, 20, 63, 64, 65, 100, 200][i % 8]);
      for (let j = 0; j < k.length; j++) k[j] = next() & 255;
      return k;
    });
    const cases: string[] = [];
    const want: string[] = [];
    for (let i = 0; i < inputs.length; i++) {
      const m = inputs[i];
      cases.push(`S ${field(m)} - 0`);
      want.push(hex(new Uint8Array(await crypto.subtle.digest("SHA-256", m))));
      cases.push(`H ${field(keys[i])} ${field(m)} 0`);
      // WebCrypto refuses an empty HMAC key; RFC 2104 pads it to 64 zero bytes, the same MAC.
      const raw = keys[i].length === 0 ? new Uint8Array(64) : keys[i];
      const key = await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      want.push(hex(new Uint8Array(await crypto.subtle.sign("HMAC", key, m))));
      cases.push(`X ${field(m)} - 0`);
      want.push(signed(xxh64(m)));
    }
    expectAll("random", await run(cases), want);
  },
});

Deno.test({
  // Any split of the input gives the one-shot digest, and asking for `digest` between
  // pieces does not disturb the state.
  name: "std:hash: Sha256 fed in pieces equals sha256 of the whole",
  ignore: !ENABLED,
  fn: async () => {
    const next = rng(77);
    const m = new Uint8Array(300);
    for (let i = 0; i < m.length; i++) m[i] = next() & 255;
    const whole = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", m)));
    const chunks = [1, 3, 55, 56, 63, 64, 65, 127, 128, 299, 300];
    const got = await run(chunks.map((n) => `I ${field(m)} - ${n}`));
    expectAll("incremental", got, chunks.map(() => whole));
  },
});

Deno.test({
  name: "std:hash: constantTimeEquals",
  ignore: !ENABLED,
  fn: async () => {
    const rows: [string, string, string][] = [
      ["-", "-", "true"],
      ["00", "00", "true"],
      ["0102ff", "0102ff", "true"],
      ["0102ff", "0102fe", "false"],
      ["8002ff", "0002ff", "false"],
      ["0102", "010200", "false"],
      ["-", "00", "false"],
    ];
    const got = await run(rows.map(([a, b]) => `E ${a} ${b} 0`));
    expectAll("equals", got, rows.map(([, , w]) => w));
  },
});
