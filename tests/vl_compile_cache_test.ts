// THE WHOLE-COMPILE FILE CACHE (opt-in, `VL_COMPILE_CACHE=1`) — stage S1 of
// docs/internals/incremental-compilation-design.md, gates 2 and 3 of its §4.2.
//
//   1. A hit serves what a cold compile wrote: an `-O` build `cmp`-equal, each pooled
//      `vl test` file's report unchanged, and an edit to one file missing for it alone.
//   2. A MUTATION MATRIX: changing any one input class makes the next lookup MISS — the
//      entry, a file at a recorded-absent path, a flag, a keyed variable, the seed, the
//      cwd, the entry's spelling, the colour.
//   3. Controls: an INERT variable must still HIT (a matrix that always missed would pass
//      without it), and a BYPASS variable neither hits nor stores.
//   4. A forged result that differs from a cold compile exits 71 under verify mode.
//   5. Stage S2, the `-O` chain (`-O hit`, `-O miss`, … in the trace): a hit writes the
//      module and source map a cold run wrote, and each chain input misses — the rung, the
//      seed, a `BINARYEN_*` variable, the `wasm-opt`'s bytes or its absence, `-o` under
//      `--source-map` — while `-o` alone still hits.
//   6. The guard against an unrecorded input: every guest export the host calls and every
//      `CMD_*` code is classified below, and an unclassified one fails this file.
//
// Evidence is `VL_COMPILE_CACHE_TRACE=1`'s stderr lines and the files on disk, never timing.
// Every case gets a private `VL_CACHE_DIR`. The population is one two-module program and two
// test files, named here; it is a check over those programs, not a claim about all of them.
// Each case is the only one some planted defect in the host's cache reds; a case that only
// re-caught another's was removed rather than kept as a second witness.
//
// @test-timing native

import {
  COMPILER,
  exists,
  nativeEnv,
  privateSeedCache,
  ROOT,
  SEED_CACHE,
  VL,
} from "./support/tree.ts";

const GATED = Deno.env.get("SELFHOST_NATIVE_ALIGN") === "1";
const ENABLED = GATED && exists(VL) && exists(COMPILER);
if (GATED && !ENABLED) {
  console.warn("[vl-compile-cache] skipped — missing vl binary or seed wasm.");
}

/** The `PATH` this test's builds see: `$VL_BINARYEN` first when set, since ci-native has no
 * binaryen on `PATH` and that is its only one. */
const PATH = [Deno.env.get("VL_BINARYEN"), Deno.env.get("PATH")].filter((d) =>
  d
).join(":");
/** The `wasm-opt` this test's builds resolve: `$VL_WASM_OPT`, else the first on `PATH`. */
const realWasmOpt = (): string | undefined =>
  Deno.env.get("VL_WASM_OPT") ??
    PATH.split(":").map((d) => `${d}/wasm-opt`).find(exists);
// The `-O` cases need binaryen; with none they register ignored, like the other `-O` suites.
const HAVE_OPT = realWasmOpt() !== undefined;

type Ran = { code: number; out: string; err: string; trace: string[]; args: string[] };

const PREFIX = "vl: compile cache ";
const ARGS = "args ";

/** Run `vl` with the cache on; an `extra` value of `null` removes that variable from the
 * inherited environment rather than setting it (an empty `$VL_WASM_OPT` is a path, not unset). */
const vl = async (
  args: string[],
  cwd: string,
  extra: Record<string, string | null> = {},
): Promise<Ran> => {
  const unset = Object.keys(extra).filter((k) => extra[k] === null);
  const set = Object.fromEntries(
    Object.entries(extra).filter(([, v]) => v !== null),
  ) as Record<string, string>;
  const env = nativeEnv({
    VL_CACHE_DIR: `${cwd}/../cache`,
    VL_COMPILE_CACHE: "1",
    VL_NO_COMPILE_CACHE: "0",
    VL_COMPILE_CACHE_TRACE: "1",
    // An ambient verify adds `verified` lines to every trace; a case opts in itself.
    VL_COMPILE_CACHE_VERIFY: "0",
    // A refusal printed with a backtrace is never stored; a case turns one on itself.
    RUST_BACKTRACE: "0",
    RUST_LIB_BACKTRACE: "0",
    NO_COLOR: "1",
    PATH,
    ...set,
  });
  const inherited = Deno.env.toObject();
  for (const k of unset) {
    delete inherited[k];
    delete env[k];
  }
  const { code, stdout, stderr } = await new Deno.Command(VL, {
    args,
    cwd,
    stdout: "piped",
    stderr: "piped",
    clearEnv: unset.length > 0,
    env: unset.length > 0 ? { ...inherited, ...env } : env,
  }).output();
  const err = new TextDecoder().decode(stderr);
  return {
    code,
    out: new TextDecoder().decode(stdout),
    err,
    trace: traced(err).filter((l) => !l.startsWith(ARGS)),
    args: traced(err).filter((l) => l.startsWith(ARGS)).map((l) => l.slice(ARGS.length)),
  };
};

/** The cache's trace lines in `err`, prefix removed. The command-line parse's own action
 * (`args …`) is read apart from the compile it starts. */
const traced = (err: string) =>
  err.split("\n").filter((l) => l.startsWith(PREFIX)).map((l) => l.slice(PREFIX.length));

const expect = (got: unknown, want: unknown, what: string) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g !== w) throw new Error(`${what}\n  want ${w}\n  got  ${g}`);
};

const LIB = "export function twice(x: i32): i32 { return x * 2 }\n";
const MAIN = 'import { twice } from "./lib"\nprint(twice(21))\n';
const TEST_A =
  'import { expect, it, toEqual } from "std:test"\nimport { twice } from "./lib"\n' +
  'it("twice", () => { expect(twice(2)).toEqual(4) })\n';
const TEST_B =
  'import { expect, it, toEqual } from "std:test"\nit("one", () => { expect(1).toEqual(1) })\n';

/** `<tmp>/p` holds the program and the test files; `<tmp>/cache` is the cache root. */
const setup = async (): Promise<{ tmp: string; p: string }> => {
  const tmp = await Deno.makeTempDir({ prefix: "vl-compilecache-" });
  const p = `${tmp}/p`;
  await Deno.mkdir(p);
  await Deno.writeTextFile(`${p}/lib.vl`, LIB);
  await Deno.writeTextFile(`${p}/main.vl`, MAIN);
  await Deno.writeTextFile(`${p}/a.test.vl`, TEST_A);
  await Deno.writeTextFile(`${p}/b.test.vl`, TEST_B);
  return { tmp, p };
};

const files = (tmp: string): string[] => {
  try {
    return [...Deno.readDirSync(`${tmp}/cache/compile`)].map((e) => e.name)
      .filter((n) => n.endsWith(".m") || n.endsWith(".r")).sort();
  } catch {
    return [];
  }
};

const hex = (b: Uint8Array) =>
  [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
const sha = async (b: Uint8Array) =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", b));
const unhex = (s: string) =>
  new Uint8Array(s.match(/../g)!.map((h) => parseInt(h, 16)));
const enc = (s: string) => new TextEncoder().encode(s);

/** The host's `seed_content_key` (vl-host main.rs): FNV-1a over 8-byte words in four lanes. */
const seedContentKey = (bytes: Uint8Array): string => {
  const M = (1n << 64n) - 1n, PRIME = 0x100000001b3n;
  const h = [0, 1, 2, 3].map(() => 0xcbf29ce484222325n);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const whole = bytes.length - bytes.length % 32;
  for (let i = 0; i < whole; i += 32) {
    for (let l = 0; l < 4; l++) {
      h[l] = ((h[l] ^ dv.getBigUint64(i + l * 8, true)) * PRIME) & M;
    }
  }
  const rotl = (x: bigint, r: bigint) => ((x << r) | (x >> (64n - r))) & M;
  let acc = h[0] ^ rotl(h[1], 16n) ^ rotl(h[2], 32n) ^ rotl(h[3], 48n);
  acc = ((acc ^ BigInt(bytes.length)) * PRIME) & M;
  for (let i = whole; i < bytes.length; i++) {
    acc = ((acc ^ BigInt(bytes[i])) * PRIME) & M;
  }
  return acc.toString(16).padStart(16, "0");
};

/** `[path, engine tag]` of each `seed-<key>-<tag>.cwasm` entry in the seed cache. */
const cwasmSidecars = (key: string): [string, string][] => {
  const stem = `seed-${key}-`;
  return [...Deno.readDirSync(SEED_CACHE)].map((e) => e.name)
    .filter((n) => n.startsWith(stem) && n.endsWith(".cwasm"))
    .map((n) => [`${SEED_CACHE}/${n}`, n.slice(stem.length, -".cwasm".length)]);
};

const test = (name: string, fn: () => Promise<void>) =>
  Deno.test({ name: `native compile cache: ${name}`, ignore: !ENABLED, fn });
const testOpt = (name: string, fn: () => Promise<void>) =>
  Deno.test({
    name: `native compile cache: ${name}`,
    ignore: !ENABLED || !HAVE_OPT,
    fn,
  });

const BUILD = ["build", "main.vl", "-o", "out.wasm"];

testOpt("an -O hit is byte-identical to its cold build", async () => {
  // `-O` is a second action (S2), the host's chain on the served bytes; a hit writes them.
  const { tmp, p } = await setup();
  try {
    const o1 = await vl(["build", "main.vl", "-O", "-o", "o1.wasm"], p);
    const o2 = await vl(["build", "main.vl", "-O", "-o", "o2.wasm"], p);
    expect([o1.trace, o2.trace], [["miss", "stored", "-O miss", "-O stored"], [
      "hit",
      "-O hit",
    ]], "-O cold then hit");
    expect(
      await Deno.readFile(`${p}/o2.wasm`),
      await Deno.readFile(`${p}/o1.wasm`),
      "-O bytes",
    );
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
});

test("TRACE=log appends each line to <cache>/compile/trace.log, and stats counts them", async () => {
  // The trial week's counts (docs/internals/incremental-compilation-design.md): a log that outlives the session's commands, read by
  // scripts/compile-cache-stats.sh. Nothing reaches stderr, so no command's output changes.
  const { tmp, p } = await setup();
  try {
    const env = { VL_COMPILE_CACHE_TRACE: "log" };
    const a = await vl(BUILD, p, env);
    const b = await vl(BUILD, p, env);
    expect([a.code, a.trace, b.code, b.trace], [0, [], 0, []], "no stderr trace under =log");
    const log = (await Deno.readTextFile(`${tmp}/cache/compile/trace.log`)).trim().split("\n");
    if (!log.every((l) => /^[0-9]+ /.test(l))) {
      throw new Error(`each line starts with its unix second\n  got ${JSON.stringify(log)}`);
    }
    const events = log.map((l) => l.replace(/^[0-9]+ /, "")).filter((l) => !l.startsWith(ARGS));
    expect(events, ["miss", "stored", "hit"], "the logged compile events");
    const { stdout } = await new Deno.Command("bash", {
      args: [`${ROOT}/scripts/compile-cache-stats.sh`, `${tmp}/cache/compile/trace.log`],
      stdout: "piped",
    }).output();
    const lines = new TextDecoder().decode(stdout).split("\n").map((l) => l.trim());
    for (const want of ["compile hit 1", "compile miss 1", "compile stored 1"]) {
      if (!lines.includes(want)) {
        throw new Error(`stats must print ${JSON.stringify(want)}\n  got ${JSON.stringify(lines)}`);
      }
    }
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
});

test("vl test: each pooled file hits on an unchanged rerun, with the same report", async () => {
  const { tmp, p } = await setup();
  try {
    const cold = await vl(["test", "."], p);
    expect(
      [cold.code, cold.trace],
      [0, ["miss", "miss", "stored", "stored"]],
      "cold run",
    );
    const hit = await vl(["test", "."], p);
    expect(
      [hit.code, hit.trace, hit.out],
      [0, ["hit", "hit"], cold.out],
      "warm run",
    );
    // An edit to one test file misses for that file alone.
    await Deno.writeTextFile(`${p}/b.test.vl`, TEST_B + "// edited\n");
    const edit = await vl(["test", "."], p);
    expect(
      [edit.trace.sort(), edit.out],
      [["hit", "miss", "stored"], cold.out],
      "one file edited",
    );
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
});

test("vl build --dts: a warm cache is not consulted, and the declaration is written", async () => {
  const { tmp, p } = await setup();
  try {
    const warm = await vl(BUILD, p);
    expect(warm.trace, ["miss", "stored"], "warm build");
    const d = await vl([...BUILD, "--dts", "out.d.ts"], p);
    expect(
      [d.code, d.trace],
      [0, ["off (the build reads the compiler instance)"]],
      "--dts build after a warm one",
    );
    const text = await Deno.readTextFile(`${p}/out.d.ts`);
    if (!text.includes("export interface VlImports {")) {
      throw new Error(`want a declaration in out.d.ts, got:\n${text}`);
    }
    // The --dts build stored nothing, so the plain build still hits its own entry.
    expect((await vl(BUILD, p)).trace, ["hit"], "plain build after --dts");
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
});

/** Warm `args` in `cwd`, apply `mutate`, and return the next lookup's trace. */
const afterMutation = async (
  p: string,
  mutate: () => Promise<
    { args?: string[]; cwd?: string; env?: Record<string, string> }
  >,
  args = BUILD,
): Promise<string[]> => {
  await vl(args, p);
  const warm = (await vl(args, p)).trace;
  expect(
    warm.length > 0 && warm.every((t) => t === "hit"),
    true,
    `warm before mutation (${args.join(" ")})`,
  );
  const m = await mutate();
  return (await vl(m.args ?? args, m.cwd ?? p, m.env ?? {})).trace;
};

test("the mutation matrix: each input class misses", async () => {
  const { tmp, p } = await setup();
  try {
    const misses = (t: string[]) => t[0] === "miss";
    const rows: [
      string,
      () => Promise<
        { args?: string[]; cwd?: string; env?: Record<string, string> }
      >,
    ][] = [
      [
        "a keyed variable set",
        () => Promise.resolve({ env: { VL_OPT_NO_FLAT: "1" } }),
      ],
      [
        "a BINARYEN_* variable set",
        () => Promise.resolve({ env: { BINARYEN_CORES: "3" } }),
      ],
      ["the cwd changed", async () => {
        const q = `${tmp}/q`;
        await Deno.mkdir(q, { recursive: true });
        for (const f of ["lib.vl", "main.vl"]) {
          await Deno.copyFile(`${p}/${f}`, `${q}/${f}`);
        }
        return { cwd: q };
      }],
      [
        "the entry spelled ./main.vl",
        () =>
          Promise.resolve({ args: ["build", "./main.vl", "-o", "out.wasm"] }),
      ],
    ];
    for (const [what, mutate] of rows) {
      const t = await afterMutation(p, mutate);
      if (!misses(t)) {
        throw new Error(`${what}: want a miss, got ${JSON.stringify(t)}`);
      }
    }
    // The colour reaches a pooled `vl test` file as its synthetic `--color=` argument.
    const color = await afterMutation(
      p,
      () => Promise.resolve({ args: ["test", ".", "--color=always"] }),
      ["test", ".", "--color=never"],
    );
    expect(
      color.filter((t) => t === "miss").length,
      2,
      "colour: both files miss",
    );
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
});

test("the token after -o is still a flag: `-o --names` and `-o --initial-memory=` miss", async () => {
  // Flags are scanned anywhere, so that token is both the output path and a staged flag;
  // a key built from a filtered argv served the plain build's bytes to it.
  const { tmp, p } = await setup();
  try {
    await vl(BUILD, p);
    for (const flag of ["--names", "--initial-memory=2MiB"]) {
      const t = await vl(["build", "main.vl", "-o", flag], p, {
        VL_COMPILE_CACHE_VERIFY: "1",
      });
      expect([t.code, t.trace[0]], [0, "miss"], `-o ${flag}`);
    }
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
});

test("the seed's bytes are keyed, not its path", async () => {
  // The seed is copied (its compiled forms are keyed by content, so they still apply),
  // and then overwritten in place: the path and every variable stay the same. The lookup
  // runs before the seed loads, so a seed that cannot load still shows the miss. It is
  // named by `--compiler`, so the tree's own seed still parses the command line.
  const { tmp, p } = await setup();
  try {
    const seed = `${tmp}/seed.wasm`;
    await Deno.copyFile(COMPILER, seed);
    const env = { VL_SEED_CACHE_DIR: privateSeedCache(`${tmp}/seed-cache`) };
    const BUILD = ["build", "main.vl", "-o", "out.wasm", "--compiler", seed];
    expect((await vl(BUILD, p, env)).trace, ["miss", "stored"], "cold");
    expect((await vl(BUILD, p, env)).trace, ["hit"], "warm");
    await Deno.writeFile(
      seed,
      new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]),
    );
    expect((await vl(BUILD, p, env)).trace[0], "miss", "the seed overwritten");
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
});

test("a file appearing at a recorded-absent path misses", async () => {
  // No successful compile in this population probes an absent path, so the transcript
  // carrying one is written by hand from the real one: same manifest key, the real reads
  // plus `ghost.vl` absent, and the real result under the result key that transcript names.
  const { tmp, p } = await setup();
  try {
    await vl(BUILD, p);
    const dir = `${tmp}/cache/compile`;
    const m = files(tmp).find((n) => n.endsWith(".m"))!;
    const r = files(tmp).find((n) => n.endsWith(".r"))!;
    const lines = (await Deno.readTextFile(`${dir}/${m}`)).trimEnd().split(
      "\n",
    );
    // The dependency's read, and the project-root query of each module (D5760).
    expect(
      lines.slice(0, 2),
      ["VLCM1", "T 3"],
      "the manifest holds one three-read transcript",
    );
    const transcript = `T 4\n${lines.slice(2, 5).join("\n")}\n- ${
      hex(enc("ghost.vl"))
    }\n`;
    const rkey = await sha(
      new Uint8Array([...unhex(m.slice(0, 64)), ...enc(transcript)]),
    );
    await Deno.writeTextFile(`${dir}/${m}`, `VLCM1\n${transcript}`);
    await Deno.copyFile(`${dir}/${r}`, `${dir}/${hex(rkey)}.r`);
    expect(
      (await vl(BUILD, p)).trace,
      ["hit"],
      "ghost.vl absent: the forged transcript replays",
    );
    await Deno.writeTextFile(`${p}/ghost.vl`, "");
    expect((await vl(BUILD, p)).trace, ["miss", "stored"], "ghost.vl present");
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
});

test("controls: an inert variable hits, a bypass variable neither hits nor stores", async () => {
  const { tmp, p } = await setup();
  try {
    const off = await vl(BUILD, p, { VL_FUEL: "1" });
    expect(
      [off.code, off.trace, files(tmp)],
      [0, ["off (bypass VL_FUEL)"], []],
      "bypass on a cold cache",
    );
    await vl(BUILD, p);
    expect((await vl(BUILD, p, { VL_COMPILE_CACHE_MAX_MB: "64" })).trace, [
      "hit",
    ], "inert variable");
    expect((await vl(BUILD, p, { VL_JOBS: "1" })).trace, ["hit"], "VL_JOBS is inert");
    const n = files(tmp).length;
    const warm = await vl(BUILD, p, { VL_GC_STATS: "1" });
    expect(
      [warm.trace, files(tmp).length],
      [["off (bypass VL_GC_STATS)"], n],
      "bypass on a warm cache",
    );
    // On by default outside CI; `$CI` turns it off unless asked for by name.
    expect((await vl(BUILD, p, { VL_COMPILE_CACHE: "0" })).trace, [
      "off (VL_COMPILE_CACHE=0)",
    ], "turned off by name");
    expect((await vl(BUILD, p, { VL_COMPILE_CACHE: null, CI: null })).trace, ["hit"], "default, not CI");
    expect((await vl(BUILD, p, { VL_COMPILE_CACHE: null, CI: "true" })).trace, ["off (CI)"], "default in CI");
    expect((await vl(BUILD, p, { VL_COMPILE_CACHE: null, CI: "false" })).trace, ["hit"], "CI=false");
    expect((await vl(BUILD, p, { CI: "true" })).trace, ["hit"], "VL_COMPILE_CACHE=1 in CI");
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
});

test("controls: a planted compiler trap is keyed, so a warm cache never replays it away", async () => {
  // `$VL_TEST_COMPILER_TRAP=1` changes what a compile does. Warm the cache on a program with a
  // record type, then arm the trap: the armed run must miss, trap (exit 70) and store nothing,
  // and the unarmed run must still hit its own result.
  const { tmp, p } = await setup();
  try {
    await Deno.writeTextFile(
      `${p}/rec.vl`,
      "type P = { x: i32 }\nconst q: P = { x: 1 }\nprint(q.x)\n",
    );
    const REC = ["build", "rec.vl", "-o", "rec.wasm"];
    expect((await vl(REC, p)).trace, ["miss", "stored"], "cold, unarmed");
    const n = files(tmp).length;
    const armed = await vl(REC, p, { VL_TEST_COMPILER_TRAP: "1" });
    expect(
      [armed.code, armed.trace, files(tmp).length],
      [70, ["miss"], n],
      "armed on a warm cache: a miss, the trap, nothing stored",
    );
    if (!/^ +while compiling .*rec\.vl:1 \(P\)$/m.test(armed.err)) {
      throw new Error(
        `the armed run should report its trap site\n${armed.err}`,
      );
    }
    expect((await vl(REC, p)).trace, ["hit"], "unarmed again: its own result");
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
});

test("verify mode exits 71 when a stored result differs from a cold compile", async () => {
  const { tmp, p } = await setup();
  try {
    await vl(BUILD, p);
    const dir = `${tmp}/cache/compile`;
    const r = files(tmp).find((n) => n.endsWith(".r"))!;
    const real = (await Deno.readFile(`${dir}/${r}`)).slice(40);
    const forged = real.slice();
    forged[forged.length - 1] ^= 0xff;
    const env = new Uint8Array([
      ...enc("VLCR0001"),
      ...await sha(forged),
      ...forged,
    ]);
    await Deno.writeFile(`${dir}/${r}`, env);
    const v = await vl(BUILD, p, { VL_COMPILE_CACHE_VERIFY: "1" });
    expect([v.code, v.trace[0]], [71, "hit"], "verify mismatch");
    if (!v.err.includes("compile cache MISMATCH")) {
      throw new Error(`no mismatch message:\n${v.err}`);
    }
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
});

test("a refused compile hits with the cold run's text and exit code: build, a test file", async () => {
  // `vl run`'s refusal is tests/vl_run_cache_test.ts's.
  // The refusal reads an absent `./missing`, so the file appearing must miss it.
  const { tmp, p } = await setup();
  try {
    const GONE = 'import { gone } from "./missing"\nprint(gone)\n';
    await Deno.writeTextFile(`${p}/gone.vl`, GONE);
    await Deno.writeTextFile(`${p}/c.test.vl`, TEST_B + 'let n: i32 = "s"\n');
    for (
      const args of [
        ["build", "gone.vl", "-o", "gone.wasm"],
        ["test", "a.test.vl", "c.test.vl"],
      ]
    ) {
      const what = args.join(" ");
      const cold = await vl(args, p);
      if (!cold.trace.includes("stored")) {
        throw new Error(`${what}: want a store, got ${JSON.stringify(cold.trace)}`);
      }
      const hit = await vl(args, p);
      expect([...new Set(hit.trace)], ["hit"], `${what}: warm`);
      expect(shown(hit), shown(cold), `${what}: the hit shows what the cold run showed`);
      const v = await vl(args, p, { VL_COMPILE_CACHE_VERIFY: "1" });
      expect([v.code, shown(v)], [cold.code, shown(cold)], `${what}: verify agrees`);
    }
    const GONE_BUILD = ["build", "gone.vl", "-o", "gone.wasm"];
    const bad = await vl(GONE_BUILD, p);
    if (bad.code !== 1 || !bad.err.includes("[ERROR]: ")) {
      throw new Error(`the refusal should exit 1 with its error\n${bad.err}`);
    }
    await Deno.writeTextFile(`${p}/missing.vl`, "export const gone = 7\n");
    const fixed = await vl(GONE_BUILD, p);
    expect([fixed.code, fixed.trace], [0, ["miss", "stored"]], "./missing written");
    // With a backtrace the text is a function of where the error was made: not stored.
    const bt = await vl(["build", "main.vl", "-o", "x.wasm"], p, { RUST_LIB_BACKTRACE: "1" });
    await Deno.writeTextFile(`${p}/missing.vl`, "");
    const n = files(tmp).length;
    const btBad = await vl(["build", "gone.vl", "-o", "gone.wasm"], p, { RUST_LIB_BACKTRACE: "1" });
    expect(
      [bt.trace, btBad.code, btBad.trace, files(tmp).length],
      [["miss", "stored"], 1, ["miss"], n],
      "a backtrace is keyed, and a refusal printed with one is not stored",
    );
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
});

/** A seed that compiles exactly as COMPILER does but whose bytes differ (one empty custom
 * section appended), its compiled forms ported under its own key so no case recompiles it.
 * Returns the bytes and a cleanup for the ported sidecars. */
const altSeed = async (): Promise<{ bytes: Uint8Array; cleanup: () => Promise<void> }> => {
  const bytes = new Uint8Array([...await Deno.readFile(COMPILER), 0, 2, 1, 0x78]);
  const key = seedContentKey(bytes);
  const ported = cwasmSidecars(seedContentKey(await Deno.readFile(COMPILER))).map((
    [path, tag],
  ) => [path, `${SEED_CACHE}/seed-${key}-${tag}.cwasm`]);
  for (const [from, to] of ported) await Deno.copyFile(from, to);
  return {
    bytes,
    cleanup: async () => {
      for (const [, to] of ported) await Deno.remove(to).catch(() => {});
    },
  };
};

test("args: the command-line parse is an action; each flag family misses, a hit replays it", async () => {
  // `vl run`, `vl build`, `vl seed` and `vl std` parse their command line in the seed. That
  // parse is its own action (`args …` in the trace), so a warm command loads no seed for it.
  // Each row is a new key (a miss that stores) whose rerun hits and prints what the cold run
  // printed with its exit code; a parse that asked the host about a file stores nothing.
  const { tmp, p } = await setup();
  const alt = await altSeed();
  try {
    await Deno.writeTextFile(`${p}/built.wasm`, "");
    const rows: [string, string[], Record<string, string>][] = [
      ["run: a file", ["run", "main.vl"], {}],
      ["run: a program argument", ["run", "main.vl", "a"], {}],
      ["run: arguments after --", ["run", "main.vl", "--", "-x"], {}],
      ["run: -e", ["run", "-e", "print(1)"], {}],
      ["run: --engine", ["run", "main.vl", "--engine", "wasmtime"], {}],
      ["run: --color=", ["run", "main.vl", "--color=never"], {}],
      ["run: --extern", ["run", "main.vl", "--extern", "k=1"], {}],
      ["build: -o", ["build", "main.vl", "-o", "a.wasm"], {}],
      ["build: --names", ["build", "main.vl", "-o", "a.wasm", "--names"], {}],
      ["build: --wat", ["build", "main.vl", "-o", "a.wat", "--wat"], {}],
      ["build: a usage error", ["build"], {}],
      ["std", ["std", "--help"], {}],
      ["help", ["help", "run"], {}],
      ["an unknown command", ["frobnicate"], {}],
    ];
    for (const [what, argv, env] of rows) {
      const cold = await vl(argv, p, env);
      expect(cold.args, ["miss", "stored"], `${what}: cold`);
      const warm = await vl(argv, p, env);
      expect(
        [warm.args, warm.code, warm.out, shown(warm)],
        [["hit"], cold.code, cold.out, shown(cold)],
        `${what}: warm replays the cold run`,
      );
    }
    // The cwd and the seed that parses (`$VL_COMPILER_WASM`'s bytes) are keyed.
    await Deno.mkdir(`${p}/sub`);
    expect((await vl(["run", "../main.vl"], `${p}/sub`)).args, ["miss", "stored"], "another cwd");
    const seed = `${tmp}/seed.wasm`;
    await Deno.copyFile(COMPILER, seed);
    expect((await vl(["run", "main.vl"], p, { VL_COMPILER_WASM: seed })).args, ["miss", "stored"], "a seed copy, cold");
    expect((await vl(["run", "main.vl"], p, { VL_COMPILER_WASM: seed })).args, ["hit"], "a seed copy, warm");
    await Deno.writeFile(seed, alt.bytes);
    expect((await vl(["run", "main.vl"], p, { VL_COMPILER_WASM: seed })).args[0], "miss", "the seed overwritten");
    // A parse that asked the host about a file stores nothing: an unknown flag (its realpath
    // words the error) and a memory flag on a file (its bytes are read for the wasm magic).
    const refused = ["miss", "not stored (the parse asked the host)"];
    for (const argv of [["run", "--bogus"], ["run", "built.wasm", "--initial-memory=65536"]]) {
      expect((await vl(argv, p)).args, refused, `${argv.join(" ")}: not stored`);
      expect((await vl(argv, p)).args, refused, `${argv.join(" ")}: still a miss`);
    }
    // Any request at all refuses the store, so a host request a later seed's parse adds is
    // refused too: `$VL_TEST_ARGS_REQUEST=1` counts one on a parse that asked nothing.
    for (let i = 0; i < 2; i++) {
      expect((await vl(["run", "main.vl"], p, { VL_TEST_ARGS_REQUEST: "1" })).args, refused, "a faked request");
    }
    // Controls: an inert variable hits, a keyed one misses, a bypass one is off, and verify
    // mode covers the kind.
    const argv = ["run", "main.vl"];
    expect((await vl(argv, p, { VL_COMPILE_CACHE_MAX_MB: "64" })).args, ["hit"], "inert");
    expect((await vl(argv, p, { VL_OPT_NO_FLAT: "1" })).args, ["miss", "stored"], "keyed");
    expect((await vl(argv, p, { VL_FUEL: "1" })).args, ["off (bypass VL_FUEL)"], "bypass");
    expect((await vl(argv, p, { VL_COMPILE_CACHE_VERIFY: "1" })).args, ["hit", "verified"], "verify");
  } finally {
    await alt.cleanup();
    await Deno.remove(tmp, { recursive: true });
  }
});

test("each seed rung is keyed by the bytes it supplies", async () => {
  // Each rung warms on COMPILER's bytes; the same file then takes another seed's bytes, with
  // every path and variable unchanged. The embedded rung is `sha256` of the baked bytes, the
  // same function; it has no row because a test cannot rebuild the host with a seed in it.
  const { tmp, p } = await setup();
  const alt = await altSeed();
  try {
    const seed = `${tmp}/seed.wasm`;
    // `$VL_COMPILER_WASM`.
    await Deno.copyFile(COMPILER, seed);
    const viaEnv = { VL_COMPILER_WASM: seed };
    await vl(BUILD, p, viaEnv);
    expect((await vl(BUILD, p, viaEnv)).trace, ["hit"], "$VL_COMPILER_WASM warm");
    await Deno.writeFile(seed, alt.bytes);
    expect((await vl(BUILD, p, viaEnv)).trace, ["miss", "stored"], "$VL_COMPILER_WASM's bytes");
    // `./build/vl-compiler.wasm`, with `$VL_COMPILER_WASM` removed so the ladder reaches it.
    await Deno.mkdir(`${p}/build`);
    await Deno.copyFile(COMPILER, `${p}/build/vl-compiler.wasm`);
    const noEnv = { VL_COMPILER_WASM: null };
    await vl(BUILD, p, noEnv);
    expect((await vl(BUILD, p, noEnv)).trace, ["hit"], "./build warm");
    await Deno.writeFile(`${p}/build/vl-compiler.wasm`, alt.bytes);
    expect((await vl(BUILD, p, noEnv)).trace, ["miss", "stored"], "./build's bytes");
    await Deno.remove(`${p}/build`, { recursive: true });
    // `<tree>/build/vl-compiler.wasm`: a copy of the binary in a tree of its own.
    const tree = `${tmp}/tree`;
    await Deno.mkdir(`${tree}/compiler`, { recursive: true });
    await Deno.mkdir(`${tree}/build`);
    await Deno.writeTextFile(`${tree}/compiler/entry.vl`, "");
    await Deno.symlink(`${ROOT}/std`, `${tree}/std`);
    await Deno.copyFile(VL, `${tree}/vl`);
    await Deno.chmod(`${tree}/vl`, 0o755);
    await Deno.copyFile(COMPILER, `${tree}/build/vl-compiler.wasm`);
    const inTree = async () => {
      const env: Record<string, string> = {
        ...Deno.env.toObject(),
        ...nativeEnv({ VL_CACHE_DIR: `${tmp}/cache`, VL_COMPILE_CACHE: "1", VL_NO_COMPILE_CACHE: "0" }),
        VL_COMPILE_CACHE_TRACE: "1",
        VL_COMPILE_CACHE_VERIFY: "0",
        PATH,
      };
      delete env.VL_COMPILER_WASM;
      const { stderr } = await new Deno.Command(`${tree}/vl`, {
        args: BUILD,
        cwd: p,
        stdout: "piped",
        stderr: "piped",
        clearEnv: true,
        env,
      }).output();
      return traced(new TextDecoder().decode(stderr)).filter((l) => !l.startsWith(ARGS));
    };
    await inTree();
    expect(await inTree(), ["hit"], "<tree>/build warm");
    await Deno.writeFile(`${tree}/build/vl-compiler.wasm`, alt.bytes);
    expect(await inTree(), ["miss", "stored"], "<tree>/build's bytes");
  } finally {
    await alt.cleanup();
    await Deno.remove(tmp, { recursive: true });
  }
});

test("$VL_STD: the variable is keyed, and an edited std module under it misses", async () => {
  const { tmp, p } = await setup();
  try {
    const std = `${tmp}/std`;
    await Deno.mkdir(std);
    for (const e of Deno.readDirSync(`${ROOT}/std`)) {
      if (e.isFile) await Deno.copyFile(`${ROOT}/std/${e.name}`, `${std}/${e.name}`);
    }
    await Deno.writeTextFile(
      `${p}/s.vl`,
      'import { startsWith } from "std:str"\nprint(startsWith("ab", "a"))\n',
    );
    const S = ["build", "s.vl", "-o", "s.wasm"];
    await vl(S, p);
    expect((await vl(S, p, { VL_STD: std })).trace[0], "miss", "$VL_STD moved");
    expect((await vl(S, p, { VL_STD: std })).trace, ["hit"], "$VL_STD warm");
    await Deno.writeTextFile(`${std}/str.vl`, "\n", { append: true });
    expect((await vl(S, p, { VL_STD: std })).trace[0], "miss", "std:str edited");
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
});

/** The host's FNV-1a in build.rs `stamp_host_build_id`: each part's bytes, then its length. */
const fnvHostId = (parts: Uint8Array[]): string => {
  const M = (1n << 64n) - 1n;
  let h = 0xcbf29ce484222325n;
  for (const part of parts) {
    const len = new Uint8Array(8);
    new DataView(len.buffer).setBigUint64(0, BigInt(part.length), true);
    for (const b of [...part, ...len]) h = ((h ^ BigInt(b)) * 0x100000001b3n) & M;
  }
  return h.toString(16).padStart(16, "0");
};

test("the host build id is the hash of every host source the binary was built from", async () => {
  // Every result is keyed on this id, so a host edit misses only if the id moves with it. Re-deriving
  // it from the tree also catches a stale id (build.rs not re-run after an edit). A binary
  // older than this tree's host sources reds here: rebuild it.
  const dir = `${ROOT}/scripts/vl-host`;
  const srcs = [...Deno.readDirSync(`${dir}/src`)].map((e) => e.name).sort();
  const files = [
    ...srcs.map((n) => [n, `${dir}/src/${n}`]),
    ...["build.rs", "Cargo.toml", "Cargo.lock"].map((n) => [n, `${dir}/${n}`]),
    ["check_intrinsics.vl", `${ROOT}/compiler/check_intrinsics.vl`],
    ["loader.js", `${ROOT}/js/loader/loader.js`],
  ];
  const { stdout } = await new Deno.Command(VL, { args: ["--version"], stdout: "piped" }).output();
  const line = new TextDecoder().decode(stdout).split("\n").find((l) => l.startsWith("host:"));
  const m = line?.match(/^host: +([0-9a-f]{16}) \(features: (.*)\)$/);
  if (!m) throw new Error(`no host line in vl --version: ${line}`);
  const features = m[2] === "none" ? [] : m[2].split(",");
  const parts: Uint8Array[] = [];
  for (const [name, path] of files) {
    parts.push(enc(name), await Deno.readFile(path).catch(() => new Uint8Array()));
  }
  for (const f of features) parts.push(enc(f));
  expect(m[1], fnvHostId(parts), "the host id re-derived from the tree");
});

/** The entry count of a wasm module's import section (id 2), read from the bytes: 0 when the
 * module has none. */
const importCount = (b: Uint8Array): number => {
  let at = 8;
  const leb = () => {
    let v = 0, shift = 0, byte;
    do {
      byte = b[at++];
      v += (byte & 0x7f) * 2 ** shift;
      shift += 7;
    } while (byte & 0x80);
    return v;
  };
  while (at < b.length) {
    const id = b[at++];
    const size = leb();
    if (id === 2) return leb();
    at += size;
  }
  return 0;
};

test("the harness's own variables are inert, and the host never reads one", async () => {
  // `scripts/vl-test.sh` mints a fresh `$VL_TEST_TMP` per run, so keying it would make two runs
  // share nothing. It is safe only while no host source reads it.
  const { tmp, p } = await setup();
  try {
    await vl(BUILD, p);
    const t = await vl(BUILD, p, {
      VL_TEST_TMP: `${tmp}/x${Math.random()}`,
      VL_BIN: `${tmp}/vl`,
      VL_BINARYEN: `${tmp}/bin`,
    });
    expect(t.trace, ["hit"], "harness variables changed");
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
  // Nor can the guest: the seed imports nothing, so it reaches the environment only through
  // the host's export calls and commands classified below, none of which forwards a variable;
  // and no compiler or std source names one.
  expect(importCount(await Deno.readFile(COMPILER)), 0, "the seed's imports");
  const cache = await Deno.readTextFile(`${ROOT}/scripts/vl-host/src/compile_cache.rs`);
  const list = cache.match(/const HARNESS: &\[&str\] = &\[([^\]]*)\]/)?.[1];
  const names = [...(list ?? "").matchAll(/"([A-Z_]+)"/g)].map((x) => x[1]);
  expect(names, ["VL_BIN", "VL_BINARYEN", "VL_TEST_TMP"], "the HARNESS list");
  for (const e of Deno.readDirSync(`${ROOT}/scripts/vl-host/src`)) {
    if (e.name === "compile_cache.rs") continue;
    const text = await Deno.readTextFile(`${ROOT}/scripts/vl-host/src/${e.name}`);
    for (const n of names) {
      if (new RegExp(`"${n}"`).test(text)) {
        throw new Error(`${e.name} reads ${n}, which the compile cache treats as inert`);
      }
    }
  }
  const guest = (dir: string): string[] =>
    [...Deno.readDirSync(dir)].flatMap((e) =>
      e.isDirectory ? guest(`${dir}/${e.name}`) : e.name.endsWith(".vl") ? [`${dir}/${e.name}`] : []
    );
  for (const f of [...guest(`${ROOT}/compiler`), ...guest(`${ROOT}/std`)]) {
    const text = await Deno.readTextFile(f);
    for (const n of names) {
      if (text.includes(n)) throw new Error(`${f} names ${n}, which the compile cache treats as inert`);
    }
  }
});

test("verify sample:N verifies the hits its day selector picks, and says which", async () => {
  // A forged result (one byte flipped) stands in for a stale entry: a selected hit exits 71,
  // a skipped one is served. The selector is H(result key ‖ day) mod N, re-derived here.
  const { tmp, p } = await setup();
  try {
    await vl(BUILD, p);
    const dir = `${tmp}/cache/compile`;
    const r = files(tmp).find((n) => n.endsWith(".r"))!;
    const real = (await Deno.readFile(`${dir}/${r}`)).slice(40);
    const forged = real.slice();
    forged[forged.length - 1] ^= 0xff;
    await Deno.writeFile(`${dir}/${r}`, new Uint8Array([...enc("VLCR0001"), ...await sha(forged), ...forged]));
    const rkey = unhex(r.slice(0, 64));
    const pick = async (day: number) => {
      const d = await sha(new Uint8Array([...rkey, ...enc(String(day))]));
      return new DataView(d.buffer).getBigUint64(0, true) % 2n === 0n;
    };
    let sel = -1, skip = -1;
    for (let day = 20000; sel < 0 || skip < 0; day++) {
      if (await pick(day)) sel = sel < 0 ? day : sel;
      else skip = skip < 0 ? day : skip;
    }
    // Served unverified: the forged module is written, and the build's validation refuses it.
    const s = await vl(BUILD, p, { VL_COMPILE_CACHE_VERIFY: `sample:2@${skip}` });
    expect(
      [s.code, s.trace, (await Deno.readFile(`${p}/out.wasm`)).join()],
      [70, ["hit", `verify sample:2@${skip} skips result ${r.slice(0, 64)}`], forged.slice(1).join()],
      "a skipped hit is served unverified",
    );
    const v = await vl(BUILD, p, { VL_COMPILE_CACHE_VERIFY: `sample:2@${sel}` });
    expect(
      [v.code, v.trace.slice(0, 2)],
      [71, ["hit", `verify sample:2@${sel} selects result ${r.slice(0, 64)}`]],
      "a selected hit is verified",
    );
    expect((await vl(BUILD, p, { VL_COMPILE_CACHE_VERIFY: "sample:1" })).code, 71, "sample:1 is every hit");
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
});

test("concurrent processes on one cache dir: every result is a cold one, under pruning", async () => {
  // Agents share one cache dir. Twelve builds race: six of one key, six of keys of their own,
  // with a prune target of 0 MiB so a prune deletes every entry but the writer's own. Each must
  // write its cold bytes, a verified rerun must agree, and no temp file may be left behind.
  const { tmp, p } = await setup();
  try {
    const N = 6;
    for (let i = 0; i < N; i++) await Deno.writeTextFile(`${p}/p${i}.vl`, `print(${i})\n`);
    const jobs = [
      ...Array.from({ length: N }, (_, i) => ["build", "main.vl", "-o", `m${i}.wasm`]),
      ...Array.from({ length: N }, (_, i) => ["build", `p${i}.vl`, "-o", `p${i}.wasm`]),
    ];
    const cold: Record<string, Uint8Array> = {};
    for (const src of ["main", ...Array.from({ length: N }, (_, i) => `p${i}`)]) {
      await vl(["build", `${src}.vl`, "-o", `cold-${src}.wasm`], p, { VL_COMPILE_CACHE: "0" });
      cold[src] = await Deno.readFile(`${p}/cold-${src}.wasm`);
    }
    const race = async (env: Record<string, string>) => {
      const runs = await Promise.all(jobs.map((a) => vl(a, p, { VL_COMPILE_CACHE_MAX_MB: "0", ...env })));
      expect(runs.map((r) => r.code), jobs.map(() => 0), `every build exits 0 (${JSON.stringify(env)})`);
      for (const a of jobs) {
        const src = a[1].replace(".vl", "");
        expect((await Deno.readFile(`${p}/${a[3]}`)).join(), cold[src].join(), `${a[3]} is ${src}'s cold bytes`);
      }
    };
    await race({});
    await race({ VL_COMPILE_CACHE_VERIFY: "1" });
    const tmps = [...Deno.readDirSync(`${tmp}/cache/compile`)].map((e) => e.name).filter((n) => n.endsWith(".tmp"));
    expect(tmps, [], "no temp file left");
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
});

// ── `vl check`: one action per invocation ──────────────────────────────────

/** What a check run shows a user: its exit code, stdout, and stderr without the trace. */
const shown = (
  r: Ran,
) => [
  r.code,
  r.out,
  r.err.split("\n").filter((l) => !l.startsWith(PREFIX)).join("\n"),
];
const BAD = 'let n: i32 = "s"\nprint(n)\n';

test("vl check: a hit replays the cold run's output and exit code, and verify mode agrees", async () => {
  const { tmp, p } = await setup();
  try {
    await Deno.writeTextFile(`${p}/bad.vl`, BAD);
    for (
      const args of [["check", "."], ["check", "main.vl"], [
        "check",
        "bad.vl",
        "--json",
      ]]
    ) {
      const off = await vl(args, p, { VL_COMPILE_CACHE: "0" });
      const cold = await vl(args, p);
      expect(
        [cold.trace, shown(cold)],
        [["miss", "stored"], shown(off)],
        `cold ${args.join(" ")}`,
      );
      const hit = await vl(args, p);
      expect(
        [hit.trace, shown(hit)],
        [["hit"], shown(off)],
        `warm ${args.join(" ")}`,
      );
      const ver = await vl(args, p, { VL_COMPILE_CACHE_VERIFY: "1" });
      expect(
        [ver.trace, shown(ver)],
        [["hit", "verified"], shown(off)],
        `verify ${args.join(" ")}`,
      );
    }
    // The failing check's code survives the hit.
    expect(
      (await vl(["check", "."], p)).code,
      1,
      "a failing check exits 1 on a hit",
    );
    // Another flag or the colour is another key.
    expect((await vl(["check", ".", "--severity", "error"], p)).trace, [
      "miss",
      "stored",
    ], "a flag");
    expect((await vl(["check", ".", "--color=always"], p)).trace, [
      "miss",
      "stored",
    ], "the colour");
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
});

test("vl check: an edited import misses, from a file or a directory check", async () => {
  // A directory check hands its roots to pool workers on other threads (`VL_JOBS=2` keeps
  // the pool on), and an import from outside the directory is read by those workers alone.
  const { tmp, p } = await setup();
  try {
    const sub = `${p}/sub`;
    await Deno.mkdir(sub);
    for (const n of ["x", "y", "z"]) {
      await Deno.writeTextFile(
        `${sub}/${n}.vl`,
        'import { twice } from "../lib"\nprint(twice(1))\n',
      );
    }
    const env = { VL_JOBS: "2" };
    for (
      const args of [["check", "main.vl"], ["check", "."], ["check", "sub"]]
    ) {
      await Deno.writeTextFile(`${p}/lib.vl`, LIB);
      await vl(args, p, env);
      expect((await vl(args, p, env)).trace, ["hit"], `warm ${args.join(" ")}`);
      await Deno.writeTextFile(
        `${p}/lib.vl`,
        "export function twice(x: string): i32 { return 2 }\n",
      );
      const off = await vl(args, p, { ...env, VL_COMPILE_CACHE: "0" });
      const edit = await vl(args, p, env);
      expect(
        [edit.trace, shown(edit)],
        [["miss", "stored"], shown(off)],
        `lib.vl edited: ${args.join(" ")}`,
      );
      expect(edit.code, 1, `the edit is an error: ${args.join(" ")}`);
    }
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
});

test("vl check: a file added to a checked directory misses; one added elsewhere hits", async () => {
  const { tmp, p } = await setup();
  try {
    await vl(["check", "."], p);
    expect((await vl(["check", "."], p)).trace, ["hit"], "warm");
    await Deno.writeTextFile(`${tmp}/elsewhere.vl`, BAD);
    expect(
      (await vl(["check", "."], p)).trace,
      ["hit"],
      "a file outside the checked directory",
    );
    await Deno.mkdir(`${p}/sub`);
    await Deno.writeTextFile(`${p}/sub/c.vl`, BAD);
    const off = await vl(["check", "."], p, { VL_COMPILE_CACHE: "0" });
    const added = await vl(["check", "."], p);
    expect(
      [added.trace, shown(added)],
      [["miss", "stored"], shown(off)],
      "sub/c.vl added",
    );
    expect(added.code, 1, "the added file is reported");
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
});

test("vl check: an edited std module the program imports misses", async () => {
  // `std:` is read through the same recorded reader, from `$VL_STD` here.
  const { tmp, p } = await setup();
  try {
    const std = `${tmp}/std`;
    await Deno.mkdir(std);
    for (const e of Deno.readDirSync(`${ROOT}/std`)) {
      if (e.isFile && e.name.endsWith(".vl")) {
        await Deno.copyFile(`${ROOT}/std/${e.name}`, `${std}/${e.name}`);
      }
    }
    const env = { VL_STD: std };
    const args = ["check", "a.test.vl"];
    await vl(args, p, env);
    expect((await vl(args, p, env)).trace, ["hit"], "warm");
    const src = await Deno.readTextFile(`${std}/test.vl`);
    await Deno.writeTextFile(
      `${std}/test.vl`,
      `${src}\nexport function zzzUnused(): i32 { return 1 }\n`,
    );
    expect(
      (await vl(args, p, env)).trace,
      ["miss", "stored"],
      "std/test.vl edited",
    );
    // A std module the program does not import is not in its transcript.
    await Deno.writeTextFile(
      `${std}/json.vl`,
      (await Deno.readTextFile(`${std}/json.vl`)) + "\n// edited\n",
    );
    expect((await vl(args, p, env)).trace, ["hit"], "std/json.vl edited");
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
});

test("vl check --fix: a run that writes stores nothing, and a hit never stands in for a write", async () => {
  const { tmp, p } = await setup();
  try {
    const before = "let keep = 2\nprint(keep)\n",
      after = "const keep = 2\nprint(keep)\n";
    await Deno.writeTextFile(`${p}/f.vl`, before);
    const args = ["check", "f.vl", "--fix"];
    const n = files(tmp).length;
    const wrote = await vl(args, p);
    expect(
      [wrote.trace, files(tmp).length, await Deno.readTextFile(`${p}/f.vl`)],
      [["miss"], n, after],
      "writes",
    );
    expect(
      (await vl(args, p)).trace,
      ["miss", "stored"],
      "a fixed file: nothing to write",
    );
    expect((await vl(args, p)).trace, ["hit"], "and then a hit");
    await Deno.writeTextFile(`${p}/f.vl`, before);
    const again = await vl(args, p);
    expect([again.trace, await Deno.readTextFile(`${p}/f.vl`)], [
      ["miss"],
      after,
    ], "the old source again");
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
});

test("vl check: bypass variables neither hit nor store; a forged result exits 71 under verify", async () => {
  const { tmp, p } = await setup();
  try {
    await vl(["check", "."], p);
    const n = files(tmp).length;
    for (const v of ["VL_CHECK_STATS", "VL_FUEL"]) {
      const r = await vl(["check", "."], p, { [v]: "1" });
      expect([r.trace, files(tmp).length], [[`off (bypass ${v})`], n], v);
    }
    expect(
      (await vl(["check", "."], p, { VL_COMPILE_CACHE_MAX_MB: "64" })).trace,
      ["hit"],
      "inert variable",
    );
    // `VL_JOBS=1` checks every root in one instance rather than a pool; the report is the same.
    expect((await vl(["check", "."], p, { VL_JOBS: "1" })).trace, ["hit"], "VL_JOBS is inert");
    const dir = `${tmp}/cache/compile`;
    const r = files(tmp).find((f) => f.endsWith(".r"))!;
    const forged = (await Deno.readFile(`${dir}/${r}`)).slice(40);
    forged[0] ^= 1;
    await Deno.writeFile(
      `${dir}/${r}`,
      new Uint8Array([...enc("VLCR0001"), ...await sha(forged), ...forged]),
    );
    const v = await vl(["check", "."], p, { VL_COMPILE_CACHE_VERIFY: "1" });
    expect([v.code, v.trace[0]], [71, "hit"], "verify mismatch");
    if (!v.err.includes("compile cache MISMATCH")) {
      throw new Error(`no mismatch message:\n${v.err}`);
    }
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
});

// ── stage S2: the `-O` chain ───────────────────────────────────────────────

const OPT = ["build", "main.vl", "-O3", "-o", "o.wasm"];
const optTrace = (t: string[]) => t.filter((l) => l.startsWith("-O "));

testOpt(
  "-O3: a chain hit writes the module and source map a cold run wrote",
  async () => {
    const { tmp, p } = await setup();
    try {
      const args = [...OPT, "--source-map"];
      const cold = await vl(args, p);
      expect(
        [cold.code, optTrace(cold.trace)],
        [0, ["-O miss", "-O stored"]],
        "cold",
      );
      const mod = await Deno.readFile(`${p}/o.wasm`),
        map = await Deno.readFile(`${p}/o.wasm.map`);
      await Deno.remove(`${p}/o.wasm`);
      await Deno.remove(`${p}/o.wasm.map`);
      const hit = await vl(args, p);
      expect([hit.code, hit.trace], [0, ["hit", "-O hit"]], "warm");
      expect(
        await Deno.readFile(`${p}/o.wasm`),
        mod,
        "hit module equals cold module",
      );
      expect(
        await Deno.readFile(`${p}/o.wasm.map`),
        map,
        "hit map equals cold map",
      );
    } finally {
      await Deno.remove(tmp, { recursive: true });
    }
  },
);

testOpt(
  "-O3: each chain input misses; -o without --source-map does not",
  async () => {
    const opt = realWasmOpt();
    if (!opt) {
      throw new Error(
        "no wasm-opt to wrap: set $VL_WASM_OPT or put binaryen on PATH",
      );
    }
    const { tmp, p } = await setup();
    try {
      const bin = `${tmp}/bin`;
      await Deno.mkdir(bin);
      const wrapper = `${bin}/wasm-opt`;
      const wrap = async (extra: string) => {
        await Deno.writeTextFile(
          wrapper,
          `#!/bin/sh\n${extra}exec '${opt}' "$@"\n`,
        );
        await Deno.chmod(wrapper, 0o755);
      };
      await wrap("");
      /** Warm `args`, then run `next`; answer the chain's trace lines and the exit code. */
      const after = async (
        args: string[],
        next: string[],
        env: Record<string, string | null> = {},
        base: Record<string, string | null> = {},
      ) => {
        await vl(args, p, base);
        expect(
          optTrace((await vl(args, p, base)).trace),
          ["-O hit"],
          `warm (${args.join(" ")})`,
        );
        const r = await vl(next, p, { ...base, ...env });
        return { code: r.code, t: optTrace(r.trace) };
      };
      const missRows: [
        string,
        string[],
        string[],
        Record<string, string | null>,
      ][] = [
        [
          "the rung (-O3 → -O)",
          OPT,
          ["build", "main.vl", "-O", "-o", "o.wasm"],
          {},
        ],
        ["a BINARYEN_* variable", OPT, OPT, { BINARYEN_CORES: "3" }],
        [
          "-o under --source-map",
          [...OPT, "--source-map"],
          ["build", "main.vl", "-O3", "-o", "o2.wasm", "--source-map"],
          {},
        ],
      ];
      for (const [what, args, next, env] of missRows) {
        const { code, t } = await after(args, next, env);
        expect([code, t[0]], [0, "-O miss"], what);
      }
      // The same wrapper path with different bytes: the file is keyed, not only its path.
      const viaWrapper = { VL_WASM_OPT: wrapper };
      await vl(OPT, p, viaWrapper);
      await wrap(": swapped\n");
      const swapped = (await vl(OPT, p, viaWrapper)).trace;
      expect(
        [swapped[0], optTrace(swapped)[0]],
        ["miss", "-O miss"],
        "the wrapper's bytes changed: the compile and the chain both miss",
      );
      // No wasm-opt at all: never served, so the build still refuses. `$VL_WASM_OPT` overrides
      // the PATH scan, so it is removed from the inherited environment.
      const gone = await after(OPT, OPT, {
        PATH: `${tmp}/empty`,
        VL_WASM_OPT: null,
      });
      expect(
        [gone.code !== 0, gone.t],
        [true, ["-O miss"]],
        "wasm-opt missing",
      );
      // Control: -o is not an input of the chain unless a source map names it.
      const o = await after(OPT, ["build", "main.vl", "-O3", "-o", "o3.wasm"]);
      expect([o.code, o.t], [0, ["-O hit"]], "-o alone");
      expect(
        await Deno.readFile(`${p}/o3.wasm`),
        await Deno.readFile(`${p}/o.wasm`),
        "-o alone: same bytes",
      );
    } finally {
      await Deno.remove(tmp, { recursive: true });
    }
  },
);

testOpt(
  "-O3: the seed is a chain input, since its optPipeStart reads the rung's input",
  async () => {
    const { tmp, p } = await setup();
    let ported: string[][] = [];
    try {
      // The same compiler with one empty custom section appended: every emitted byte is the
      // same, so only the seed's own key can make the chain miss.
      const seed = `${tmp}/seed.wasm`;
      const seedBytes = new Uint8Array([
        ...await Deno.readFile(COMPILER),
        0,
        2,
        1,
        0x78,
      ]);
      await Deno.writeFile(seed, seedBytes);
      // `--compiler`, not `$VL_COMPILER_WASM`: a `VL_*` variable is keyed on its own.
      const a = await vl([
        "build",
        "main.vl",
        "-O3",
        "-o",
        "a.wasm",
        "--compiler",
        COMPILER,
      ], p);
      // The section changes no code, so COMPILER's compiled forms serve the new seed under
      // its own key, and the host skips a whole-seed Cranelift compile.
      const sidecars = cwasmSidecars(
        seedContentKey(await Deno.readFile(COMPILER)),
      );
      expect(
        sidecars.length > 0,
        true,
        "the ported seed key names COMPILER's own sidecar",
      );
      const key = seedContentKey(seedBytes);
      ported = sidecars.map((
        [path, tag],
      ) => [path, `${SEED_CACHE}/seed-${key}-${tag}.cwasm`]);
      for (const [from, to] of ported) await Deno.copyFile(from, to);
      const b = await vl([
        "build",
        "main.vl",
        "-O3",
        "-o",
        "b.wasm",
        "--compiler",
        seed,
      ], p);
      expect(
        [a.code, optTrace(a.trace), b.code, optTrace(b.trace)],
        [0, ["-O miss", "-O stored"], 0, ["-O miss", "-O stored"]],
        "another seed",
      );
      expect(
        await Deno.readFile(`${p}/b.wasm`),
        await Deno.readFile(`${p}/a.wasm`),
        "same module",
      );
    } finally {
      for (const [, to] of ported) await Deno.remove(to).catch(() => {});
      await Deno.remove(tmp, { recursive: true });
    }
  },
);

testOpt(
  "-O3: an explain variable bypasses the chain, stores nothing",
  async () => {
    const { tmp, p } = await setup();
    try {
      await vl(OPT, p);
      const n = files(tmp).length;
      const r = await vl(OPT, p, { VL_INLINE_EXPLAIN: "1" });
      expect(
        [r.code, optTrace(r.trace), files(tmp).length],
        [0, ["-O off (bypass VL_INLINE_EXPLAIN)"], n],
        "bypass",
      );
    } finally {
      await Deno.remove(tmp, { recursive: true });
    }
  },
);

// ── the guard: every host→guest channel is classified ──────────────────────
//
// `input` is a staging call or a command reply the cache keys (by the staged values, the
// transcript, or the host build for the engine's own verdicts); `output` is read back and
// never keyed; `uncached` is used only on a path no cached action runs or stores (the
// `vl test`/`vl fmt` pump, test collect/run, a write or a stdin read, which a `check` run
// never stores, and the rep-shadow, check-stats, keep-modules and inlay-probe paths, which are
// bypasses).
// The census readers (`instKeys*`, `tyCensus*`) run after the module is final, only under their
// bypass variables ($VL_INST_KEYS, $VL_TY_CENSUS), so they are not cache inputs.
// A new export or command joins this table only by someone deciding which it is.
const EXPORTS: Record<string, "input" | "output" | "uncached"> = {
  asgNegCount: "uncached",
  checkEntryPathCommit: "input",
  checkEntryPathPush: "input",
  checkSrcSym: "uncached",
  checkStatsAt: "uncached",
  checkStatsCount: "uncached",
  checkStatsLen: "uncached",
  cliArgCommit: "input",
  cliArgPush: "input",
  cliArgReset: "input",
  cliBytesInLoad: "uncached",
  cliBytesInReset: "uncached",
  cliCheckNextRoot: "input",
  cliCheckParentOf: "input",
  cliCheckPoolStage: "input",
  cliCheckPooledCommit: "input",
  cliCheckPresetRoot: "input",
  cliCmdData: "output",
  cliCmdPath: "output",
  cliDirCommit: "input",
  cliDirEntryPush: "input",
  cliDirNamePush: "input",
  cliExitCode: "output",
  cliFileCommit: "input",
  cliNext: "output",
  cliResult: "input",
  cliTestCompiledCommit: "uncached",
  cliTestFileCommit: "uncached",
  cliTestJobsWanted: "uncached",
  cliTestNameCommit: "uncached",
  cliTestNamePush: "uncached",
  cliTestOutPush: "uncached",
  cliTestPlanCount: "uncached",
  cliTestPlanFile: "uncached",
  cliTestPlanTest: "uncached",
  cliTestPoolStage: "input",
  cliTestResultCommit: "uncached",
  cliTestStreamWanted: "uncached",
  cliTestTopOutPush: "uncached",
  cliValidateCommit: "input",
  cliValidateNamesFile: "uncached",
  cliArgsParses: "uncached",
  cwdCommit: "input",
  cwdPush: "input",
  diagReport: "output",
  diagReportBuild: "input",
  elabLateAt: "uncached",
  elabLateCount: "uncached",
  elabLateLen: "uncached",
  emitFnSpanAt: "output",
  emitFnSpanCol: "output",
  emitFnSpanKindOf: "output",
  emitFnSpanLine: "output",
  emitFnSpanModule: "output",
  emitFnSpanNameAt: "output",
  emitFnSpanNameLen: "output",
  emitTypeLabelAt: "output",
  emitTypeLabelLen: "output",
  heapWindowRead: "output",
  hostAbi: "output",
  hostArg: "input",
  hostArgReset: "input",
  identAuditArm: "uncached",
  identAuditDropSet: "uncached",
  identAuditRowAt: "uncached",
  identAuditRowCount: "uncached",
  identAuditRowLen: "uncached",
  identAuditRowN: "uncached",
  identAuditUnresolved: "uncached",
  instKeysAt: "uncached",
  instKeysBuild: "uncached",
  instKeysLen: "uncached",
  placeSigAt: "uncached",
  placeSigCount: "uncached",
  placeSigLen: "uncached",
  modCommit: "input",
  modKey: "input",
  modKeyAtCharAt: "output",
  modKeyAtLen: "output",
  modKeyCount: "output",
  modPendingAt: "output",
  modPendingCount: "output",
  modPendingLen: "output",
  modReset: "input",
  modRootCommit: "input",
  modRootDir: "input",
  modRootKey: "input",
  modSrc: "input",
  optArgLoad: "input",
  optArgReset: "input",
  optInLoad: "input",
  optInReset: "input",
  optOut: "output",
  optPipeArgv: "input",
  optPipeResume: "input",
  optPipeStart: "input",
  optSetMapUrl: "input",
  optStripCustom: "input",
  optStripSrc: "input",
  rbyte: "output",
  repShadowCount: "uncached",
  repShadowMsgAt: "uncached",
  repShadowMsgLen: "uncached",
  repShadowReasonAt: "uncached",
  repShadowReasonCount: "uncached",
  repShadowReasonLen: "uncached",
  repShadowReasonN: "uncached",
  repShadowStat: "uncached",
  setEmitNames: "input",
  setEmitSrcMap: "input",
  setHeapWindow: "input",
  setImportMemory: "input",
  setLowMemoryUnused: "input",
  setMemoryPages: "input",
  setOneShot: "input",
  setTestEmitRefusal: "input",
  setTestClaimRefusal: "input",
  // `$VL_TEST_COMPILER_TRAP` is keyed like every other `VL_*` variable (`keyed_env`), and a
  // trapped compile stores nothing; the planted-trap control below pins both.
  setTestCompilerTrap: "input",
  testFaultByte: "input",
  srcInLoad: "input",
  srcInReset: "input",
  srcFunctionNameOut: "uncached",
  srcLocateOut: "uncached",
  srcMapJsonDirs: "output",
  srcOut: "output",
  srcRowsLoad: "input",
  srcRowsMove: "input",
  // Read only after the compiler trapped, when nothing is stored.
  trapSiteBuild: "uncached",
  trapSite: "uncached",
  // A trapped program's report (`trap_report`): rendered after the run, which nothing stores.
  trapReset: "uncached",
  trapRowsSet: "uncached",
  trapIn: "uncached",
  trapInCommit: "uncached",
  trapFrameAdd: "uncached",
  trapReportBuild: "uncached",
  trapCauseBuild: "uncached",
  trapReport: "uncached",
  // A module the engine refused is never stored; an IR claim's note rides a stored refusal.
  invalidSentenceOut: "uncached",
  invalidReportOut: "uncached",
  invalidClaimsOut: "output",
  invalidOut: "output",
  // `vl build --dts` reads the declaration off the instance, so that build turns the cache off:
  // nothing is looked up or stored (`build_cache_action`'s `reads_session`), pinned below.
  dtsBuild: "uncached",
  dts: "uncached",
  setRequireClaim: "input",
  idShadowAt: "uncached",
  idShadowCount: "uncached",
  idShadowLen: "uncached",
  setIdShadow: "uncached",
  setIrGraph: "uncached",
  setIrShadow: "uncached",
  setInstShadow: "uncached",
  setFnrepShadow: "uncached",
  setPlaceSig: "uncached",
  setOpaqueSNames: "input",
  clsCensusAt: "uncached",
  clsCensusCount: "uncached",
  clsCensusLen: "uncached",
  inlayModuleAt: "uncached",
  inlayScan: "uncached",
  inlayTypeCharAt: "uncached",
  inlayTypeLen: "uncached",
  setClsCensus: "uncached",
  touchDumpAt: "uncached",
  touchDumpBuild: "uncached",
  tyCensusAt: "uncached",
  tyCensusBuild: "uncached",
  tyCensusLen: "uncached",
  irShadowRowAt: "uncached",
  irShadowRowCount: "uncached",
  irShadowRowLen: "uncached",
  irShadowRowN: "uncached",
  setOptimized: "input",
  setRepShadow: "uncached",
  setSharedMemory: "input",
  src: "input",
  srcReset: "input",
  vlRootCommit: "input",
  vlRootPush: "input",
  vltCount: "uncached",
  vltFailAt: "uncached",
  vltFailLen: "uncached",
  vltNameAt: "uncached",
  vltNameLen: "uncached",
  vltRun: "uncached",
  vltSkipped: "uncached",
  wiModStat: "uncached",
  wiStat: "uncached",
  wiTraceAt: "uncached",
  wiTraceCount: "uncached",
  wiTraceLen: "uncached",
};

// A pooled worker answers DONE, LIST_DIR (a constant 0), READ_FILE (recorded), the two
// prints and STASH (outputs), and refuses every other code; `vl build` issues none. A
// `vl check` action serves LIST_DIR and READ_FILE through the recorded reader, keys
// VALIDATE on the host build, and stores no run that issued WRITE_FILE, READ_STDIN,
// READ_FILE_BYTES, REALPATH or READ_STDIN_BYTES (`vl addr2line`'s).
const COMMANDS: Record<string, "input" | "output" | "uncached"> = {
  CMD_DONE: "output",
  CMD_LIST_DIR: "input",
  CMD_READ_FILE: "input",
  CMD_WRITE_FILE: "uncached",
  CMD_PRINT_OUT: "output",
  CMD_PRINT_ERR: "output",
  CMD_READ_STDIN: "uncached",
  CMD_TEST_STASH: "output",
  CMD_TEST_COLLECT: "uncached",
  CMD_TEST_RUN: "uncached",
  CMD_VALIDATE: "input",
  CMD_TEST_ENQUEUE: "uncached",
  CMD_TEST_COMPILE: "uncached",
  CMD_CHECK_ENQUEUE: "input",
  CMD_CHECK_POOL: "input",
  CMD_CHECK_ROOT_DONE: "output",
  CMD_READ_FILE_BYTES: "uncached",
  CMD_REALPATH: "uncached",
  CMD_READ_STDIN_BYTES: "uncached",
  CMD_DEFINE: "uncached",
};

Deno.test("compile cache: the seed is keyed on the bytes that compile, read once", async () => {
  // A seed replaced mid-run must not file one seed's output under the other's key, so the
  // key's hash and the compile share one read (`seed_bytes`) and nothing reads the seed file
  // a second time.
  const src = await Deno.readTextFile(`${ROOT}/scripts/vl-host/src/main.rs`);
  const body = (name: string) =>
    src.slice(
      src.indexOf(`fn ${name}(`),
      src.indexOf("\n}\n", src.indexOf(`fn ${name}(`)),
    );
  for (const fn of ["load_compiler_module", "compiler_hash"]) {
    if (!body(fn).includes("seed_bytes(")) {
      throw new Error(`${fn} does not read the seed through seed_bytes`);
    }
  }
  if (/std::fs::read\(compiler_path\)/.test(src)) {
    throw new Error("a second read of the seed file");
  }
});

Deno.test("compile cache: every guest export and CMD code the host uses is classified", async () => {
  const src = await Deno.readTextFile(`${ROOT}/scripts/vl-host/src/main.rs`);
  const used = new Set<string>();
  for (const m of src.matchAll(/get_typed_func::<[^>]*>\([^,]*,\s*"(\w+)"/g)) {
    used.add(m[1]);
  }
  for (
    const m of src.matchAll(
      /(?:StrIn|StrOut|BytesOut)::probe\([^,]*,\s*[^,]*,\s*"(\w+)"/g,
    )
  ) used.add(m[1]);
  // The invalid-module glue names its export as `invalid_out`'s third argument.
  for (const m of src.matchAll(/invalid_out\([^,]*,[^,]*,\s*"(\w+)"/g)) used.add(m[1]);
  // The trap renderers name their build export as `trap_render`'s first argument.
  for (const m of src.matchAll(/trap_render\(\s*"(\w+)"/g)) used.add(m[1]);
  const cmds = new Set(
    [...src.matchAll(/^const (CMD_\w+): i32/gm)].map((m) => m[1]),
  );
  const missing = [...used].filter((n) => !(n in EXPORTS)).sort();
  const missingCmd = [...cmds].filter((n) => !(n in COMMANDS)).sort();
  if (missing.length || missingCmd.length) {
    throw new Error(
      `unclassified host→guest channel(s) — decide whether each is a compile-cache input:\n` +
        `  exports: ${missing.join(", ") || "none"}\n  commands: ${
          missingCmd.join(", ") || "none"
        }`,
    );
  }
  // The detector itself: it must have seen the channels this table names.
  if (used.size < 60 || cmds.size < 12) {
    throw new Error(`the scan found too little: ${used.size} / ${cmds.size}`);
  }
});
