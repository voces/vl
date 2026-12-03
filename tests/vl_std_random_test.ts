// `std:random`: the `Rng` stream pinned against SplitMix64's reference (the published
// seed-1234567 outputs, then a BigInt transcription of the algorithm), the derived draws
// pinned so a change to them is a visible break, and `randomBytes` on every host `vl`
// ships: wasmtime (`vl run`), a JavaScript engine (`vl run --engine=node`), and the shared
// JS imports the playground and `runWasm` use (`compiler/vlHostImports.ts`).
//
// GATING: env-gated (`SELFHOST_NATIVE_ALIGN=1`) AND requires the built binary + seed
// wasm, so it self-ignores on a fresh clone and runs in `ci-native` (the `vl_` prefix).
//
// @test-timing native

import { makeTempDir } from "./support/filePath.ts";
import { COMPILER, ROOT, VL, exists } from "./support/tree.ts";
import { runWasm } from "./support/runWasm.ts";

const STD = `${ROOT}/std`;

const GATED = Deno.env.get("SELFHOST_NATIVE_ALIGN") === "1";
const ENABLED = GATED && exists(VL) && exists(COMPILER);
if (GATED && !ENABLED) {
  console.warn("[vl-std-random] skipped — missing vl binary or seed wasm.");
}

const vl = async (args: string[]): Promise<string> => {
  const { code, stdout, stderr } = await new Deno.Command(VL, {
    args,
    stdout: "piped",
    stderr: "piped",
    env: { RUST_BACKTRACE: "0", NO_COLOR: "1", VL_STD: STD },
  }).output();
  const dec = new TextDecoder();
  if (code !== 0) {
    throw new Error(`\`vl ${args.join(" ")}\` exited ${code}\n${dec.decode(stdout)}\n${dec.decode(stderr)}`);
  }
  return dec.decode(stdout);
};

const withProgram = async <T>(src: string, f: (entry: string, dir: string) => Promise<T>): Promise<T> => {
  const dir = await makeTempDir({ prefix: "vl_random_" });
  try {
    const entry = `${dir}/probe.vl`;
    await Deno.writeTextFile(entry, src);
    return await f(entry, dir);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
};

const lines = (out: string): string[] => out.split("\n").slice(0, -1);

const expectAll = (what: string, got: string[], want: string[]) => {
  if (got.length !== want.length) {
    throw new Error(`${what}: want ${want.length} lines, got ${got.length}: ${got.slice(0, 3)}`);
  }
  const bad: string[] = [];
  for (let i = 0; i < want.length; i++) {
    if (got[i] !== want[i]) bad.push(`${what}[${i}] want=${want[i]} got=${got[i]}`);
  }
  if (bad.length > 0) throw new Error(bad.slice(0, 10).join("\n"));
};

// SplitMix64 (Steele, Lea and Flood 2014), transcribed over BigInt.
const M64 = (1n << 64n) - 1n;
const splitmix = (seed: bigint, n: number): bigint[] => {
  let s = seed & M64;
  const out: bigint[] = [];
  for (let i = 0; i < n; i++) {
    s = (s + 0x9E3779B97F4A7C15n) & M64;
    let z = s;
    z = ((z ^ (z >> 30n)) * 0xBF58476D1CE4E5B9n) & M64;
    z = ((z ^ (z >> 27n)) * 0x94D049BB133111EBn) & M64;
    out.push(z ^ (z >> 31n));
  }
  return out;
};
const signed = (u: bigint) => BigInt.asIntN(64, u).toString();

// The reference outputs for seed 1234567, as the algorithm's published test vector gives them.
const REFERENCE_1234567 = [
  0x599ED017FB08FC85n,
  0x2C73F08458540FA5n,
  0x883EBCE5A3F27C77n,
  0x3FBEF740E9177B3Fn,
  0xE3B8346708CB5ECDn,
];

Deno.test({
  name: "std:random: the SplitMix64 oracle reproduces the reference outputs",
  fn: () => {
    const got = splitmix(1234567n, 5);
    for (let i = 0; i < 5; i++) {
      if (got[i] !== REFERENCE_1234567[i]) {
        throw new Error(`splitmix(1234567)[${i}] want=${REFERENCE_1234567[i].toString(16)} got=${got[i].toString(16)}`);
      }
    }
  },
});

const STREAM_SRC = `import { Rng } from "std:random"
import { toString } from "std:fmt"

const seeds: i64[] = [1234567, 0, -1, 9223372036854775807]
let si = 0
while si < seeds.length {
  const r = Rng(seeds[si])
  let i = 0
  while i < 40 {
    print(toString(r.nextI64()))
    i = i + 1
  }
  si = si + 1
}
// The derived draws, pinned: a change to how they consume the stream is a break.
const d = Rng(42)
const bounds: i32[] = [1, 2, 3, 6, 7, 100, 1000003, 2147483647]
let bi = 0
while bi < bounds.length {
  let k = 0
  while k < 4 {
    print(toString(d.nextBelow(bounds[bi])))
    k = k + 1
  }
  bi = bi + 1
}
let k = 0
while k < 4 {
  print(toString(d.nextF64()))
  k = k + 1
}
`;

// What `STREAM_SRC` prints after the raw streams, for the same seed: computed once from the
// algorithms as documented, and pinned here so any later change to them reds.
const derived = (): string[] => {
  let s = 42n;
  const next = (): bigint => {
    s = (s + 0x9E3779B97F4A7C15n) & M64;
    let z = s;
    z = ((z ^ (z >> 30n)) * 0xBF58476D1CE4E5B9n) & M64;
    z = ((z ^ (z >> 27n)) * 0x94D049BB133111EBn) & M64;
    return z ^ (z >> 31n);
  };
  const out: string[] = [];
  for (const n of [1n, 2n, 3n, 6n, 7n, 100n, 1000003n, 2147483647n]) {
    for (let k = 0; k < 4; k++) {
      let m = (next() >> 32n) * n;
      let low = m & 0xFFFFFFFFn;
      if (low < n) {
        const floor = ((1n << 32n) - n) % n;
        while (low < floor) {
          m = (next() >> 32n) * n;
          low = m & 0xFFFFFFFFn;
        }
      }
      out.push((m >> 32n).toString());
    }
  }
  for (let k = 0; k < 4; k++) out.push(String(Number(next() >> 11n) * 2 ** -53));
  return out;
};

Deno.test({
  name: "std:random: Rng's stream and its derived draws are the specified ones",
  ignore: !ENABLED,
  fn: async () => {
    const got = await withProgram(STREAM_SRC, async (entry) =>
      lines(await vl(["run", entry, "--compiler", COMPILER]))
    );
    const want = [
      ...[1234567n, 0n, -1n, 9223372036854775807n].flatMap((seed) => splitmix(seed, 40).map(signed)),
      ...derived(),
    ];
    expectAll("stream", got, want);
    if (got[0] !== signed(REFERENCE_1234567[0])) throw new Error(`first output ${got[0]}`);
  },
});

// Two calls of 4,099 bytes each (not a multiple of 8, so the tail path runs) plus the edges.
const BYTES_SRC = `import { randomBytes } from "std:random"
import { toString } from "std:fmt"

const a = randomBytes(4099)
const b = randomBytes(4099)
print(toString(a.length))
print(toString(randomBytes(0).length))
print(toString(randomBytes(1).length))
let same = 0
let ones = 0
let i = 0
while i < a.length {
  if a[i] == b[i] { same = same + 1 }
  let v = a[i]
  while v != 0 {
    ones = ones + (v & 1)
    v = v >> 1
  }
  i = i + 1
}
print(toString(same))
print(toString(ones))
`;

const checkBytes = (host: string, out: string[]) => {
  const [len, zero, one, same, ones] = out.map(Number);
  if (len !== 4099 || zero !== 0 || one !== 1) {
    throw new Error(`${host}: want lengths 4099/0/1, got ${len}/${zero}/${one}`);
  }
  // Two independent draws agree on about 16 of 4,099 bytes; 200 is far past chance.
  if (same > 200) throw new Error(`${host}: two draws agree on ${same} of 4099 bytes`);
  // 32,792 bits, about half set; the bound is many standard deviations wide.
  if (ones < 15000 || ones > 17800) throw new Error(`${host}: ${ones} of 32792 bits set`);
};

Deno.test({
  name: "std:random: randomBytes on wasmtime (`vl run`)",
  ignore: !ENABLED,
  fn: async () => {
    const out = await withProgram(BYTES_SRC, async (entry) =>
      lines(await vl(["run", entry, "--compiler", COMPILER]))
    );
    checkBytes("wasmtime", out);
  },
});

const hasNode = (() => {
  try {
    return new Deno.Command("node", { args: ["--version"], stdout: "null", stderr: "null" }).outputSync().success;
  } catch {
    return false;
  }
})();

Deno.test({
  name: "std:random: randomBytes on a JavaScript engine (`vl run --engine=node`)",
  ignore: !ENABLED || !hasNode,
  fn: async () => {
    const out = await withProgram(BYTES_SRC, async (entry) =>
      lines(await vl(["run", entry, "--engine=node", "--compiler", COMPILER]))
    );
    checkBytes("node", out);
  },
});

Deno.test({
  name: "std:random: randomBytes through the shared JS imports (playground, runWasm)",
  ignore: !ENABLED,
  fn: async () => {
    const out = await withProgram(BYTES_SRC, async (entry, dir) => {
      const wasm = `${dir}/probe.wasm`;
      await vl(["build", entry, "-o", wasm, "--compiler", COMPILER]);
      return (await runWasm(await Deno.readFile(wasm))).logs;
    });
    checkBytes("vlHostImports", out);
  },
});
