// The seed-size REPORT: `scripts/seed-size.vl` prints the compiler's own bytes against a
// committed baseline and never fails on growth. Size is a signal read in a PR body, not a
// gate (owner, 2026-12-08). What is pinned here is that the number stays honest: the
// percentage, an absent seed, the baseline's shape, and that both runners still print it.
//
// @test-timing native

import { COMPILER, ROOT, VL, exists, nativeEnv } from "./support/tree.ts";
import { builtScript } from "./support/builtScript.ts";

const CI_YML = `${ROOT}/.github/workflows/ci.yml`;
const GATE_SH = `${ROOT}/scripts/gate.sh`;

const GATED = Deno.env.get("SELFHOST_NATIVE_ALIGN") === "1";
const ENABLED = GATED && exists(VL) && exists(COMPILER);
if (GATED && !ENABLED) {
  console.warn("[vl-seed-size] skipped — missing vl binary or seed wasm.");
}

const BASE = 1_000_000;
const dec = new TextDecoder();

// `scripts/seed-size.vl <argv>`, run from the checkout root: the script resolves every
// path against the working directory.
const run = async (
  argv: string[],
): Promise<{ code: number; out: string; err: string }> => {
  const { code, stdout, stderr } = await new Deno.Command(VL, {
    args: ["run", await builtScript("scripts/seed-size.vl", { cwd: ROOT }), "--", ...argv],
    cwd: ROOT,
    stdout: "piped",
    stderr: "piped",
    env: nativeEnv({ NO_COLOR: "1" }),
  }).output();
  return { code, out: dec.decode(stdout), err: dec.decode(stderr) };
};

type Case = { name: string; size: number | null; says: string };

const CASES: Case[] = [
  { name: "shrunk", size: BASE - 100_000, says: "-10.0%" },
  { name: "unchanged", size: BASE, says: "+0.0%" },
  { name: "grown well past any bar", size: BASE + 100_000, says: "+10.0%" },
  { name: "no seed at all", size: null, says: "no seed at" },
];

Deno.test({
  name: "seed-size: reports the size against the baseline and exits 0, whatever the growth",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await Deno.makeTempDir({ prefix: "vl_seed_size_" });
    try {
      const baseline = `${dir}/baseline.json`;
      await Deno.writeTextFile(baseline, `{"bytes": ${BASE}, "commit": "0000000"}\n`);
      for (const c of CASES) {
        const seed = `${dir}/${c.size === null ? "absent" : c.size}.wasm`;
        if (c.size !== null) await Deno.writeFile(seed, new Uint8Array(c.size));
        const { code, out, err } = await run(["--seed", seed, "--baseline", baseline]);
        if (code !== 0) {
          throw new Error(`seed-size on "${c.name}": want exit 0, got ${code}:\n${out}${err}`);
        }
        if (!out.includes(c.says)) {
          throw new Error(
            `seed-size on "${c.name}": want ${JSON.stringify(c.says)} in the output, got:\n${out}${err}`,
          );
        }
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

// The written baseline is one line, `bytes` before `commit`, so a rewrite merges as a
// one-line conflict rather than wrongly in silence.
Deno.test({
  name: "seed-size: --write-baseline records the size and the commit",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await Deno.makeTempDir({ prefix: "vl_seed_size_write_" });
    try {
      const baseline = `${dir}/baseline.json`;
      const seed = `${dir}/seed.wasm`;
      const size = 4321;
      await Deno.writeFile(seed, new Uint8Array(size));
      const written = await run(["--write-baseline", "--seed", seed, "--baseline", baseline]);
      if (written.code !== 0) {
        throw new Error(`--write-baseline exited ${written.code}:\n${written.out}${written.err}`);
      }
      const text = await Deno.readTextFile(baseline);
      if (!/^\{"bytes": \d+, "commit": "[^"]+"\}\n$/.test(text)) {
        throw new Error(`--write-baseline wrote an unexpected shape: ${text}`);
      }
      const row = JSON.parse(text) as { bytes: number; commit: string };
      if (row.bytes !== size) throw new Error(`baseline records ${row.bytes}, want ${size}`);
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test("seed-size: the committed baseline is one line with bytes + commit", async () => {
  const text = await Deno.readTextFile(`${ROOT}/scripts/seed-size-baseline.json`);
  if (text.trimEnd().includes("\n")) {
    throw new Error(`scripts/seed-size-baseline.json must be ONE line, got:\n${text}`);
  }
  const row = JSON.parse(text) as { bytes: number; commit: string };
  if (!Number.isInteger(row.bytes) || row.bytes <= 0) {
    throw new Error(`baseline "bytes" is ${JSON.stringify(row.bytes)}, want a positive integer`);
  }
  if (typeof row.commit !== "string" || row.commit.length === 0) {
    throw new Error(`baseline "commit" is ${JSON.stringify(row.commit)}, want a commit id`);
  }
});

// A report nobody prints goes stale, so both runners still print it, and neither gates on it.
Deno.test("seed-size: gate.sh and ci-native print the report and do not gate on it", async () => {
  for (
    const [path, file] of [
      [GATE_SH, "scripts/gate.sh"],
      [CI_YML, ".github/workflows/ci.yml"],
    ]
  ) {
    const src = await Deno.readTextFile(path);
    const lines = src.split("\n").filter((l) => l.includes("scripts/seed-size.vl"));
    if (lines.length === 0) {
      throw new Error(`${file} no longer runs scripts/seed-size.vl; the size goes unreported.`);
    }
    if (lines.some((l) => l.includes("--check"))) {
      throw new Error(`${file} passes --check to seed-size.vl, which no longer gates.`);
    }
  }
});

// The one-decimal percentage breaks an exact binary tie away from zero (`toFixed`); the
// neighbour that is not an exact double is the control.
Deno.test({
  name: "seed-size: the one-decimal percentage breaks an exact tie away from zero",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await Deno.makeTempDir({ prefix: "vl_seed_size_tie_" });
    try {
      const baseline = `${dir}/tie.json`;
      await Deno.writeTextFile(baseline, `{"bytes": 2000, "commit": "aaa"}\n`);
      await Deno.writeFile(`${dir}/tie.wasm`, new Uint8Array(2005));
      await Deno.writeFile(`${dir}/near.wasm`, new Uint8Array(2003));
      const tie = await run(["--seed", `${dir}/tie.wasm`, "--baseline", baseline]);
      if (tie.out !== "seed size 2005 bytes, baseline 2000 (+0.3%)\n") {
        throw new Error(`the tie: got ${JSON.stringify(tie.out)}`);
      }
      const near = await run(["--seed", `${dir}/near.wasm`, "--baseline", baseline]);
      if (near.out !== "seed size 2003 bytes, baseline 2000 (+0.1%)\n") {
        throw new Error(`the 0.15 neighbour: got ${JSON.stringify(near.out)}`);
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

// An unreadable baseline is a loud failure: exit 1, the reason on stdout naming the file.
Deno.test({
  name: "seed-size: an unparseable baseline fails loudly, naming the file",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await Deno.makeTempDir({ prefix: "vl_seed_size_bad_" });
    try {
      const bad = `${dir}/bad.json`;
      await Deno.writeTextFile(bad, "not json at all\n");
      await Deno.writeFile(`${dir}/seed.wasm`, new Uint8Array(4000));
      const loud = await run(["--seed", `${dir}/seed.wasm`, "--baseline", bad]);
      if (loud.code !== 1 || !loud.out.includes(bad)) {
        throw new Error(
          `want exit 1 and the reason naming ${bad}; got ${loud.code}, ` +
            `stdout=${JSON.stringify(loud.out)} stderr=${JSON.stringify(loud.err)}`,
        );
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});
