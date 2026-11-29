// ALLOCATION CENSUS BY SITE — `scripts/alloc-census.ts --sites` attributes list backings to the
// function that allocates them, splits off the under-8-element share (a grow helper's first
// backing), and counts each function's calls to the `__grow_*` helpers. The control is
// tests/fixtures/alloc-census/grow.vl, counted by hand in its header. No assertion library.

import { exists, ROOT, seedPresent } from "./support/tree.ts";

// It builds and runs through the vl binary and the seed, so it skips without them, as the
// seed-backed suites do (and a SELFHOST_NATIVE_ALIGN=1 run without the seed throws).
const ENABLED = exists(`${ROOT}/scripts/vl-host/target/release/vl`) &&
  seedPresent(`${ROOT}/build/vl-compiler.wasm`);

Deno.test({
  name: "alloc-census --sites: the hand-counted growth of 1,000 pushes",
  ignore: !ENABLED,
}, async () => {
  const { code, stdout, stderr } = await new Deno.Command("deno", {
    args: [
      "run",
      "-A",
      "scripts/alloc-census.ts",
      "--json",
      "--sites",
      "tests/fixtures/alloc-census/grow.vl",
    ],
    cwd: ROOT,
    stdout: "piped",
    stderr: "piped",
  }).output();
  const out = new TextDecoder().decode(stdout);
  if (code !== 0) {
    throw new Error(
      `want exit 0, got ${code}\n${new TextDecoder().decode(stderr)}`,
    );
  }
  const rows = out.trim().split("\n").map((l) => JSON.parse(l));
  const totals = rows.find((r) => "list_backing_count" in r);
  const sites = rows.filter((r) => "fn" in r);
  const callers = rows.filter((r) => "growCaller" in r);
  const want = (ok: boolean, what: string) => {
    if (!ok) throw new Error(`want ${what}\n  got:\n${out}`);
  };
  want(
    totals?.sameOutput === true,
    "the instrumented run prints what the plain one does",
  );
  want(
    totals?.list_backing_count === 9 && totals?.list_backing_bytes === 8176,
    "9 backings, 8176 B in total",
  );
  want(
    sites.length === 1 && sites[0].fn === "__grow_0__" &&
      sites[0].count === 9 &&
      sites[0].bytes === 8176,
    "every backing in __grow_0__",
  );
  want(
    sites[0].smallCount === 1 && sites[0].smallBytes === 16,
    "one first backing, 4 elements, 16 B",
  );
  want(
    callers.length === 1 && /^build\b/.test(callers[0].growCaller) &&
      callers[0].calls === 9,
    "9 calls to the grow helper, all from build",
  );
});
