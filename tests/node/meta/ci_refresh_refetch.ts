// scripts/refresh-compiler.sh with a seed that cannot compile the source fails loud and leaves the
// seed as it was; only --allow-refetch swaps in a fetched `seed-latest`. A silent swap built the
// source with another compiler and passed for a fixpoint. `VL=/bin/false` fails every build at
// once, so no compiler runs and nothing is fetched.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { commandAsync } from "../support/tree.ts";
const ROOT = new URL("../../../", import.meta.url).pathname;

test("refresh-compiler: a seed that cannot compile the source exits 1 and is left as it was", async () => {
  const dir = await mkdtempSync(join(tmpdir(), "refresh_refetch_"));
  try {
    const seed = `${dir}/seed.wasm`;
    await writeFileSync(seed, "not a compiler");
    const out = await commandAsync("bash", {
      args: ["scripts/refresh-compiler.sh", "--no-fuel-sidecars"],
      cwd: ROOT,
      env: { VL: "/bin/false", SEED: seed, OUT: seed },
    });
    const text = new TextDecoder().decode(out.stdout) +
      new TextDecoder().decode(out.stderr);
    if (out.code !== 1) {
      throw new Error(`want exit 1, got ${out.code}:\n${text}`);
    }
    if (text.includes("re-fetching")) {
      throw new Error(
        `want no re-fetch without --allow-refetch, got:\n${text}`,
      );
    }
    if (!text.includes("--allow-refetch")) {
      throw new Error(
        `want the message to name --allow-refetch, got:\n${text}`,
      );
    }
    const kept = await readFileSync(seed, "utf8");
    if (kept !== "not a compiler") {
      throw new Error(`want the seed unchanged, got ${JSON.stringify(kept)}`);
    }
  } finally {
    await rmSync(dir, { recursive: true, force: true });
  }
});
