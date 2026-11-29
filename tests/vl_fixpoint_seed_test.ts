// A tool that measures the seed itself (its bytes, size or fuel) reads the PLAIN fixpoint, never a
// working seed `refresh-compiler.sh --optimized` derived from it (DECISIONS.md, "The published seed
// is binaryen `-O` without inlining"). Both forms compile to the same bytes, so only these readers
// care. The helper answers the fixpoint or refuses; each reader below goes through it; and CI hands
// no ratchet the working seed as the seed it measures.
import { ROOT } from "./support/tree.ts";

const helper = `${ROOT}/scripts/fixpoint-seed.sh`;

// The tools that read the seed's own bytes, size or fuel, or start a fixpoint ladder from it.
const READERS = [
  "scripts/seed-size.vl",
  "scripts/plumb-shape-cost.vl",
  "scripts/late-demands.vl",
  "scripts/self-compile-time.sh",
  "scripts/native-fixpoint.sh",
  "scripts/self-compile-pair.sh",
  "scripts/optimize-seed.sh",
  "scripts/ci-proven-seed.sh",
  "scripts/seed-cache-trim.sh",
  "scripts/gate.sh",
];

const run = async (work: string) => {
  const o = await new Deno.Command("bash", {
    args: [helper, work],
    stdout: "piped",
    stderr: "piped",
  }).output();
  return {
    code: o.code,
    out: new TextDecoder().decode(o.stdout).trim(),
    err: new TextDecoder().decode(o.stderr),
  };
};

const sha256 = async (path: string) => {
  const d = await crypto.subtle.digest("SHA-256", await Deno.readFile(path));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0"))
    .join("");
};

Deno.test("fixpoint-seed answers the working seed, its fixpoint, or a refusal", async () => {
  const dir = await Deno.makeTempDir();
  try {
    const work = `${dir}/vl-compiler.wasm`;
    const fix = `${dir}/vl-compiler.fixpoint.wasm`;
    await Deno.writeFile(work, new Uint8Array([1, 2, 3]));
    let r = await run(work);
    if (r.code !== 0 || r.out !== work) {
      throw new Error(
        `no marker: want ${work} rc 0, got ${
          JSON.stringify(r.out)
        } rc ${r.code}`,
      );
    }
    await Deno.writeFile(fix, new Uint8Array([4, 5, 6]));
    await Deno.writeTextFile(
      `${work}.optimized`,
      `vl-compiler.fixpoint.wasm ${await sha256(fix)}\n`,
    );
    r = await run(work);
    if (r.code !== 0 || r.out !== fix) {
      throw new Error(
        `good marker: want ${fix} rc 0, got ${
          JSON.stringify(r.out)
        } rc ${r.code}`,
      );
    }
    await Deno.writeFile(fix, new Uint8Array([7]));
    r = await run(work);
    if (r.code === 0 || !r.err.includes("does not match")) {
      throw new Error(
        `altered fixpoint: want a refusal, got rc ${r.code} out ${
          JSON.stringify(r.out)
        } err ${JSON.stringify(r.err)}`,
      );
    }
    await Deno.remove(fix);
    r = await run(work);
    if (r.code === 0 || !r.err.includes("missing")) {
      throw new Error(
        `missing fixpoint: want a refusal, got rc ${r.code} out ${
          JSON.stringify(r.out)
        }`,
      );
    }
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("every tool that measures the seed itself reads it through fixpoint-seed", () => {
  const missing = READERS.filter((p) => {
    const s = Deno.readTextFileSync(`${ROOT}/${p}`);
    return !s.includes("fixpoint-seed") && !s.includes("fixpointSeed");
  });
  if (missing.length > 0) {
    throw new Error(
      `want every reader to name scripts/fixpoint-seed.sh or fixpointSeed, got none in: ${
        missing.join(", ")
      }`,
    );
  }
});

Deno.test("CI hands no ratchet the working seed, and its seed job derives it", () => {
  const ci = Deno.readTextFileSync(`${ROOT}/.github/workflows/ci.yml`);
  const bad = ci.split("\n").filter((l) =>
    /--seed build\/vl-compiler\.wasm/.test(l)
  );
  if (bad.length > 0) {
    throw new Error(
      `want no \`--seed build/vl-compiler.wasm\` in ci.yml (read the fixpoint), got:\n${
        bad.join("\n")
      }`,
    );
  }
  if (!/refresh-compiler\.sh [^\n]*--optimized/.test(ci)) {
    throw new Error(
      "want the seed job's refresh to pass --optimized, got none in ci.yml",
    );
  }
});
