// scripts/self-compile-time.sh grades the per-PR tier against the base master, and the ledgered
// baseline only cumulatively. Each case grades a canned stage 4 (`--pair`) with no build: the
// fuel, the base fuel and the baseline are given, so only the grading is under test.

import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { commandAsync } from "../support/tree.ts";
const ROOT = new URL("../../../", import.meta.url).pathname;

// A child's env merges with this process's, so a caller's base (the queue exports all three) would
// reach the script: each case sets them, empty where it means none.
const BASE_UNSET = {
  SELF_COMPILE_BASE: "",
  SELF_COMPILE_BASE_SEED: "",
  SELF_COMPILE_BASE_FUEL: "",
  SELF_COMPILE_BASE_COLLECTIONS: "",
  SELF_COMPILE_BASE_LIVE_KIB: "",
  SELF_COMPILE_BASE_ALLOCS: "",
  SELF_COMPILE_BASE_ALLOC_BYTES: "",
};

// A stand-in for the allocation census: prints one row of $FAKE_ALLOCS allocations and
// $FAKE_ALLOC_BYTES bytes, whatever it is asked.
const FAKE_CENSUS = `#!/bin/sh
printf '{"total_count":%s,"total_bytes":%s}\\n' "\${FAKE_ALLOCS:-100}" "\${FAKE_ALLOC_BYTES:-1000}"
`;
async function fakeCensus(dir: string): Promise<string> {
  await writeFileSync(`${dir}/census.sh`, FAKE_CENSUS);
  return `sh ${dir}/census.sh`;
}

// The host's own `$VL_GC_STATS=1` line, as the copying collector prints it.
function gcLine(coll: number, live: number): string {
  return `vl: compile gc collections: ${coll}, peak live after a collection: ${live} KiB, live at compile end: ${live} KiB`;
}

type Case = {
  fuel: number;
  base: string;
  baseline: number;
  coll?: number;
  live?: number;
  baseColl?: number;
  baseLive?: number;
  allocs?: number;
  allocBytes?: number;
  baseAllocs?: number;
  baseAllocBytes?: number;
};

async function grade(c: Case): Promise<{ code: number; out: string }> {
  const dir = await mkdtempSync(join(tmpdir(), "fuel_grade_"));
  try {
    await writeFileSync(
      `${dir}/stage4.time`,
      `[fuel] guest: ${c.fuel}\n${
        gcLine(c.coll ?? 20, c.live ?? 1048576)
      }\nuser 40.0\nsys 1.0\n`,
    );
    await writeFileSync(
      `${dir}/baseline.json`,
      `{\n"fuel": ${c.baseline},\n"factor": 1.5,\n"tier": 0.01,\n"commit": "x"\n}\n`,
    );
    await writeFileSync(
      `${dir}/ledger.txt`,
      `${c.baseline}\tx\t#1\ttest baseline\n`,
    );
    await writeFileSync(`${dir}/seed.wasm`, "");
    const env: Record<string, string> = {
      VL: "/bin/true",
      SEED: `${dir}/seed.wasm`,
      BASELINE: `${dir}/baseline.json`,
      LEDGER: `${dir}/ledger.txt`,
      ...BASE_UNSET,
      ALLOC_CENSUS: await fakeCensus(dir),
      FAKE_ALLOCS: String(c.allocs ?? 100),
      FAKE_ALLOC_BYTES: String(c.allocBytes ?? 1000),
    };
    if (c.baseAllocs !== undefined) {
      env.SELF_COMPILE_BASE_ALLOCS = String(c.baseAllocs);
    }
    if (c.baseAllocBytes !== undefined) {
      env.SELF_COMPILE_BASE_ALLOC_BYTES = String(c.baseAllocBytes);
    }
    if (c.base === "none") env.SELF_COMPILE_BASE = "none";
    else env.SELF_COMPILE_BASE_FUEL = c.base;
    if (c.baseColl !== undefined) {
      env.SELF_COMPILE_BASE_COLLECTIONS = String(c.baseColl);
    }
    if (c.baseLive !== undefined) {
      env.SELF_COMPILE_BASE_LIVE_KIB = String(c.baseLive);
    }
    const p = await commandAsync("bash", {
      args: [`${ROOT}scripts/self-compile-time.sh`, "--pair", dir],
      env,
    });
    const dec = new TextDecoder();
    return { code: p.code, out: dec.decode(p.stdout) + dec.decode(p.stderr) };
  } finally {
    await rmSync(dir, { recursive: true, force: true });
  }
}

function expect(
  name: string,
  got: { code: number; out: string },
  code: number,
  says: string,
) {
  if (got.code !== code || !got.out.includes(says)) {
    throw new Error(
      `${name}: want exit ${code} and "${says}", got exit ${got.code}:\n${got.out}`,
    );
  }
}

const G = 100_000_000_000;

test("fuel grade: a batch under the tier on its base passes, whatever master's drift", async () => {
  const r = await grade({
    fuel: G + G / 200,
    base: String(G),
    baseline: G - G / 20,
  });
  expect("drift", r, 0, "self-compile time ok");
  expect("drift is reported", r, 0, "CUMULATIVE DRIFT past +3%");
  expect("per-PR line", r, 0, "+0.50% on 100000000000 (base fuel given)");
});

test("fuel grade: a batch past the tier on its base reds", async () => {
  const r = await grade({ fuel: G + G / 50, base: String(G), baseline: G });
  expect("rise", r, 1, "SELF-COMPILE FUEL ROSE +2.00% on its base");
});

test("fuel grade: past 1.5x the ledgered baseline still reds", async () => {
  const r = await grade({
    fuel: G + G / 10 * 6,
    base: String(G + G / 10 * 6),
    baseline: G,
  });
  expect("factor", r, 1, "SELF-COMPILE COST TRIPWIRE");
});

test("fuel grade: with no base, the per-PR tier falls back to the ledgered baseline", async () => {
  expect(
    "fallback ok",
    await grade({ fuel: G + G / 200, base: "none", baseline: G }),
    0,
    "ledgered baseline (no base master to measure)",
  );
  expect(
    "fallback red",
    await grade({ fuel: G + G / 50, base: "none", baseline: G }),
    1,
    "SELF-COMPILE FUEL ROSE",
  );
});

// MEMORY, on the same base as fuel: collections past the base's + 2, peak live past +3%.
test("fuel grade: collections and peak live are graded on the base", async () => {
  const at = {
    fuel: G,
    base: String(G),
    baseline: G,
    baseColl: 20,
    baseLive: 1000000,
  };
  expect(
    "two more collections",
    await grade({ ...at, coll: 22, live: 1000000 }),
    0,
    "self-compile time ok",
  );
  expect(
    "three more collections",
    await grade({ ...at, coll: 23, live: 1000000 }),
    1,
    "SELF-COMPILE COLLECTIONS ROSE",
  );
  expect(
    "live +4%",
    await grade({ ...at, coll: 20, live: 1040000 }),
    1,
    "SELF-COMPILE PEAK LIVE ROSE",
  );
});

// ALLOCATION, on the same base: the count and the field bytes, each past +1%.
test("fuel grade: allocations and allocated bytes are graded on the base", async () => {
  const at = {
    fuel: G,
    base: String(G),
    baseline: G,
    baseAllocs: 1000000,
    baseAllocBytes: 50000000,
  };
  expect(
    "under the tier",
    await grade({ ...at, allocs: 1009000, allocBytes: 50400000 }),
    0,
    "allocations per PR: +0.90%",
  );
  expect(
    "count past the tier",
    await grade({ ...at, allocs: 1011000, allocBytes: 50000000 }),
    1,
    "SELF-COMPILE allocations ROSE +1.10%",
  );
  expect(
    "bytes past the tier",
    await grade({ ...at, allocs: 1000000, allocBytes: 50600000 }),
    1,
    "SELF-COMPILE allocated bytes ROSE +1.20%",
  );
  expect(
    "no base reading",
    await grade({ fuel: G, base: String(G), baseline: G }),
    0,
    "no base reading, not graded",
  );
});

// THE BASE CACHE. A throwaway checkout (the script and the file it sources, then two commits of
// compiler/) and a stand-in host whose every build writes $FAKE_SEED and, fueled, prints
// $FAKE_FUEL, so the base's L2 is measured and cached with no real build.
const FAKE_VL = `#!/bin/sh
out=""
while [ $# -gt 0 ]; do [ "$1" = -o ] && out="$2"; shift; done
[ -n "$out" ] && printf '%s' "$FAKE_SEED" > "$out"
[ "$VL_FUEL" = 1 ] && echo "[fuel] guest: $FAKE_FUEL" >&2
[ "$VL_GC_STATS" = 1 ] && echo "vl: compile gc collections: 20, peak live after a collection: 1048576 KiB, live at compile end: 1048576 KiB" >&2
exit 0
`;

async function git(cwd: string, ...args: string[]) {
  const p = await commandAsync("git", {
    args,
    cwd,
  });
  if (p.code !== 0) {
    throw new Error(
      `git ${args.join(" ")}: ${new TextDecoder().decode(p.stderr)}`,
    );
  }
}

/** A checkout whose HEAD edits compiler/ past its first commit, the base. */
async function checkout(): Promise<string> {
  const dir = await mkdtempSync(join(tmpdir(), "fuel_base_"));
  await mkdirSync(`${dir}/scripts`);
  await mkdirSync(`${dir}/compiler`);
  for (const f of ["self-compile-time.sh", "self-compile-gc.sh", "ci-merge-base.sh"]) {
    await copyFileSync(`${ROOT}scripts/${f}`, `${dir}/scripts/${f}`);
  }
  await writeFileSync(`${dir}/deno.json`, "{}\n");
  await writeFileSync(`${dir}/compiler/entry.vl`, "print(1)\n");
  await git(dir, "init", "-q");
  await git(dir, "add", "-A");
  await git(
    dir,
    "-c",
    "user.name=t",
    "-c",
    "user.email=t@t",
    "commit",
    "-qm",
    "base",
  );
  await writeFileSync(`${dir}/compiler/entry.vl`, "print(2)\n");
  await git(
    dir,
    "-c",
    "user.name=t",
    "-c",
    "user.email=t@t",
    "commit",
    "-qam",
    "candidate",
  );
  await writeFileSync(`${dir}/vl`, FAKE_VL);
  await chmodSync(`${dir}/vl`, 0o755);
  return dir;
}

/** Grades a canned stage 4 of fuel `G` against the base the stand-in host measures. */
async function gradeOnBase(
  co: string,
  seed: string,
  fuel: number,
  explicit = true,
  extra: Record<string, string> = {},
): Promise<{ code: number; out: string }> {
  const dir = await mkdtempSync(join(tmpdir(), "fuel_grade_"));
  await writeFileSync(
    `${dir}/stage4.time`,
    `[fuel] guest: ${G}\n${gcLine(20, 1048576)}\nuser 40.0\nsys 1.0\n`,
  );
  await writeFileSync(
    `${dir}/baseline.json`,
    `{\n"fuel": ${G},\n"factor": 1.5,\n"tier": 0.01,\n"commit": "x"\n}\n`,
  );
  await writeFileSync(`${dir}/ledger.txt`, `${G}\tx\t#1\ttest baseline\n`);
  await writeFileSync(`${dir}/seed.wasm`, "candidate seed");
  const p = await commandAsync("bash", {
    args: [`${co}/scripts/self-compile-time.sh`, "--pair", dir],
    env: {
      VL: `${co}/vl`,
      SEED: `${dir}/seed.wasm`,
      BASELINE: `${dir}/baseline.json`,
      LEDGER: `${dir}/ledger.txt`,
      ...BASE_UNSET,
      ...(explicit ? { SELF_COMPILE_BASE: "HEAD~1" } : {}),
      XDG_CACHE_HOME: `${co}/cache`,
      FAKE_SEED: seed,
      FAKE_FUEL: String(fuel),
      ALLOC_CENSUS: await fakeCensus(dir),
      ...extra,
    },
  });
  const dec = new TextDecoder();
  return { code: p.code, out: dec.decode(p.stdout) + dec.decode(p.stderr) };
}

/** The one cached entry's stored seed. */
async function cachedSeed(co: string): Promise<string> {
  const root = `${co}/cache/vl/base-fuel-seed`;
  for await (const e of readdirSync(root, { withFileTypes: true })) {
    return `${root}/${e.name}/seed.wasm`;
  }
  throw new Error(`no cache entry under ${root}`);
}

test("fuel grade: the base's L2 is cached by its fixpoint seed and read back", async () => {
  const co = await checkout();
  try {
    expect(
      "measured",
      await gradeOnBase(co, "fix-a", G),
      0,
      `+0.00% on ${G} (base `,
    );
    // The same fixpoint reads the cached fuel, whatever a new measurement would say.
    expect(
      "cached",
      await gradeOnBase(co, "fix-a", G * 2),
      0,
      `+0.00% on ${G} (base `,
    );
  } finally {
    await rmSync(co, { recursive: true, force: true });
  }
});

test("fuel grade: a stale base cache entry is refused, not read", async () => {
  const co = await checkout();
  try {
    expect("measured", await gradeOnBase(co, "fix-a", G * 1.004), 0, "(base ");
    // The entry's stored seed no longer matches the fixpoint: its fuel is not trusted.
    await writeFileSync(
      await cachedSeed(co),
      "another lineage's fixpoint",
    );
    const r = await gradeOnBase(co, "fix-a", G);
    expect("refused", r, 0, "holds another seed; measured again");
    expect("measured again", r, 0, `+0.00% on ${G} (base `);
  } finally {
    await rmSync(co, { recursive: true, force: true });
  }
});

test("fuel grade: another fixpoint of the same tree gets its own entry", async () => {
  const co = await checkout();
  try {
    expect("first", await gradeOnBase(co, "fix-a", G * 1.004), 0, "-0.40% on ");
    expect(
      "second",
      await gradeOnBase(co, "fix-b", G),
      0,
      `+0.00% on ${G} (base `,
    );
  } finally {
    await rmSync(co, { recursive: true, force: true });
  }
});

test("fuel grade: under TRUST_CACHE the base's cached fixpoint and readings are read, not rebuilt", async () => {
  // ci.yml restores only the entry the base commit's own master push wrote, so the cached
  // fixpoint stands for the base: the rungs that would build fix-b do not run.
  const co = await checkout();
  try {
    expect("first", await gradeOnBase(co, "fix-a", G * 1.004), 0, "-0.40% on ");
    const trust = { SELF_COMPILE_BASE_TRUST_CACHE: "1" };
    const r = await gradeOnBase(co, "fix-b", G, true, trust);
    expect("served", r, 0, "its fixpoint and readings from cache entry");
    expect("its readings", r, 0, "-0.40% on ");
  } finally {
    await rmSync(co, { recursive: true, force: true });
  }
});

test("fuel grade: a default base behind origin/master's tip is warned, naming the lag", async () => {
  const co = await checkout();
  try {
    // origin/master moved two merges past the base this branch was built on.
    await git(co, "checkout", "-q", "-b", "tip", "HEAD~1");
    for (const n of [3, 4]) {
      await writeFileSync(`${co}/compiler/entry.vl`, `print(${n})\n`);
      await git(
        co,
        "-c",
        "user.name=t",
        "-c",
        "user.email=t@t",
        "commit",
        "-qam",
        `master ${n}`,
      );
    }
    await git(co, "update-ref", "refs/remotes/origin/master", "tip");
    await git(co, "checkout", "-q", "-");
    const r = await gradeOnBase(co, "fix-a", G, false);
    expect("warned", r, 0, "WARNING: graded against a base 2 merges old");
    expect("still graded on that base", r, 0, `+0.00% on ${G} (base `);
    // An explicit base is the caller's choice: no warning.
    const e = await gradeOnBase(co, "fix-a", G);
    if (e.out.includes("WARNING: graded against")) {
      throw new Error(`explicit base: want no warning, got:\n${e.out}`);
    }
  } finally {
    await rmSync(co, { recursive: true, force: true });
  }
});
